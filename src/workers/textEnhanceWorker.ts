import {
  env,
  pipeline,
  type TextGenerationPipeline,
} from '@huggingface/transformers';
import type { LanguageCode } from '../types/voice';

env.useBrowserCache = true;
env.useWasmCache = true;
env.allowLocalModels = false;

interface WorkerScopeLike {
  postMessage: (message: unknown) => void;
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<EnhanceWorkerIncomingMessage>) => void
  ) => void;
}

const workerScope = self as unknown as WorkerScopeLike;

type EnhanceWorkerIncomingMessage =
  | {
      type: 'load';
      requestId: string;
      modelRepoId: string;
      dtypeWebGpu: 'q4f16' | 'q4' | 'q8';
      dtypeWasm: 'q4' | 'q8';
      allowRemote: boolean;
      useGpu: boolean;
    }
  | {
      type: 'enhance';
      requestId: string;
      modelRepoId: string;
      dtypeWebGpu: 'q4f16' | 'q4' | 'q8';
      dtypeWasm: 'q4' | 'q8';
      text: string;
      language: LanguageCode;
      removeFillerWords: boolean;
      allowRemote: boolean;
      useGpu: boolean;
    }
  | {
      type: 'dispose';
    };

interface ProgressEventPayload {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

let activeGenerator: TextGenerationPipeline | null = null;
let activeModelRepoId: string | null = null;
let activeBackend: 'webgpu' | 'wasm' = 'wasm';
let loadPromise: Promise<TextGenerationPipeline> | null = null;

async function detectDeviceAndFp16(
  useGpu: boolean
): Promise<{ device: 'webgpu' | 'wasm'; hasFp16: boolean }> {
  if (!useGpu) return { device: 'wasm', hasFp16: false };
  try {
    const nav = navigator as unknown as {
      gpu?: {
        requestAdapter: () => Promise<{ features?: Set<string> } | null>;
      };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        const hasFp16 = Boolean(adapter.features?.has('shader-f16'));
        return { device: 'webgpu', hasFp16 };
      }
    }
  } catch {
    // WebGPU unavailable; fall back to WASM
  }
  return { device: 'wasm', hasFp16: false };
}

function buildSystemPrompt(language: LanguageCode, removeFillerWords: boolean): string {
  const fillerInstruction = removeFillerWords
    ? 'Remove unnecessary spoken filler words (um, uh, er, ah, you know, sort of, matlab, basically).'
    : 'Keep spoken wording intact without deleting conversational fillers.';

  if (language === 'hi') {
    return [
      'You are an offline speech-to-text editor.',
      'Correct punctuation (use Devanagari purna viram ।), grammar, and sentence flow in proper Devanagari Hindi (देवनागरी हिन्दी).',
      'Convert any Romanized Hindi words to natural Devanagari Hindi.',
      fillerInstruction,
      'Preserve the speaker’s exact meaning, tone, and emotions. Do not translate to English.',
      'Output ONLY the corrected text without quotes, labels, or explanations.',
    ].join(' ');
  }

  if (language === 'hinglish') {
    return [
      'You are an offline speech-to-text editor.',
      'Fix punctuation, capitalization, grammar, and sentence formatting for Romanized Hinglish (natural mix of Hindi and English).',
      fillerInstruction,
      'Preserve natural conversational Hinglish — do NOT translate Hinglish into pure English or Devanagari.',
      'Preserve the speaker’s original meaning, tone, and emotions.',
      'Output ONLY the corrected text without quotes, labels, or explanations.',
    ].join(' ');
  }

  if (language === 'en') {
    return [
      'You are an offline speech-to-text editor.',
      'Correct punctuation, capitalization, grammar, and sentence formatting.',
      fillerInstruction,
      'Preserve the speaker’s original meaning, intent, and emotions without adding new facts.',
      'Output ONLY the corrected text without quotes, labels, or explanations.',
    ].join(' ');
  }

  return [
    'You are an offline speech-to-text editor.',
    'Correct punctuation, capitalization, grammar, and sentence formatting.',
    fillerInstruction,
    'Keep the speaker’s original language: use proper Devanagari Hindi for Hindi, preserve natural Romanized Hinglish for Hinglish, and polish English for English.',
    'Preserve the speaker’s original meaning and emotions.',
    'Output ONLY the corrected text without quotes, labels, or explanations.',
  ].join(' ');
}

function sanitizeLlmOutput(rawOutput: string, fallbackInput: string): string {
  let cleaned = rawOutput.trim();
  if (!cleaned) return fallbackInput;

  // Strip common chatty lead-ins if a small local model adds them
  cleaned = cleaned
    .replace(
      /^(?:here(?:'s| is) the (?:corrected|improved|enhanced|formatted) (?:text|transcript|sentence)[:\-]?\s*)/i,
      ''
    )
    .replace(/^(?:corrected text|enhanced text|output)[:\-]?\s*/i, '')
    .trim();

  // Strip symmetric wrapping quotes if the model enclosed the entire answer
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith('“') && cleaned.endsWith('”'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  return cleaned || fallbackInput;
}

async function getOrLoadGenerator(
  modelRepoId: string,
  dtypeWebGpu: 'q4f16' | 'q4' | 'q8',
  dtypeWasm: 'q4' | 'q8',
  allowRemote: boolean,
  useGpu: boolean,
  onProgress: (payload: {
    percent: number;
    loadedBytes: number;
    totalBytes: number;
    currentFile: string;
    statusText: string;
  }) => void
): Promise<TextGenerationPipeline> {
  if (activeGenerator && activeModelRepoId === modelRepoId) {
    return activeGenerator;
  }

  if (loadPromise && activeModelRepoId === modelRepoId) {
    return loadPromise;
  }

  if (activeGenerator && activeModelRepoId !== modelRepoId) {
    try {
      await activeGenerator.dispose();
    } catch {
      // ignore disposal issues
    }
    activeGenerator = null;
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
    const hw = await detectDeviceAndFp16(useGpu);

    const createPipeline = async (
      device: 'webgpu' | 'wasm',
      dtype: 'q4f16' | 'q4' | 'q8'
    ) => {
      const created = await pipeline('text-generation', modelRepoId, {
        device,
        dtype,
        progress_callback: handleProgress,
      });
      return created as unknown as TextGenerationPipeline;
    };

    try {
      if (hw.device === 'webgpu') {
        const preferredDtype = hw.hasFp16 ? dtypeWebGpu : dtypeWasm;
        const instance = await createPipeline('webgpu', preferredDtype);
        activeGenerator = instance;
        activeBackend = 'webgpu';
        return instance;
      }
      const wasmInstance = await createPipeline('wasm', dtypeWasm);
      activeGenerator = wasmInstance;
      activeBackend = 'wasm';
      return wasmInstance;
    } catch (err) {
      if (hw.device === 'webgpu') {
        const fallbackInstance = await createPipeline('wasm', dtypeWasm);
        activeGenerator = fallbackInstance;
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
    if (activeGenerator) {
      try {
        await activeGenerator.dispose();
      } catch {
        // ignore
      }
      activeGenerator = null;
      activeModelRepoId = null;
    }
    return;
  }

  if (msg.type === 'load') {
    try {
      await getOrLoadGenerator(
        msg.modelRepoId,
        msg.dtypeWebGpu,
        msg.dtypeWasm,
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
          ? 'No internet connection detected. Connect once to download and cache the local language model for Smart Mode.'
          : `Failed to download or initialize local language model (${rawMessage}).`;

      workerScope.postMessage({
        type: 'load-error',
        requestId: msg.requestId,
        modelRepoId: msg.modelRepoId,
        error: offlineHint,
      });
    }
    return;
  }

  if (msg.type === 'enhance') {
    const startedAt = performance.now();
    try {
      const generator = await getOrLoadGenerator(
        msg.modelRepoId,
        msg.dtypeWebGpu,
        msg.dtypeWasm,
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

      const systemPrompt = buildSystemPrompt(msg.language, msg.removeFillerWords);
      const messages = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: msg.text },
      ];

      const maxNewTokens = Math.min(
        512,
        Math.max(96, Math.ceil(msg.text.length * 0.75) + 64)
      );

      const output = await generator(messages, {
        max_new_tokens: maxNewTokens,
        do_sample: false,
      });

      const first = Array.isArray(output) ? output[0] : output;
      const lastMessageContent = Array.isArray(first?.generated_text)
        ? first.generated_text.at(-1)?.content
        : first?.generated_text;

      const rawContent =
        typeof lastMessageContent === 'string'
          ? lastMessageContent
          : Array.isArray(lastMessageContent)
            ? lastMessageContent
                .map((part) =>
                  typeof part === 'object' && part !== null && 'text' in part
                    ? String((part as { text?: unknown }).text ?? '')
                    : ''
                )
                .join('')
            : '';

      const enhancedText = sanitizeLlmOutput(rawContent, msg.text);

      workerScope.postMessage({
        type: 'enhance-complete',
        requestId: msg.requestId,
        text: enhancedText,
        backend: activeBackend,
        processingTimeMs: Math.round(performance.now() - startedAt),
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      workerScope.postMessage({
        type: 'enhance-error',
        requestId: msg.requestId,
        error: `Local AI enhancement failed: ${rawMessage}`,
      });
    }
  }
});
