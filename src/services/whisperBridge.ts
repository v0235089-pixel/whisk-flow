import {
  EnhancementMode,
  LanguageCode,
  ModelDownloadProgress,
  WhisperModelId,
} from '../types/voice';
import { formatCleanTranscript } from './hinglishProcessor';
import {
  WHISPER_MODEL_CATALOG,
  clearCachedModelRepos,
  loadCachedModelRepos,
  markModelRepoCached,
} from './localStore';

export interface TauriWhisperInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriWhisperInternals;
  }
}

export type RuntimeEnvironment = 'tauri-whisper' | 'browser-whisper';

export interface WhisperSegment {
  startMs: number;
  endMs: number;
  text: string;
}

export interface WhisperTranscriptionRequest {
  pcm16k: Float32Array;
  sampleRate: 16000;
  language: LanguageCode;
  modelId: WhisperModelId;
  enhancementMode?: EnhancementMode;
  threads: number;
  useGpu: boolean;
  vadThreshold: number;
  autoPunctuation: boolean;
  removeFillerWords: boolean;
}

export interface WhisperTranscriptionResult {
  rawText: string;
  text: string;
  segments: WhisperSegment[];
  language: LanguageCode;
  modelId: WhisperModelId;
  backend: 'tauri-whisper' | 'webgpu' | 'wasm';
  processingTimeMs: number;
}

export function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

export function getModelSpec(modelId: WhisperModelId) {
  return (
    WHISPER_MODEL_CATALOG.find((m) => m.id === modelId) ?? WHISPER_MODEL_CATALOG[1]
  );
}

/**
 * Checks browser Cache API ('transformers-cache') and local registry
 * to determine if the model weights are genuinely cached for offline use.
 */
export async function isModelCachedLocally(modelId: WhisperModelId): Promise<boolean> {
  if (isTauriEnvironment() && window.__TAURI_INTERNALS__) {
    try {
      const nativeModels = await window.__TAURI_INTERNALS__.invoke<
        Array<{ id: string; existsOnDisk: boolean }>
      >('list_local_models', { modelsDir: null });
      if (nativeModels.some((m) => m.id === modelId && m.existsOnDisk)) {
        return true;
      }
    } catch {
      // fall through to WebView2 Cache API check
    }
  }

  const spec = getModelSpec(modelId);
  const recorded = loadCachedModelRepos().includes(spec.hfRepoId);

  if (typeof caches === 'undefined') {
    return recorded;
  }

  try {
    const cacheNames = await caches.keys();
    if (!cacheNames.includes('transformers-cache')) {
      return false;
    }
    const cache = await caches.open('transformers-cache');
    const keys = await cache.keys();
    const hasModelWeights = keys.some(
      (req) => req.url.includes(spec.hfRepoId) && req.url.includes('.onnx')
    );
    return hasModelWeights;
  } catch {
    return recorded;
  }
}

export async function getBrowserModelCacheBytes(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  try {
    const cacheNames = await caches.keys();
    if (!cacheNames.includes('transformers-cache')) return 0;
    const cache = await caches.open('transformers-cache');
    const keys = await cache.keys();
    let total = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      const lenHeader = res.headers.get('content-length');
      if (lenHeader) {
        total += Number(lenHeader) || 0;
      } else {
        const buf = await res.clone().arrayBuffer();
        total += buf.byteLength;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

interface PendingLoad {
  resolve: (info: { backend: 'webgpu' | 'wasm' }) => void;
  reject: (err: Error) => void;
  onProgress?: (progress: ModelDownloadProgress) => void;
}

interface PendingTranscribe {
  resolve: (info: {
    text: string;
    backend: 'webgpu' | 'wasm';
    processingTimeMs: number;
  }) => void;
  reject: (err: Error) => void;
}

type WorkerOutgoingMessage =
  | {
      type: 'download-progress';
      requestId: string;
      modelRepoId: string;
      progress: ModelDownloadProgress;
    }
  | {
      type: 'load-complete';
      requestId: string;
      modelRepoId: string;
      backend: 'webgpu' | 'wasm';
    }
  | {
      type: 'load-error';
      requestId: string;
      modelRepoId: string;
      error: string;
    }
  | {
      type: 'transcribe-complete';
      requestId: string;
      text: string;
      backend: 'webgpu' | 'wasm';
      processingTimeMs: number;
    }
  | {
      type: 'transcribe-error';
      requestId: string;
      error: string;
    };

/**
 * Local-only Whisper transcription controller.
 * - Zero cloud speech recognition, zero Gemini/OpenAI APIs, zero simulated transcripts.
 * - Uses a dedicated Web Worker running @huggingface/transformers (ONNX Runtime Web)
 *   with Browser Cache API + WASM caching for offline reuse.
 */
export class WhisperTranscriptionController {
  private worker: Worker | null = null;
  private pendingLoads = new Map<string, PendingLoad>();
  private pendingTranscribes = new Map<string, PendingTranscribe>();
  private reqCounter = 0;

  getEnvironment(): RuntimeEnvironment {
    return isTauriEnvironment() ? 'tauri-whisper' : 'browser-whisper';
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(
      new URL('../workers/whisperWorker.ts', import.meta.url),
      { type: 'module' }
    );

    worker.addEventListener('message', (event: MessageEvent<WorkerOutgoingMessage>) => {
      const msg = event.data;

      if (msg.type === 'download-progress') {
        const pending = this.pendingLoads.get(msg.requestId);
        pending?.onProgress?.(msg.progress);
        return;
      }

      if (msg.type === 'load-complete') {
        const pending = this.pendingLoads.get(msg.requestId);
        if (pending) {
          this.pendingLoads.delete(msg.requestId);
          markModelRepoCached(msg.modelRepoId);
          pending.resolve({ backend: msg.backend });
        }
        return;
      }

      if (msg.type === 'load-error') {
        const pending = this.pendingLoads.get(msg.requestId);
        if (pending) {
          this.pendingLoads.delete(msg.requestId);
          pending.reject(new Error(msg.error));
        }
        return;
      }

      if (msg.type === 'transcribe-complete') {
        const pending = this.pendingTranscribes.get(msg.requestId);
        if (pending) {
          this.pendingTranscribes.delete(msg.requestId);
          pending.resolve({
            text: msg.text,
            backend: msg.backend,
            processingTimeMs: msg.processingTimeMs,
          });
        }
        return;
      }

      if (msg.type === 'transcribe-error') {
        const pending = this.pendingTranscribes.get(msg.requestId);
        if (pending) {
          this.pendingTranscribes.delete(msg.requestId);
          pending.reject(new Error(msg.error));
        }
      }
    });

    worker.addEventListener('error', (err) => {
      const message = err.message || 'Local Whisper worker encountered an error.';
      for (const [, p] of this.pendingLoads) p.reject(new Error(message));
      for (const [, p] of this.pendingTranscribes) p.reject(new Error(message));
      this.pendingLoads.clear();
      this.pendingTranscribes.clear();
    });

    this.worker = worker;
    return worker;
  }

  /**
   * Downloads and caches the Whisper model locally in the browser with user consent.
   */
  async downloadModel(
    modelId: WhisperModelId,
    useGpu: boolean,
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<{ backend: 'webgpu' | 'wasm' }> {
    const spec = getModelSpec(modelId);
    const alreadyCached = await isModelCachedLocally(modelId);

    if (!alreadyCached && typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        'You are currently offline and this Whisper model is not cached yet. Connect to the internet once to download it locally.'
      );
    }

    const worker = this.ensureWorker();
    const requestId = `load-${++this.reqCounter}`;

    return new Promise((resolve, reject) => {
      this.pendingLoads.set(requestId, { resolve, reject, onProgress });
      worker.postMessage({
        type: 'load',
        requestId,
        modelRepoId: spec.hfRepoId,
        allowRemote: !alreadyCached,
        useGpu,
      });
    });
  }

  /**
   * Ensures a cached model is loaded into the worker (without network requests if cached).
   */
  async warmCachedModel(modelId: WhisperModelId, useGpu: boolean): Promise<boolean> {
    const cached = await isModelCachedLocally(modelId);
    if (!cached) return false;
    await this.downloadModel(modelId, useGpu);
    return true;
  }

  async notifyStreamStarted(language: LanguageCode, modelId: WhisperModelId): Promise<void> {
    if (isTauriEnvironment() && window.__TAURI_INTERNALS__) {
      try {
        await window.__TAURI_INTERNALS__.invoke('start_whisper_stream', {
          language,
          modelId,
        });
      } catch {
        // ignore if native command unavailable
      }
    }
  }

  async notifyStreamStopped(): Promise<void> {
    if (isTauriEnvironment() && window.__TAURI_INTERNALS__) {
      try {
        await window.__TAURI_INTERNALS__.invoke('stop_whisper_stream');
      } catch {
        // ignore if native command unavailable
      }
    }
  }

  /**
   * Runs local Whisper speech recognition on 16kHz mono Float32 PCM audio.
   * Audio never leaves the device.
   */
  async transcribeBufferedAudio(
    request: WhisperTranscriptionRequest
  ): Promise<WhisperTranscriptionResult> {
    if (request.pcm16k.length < 1600) {
      throw new Error('Recording is too short to transcribe. Speak for at least 1 second.');
    }

    let sumSq = 0;
    for (let i = 0; i < request.pcm16k.length; i++) {
      sumSq += request.pcm16k[i] * request.pcm16k[i];
    }
    const rms = Math.sqrt(sumSq / request.pcm16k.length);
    if (rms < 0.0012) {
      return {
        rawText: '',
        text: '',
        segments: [],
        language: request.language,
        modelId: request.modelId,
        backend: isTauriEnvironment() ? 'tauri-whisper' : 'wasm',
        processingTimeMs: 0,
      };
    }

    const mode = request.enhancementMode ?? 'clean';

    // 1. Native Tauri desktop whisper.cpp path (when bundled as desktop app and .bin model is on disk)
    if (isTauriEnvironment() && window.__TAURI_INTERNALS__) {
      const startedAt = performance.now();
      try {
        const rawText = (
          await window.__TAURI_INTERNALS__.invoke<string>('transcribe_pcm_buffer', {
            pcm: Array.from(request.pcm16k),
            language: request.language,
            modelId: request.modelId,
            threads: request.threads,
            modelsDir: null,
          })
        ).trim();

        const text =
          mode === 'raw'
            ? rawText
            : formatCleanTranscript(rawText, request.language, {
                autoPunctuation: request.autoPunctuation,
                removeFillerWords: request.removeFillerWords,
              });

        return {
          rawText,
          text,
          segments: [
            {
              startMs: 0,
              endMs: Math.round((request.pcm16k.length / request.sampleRate) * 1000),
              text,
            },
          ],
          language: request.language,
          modelId: request.modelId,
          backend: 'tauri-whisper',
          processingTimeMs: Math.round(performance.now() - startedAt),
        };
      } catch (nativeErr) {
        const errMsg = nativeErr instanceof Error ? nativeErr.message : String(nativeErr);
        if (!errMsg.includes('NATIVE_WHISPER_UNAVAILABLE')) {
          throw nativeErr;
        }
        // Native GGML .bin / whisper-cli not installed; fall through to local ONNX Whisper in WebView2
      }
    }

    // 2. Local browser Whisper inference via Web Worker + Cache API
    const cached = await isModelCachedLocally(request.modelId);
    if (!cached) {
      throw new Error(
        'Speech model is not downloaded yet. Click Download AI Model to cache it locally for offline transcription.'
      );
    }

    const spec = getModelSpec(request.modelId);
    const worker = this.ensureWorker();
    const requestId = `tx-${++this.reqCounter}`;

    // Clone PCM buffer before transferring ownership to worker so main thread keeps its copy
    const audioCopy = new Float32Array(request.pcm16k);

    const workerResult = await new Promise<{
      text: string;
      backend: 'webgpu' | 'wasm';
      processingTimeMs: number;
    }>((resolve, reject) => {
      this.pendingTranscribes.set(requestId, { resolve, reject });
      worker.postMessage(
        {
          type: 'transcribe',
          requestId,
          modelRepoId: spec.hfRepoId,
          audio: audioCopy,
          language: request.language,
          allowRemote: false,
          useGpu: request.useGpu,
        },
        [audioCopy.buffer]
      );
    });

    const rawText = workerResult.text.trim();
    const text =
      mode === 'raw'
        ? rawText
        : formatCleanTranscript(rawText, request.language, {
            autoPunctuation: request.autoPunctuation,
            removeFillerWords: request.removeFillerWords,
          });

    return {
      rawText,
      text,
      segments: [
        {
          startMs: 0,
          endMs: Math.round((request.pcm16k.length / request.sampleRate) * 1000),
          text,
        },
      ],
      language: request.language,
      modelId: request.modelId,
      backend: workerResult.backend,
      processingTimeMs: workerResult.processingTimeMs,
    };
  }

  async clearCachedModels(): Promise<void> {
    if (this.worker) {
      this.worker.postMessage({ type: 'dispose' });
    }
    clearCachedModelRepos();
    if (typeof caches !== 'undefined') {
      try {
        await caches.delete('transformers-cache');
      } catch {
        // ignore
      }
    }
  }

  dispose(): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'dispose' });
      this.worker.terminate();
      this.worker = null;
    }
    this.pendingLoads.clear();
    this.pendingTranscribes.clear();
  }
}
