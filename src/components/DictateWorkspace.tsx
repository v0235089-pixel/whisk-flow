import React, { useState } from 'react';
import {
  ArrowLeftRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react';
import {
  AudioInputDevice,
  DictationMode,
  EnhanceModelId,
  EnhancementComparison,
  EnhancementMode,
  LanguageCode,
  ModelDownloadProgress,
  ModelDownloadStatus,
  PlaybackState,
  RecordedAudioClip,
  RecordingState,
  WhisperModelId,
} from '../types/voice';
import { countWords } from '../services/hinglishProcessor';
import {
  ENHANCE_MODEL_CATALOG,
  WHISPER_MODEL_CATALOG,
  downloadTextFile,
} from '../services/localStore';
import { RuntimeEnvironment } from '../services/whisperBridge';
import { InstallerAvailability } from '../services/installerService';
import { AudioWaveform } from './AudioWaveform';
import { formatDuration } from './FloatingVoiceBar';
import { InstallWindowsBanner } from './InstallWindowsBanner';

interface DictateWorkspaceProps {
  title: string;
  transcript: string;
  language: LanguageCode;
  enhancementMode: EnhancementMode;
  enhanceModel: EnhanceModelId;
  enhanceModelStatus: ModelDownloadStatus;
  enhanceDownloadProgress: ModelDownloadProgress | null;
  enhanceModelError: string | null;
  isEnhancing: boolean;
  canUndo: boolean;
  enhancementComparison: EnhancementComparison | null;
  dictationMode: DictationMode;
  recordingState: RecordingState;
  playbackState: PlaybackState;
  playbackTimeSec: number;
  recordedClip: RecordedAudioClip | null;
  waveformLevels: number[];
  elapsedSeconds: number;
  selectedModel: WhisperModelId;
  modelStatus: ModelDownloadStatus;
  downloadProgress: ModelDownloadProgress | null;
  modelError: string | null;
  isOnline: boolean;
  inferenceBackend: 'tauri-whisper' | 'webgpu' | 'wasm' | null;
  lastTranscriptionMs: number | null;
  runtimeEnv: RuntimeEnvironment;
  installerAvailability: InstallerAvailability;
  devices: AudioInputDevice[];
  selectedDeviceId: string;
  errorMessage: string | null;
  onRefreshInstaller: () => Promise<InstallerAvailability> | void;
  onTitleChange: (val: string) => void;
  onTranscriptChange: (val: string) => void;
  onLanguageChange: (lang: LanguageCode) => void;
  onEnhancementModeChange: (mode: EnhancementMode) => void;
  onDownloadEnhanceModel: () => void;
  onEnhanceCurrentText: () => void;
  onUndoChanges: () => void;
  onRestoreBeforeText: (beforeText: string) => void;
  onDictationModeChange: (mode: DictationMode) => void;
  onDeviceChange: (deviceId: string) => void;
  onDownloadModel: () => void;
  onTranscribeRecording: () => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onPauseResume: () => void;
  onTogglePlayback: () => void;
  onSeekPlayback: (timeSec: number) => void;
  onClearRecording: () => void;
  onCopyText: (text?: string) => void;
  onSaveToHistory: () => void;
  onClearCanvas: () => void;
  onDismissError: () => void;
}

const LANGUAGES: Array<{ id: LanguageCode; label: string }> = [
  { id: 'auto', label: 'Auto Detect' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'hinglish', label: 'Hinglish' },
];

const ENHANCEMENT_MODES: Array<{
  id: EnhancementMode;
  label: string;
  summary: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'raw',
    label: 'Raw Mode',
    summary: 'Exact speech transcription',
    icon: FileText,
  },
  {
    id: 'clean',
    label: 'Clean Mode',
    summary: 'Rule-based punctuation & formatting',
    icon: Wand2,
  },
  {
    id: 'smart',
    label: 'Smart Mode',
    summary: 'Local AI grammar & sentence polish',
    icon: Sparkles,
  },
];

function formatBytesMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const DictateWorkspace: React.FC<DictateWorkspaceProps> = ({
  title,
  transcript,
  language,
  enhancementMode,
  enhanceModel,
  enhanceModelStatus,
  enhanceDownloadProgress,
  enhanceModelError,
  isEnhancing,
  canUndo,
  enhancementComparison,
  dictationMode,
  recordingState,
  playbackState,
  playbackTimeSec,
  recordedClip,
  waveformLevels,
  elapsedSeconds,
  selectedModel,
  modelStatus,
  downloadProgress,
  modelError,
  isOnline,
  inferenceBackend,
  lastTranscriptionMs,
  runtimeEnv,
  installerAvailability,
  devices,
  selectedDeviceId,
  errorMessage,
  onRefreshInstaller,
  onTitleChange,
  onTranscriptChange,
  onLanguageChange,
  onEnhancementModeChange,
  onDownloadEnhanceModel,
  onEnhanceCurrentText,
  onUndoChanges,
  onRestoreBeforeText,
  onDictationModeChange,
  onDeviceChange,
  onDownloadModel,
  onTranscribeRecording,
  onStartRecording,
  onStopRecording,
  onPauseResume,
  onTogglePlayback,
  onSeekPlayback,
  onClearRecording,
  onCopyText,
  onSaveToHistory,
  onClearCanvas,
  onDismissError,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedComparison, setCopiedComparison] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showComparison, setShowComparison] = useState(true);

  const modelSpec = WHISPER_MODEL_CATALOG.find((m) => m.id === selectedModel);
  const enhanceSpec =
    ENHANCE_MODEL_CATALOG.find((m) => m.id === enhanceModel) ??
    ENHANCE_MODEL_CATALOG[0];

  const words = countWords(transcript);
  const langLabel = LANGUAGES.find((l) => l.id === language)?.label ?? 'Auto Detect';
  const activeModeSpec =
    ENHANCEMENT_MODES.find((m) => m.id === enhancementMode) ?? ENHANCEMENT_MODES[1];

  const engineLabel =
    runtimeEnv === 'tauri-whisper'
      ? 'Local Whisper.cpp'
      : inferenceBackend === 'webgpu'
        ? 'Local Whisper (WebGPU)'
        : 'Local Whisper (ONNX)';

  const isActive = recordingState === 'listening' || recordingState === 'paused';
  const isListening = recordingState === 'listening';
  const isProcessing = recordingState === 'processing';
  const isPlaying = playbackState === 'playing';
  const isPlaybackPaused = playbackState === 'paused';

  const handleCopy = () => {
    if (!transcript.trim()) return;
    onCopyText(transcript);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleCopyAfter = () => {
    if (!enhancementComparison?.afterText.trim()) return;
    onCopyText(enhancementComparison.afterText);
    setCopiedComparison(true);
    window.setTimeout(() => setCopiedComparison(false), 1500);
  };

  const handleSave = () => {
    if (!transcript.trim()) return;
    onSaveToHistory();
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1600);
  };

  const handleExport = () => {
    if (!transcript.trim()) return;
    const safeTitle = (title.trim() || 'voice-note')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '');
    downloadTextFile(`${safeTitle || 'voice-note'}.txt`, transcript);
  };

  const clipSizeKB = recordedClip ? Math.max(1, Math.round(recordedClip.byteSize / 1024)) : 0;

  const modelStatusText =
    modelStatus === 'ready'
      ? 'Ready'
      : modelStatus === 'downloading'
        ? 'Downloading'
        : 'Not Downloaded';

  const enhanceStatusText =
    enhanceModelStatus === 'ready'
      ? 'Ready'
      : enhanceModelStatus === 'downloading'
        ? 'Downloading'
        : 'Not Downloaded';

  const statusIndicatorText = isEnhancing
    ? `Enhancing locally (${enhanceSpec.name})`
    : isProcessing
      ? `Transcribing locally (${langLabel})`
      : isListening
        ? 'Recording locally'
        : recordingState === 'paused'
          ? 'Recording paused'
          : isPlaying
            ? 'Playing local recording'
            : isPlaybackPaused
              ? 'Playback paused'
              : recordedClip
                ? 'Recording saved in memory'
                : 'Ready to record';

  const displayTimerSeconds = isActive
    ? elapsedSeconds
    : isPlaying || isPlaybackPaused
      ? Math.floor(playbackTimeSec)
      : recordedClip
        ? Math.max(1, Math.round(recordedClip.durationSec))
        : elapsedSeconds;

  const hasDiffChanges =
    Boolean(enhancementComparison) &&
    enhancementComparison!.beforeText.trim() !== enhancementComparison!.afterText.trim();

  return (
    <section className="w-full max-w-4xl mx-auto flex flex-col gap-5 pb-36">
      {/* Prominent Windows Installer Banner */}
      {runtimeEnv !== 'tauri-whisper' && (
        <InstallWindowsBanner
          availability={installerAvailability}
          onRefresh={onRefreshInstaller}
        />
      )}

      {/* Translucent Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Language Segmented Control */}
          <div
            className="glass-subtle inline-flex items-center p-1 rounded-2xl"
            role="group"
            aria-label="Speech recognition language"
          >
            {LANGUAGES.map((item) => {
              const active = language === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onLanguageChange(item.id)}
                  className={`px-3 py-1.5 rounded-xl text-[13px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                    active
                      ? 'bg-white/80 dark:bg-white/[0.16] text-[#181A1F] dark:text-[#F5F5F7] shadow-xs'
                      : 'text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Dictation Mode Segmented Control */}
          <div
            className="glass-subtle inline-flex items-center p-1 rounded-2xl"
            role="group"
            aria-label="Recording mode"
          >
            <button
              type="button"
              onClick={() => onDictationModeChange('hands-free')}
              className={`px-3 py-1.5 rounded-xl text-[13px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                dictationMode === 'hands-free'
                  ? 'bg-white/80 dark:bg-white/[0.16] text-[#181A1F] dark:text-[#F5F5F7] shadow-xs'
                  : 'text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7]'
              }`}
            >
              Hands-free
            </button>
            <button
              type="button"
              onClick={() => onDictationModeChange('push-to-talk')}
              className={`px-3 py-1.5 rounded-xl text-[13px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                dictationMode === 'push-to-talk'
                  ? 'bg-white/80 dark:bg-white/[0.16] text-[#181A1F] dark:text-[#F5F5F7] shadow-xs'
                  : 'text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7]'
              }`}
            >
              Push to talk
            </button>
          </div>
        </div>

        {/* Frosted Microphone Device Picker */}
        <div className="relative flex items-center">
          <Mic className="w-3.5 h-3.5 text-[#555B66] dark:text-[#9BA1AE] absolute left-3.5 pointer-events-none z-10" />
          <select
            aria-label="Select microphone input"
            value={selectedDeviceId}
            onChange={(e) => onDeviceChange(e.target.value)}
            disabled={isActive || isProcessing}
            className="glass-subtle h-9 pl-9 pr-7 rounded-2xl text-[13px] text-[#181A1F] dark:text-[#F5F5F7] max-w-[220px] truncate disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            {devices.map((dev) => (
              <option key={dev.deviceId} value={dev.deviceId} className="bg-white dark:bg-[#141722]">
                {dev.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Large Liquid Glass Recording Panel */}
      <div className="glass-panel rounded-[30px] p-6 sm:p-7 flex flex-col gap-6">
        {/* Top Row: Minimal Unboxed Model Status, Offline Mode & Download Consent */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-black/[0.06] dark:border-white/[0.09]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-[#555B66] dark:text-[#9BA1AE]">
            <span className="font-medium text-[#181A1F] dark:text-[#F5F5F7]">
              {modelSpec?.name ?? 'Whisper Base Multilingual'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{modelSpec?.quantization ?? 'Q8'}</span>
            <span aria-hidden="true">·</span>
            <span>
              Speech Model:{' '}
              <strong
                className={
                  modelStatus === 'ready'
                    ? 'font-medium text-[#16A34A]'
                    : modelStatus === 'downloading'
                      ? 'font-medium text-[#2563EB] dark:text-[#818CF8]'
                      : 'font-medium text-[#181A1F] dark:text-[#F5F5F7]'
                }
              >
                {modelStatusText}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {!isOnline
                ? 'Offline Mode · Network Off'
                : modelStatus === 'ready'
                  ? 'Offline Mode · Cached'
                  : 'Offline Mode · Local'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {modelStatus === 'downloading' ? (
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#2563EB] dark:text-[#818CF8]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span className="font-mono tabular-nums">
                  {downloadProgress?.percent ?? 0}%
                </span>
              </span>
            ) : modelStatus !== 'ready' ? (
              <button
                type="button"
                onClick={onDownloadModel}
                className="glass-button-accent inline-flex items-center gap-1.5 h-9 px-4 rounded-xl text-white text-[13px] font-medium whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {modelStatus === 'error' ? 'Retry Download' : 'Download AI Model'}
                </span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Model Download Progress Bar */}
        {modelStatus === 'downloading' && (
          <div className="flex flex-col gap-1.5">
            <div
              className="w-full h-2 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={downloadProgress?.percent ?? 0}
              aria-label="Whisper model download progress"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] transition-all duration-200 ease-out"
                style={{ width: `${Math.max(3, downloadProgress?.percent ?? 0)}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#555B66] dark:text-[#9BA1AE]">
              <span>
                {downloadProgress?.statusText ?? 'Downloading local Whisper model…'}
              </span>
              {downloadProgress && downloadProgress.totalBytes > 0 && (
                <span className="font-mono tabular-nums">
                  {formatBytesMB(downloadProgress.loadedBytes)} /{' '}
                  {formatBytesMB(downloadProgress.totalBytes)}
                </span>
              )}
            </div>
          </div>
        )}

        {modelError && modelStatus !== 'downloading' && (
          <p className="text-[12.5px] text-[#DC2626] dark:text-[#F87171]">
            {modelError}
          </p>
        )}

        {/* Center Studio Stage: Circular Glass Microphone Button + Glowing Waveform + Minimal Status */}
        <div className="flex flex-col items-center gap-5 py-2">
          {/* Minimal Recording Status Indicator */}
          <div className="flex items-center gap-2 text-[13px] text-[#555B66] dark:text-[#9BA1AE]">
            {isListening && (
              <span
                className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse"
                aria-hidden="true"
              />
            )}
            <span className="font-medium text-[#181A1F] dark:text-[#F5F5F7]">
              {statusIndicatorText}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {formatDuration(displayTimerSeconds)}
            </span>
          </div>

          {/* Glowing Audio Waveform */}
          <div className="w-full max-w-xl px-2">
            <AudioWaveform
              levels={waveformLevels}
              state={recordingState}
              isPlaying={isPlaying}
            />
          </div>

          {/* Circular Glass Microphone Button + Primary Recording Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            {/* Circular Glass Microphone Orb */}
            <button
              type="button"
              disabled={isProcessing || isEnhancing}
              onClick={isActive ? onStopRecording : onStartRecording}
              aria-label={isActive ? 'Stop recording' : 'Start recording'}
              title={isActive ? 'Stop recording' : 'Start recording'}
              className={`relative flex items-center justify-center w-16 h-16 rounded-full cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                isActive
                  ? 'glass-mic-orb-recording text-white'
                  : 'glass-mic-orb text-[#181A1F] dark:text-[#F5F5F7]'
              }`}
            >
              {isListening && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border border-red-400/75 animate-glass-pulse"
                />
              )}
              {isProcessing || isEnhancing ? (
                <Loader2 className="w-6 h-6 animate-spin text-[#2563EB] dark:text-[#818CF8]" />
              ) : isActive ? (
                <Square className="w-5 h-5 fill-current" />
              ) : (
                <Mic className="w-6 h-6" />
              )}
            </button>

            {/* Explicit Labeled Recording & Playback Actions */}
            {!isActive ? (
              <button
                type="button"
                disabled={isProcessing || isEnhancing}
                onClick={onStartRecording}
                className="glass-button h-10 px-4 rounded-2xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{isProcessing ? 'Transcribing…' : 'Start Recording'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onPauseResume}
                  className="glass-button h-10 px-4 rounded-2xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                >
                  {recordingState === 'paused' ? (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onStopRecording}
                  className="h-10 px-4 rounded-2xl bg-[#DC2626]/90 hover:bg-[#DC2626] text-white text-[13px] font-medium inline-flex items-center gap-2 shadow-sm transition-all active:scale-[0.97] whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop Recording</span>
                </button>
              </>
            )}

            {!isActive && !isProcessing && recordedClip && (
              <>
                <button
                  type="button"
                  onClick={onTogglePlayback}
                  className={`h-10 px-4 rounded-2xl text-[13px] font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                    isPlaying
                      ? 'glass-button-accent text-white'
                      : 'glass-button text-[#181A1F] dark:text-[#F5F5F7]'
                  }`}
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause Playback</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Play Recording</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onTranscribeRecording}
                  disabled={modelStatus === 'downloading' || isEnhancing}
                  className="glass-button h-10 px-4 rounded-2xl text-[13px] font-medium text-[#2563EB] dark:text-[#818CF8] inline-flex items-center gap-2 disabled:opacity-45 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Transcribe Audio</span>
                </button>

                <button
                  type="button"
                  onClick={onClearRecording}
                  className="glass-button h-10 px-3.5 rounded-2xl text-[13px] font-medium text-[#DC2626] dark:text-[#F87171] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Recording</span>
                </button>
              </>
            )}
          </div>

          {/* Local Audio Scrubber Bar (only when audio is recorded and idle) */}
          {!isActive && !isProcessing && recordedClip && (
            <div className="glass-subtle w-full max-w-xl rounded-2xl px-4 py-2.5 flex items-center gap-3">
              <input
                type="range"
                aria-label="Playback position"
                min={0}
                max={Math.max(0.1, recordedClip.durationSec)}
                step={0.05}
                value={Math.min(playbackTimeSec, recordedClip.durationSec)}
                onChange={(e) => onSeekPlayback(Number(e.target.value))}
                className="flex-1 accent-[#3B82F6] cursor-pointer"
              />
              <span className="font-mono text-[12px] tabular-nums text-[#555B66] dark:text-[#9BA1AE] whitespace-nowrap shrink-0">
                {formatDuration(Math.floor(playbackTimeSec))} /{' '}
                {formatDuration(Math.max(1, Math.round(recordedClip.durationSec)))} · {clipSizeKB} KB WAV
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Inline Error Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="glass-panel rounded-2xl px-5 py-3.5 border-[#F59E0B]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[#92400E] dark:text-[#FCD34D]"
        >
          <span>{errorMessage}</span>
          <div className="flex items-center gap-2 shrink-0">
            {modelStatus !== 'ready' && recordedClip && (
              <button
                type="button"
                onClick={onDownloadModel}
                className="glass-button-accent px-3 py-1.5 rounded-xl text-white text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                Download AI Model
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDismissError();
                onStartRecording();
              }}
              className="glass-button px-3 py-1.5 rounded-xl text-xs font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap cursor-pointer"
            >
              Retry Microphone
            </button>
            <button
              type="button"
              onClick={onDismissError}
              className="px-2.5 py-1.5 rounded-xl text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Smart Text Enhancement Mode Bar & Local LLM Status */}
      <div className="glass-panel rounded-[26px] p-4 sm:px-6 sm:py-5 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
                Smart Text Enhancement
              </h2>
              <span aria-hidden="true" className="text-[#6B7280]">·</span>
              <span className="text-[12.5px] text-[#555B66] dark:text-[#9BA1AE]">
                {activeModeSpec.summary}
              </span>
            </div>
          </div>

          {/* Three Glass Mode-Selection Buttons */}
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Text enhancement mode"
          >
            {ENHANCEMENT_MODES.map((mode) => {
              const Icon = mode.icon;
              const active = enhancementMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  disabled={isEnhancing}
                  onClick={() => onEnhancementModeChange(mode.id)}
                  className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                    active
                      ? 'glass-button-accent text-white shadow-sm'
                      : 'glass-button text-[#181A1F] dark:text-[#F5F5F7]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Honest Local Language Model Requirement Notice for Smart Mode */}
        {enhancementMode === 'smart' && (
          <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-col gap-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-[#555B66] dark:text-[#9BA1AE]">
                <span className="font-medium text-[#181A1F] dark:text-[#F5F5F7]">
                  {enhanceSpec.name}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">~{enhanceSpec.browserSizeMB} MB</span>
                <span aria-hidden="true">·</span>
                <span>
                  Local AI Model:{' '}
                  <strong
                    className={
                      enhanceModelStatus === 'ready'
                        ? 'font-medium text-[#16A34A]'
                        : enhanceModelStatus === 'downloading'
                          ? 'font-medium text-[#2563EB] dark:text-[#818CF8]'
                          : 'font-medium text-[#D97706] dark:text-[#FBBF24]'
                    }
                  >
                    {enhanceStatusText}
                  </strong>
                </span>
                {enhanceModelStatus !== 'ready' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Required for Smart Mode AI grammar correction</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {enhanceModelStatus === 'downloading' ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#2563EB] dark:text-[#818CF8]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span className="font-mono tabular-nums">
                      {enhanceDownloadProgress?.percent ?? 0}%
                    </span>
                  </span>
                ) : enhanceModelStatus !== 'ready' ? (
                  <button
                    type="button"
                    onClick={onDownloadEnhanceModel}
                    className="glass-button-accent inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-white text-[12.5px] font-medium whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {enhanceModelStatus === 'error'
                        ? 'Retry Local AI Download'
                        : 'Download Local Language Model'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onEnhanceCurrentText}
                    disabled={!transcript.trim() || isEnhancing || isProcessing}
                    className="glass-button inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[12.5px] font-medium text-[#2563EB] dark:text-[#818CF8] disabled:opacity-45 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                  >
                    {isEnhancing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Improving Grammar…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Run Smart AI Polish</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {enhanceModelStatus === 'downloading' && (
              <div className="flex flex-col gap-1.5">
                <div
                  className="w-full h-2 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={enhanceDownloadProgress?.percent ?? 0}
                  aria-label="Local language model download progress"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] transition-all duration-200 ease-out"
                    style={{
                      width: `${Math.max(3, enhanceDownloadProgress?.percent ?? 0)}%`,
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#555B66] dark:text-[#9BA1AE]">
                  <span>
                    {enhanceDownloadProgress?.statusText ??
                      'Downloading local language model to browser cache…'}
                  </span>
                  {enhanceDownloadProgress && enhanceDownloadProgress.totalBytes > 0 && (
                    <span className="font-mono tabular-nums">
                      {formatBytesMB(enhanceDownloadProgress.loadedBytes)} /{' '}
                      {formatBytesMB(enhanceDownloadProgress.totalBytes)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {enhanceModelError && enhanceModelStatus !== 'downloading' && (
              <p className="text-[12.5px] text-[#DC2626] dark:text-[#F87171]">
                {enhanceModelError}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Floating Glass Transcription Window */}
      <div className="glass-panel rounded-[28px] overflow-hidden">
        {/* Window Header */}
        <div className="px-6 pt-5 pb-4 border-b border-black/[0.06] dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1 min-w-0">
            <input
              type="text"
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder={
                language === 'hi'
                  ? 'नोट का शीर्षक लिखें…'
                  : language === 'hinglish'
                    ? 'Voice note title likhein…'
                    : 'Untitled Voice Note'
              }
              aria-label="Note title"
              className="w-full bg-transparent text-[19px] font-semibold tracking-tight text-[#181A1F] dark:text-[#F5F5F7] placeholder:text-[#787E8B] dark:placeholder:text-[#6B7280] focus:outline-none"
            />
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
              <span>{langLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{activeModeSpec.label}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{words} words</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatDuration(elapsedSeconds)}</span>
              <span aria-hidden="true">·</span>
              <span>{engineLabel}</span>
              {lastTranscriptionMs !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {(lastTranscriptionMs / 1000).toFixed(1)}s inference
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {enhancementMode === 'clean' && (
              <button
                type="button"
                onClick={onEnhanceCurrentText}
                disabled={!transcript.trim() || isEnhancing || isProcessing}
                className="glass-button inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Format Clean</span>
              </button>
            )}

            <button
              type="button"
              onClick={onUndoChanges}
              disabled={!canUndo || isEnhancing}
              className="glass-button inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] disabled:opacity-35 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo Changes</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              disabled={!transcript.trim()}
              className="glass-button inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Text</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={!transcript.trim()}
              className="glass-button-accent inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium text-white disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            >
              {savedNotice ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExport}
              disabled={!transcript.trim()}
              aria-label="Export transcript as text file"
              title="Export .txt"
              className="glass-button flex items-center justify-center w-9 h-9 rounded-xl text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7] disabled:opacity-35 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            >
              <Download className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onClearCanvas}
              disabled={!transcript.trim() && !title.trim()}
              aria-label="Clear text canvas"
              title="Clear text"
              className="glass-button flex items-center justify-center w-9 h-9 rounded-xl text-[#555B66] dark:text-[#9BA1AE] hover:text-[#DC2626] dark:hover:text-[#F87171] disabled:opacity-35 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Editable Glass Transcription Area */}
        <div className="p-6 min-h-[220px] flex flex-col justify-between gap-4">
          <textarea
            value={transcript}
            onChange={(e) => onTranscriptChange(e.target.value)}
            placeholder={
              modelStatus !== 'ready'
                ? 'Download the local Whisper AI model above to transcribe speech offline, or type/paste text here to test Raw, Clean, or Smart enhancement…'
                : language === 'hi'
                  ? 'माइक्रोफ़ोन से बोलकर ऑफ़लाइन ट्रांसक्रिप्शन शुरू करने के लिए Start Recording दबाएँ…'
                  : language === 'hinglish'
                    ? 'Start Recording dabakar English, Hindi ya Hinglish mein bolein — real local Whisper output yahan dikhega…'
                    : 'Click Start Recording or press the circular glass microphone above to transcribe speech 100% locally…'
            }
            aria-label="Live transcription editor"
            rows={7}
            className="w-full flex-1 resize-none bg-transparent text-[16px] sm:text-[17px] leading-[1.7] text-[#181A1F] dark:text-[#F5F5F7] placeholder:text-[#787E8B] dark:placeholder:text-[#6B7280] focus:outline-none"
          />

          <div className="pt-3 border-t border-black/[0.05] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6B7280] dark:text-[#8E95A3]">
            <span>On-device inference only · No cloud AI or API keys</span>
            <span>
              {language === 'hinglish'
                ? 'Natural Hinglish preserved'
                : language === 'hi'
                  ? 'Devanagari Hindi mode'
                  : language === 'auto'
                    ? 'Multilingual auto-detect'
                    : 'English mode'}
            </span>
          </div>
        </div>
      </div>

      {/* Before / After Text Comparison Panel */}
      {enhancementComparison && (
        <div className="glass-panel rounded-[28px] overflow-hidden">
          <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <ArrowLeftRight className="w-4 h-4 text-[#2563EB] dark:text-[#818CF8]" />
              <span className="font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
                Before / After Comparison
              </span>
              <span aria-hidden="true" className="text-[#6B7280]">·</span>
              <span className="text-[#555B66] dark:text-[#9BA1AE]">
                {enhancementComparison.engineLabel}
              </span>
              {typeof enhancementComparison.processingTimeMs === 'number' &&
                enhancementComparison.processingTimeMs > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#6B7280]">·</span>
                    <span className="font-mono tabular-nums text-[#555B66] dark:text-[#9BA1AE]">
                      {(enhancementComparison.processingTimeMs / 1000).toFixed(1)}s local
                    </span>
                  </>
                )}
            </div>

            <div className="flex items-center gap-2">
              {hasDiffChanges && (
                <button
                  type="button"
                  onClick={() => onRestoreBeforeText(enhancementComparison.beforeText)}
                  className="glass-button inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[12px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Use Before Text</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyAfter}
                className="glass-button inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[12px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap cursor-pointer"
              >
                {copiedComparison ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy After</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowComparison((prev) => !prev)}
                aria-expanded={showComparison}
                className="glass-button inline-flex items-center gap-1 h-8 px-2.5 rounded-xl text-[12px] font-medium text-[#555B66] dark:text-[#9BA1AE] whitespace-nowrap cursor-pointer"
              >
                <span>{showComparison ? 'Hide' : 'Show'}</span>
                {showComparison ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {showComparison && (
            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="glass-subtle rounded-2xl p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
                  <span className="font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
                    Before (Original / Raw)
                  </span>
                  <span className="tabular-nums">
                    {countWords(enhancementComparison.beforeText)} words
                  </span>
                </div>
                <p className="text-[14px] leading-relaxed text-[#555B66] dark:text-[#A3AAB8] whitespace-pre-wrap">
                  {enhancementComparison.beforeText}
                </p>
              </div>

              <div className="glass-subtle rounded-2xl p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
                  <span className="font-semibold text-[#2563EB] dark:text-[#818CF8]">
                    After ({enhancementComparison.mode === 'smart' ? 'Smart AI' : 'Clean Mode'})
                  </span>
                  <span className="tabular-nums">
                    {countWords(enhancementComparison.afterText)} words
                  </span>
                </div>
                <p className="text-[14px] leading-relaxed text-[#181A1F] dark:text-[#F5F5F7] whitespace-pre-wrap">
                  {enhancementComparison.afterText}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
