import {
  env,
  pipeline,
  type AutomaticSpeechRecognitionPipeline,
} from '@huggingface/transformers';
import type { LanguageCode } from '../types/voice';

// Enforce browser Cache API + WASM binary caching for offline reuse
env.useBrowserCache = true;
env.useWasmCache = true;
env.allowLocalModels = false;

interface WorkerScopeLike {
  postMessage: (message: unknown) => void;
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<WorkerIncomingMessage>) => void
  ) => void;
}

const workerScope = self as unknown as WorkerScopeLike;

type WorkerIncomingMessage =
  | {
      type: 'load';
      requestId: string;
      modelRepoId: string;
      allowRemote: boolean;
      useGpu: boolean;
    }
  | {
      type: 'transcribe';
      requestId: string;
      modelRepoId: string;
      audio: Float32Array;
      language: LanguageCode;
      allowRemote: boolean;
      useGpu: boolean;
    }
  | {
      type: 'dispose';
    };

interface ProgressEventPayload {
  status?: string;
  file?: string;
  name?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

let activePipeline: AutomaticSpeechRecognitionPipeline | null = null;
let activeModelRepoId: string | null = null;
let activeBackend: 'webgpu' | 'wasm' = 'wasm';
let loadPromise: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

async function detectPreferredDevice(useGpu: boolean): Promise<'webgpu' | 'wasm'> {
  if (!useGpu) return 'wasm';
  try {
    const nav = navigator as unknown as {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // WebGPU unavailable; fall back to WASM
  }
  return 'wasm';
}

function mapLanguageOption(language: LanguageCode): string | undefined {
  if (language === 'en') return 'english';
  if (language === 'hi') return 'hindi';
  // For 'auto' and 'hinglish', allow Whisper's multilingual language detection
  // so English, Hindi, and code-switched Hinglish speech are all recognized naturally.
  return undefined;
}

async function getOrLoadPipeline(
  modelRepoId: string,
  allowRemote: boolean,
  useGpu: boolean,
  onProgress: (payload: {
    percent: number;
    loadedBytes: number;
    totalBytes: number;
    currentFile: string;
    statusText: string;
  }) => void
): Promise<AutomaticSpeechRecognitionPipeline> {
  if (activePipeline && activeModelRepoId === modelRepoId) {
    return activePipeline;
  }

  if (loadPromise && activeModelRepoId === modelRepoId) {
    return loadPromise;
  }

  if (activePipeline && activeModelRepoId !== modelRepoId) {
    try {
      await activePipeline.dispose();
    } catch {
      // ignore disposal issues
    }
    activePipeline = null;
    activeModelRepoId = null;
  }

  env.allowRemoteModels = allowRemote;
  env.useBrowserCache = true;
  env.useWasmCache = true;

  activeModelRepoId = modelRepoId;
  const fileProgress = new Map<string, { loaded: number; total: number }>();
  let maxPercent = 0;

  const handleProgress = (raw: unknown) => {
    const info = (raw ?? {}) as ProgressEventPayload;
    const fileName = info.file ? String(info.file).split('/').pop() ?? info.file : 'model';

    if (info.status === 'initiate' || info.status === 'download') {
      if (!fileProgress.has(fileName)) {
        fileProgress.set(fileName, { loaded: 0, total: 0 });
      }
      onProgress({
        percent: Math.max(1, maxPercent),
        loadedBytes: 0,
        totalBytes: 0,
        currentFile: fileName,
        statusText: `Fetching ${fileName}…`,
      });
      return;
    }

    if (info.status === 'progress') {
      const loaded = typeof info.loaded === 'number' ? info.loaded : 0;
      const total = typeof info.total === 'number' ? info.total : 0;
      fileProgress.set(fileName, { loaded, total });

      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of fileProgress.values()) {
        if (entry.total > 0) {
          sumLoaded += entry.loaded;
          sumTotal += entry.total;
        }
      }

      const rawPct =
        sumTotal > 0
          ? (sumLoaded / sumTotal) * 100
          : typeof info.progress === 'number'
            ? info.progress
            : maxPercent;

      // Reserve 99-100% for final ONNX session initialization
      const clamped = Math.min(98, Math.max(1, Math.round(rawPct)));
      maxPercent = Math.max(maxPercent, clamped);

      onProgress({
        percent: maxPercent,
        loadedBytes: sumLoaded,
        totalBytes: sumTotal,
        currentFile: fileName,
        statusText: `Downloading ${fileName}…`,
      });
      return;
    }

    if (info.status === 'done') {
      const existing = fileProgress.get(fileName);
      if (existing && existing.total > 0) {
        fileProgress.set(fileName, { loaded: existing.total, total: existing.total });
      }
    }
  };

  loadPromise = (async () => {
    const preferred = await detectPreferredDevice(useGpu);

    const createPipeline = async (device: 'webgpu' | 'wasm') => {
      const created = await pipeline('automatic-speech-recognition', modelRepoId, {
        device,
        dtype: 'q8',
        progress_callback: handleProgress,
      });
      return created as unknown as AutomaticSpeechRecognitionPipeline;
    };

    try {
      const instance = await createPipeline(preferred);
      activePipeline = instance;
      activeBackend = preferred;
      return instance;
    } catch (err) {
      if (preferred === 'webgpu') {
        // Retry on universal WASM backend if WebGPU initialization fails on this GPU/driver
        const fallbackInstance = await createPipeline('wasm');
        activePipeline = fallbackInstance;
        activeBackend = 'wasm';
        return fallbackInstance;
      }
      activeModelRepoId = null;
      throw err;
    } finally {
      loadPromise = null;
    }
  })();

  return loadPromise;
}

workerScope.addEventListener('message', async (event) => {
  const msg = event.data;

  if (msg.type === 'dispose') {
    if (activePipeline) {
      try {
        await activePipeline.dispose();
      } catch {
        // ignore
      }
      activePipeline = null;
      activeModelRepoId = null;
    }
    return;
  }

  if (msg.type === 'load') {
    try {
      await getOrLoadPipeline(
        msg.modelRepoId,
        msg.allowRemote,
        msg.useGpu,
        (progress) => {
          workerScope.postMessage({
            type: 'download-progress',
            requestId: msg.requestId,
            modelRepoId: msg.modelRepoId,
            progress,
          });
        }
      );

      workerScope.postMessage({
        type: 'load-complete',
        requestId: msg.requestId,
        modelRepoId: msg.modelRepoId,
        backend: activeBackend,
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const offlineHint =
        !msg.allowRemote || (typeof navigator !== 'undefined' && !navigator.onLine)
          ? 'No internet connection detected. Connect once to download and cache the Whisper model for offline use.'
          : `Failed to download or initialize Whisper model (${rawMessage}).`;

      workerScope.postMessage({
        type: 'load-error',
        requestId: msg.requestId,
        modelRepoId: msg.modelRepoId,
        error: offlineHint,
      });
    }
    return;
  }

  if (msg.type === 'transcribe') {
    const startedAt = performance.now();
    try {
      const transcriber = await getOrLoadPipeline(
        msg.modelRepoId,
        msg.allowRemote,
        msg.useGpu,
        (progress) => {
          workerScope.postMessage({
            type: 'download-progress',
            requestId: msg.requestId,
            modelRepoId: msg.modelRepoId,
            progress,
          });
        }
      );

      const whisperLanguage = mapLanguageOption(msg.language);
      const output = await transcriber(msg.audio, {
        ...(whisperLanguage ? { language: whisperLanguage } : {}),
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: false,
      });

      const rawText = Array.isArray(output)
        ? output.map((item) => item.text ?? '').join(' ')
        : output?.text ?? '';

      const cleanedRaw = rawText
        .replace(/\[BLANK_AUDIO\]/gi, '')
        .replace(/\(silence\)/gi, '')
        .trim();

      workerScope.postMessage({
        type: 'transcribe-complete',
        requestId: msg.requestId,
        text: cleanedRaw,
        backend: activeBackend,
        processingTimeMs: Math.round(performance.now() - startedAt),
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      workerScope.postMessage({
        type: 'transcribe-error',
        requestId: msg.requestId,
        error: `Local Whisper transcription failed: ${rawMessage}`,
      });
    }
  }
});
