import {
  EnhanceModelId,
  LanguageCode,
  ModelDownloadProgress,
} from '../types/voice';
import {
  transliterateDevanagariToHinglish,
  transliterateRomanHindiToDevanagari,
} from './hinglishProcessor';
import {
  ENHANCE_MODEL_CATALOG,
  loadCachedModelRepos,
  markModelRepoCached,
} from './localStore';

export function getEnhanceModelSpec(modelId: EnhanceModelId) {
  return (
    ENHANCE_MODEL_CATALOG.find((m) => m.id === modelId) ?? ENHANCE_MODEL_CATALOG[0]
  );
}

/**
 * Verifies whether the selected local language model weights are cached
 * in the browser Cache API ('transformers-cache') for offline Smart Mode.
 */
export async function isEnhanceModelCachedLocally(
  modelId: EnhanceModelId
): Promise<boolean> {
  const spec = getEnhanceModelSpec(modelId);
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
    return keys.some(
      (req) => req.url.includes(spec.hfRepoId) && req.url.includes('.onnx')
    );
  } catch {
    return recorded;
  }
}

interface PendingLoad {
  resolve: (info: { backend: 'webgpu' | 'wasm' }) => void;
  reject: (err: Error) => void;
  onProgress?: (progress: ModelDownloadProgress) => void;
}

interface PendingEnhance {
  resolve: (info: {
    text: string;
    backend: 'webgpu' | 'wasm';
    processingTimeMs: number;
  }) => void;
  reject: (err: Error) => void;
}

type EnhanceWorkerOutgoingMessage =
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
      type: 'enhance-complete';
      requestId: string;
      text: string;
      backend: 'webgpu' | 'wasm';
      processingTimeMs: number;
    }
  | {
      type: 'enhance-error';
      requestId: string;
      error: string;
    };

/**
 * Local-only Smart Text Enhancement controller.
 * - Zero Gemini/OpenAI/cloud AI APIs.
 * - Requires explicit user download of a local ONNX instruction-tuned LLM
 *   for Smart Mode grammar and sentence improvement.
 */
export class LocalTextEnhancerController {
  private worker: Worker | null = null;
  private pendingLoads = new Map<string, PendingLoad>();
  private pendingEnhances = new Map<string, PendingEnhance>();
  private reqCounter = 0;

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(
      new URL('../workers/textEnhanceWorker.ts', import.meta.url),
      { type: 'module' }
    );

    worker.addEventListener(
      'message',
      (event: MessageEvent<EnhanceWorkerOutgoingMessage>) => {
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

        if (msg.type === 'enhance-complete') {
          const pending = this.pendingEnhances.get(msg.requestId);
          if (pending) {
            this.pendingEnhances.delete(msg.requestId);
            pending.resolve({
              text: msg.text,
              backend: msg.backend,
              processingTimeMs: msg.processingTimeMs,
            });
          }
          return;
        }

        if (msg.type === 'enhance-error') {
          const pending = this.pendingEnhances.get(msg.requestId);
          if (pending) {
            this.pendingEnhances.delete(msg.requestId);
            pending.reject(new Error(msg.error));
          }
        }
      }
    );

    worker.addEventListener('error', (err) => {
      const message =
        err.message || 'Local enhancement language model worker encountered an error.';
      for (const [, p] of this.pendingLoads) p.reject(new Error(message));
      for (const [, p] of this.pendingEnhances) p.reject(new Error(message));
      this.pendingLoads.clear();
      this.pendingEnhances.clear();
    });

    this.worker = worker;
    return worker;
  }

  async downloadModel(
    modelId: EnhanceModelId,
    useGpu: boolean,
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<{ backend: 'webgpu' | 'wasm' }> {
    const spec = getEnhanceModelSpec(modelId);
    const alreadyCached = await isEnhanceModelCachedLocally(modelId);

    if (!alreadyCached && typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        'You are currently offline and the Smart Mode language model is not cached yet. Connect to the internet once to download it locally.'
      );
    }

    const worker = this.ensureWorker();
    const requestId = `enh-load-${++this.reqCounter}`;

    return new Promise((resolve, reject) => {
      this.pendingLoads.set(requestId, { resolve, reject, onProgress });
      worker.postMessage({
        type: 'load',
        requestId,
        modelRepoId: spec.hfRepoId,
        dtypeWebGpu: spec.dtypeWebGpu,
        dtypeWasm: spec.dtypeWasm,
        allowRemote: !alreadyCached,
        useGpu,
      });
    });
  }

  async enhanceText(request: {
    text: string;
    language: LanguageCode;
    modelId: EnhanceModelId;
    removeFillerWords: boolean;
    useGpu: boolean;
  }): Promise<{
    text: string;
    backend: 'webgpu' | 'wasm';
    processingTimeMs: number;
  }> {
    const trimmed = request.text.trim();
    if (!trimmed) {
      return { text: '', backend: 'wasm', processingTimeMs: 0 };
    }

    const cached = await isEnhanceModelCachedLocally(request.modelId);
    if (!cached) {
      throw new Error(
        'Smart Mode requires downloading the local language model first. Click Download Smart AI Model to cache it on your device.'
      );
    }

    // Prepare script alignment before LLM refinement:
    // Hindi -> anchor Romanized Hindi into Devanagari; Hinglish -> keep Romanized Hinglish
    let preparedInput = trimmed;
    if (request.language === 'hi') {
      preparedInput = transliterateRomanHindiToDevanagari(preparedInput);
    } else if (request.language === 'hinglish') {
      preparedInput = transliterateDevanagariToHinglish(preparedInput);
    }

    const spec = getEnhanceModelSpec(request.modelId);
    const worker = this.ensureWorker();
    const requestId = `enh-${++this.reqCounter}`;

    const result = await new Promise<{
      text: string;
      backend: 'webgpu' | 'wasm';
      processingTimeMs: number;
    }>((resolve, reject) => {
      this.pendingEnhances.set(requestId, { resolve, reject });
      worker.postMessage({
        type: 'enhance',
        requestId,
        modelRepoId: spec.hfRepoId,
        dtypeWebGpu: spec.dtypeWebGpu,
        dtypeWasm: spec.dtypeWasm,
        text: preparedInput,
        language: request.language,
        removeFillerWords: request.removeFillerWords,
        allowRemote: false,
        useGpu: request.useGpu,
      });
    });

    // Enforce script fidelity after generation
    let finalOutput = result.text;
    if (request.language === 'hinglish') {
      finalOutput = transliterateDevanagariToHinglish(finalOutput);
    } else if (request.language === 'hi') {
      finalOutput = transliterateRomanHindiToDevanagari(finalOutput).replace(
        /\.(?=\s|$)/g,
        '।'
      );
    }

    return {
      text: finalOutput,
      backend: result.backend,
      processingTimeMs: result.processingTimeMs,
    };
  }

  dispose(): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'dispose' });
      this.worker.terminate();
      this.worker = null;
    }
    this.pendingLoads.clear();
    this.pendingEnhances.clear();
  }
}
