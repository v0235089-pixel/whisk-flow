import {
  AppSettings,
  EnhanceModelSpec,
  ShortcutBinding,
  TranscriptEntry,
  WhisperModelSpec,
} from '../types/voice';

const STORAGE_KEYS = {
  SETTINGS: 'whisk_flow.settings.v1',
  HISTORY: 'whisk_flow.history.v1',
  SHORTCUTS: 'whisk_flow.shortcuts.v1',
  CACHED_MODELS: 'whisk_flow.cached_models.v1',
} as const;

const LEGACY_STORAGE_KEYS = {
  SETTINGS: 'offline_voice_ai.settings.v1',
  HISTORY: 'offline_voice_ai.history.v1',
  SHORTCUTS: 'offline_voice_ai.shortcuts.v1',
  CACHED_MODELS: 'offline_voice_ai.cached_models.v1',
} as const;

export const WHISPER_MODEL_CATALOG: WhisperModelSpec[] = [
  {
    id: 'ggml-tiny.en',
    hfRepoId: 'onnx-community/whisper-tiny',
    name: 'Whisper Tiny Multilingual',
    quantization: 'Q8',
    sizeMB: 42,
    browserSizeMB: 45,
    ramGB: 0.3,
    languages: 'Auto, English, Hindi, Hinglish',
    speedRating: 'Ultra Fast (~32x)',
  },
  {
    id: 'ggml-base',
    hfRepoId: 'onnx-community/whisper-base',
    name: 'Whisper Base Multilingual',
    quantization: 'Q8',
    sizeMB: 85,
    browserSizeMB: 85,
    ramGB: 0.5,
    languages: 'Auto, English, Hindi, Hinglish',
    speedRating: 'Fast & Balanced (~18x)',
    recommended: true,
  },
  {
    id: 'ggml-small',
    hfRepoId: 'onnx-community/whisper-small',
    name: 'Whisper Small Multilingual',
    quantization: 'Q8',
    sizeMB: 240,
    browserSizeMB: 245,
    ramGB: 0.9,
    languages: 'Auto, English, Hindi, Hinglish',
    speedRating: 'High Accuracy (~9x)',
  },
  {
    id: 'ggml-medium',
    hfRepoId: 'onnx-community/whisper-medium',
    name: 'Whisper Medium Multilingual',
    quantization: 'Q8',
    sizeMB: 540,
    browserSizeMB: 780,
    ramGB: 2.1,
    languages: 'Auto, English, Hindi, Hinglish',
    speedRating: 'Desktop Precision (~4x)',
  },
  {
    id: 'ggml-large-v3-turbo',
    hfRepoId: 'onnx-community/whisper-large-v3-turbo',
    name: 'Whisper Large v3 Turbo',
    quantization: 'Q8',
    sizeMB: 574,
    browserSizeMB: 820,
    ramGB: 2.4,
    languages: 'Auto, English, Hindi, Hinglish',
    speedRating: 'Studio Precision (~6x)',
  },
];

export const ENHANCE_MODEL_CATALOG: EnhanceModelSpec[] = [
  {
    id: 'qwen2.5-0.5b',
    hfRepoId: 'onnx-community/Qwen2.5-0.5B-Instruct',
    name: 'Qwen2.5 0.5B Instruct (Multilingual)',
    quantization: 'Q4F16 / Q8',
    dtypeWebGpu: 'q4f16',
    dtypeWasm: 'q8',
    browserSizeMB: 488,
    ramGB: 0.9,
    languages: 'English, Hindi (Devanagari), Hinglish',
    speedRating: 'Balanced Multilingual AI',
    recommended: true,
  },
  {
    id: 'smollm2-360m',
    hfRepoId: 'HuggingFaceTB/SmolLM2-360M-Instruct',
    name: 'SmolLM2 360M Instruct',
    quantization: 'Q4F16 / Q4',
    dtypeWebGpu: 'q4f16',
    dtypeWasm: 'q4',
    browserSizeMB: 350,
    ramGB: 0.6,
    languages: 'English & Romanized Hinglish',
    speedRating: 'Fast Local Grammar',
  },
  {
    id: 'smollm2-135m',
    hfRepoId: 'HuggingFaceTB/SmolLM2-135M-Instruct',
    name: 'SmolLM2 135M Instruct (Ultra-Light)',
    quantization: 'Q4F16 / Q8',
    dtypeWebGpu: 'q4f16',
    dtypeWasm: 'q8',
    browserSizeMB: 131,
    ramGB: 0.3,
    languages: 'English (Compact)',
    speedRating: 'Fastest Download',
  },
];

const DEFAULT_MODELS_DIR =
  typeof navigator !== 'undefined' && /Win/i.test(navigator.userAgent)
    ? '%LOCALAPPDATA%\\com.whiskflow.app\\models'
    : '~/Library/Application Support/WhiskFlow/models';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  language: 'auto',
  enhancementMode: 'clean',
  enhanceModel: 'qwen2.5-0.5b',
  dictationMode: 'hands-free',
  selectedDeviceId: 'default',
  whisperModel: 'ggml-base',
  modelsDirectory: DEFAULT_MODELS_DIR,
  threads: 6,
  useMetalOrVulkan: true,
  vadThreshold: 0.45,
  autoPunctuation: true,
  removeFillerWords: true,
  autoCopyOnStop: false,
  soundFeedback: true,
  floatingHudAlwaysVisible: true,
};

export const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
  {
    id: 'toggleDictation',
    label: 'Toggle Dictation',
    description: 'Start or stop hands-free voice recording from anywhere.',
    keys: ['Alt', 'Space'],
    globalInTauri: true,
  },
  {
    id: 'pushToTalk',
    label: 'Push to Talk',
    description: 'Hold key combination to record, release to finalize transcript.',
    keys: ['Shift', 'Space'],
    globalInTauri: true,
  },
  {
    id: 'cycleLanguage',
    label: 'Cycle Language',
    description: 'Switch rapidly between English, Hindi, and Hinglish.',
    keys: ['Alt', 'L'],
    globalInTauri: true,
  },
  {
    id: 'copyTranscript',
    label: 'Copy Active Transcript',
    description: 'Copy current dictated text directly to system clipboard.',
    keys: ['Alt', 'C'],
    globalInTauri: false,
  },
  {
    id: 'toggleFloatingHud',
    label: 'Toggle Compact HUD',
    description: 'Switch between full workspace and floating Wispr-style voice bar.',
    keys: ['Alt', 'H'],
    globalInTauri: true,
  },
  {
    id: 'clearCanvas',
    label: 'Clear Transcript Canvas',
    description: 'Reset the live editor for a fresh dictation session.',
    keys: ['Alt', 'Backspace'],
    globalInTauri: false,
  },
];

const INITIAL_HISTORY: TranscriptEntry[] = [
  {
    id: 'seed-1',
    title: 'Product Roadmap & Local Inference Notes',
    text: 'All voice buffers are processed locally on device memory. Next milestone is shipping the quantized Whisper Small model with global hotkey registration across macOS and Windows.',
    language: 'en',
    durationSec: 18,
    wordCount: 28,
    createdAt: new Date(Date.now() - 1000 * 60 * 48).toISOString(),
    engine: 'whisper-cpp',
    modelId: 'ggml-small',
  },
  {
    id: 'seed-2',
    title: 'Hinglish Client Follow-up Draft',
    text: 'Kal morning 10 baje design walkthrough schedule kar lete hain. Maine saare local transcription updates aur shortcut presets ready kar diye hain, bas final approval chahiye.',
    language: 'hinglish',
    durationSec: 14,
    wordCount: 26,
    createdAt: new Date(Date.now() - 1000 * 60 * 195).toISOString(),
    engine: 'whisper-cpp',
    modelId: 'ggml-small',
  },
  {
    id: 'seed-3',
    title: 'दैनिक कार्य सारांश',
    text: 'आज के सभी मुख्य कार्य समय पर पूरे हो गए हैं। अब हमें केवल ऑफ़लाइन वॉयस मॉडल की गति और सटीकता का अंतिम परीक्षण करना है।',
    language: 'hi',
    durationSec: 16,
    wordCount: 25,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 20).toISOString(),
    engine: 'whisper-cpp',
    modelId: 'ggml-medium',
  },
];

export function loadSettings(): AppSettings {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEYS.SETTINGS) ??
      localStorage.getItem(LEGACY_STORAGE_KEYS.SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore storage quota error
  }
}

export function loadShortcuts(): ShortcutBinding[] {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEYS.SHORTCUTS) ??
      localStorage.getItem(LEGACY_STORAGE_KEYS.SHORTCUTS);
    if (!raw) return DEFAULT_SHORTCUTS;
    const parsed = JSON.parse(raw) as ShortcutBinding[];
    return DEFAULT_SHORTCUTS.map((def) => parsed.find((p) => p.id === def.id) ?? def);
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}

export function saveShortcuts(bindings: ShortcutBinding[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SHORTCUTS, JSON.stringify(bindings));
  } catch {
    // ignore
  }
}

export function loadHistory(): TranscriptEntry[] {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEYS.HISTORY) ??
      localStorage.getItem(LEGACY_STORAGE_KEYS.HISTORY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(INITIAL_HISTORY));
      return INITIAL_HISTORY;
    }
    return JSON.parse(raw) as TranscriptEntry[];
  } catch {
    return INITIAL_HISTORY;
  }
}

export function saveHistory(entries: TranscriptEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(entries));
  } catch {
    // ignore
  }
}

export function getLocalStorageBytes(): number {
  let total = 0;
  try {
    for (const key of Object.values(STORAGE_KEYS)) {
      const item = localStorage.getItem(key);
      if (item) total += item.length * 2;
    }
  } catch {
    return 0;
  }
  return total;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function loadCachedModelRepos(): string[] {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEYS.CACHED_MODELS) ??
      localStorage.getItem(LEGACY_STORAGE_KEYS.CACHED_MODELS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function markModelRepoCached(hfRepoId: string): void {
  try {
    const current = new Set(loadCachedModelRepos());
    current.add(hfRepoId);
    localStorage.setItem(STORAGE_KEYS.CACHED_MODELS, JSON.stringify(Array.from(current)));
  } catch {
    // ignore storage quota errors
  }
}

export function clearCachedModelRepos(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.CACHED_MODELS);
    localStorage.removeItem(LEGACY_STORAGE_KEYS.CACHED_MODELS);
  } catch {
    // ignore
  }
}
