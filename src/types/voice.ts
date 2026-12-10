export type LanguageCode = 'auto' | 'en' | 'hi' | 'hinglish';

export type EnhancementMode = 'raw' | 'clean' | 'smart';

export type ThemePreference = 'light' | 'dark' | 'system';

export type RecordingState = 'idle' | 'listening' | 'paused' | 'processing';

export type PlaybackState = 'idle' | 'playing' | 'paused';

export type ModelDownloadStatus =
  | 'not-downloaded'
  | 'downloading'
  | 'ready'
  | 'error';

export interface ModelDownloadProgress {
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  currentFile: string;
  statusText: string;
}

export type MicrophonePermissionState =
  | 'unknown'
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'unsupported';

export type DictationMode = 'hands-free' | 'push-to-talk';

export type AppView = 'dictate' | 'history' | 'shortcuts' | 'settings';

export type WhisperModelId =
  | 'ggml-tiny.en'
  | 'ggml-base'
  | 'ggml-small'
  | 'ggml-medium'
  | 'ggml-large-v3-turbo';

export type EnhanceModelId =
  | 'qwen2.5-0.5b'
  | 'smollm2-360m'
  | 'smollm2-135m';

export interface WhisperModelSpec {
  id: WhisperModelId;
  hfRepoId: string;
  name: string;
  quantization: string;
  sizeMB: number;
  browserSizeMB: number;
  ramGB: number;
  languages: string;
  speedRating: string;
  recommended?: boolean;
}

export interface EnhanceModelSpec {
  id: EnhanceModelId;
  hfRepoId: string;
  name: string;
  quantization: string;
  dtypeWebGpu: 'q4f16' | 'q4' | 'q8';
  dtypeWasm: 'q4' | 'q8';
  browserSizeMB: number;
  ramGB: number;
  languages: string;
  speedRating: string;
  recommended?: boolean;
}

export interface EnhancementComparison {
  mode: EnhancementMode;
  beforeText: string;
  afterText: string;
  engineLabel: string;
  processingTimeMs?: number;
  language: LanguageCode;
  createdAt: string;
}

export interface AudioInputDevice {
  deviceId: string;
  label: string;
}

export interface RecordedAudioClip {
  id: string;
  blob: Blob;
  objectUrl: string;
  mimeType: string;
  durationSec: number;
  sampleRate: number;
  channelCount: number;
  pcm16kLength: number;
  byteSize: number;
  waveformPeaks: number[];
  createdAt: string;
}

export interface TranscriptEntry {
  id: string;
  title: string;
  text: string;
  language: LanguageCode;
  durationSec: number;
  wordCount: number;
  createdAt: string;
  engine: 'whisper-cpp' | 'whisper-browser' | 'local-recorder' | 'local-web-speech' | 'offline-demo';
  modelId: WhisperModelId;
}

export type ShortcutActionId =
  | 'toggleDictation'
  | 'pushToTalk'
  | 'cycleLanguage'
  | 'copyTranscript'
  | 'toggleFloatingHud'
  | 'clearCanvas';

export interface ShortcutBinding {
  id: ShortcutActionId;
  label: string;
  description: string;
  keys: string[];
  globalInTauri: boolean;
}

export interface AppSettings {
  theme: ThemePreference;
  language: LanguageCode;
  enhancementMode: EnhancementMode;
  enhanceModel: EnhanceModelId;
  dictationMode: DictationMode;
  selectedDeviceId: string;
  whisperModel: WhisperModelId;
  modelsDirectory: string;
  threads: number;
  useMetalOrVulkan: boolean;
  vadThreshold: number;
  autoPunctuation: boolean;
  removeFillerWords: boolean;
  autoCopyOnStop: boolean;
  soundFeedback: boolean;
  floatingHudAlwaysVisible: boolean;
}
