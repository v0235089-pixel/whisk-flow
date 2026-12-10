import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AppSettings,
  AppView,
  AudioInputDevice,
  EnhanceModelId,
  EnhancementComparison,
  EnhancementMode,
  LanguageCode,
  ModelDownloadProgress,
  ModelDownloadStatus,
  PlaybackState,
  RecordedAudioClip,
  RecordingState,
  ShortcutActionId,
  ShortcutBinding,
  TranscriptEntry,
  WhisperModelId,
} from './types/voice';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  ENHANCE_MODEL_CATALOG,
  WHISPER_MODEL_CATALOG,
  loadHistory,
  loadSettings,
  loadShortcuts,
  saveHistory,
  saveSettings,
  saveShortcuts,
} from './services/localStore';
import {
  LocalAudioEngine,
  playTactileTone,
  samplePlaybackWaveform,
} from './services/audioEngine';
import {
  RuntimeEnvironment,
  WhisperTranscriptionController,
  getBrowserModelCacheBytes,
  isModelCachedLocally,
} from './services/whisperBridge';
import {
  LocalTextEnhancerController,
  getEnhanceModelSpec,
  isEnhanceModelCachedLocally,
} from './services/textEnhancerBridge';
import {
  fetchTauriAppPaths,
  loadLocalDataFromTauriDisk,
  saveLocalDataToTauriDisk,
  saveWavClipToTauriDisk,
  syncTauriGlobalShortcuts,
} from './services/tauriBridge';
import {
  countWords,
  deriveTitle,
  formatCleanTranscript,
} from './services/hinglishProcessor';
import {
  APP_VERSION,
  InstallerAvailability,
  probeWindowsInstallerAvailability,
} from './services/installerService';
import { DictateWorkspace } from './components/DictateWorkspace';
import { FloatingVoiceBar } from './components/FloatingVoiceBar';
import { HistoryView } from './components/HistoryView';
import { ShortcutsView, formatShortcutInline } from './components/ShortcutsView';
import { SettingsView } from './components/SettingsView';

const WAVEFORM_BARS = 32;
const IDLE_WAVEFORM = new Array(WAVEFORM_BARS).fill(0.12);

function matchesShortcut(e: KeyboardEvent, keys: string[]): boolean {
  if (keys.length === 0) return false;
  const wantAlt = keys.includes('Alt');
  const wantShift = keys.includes('Shift');
  const wantCtrl = keys.includes('Control');
  const wantMeta = keys.includes('Meta');

  if (e.altKey !== wantAlt) return false;
  if (e.shiftKey !== wantShift) return false;
  if (e.ctrlKey !== wantCtrl) return false;
  if (e.metaKey !== wantMeta) return false;

  const mainKey = keys.find(
    (k) => !['Alt', 'Shift', 'Control', 'Meta'].includes(k)
  );
  if (!mainKey) return false;

  if (mainKey === 'Space') {
    return e.code === 'Space' || e.key === ' ';
  }
  if (mainKey === 'Backspace') {
    return e.key === 'Backspace';
  }
  if (e.code.startsWith('Key')) {
    return e.code.slice(3).toUpperCase() === mainKey.toUpperCase();
  }
  return e.key.toUpperCase() === mainKey.toUpperCase();
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [shortcuts, setShortcuts] = useState<ShortcutBinding[]>(() =>
    loadShortcuts()
  );
  const [history, setHistory] = useState<TranscriptEntry[]>(() => loadHistory());

  const [activeView, setActiveView] = useState<AppView>('dictate');
  const [isHudMode, setIsHudMode] = useState(false);

  const [noteTitle, setNoteTitle] = useState('');
  const [transcript, setTranscript] = useState('');
  const [rawTranscript, setRawTranscript] = useState('');
  const [undoStack, setUndoStack] = useState<
    Array<{
      transcript: string;
      rawTranscript: string;
      comparison: EnhancementComparison | null;
    }>
  >([]);
  const [enhancementComparison, setEnhancementComparison] =
    useState<EnhancementComparison | null>(null);
  const [isEnhancing, setIsEnhancing] = useState(false);

  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [playbackState, setPlaybackState] = useState<PlaybackState>('idle');
  const [playbackTimeSec, setPlaybackTimeSec] = useState(0);
  const [recordedClip, setRecordedClip] = useState<RecordedAudioClip | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [waveformLevels, setWaveformLevels] = useState<number[]>(IDLE_WAVEFORM);
  const [devices, setDevices] = useState<AudioInputDevice[]>([
    { deviceId: 'default', label: 'System Default Microphone' },
  ]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [modelStatus, setModelStatus] = useState<ModelDownloadStatus>('not-downloaded');
  const [downloadProgress, setDownloadProgress] = useState<ModelDownloadProgress | null>(
    null
  );
  const [modelError, setModelError] = useState<string | null>(null);
  const [cachedModelIds, setCachedModelIds] = useState<WhisperModelId[]>([]);

  const [enhanceModelStatus, setEnhanceModelStatus] =
    useState<ModelDownloadStatus>('not-downloaded');
  const [enhanceDownloadProgress, setEnhanceDownloadProgress] =
    useState<ModelDownloadProgress | null>(null);
  const [enhanceModelError, setEnhanceModelError] = useState<string | null>(null);
  const [cachedEnhanceModelIds, setCachedEnhanceModelIds] = useState<EnhanceModelId[]>([]);

  const [modelCacheBytes, setModelCacheBytes] = useState(0);
  const [inferenceBackend, setInferenceBackend] = useState<
    'tauri-whisper' | 'webgpu' | 'wasm' | null
  >(null);
  const [lastTranscriptionMs, setLastTranscriptionMs] = useState<number | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const audioEngineRef = useRef<LocalAudioEngine | null>(null);
  const whisperRef = useRef<WhisperTranscriptionController | null>(null);
  const textEnhancerRef = useRef<LocalTextEnhancerController | null>(null);
  const pcm16kRef = useRef<Float32Array | null>(null);
  const recordedClipRef = useRef<RecordedAudioClip | null>(null);
  recordedClipRef.current = recordedClip;

  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const playbackRafRef = useRef<number | null>(null);

  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const elapsedMsRef = useRef(0);
  const lastTickStartRef = useRef(0);

  const isStartingRef = useRef(false);
  const recordingIntentRef = useRef(false);
  const pushToTalkActiveRef = useRef(false);

  const recordingStateRef = useRef(recordingState);
  recordingStateRef.current = recordingState;
  const modelStatusRef = useRef(modelStatus);
  modelStatusRef.current = modelStatus;
  const enhanceModelStatusRef = useRef(enhanceModelStatus);
  enhanceModelStatusRef.current = enhanceModelStatus;
  const transcriptRef = useRef(transcript);
  transcriptRef.current = transcript;
  const rawTranscriptRef = useRef(rawTranscript);
  rawTranscriptRef.current = rawTranscript;
  const enhancementComparisonRef = useRef(enhancementComparison);
  enhancementComparisonRef.current = enhancementComparison;

  const [runtimeEnv] = useState<RuntimeEnvironment>(() => {
    const ctrl = new WhisperTranscriptionController();
    whisperRef.current = ctrl;
    textEnhancerRef.current = new LocalTextEnhancerController();
    return ctrl.getEnvironment();
  });
  const [installerAvailability, setInstallerAvailability] =
    useState<InstallerAvailability>(() =>
      runtimeEnv === 'tauri-whisper'
        ? {
            status: 'unavailable',
            checkedTarget: 'tauri-desktop',
            version: `v${APP_VERSION}`,
            reason: 'Native desktop runtime active',
            setupHint: '',
          }
        : { status: 'checking' }
    );

  const refreshInstallerAvailability =
    useCallback(async (): Promise<InstallerAvailability> => {
      if (runtimeEnv === 'tauri-whisper') {
        return {
          status: 'unavailable',
          checkedTarget: 'tauri-desktop',
          version: `v${APP_VERSION}`,
          reason: 'Native desktop runtime active',
          setupHint: '',
        };
      }
      setInstallerAvailability({ status: 'checking' });
      const result = await probeWindowsInstallerAvailability();
      setInstallerAvailability(result);
      return result;
    }, [runtimeEnv]);

  useEffect(() => {
    if (runtimeEnv === 'tauri-whisper') return;
    void refreshInstallerAvailability();
  }, [refreshInstallerAvailability, runtimeEnv]);

  // Sync light/dark theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const prefersDark = window.matchMedia(
        '(prefers-color-scheme: dark)'
      ).matches;
      const shouldBeDark =
        settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
      root.classList.toggle('dark', shouldBeDark);
    };

    applyTheme();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [settings.theme]);

  // Monitor browser online/offline status for clear Offline Mode indicator
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const refreshModelCacheState = useCallback(
    async (targetWhisperId: WhisperModelId, targetEnhanceId: EnhanceModelId) => {
      const [whisperCachedResults, enhanceCachedResults, bytes] = await Promise.all([
        Promise.all(
          WHISPER_MODEL_CATALOG.map(async (m) => ({
            id: m.id,
            cached: await isModelCachedLocally(m.id),
          }))
        ),
        Promise.all(
          ENHANCE_MODEL_CATALOG.map(async (m) => ({
            id: m.id,
            cached: await isEnhanceModelCachedLocally(m.id),
          }))
        ),
        getBrowserModelCacheBytes(),
      ]);

      const cachedIds = whisperCachedResults.filter((r) => r.cached).map((r) => r.id);
      setCachedModelIds(cachedIds);

      const cachedEnhIds = enhanceCachedResults.filter((r) => r.cached).map((r) => r.id);
      setCachedEnhanceModelIds(cachedEnhIds);

      setModelCacheBytes(bytes);

      const isActiveWhisperCached = cachedIds.includes(targetWhisperId);
      setModelStatus((prev) => {
        if (prev === 'downloading') return prev;
        return isActiveWhisperCached ? 'ready' : 'not-downloaded';
      });

      const isActiveEnhanceCached = cachedEnhIds.includes(targetEnhanceId);
      setEnhanceModelStatus((prev) => {
        if (prev === 'downloading') return prev;
        return isActiveEnhanceCached ? 'ready' : 'not-downloaded';
      });
    },
    []
  );

  // Verify browser Cache API status whenever selected models change
  useEffect(() => {
    setModelError(null);
    setEnhanceModelError(null);
    void refreshModelCacheState(settings.whisperModel, settings.enhanceModel);
  }, [refreshModelCacheState, settings.enhanceModel, settings.whisperModel]);

  const stopWaveformLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setWaveformLevels(IDLE_WAVEFORM);
  }, []);

  const stopPlaybackLoop = useCallback(() => {
    if (playbackRafRef.current !== null) {
      cancelAnimationFrame(playbackRafRef.current);
      playbackRafRef.current = null;
    }
  }, []);

  const stopPlaybackInternal = useCallback(() => {
    stopPlaybackLoop();
    const audio = playbackAudioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      audio.src = '';
    }
    setPlaybackState('idle');
    setPlaybackTimeSec(0);
    setWaveformLevels(IDLE_WAVEFORM);
  }, [stopPlaybackLoop]);

  // Enumerate local audio input devices on mount & cleanup on unmount
  useEffect(() => {
    const engine = new LocalAudioEngine();
    audioEngineRef.current = engine;
    const refreshDevices = () => {
      void engine.listInputDevices().then(setDevices);
    };
    refreshDevices();

    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);

    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
      engine.discard();
      void whisperRef.current?.notifyStreamStopped();
      whisperRef.current?.dispose();
      textEnhancerRef.current?.dispose();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (playbackRafRef.current !== null) cancelAnimationFrame(playbackRafRef.current);
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (playbackAudioRef.current) {
        playbackAudioRef.current.pause();
        playbackAudioRef.current.src = '';
      }
      if (recordedClipRef.current?.objectUrl) {
        URL.revokeObjectURL(recordedClipRef.current.objectUrl);
      }
    };
  }, []);

  // Hydrate Windows/Tauri disk paths & persistent JSON store when running as desktop app
  useEffect(() => {
    if (runtimeEnv !== 'tauri-whisper') return;
    let active = true;
    const hydrateFromDisk = async () => {
      const [paths, diskSettings, diskHistory, diskShortcuts] = await Promise.all([
        fetchTauriAppPaths(),
        loadLocalDataFromTauriDisk<AppSettings>('settings'),
        loadLocalDataFromTauriDisk<TranscriptEntry[]>('history'),
        loadLocalDataFromTauriDisk<ShortcutBinding[]>('shortcuts'),
      ]);
      if (!active) return;

      if (diskSettings) {
        const merged = { ...DEFAULT_SETTINGS, ...diskSettings };
        if (paths?.modelsDir && (!diskSettings.modelsDirectory || diskSettings.modelsDirectory.includes('~/'))) {
          merged.modelsDirectory = paths.modelsDir;
        }
        setSettings(merged);
        saveSettings(merged);
      } else if (paths?.modelsDir) {
        setSettings((prev) => {
          const next = { ...prev, modelsDirectory: paths.modelsDir };
          saveSettings(next);
          return next;
        });
      }

      if (Array.isArray(diskHistory) && diskHistory.length > 0) {
        setHistory(diskHistory);
        saveHistory(diskHistory);
      }

      if (Array.isArray(diskShortcuts) && diskShortcuts.length > 0) {
        const mergedShortcuts = DEFAULT_SHORTCUTS.map(
          (def) => diskShortcuts.find((p) => p.id === def.id) ?? def
        );
        setShortcuts(mergedShortcuts);
        saveShortcuts(mergedShortcuts);
      }
    };
    void hydrateFromDisk();
    return () => {
      active = false;
    };
  }, [runtimeEnv]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      void saveLocalDataToTauriDisk('settings', next);
      return next;
    });
  }, []);

  const startWaveformLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }

    const tick = () => {
      if (audioEngineRef.current) {
        setWaveformLevels(audioEngineRef.current.sampleWaveform(WAVEFORM_BARS));
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const startRecordingTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
    }
    lastTickStartRef.current = performance.now();
    timerRef.current = window.setInterval(() => {
      const totalMs =
        elapsedMsRef.current + (performance.now() - lastTickStartRef.current);
      setElapsedSeconds(Math.floor(totalMs / 1000));
    }, 200);
  }, []);

  const copyTextToClipboard = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      try {
        await navigator.clipboard.writeText(text);
        if (settings.soundFeedback) playTactileTone('copy');
      } catch {
        // ignore clipboard permission issues
      }
    },
    [settings.soundFeedback]
  );

  const handleDownloadModel = useCallback(async () => {
    if (modelStatusRef.current === 'downloading') return;
    const ctrl = whisperRef.current ?? new WhisperTranscriptionController();
    whisperRef.current = ctrl;

    setModelError(null);
    setErrorMessage(null);
    setModelStatus('downloading');
    setDownloadProgress({
      percent: 1,
      loadedBytes: 0,
      totalBytes: 0,
      currentFile: 'model',
      statusText: 'Starting local model download…',
    });

    try {
      const result = await ctrl.downloadModel(
        settings.whisperModel,
        settings.useMetalOrVulkan,
        (progress) => {
          setDownloadProgress(progress);
        }
      );

      setInferenceBackend(result.backend);
      setModelStatus('ready');
      setDownloadProgress(null);
      await refreshModelCacheState(settings.whisperModel, settings.enhanceModel);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to download Whisper model for offline use.';
      setModelStatus('error');
      setModelError(msg);
      setDownloadProgress(null);
    }
  }, [
    refreshModelCacheState,
    settings.enhanceModel,
    settings.useMetalOrVulkan,
    settings.whisperModel,
  ]);

  const handleDownloadEnhanceModel = useCallback(async () => {
    if (enhanceModelStatusRef.current === 'downloading') return;
    const ctrl = textEnhancerRef.current ?? new LocalTextEnhancerController();
    textEnhancerRef.current = ctrl;

    setEnhanceModelError(null);
    setEnhanceModelStatus('downloading');
    setEnhanceDownloadProgress({
      percent: 1,
      loadedBytes: 0,
      totalBytes: 0,
      currentFile: 'model',
      statusText: 'Starting local language model download…',
    });

    try {
      await ctrl.downloadModel(
        settings.enhanceModel,
        settings.useMetalOrVulkan,
        (progress) => {
          setEnhanceDownloadProgress(progress);
        }
      );

      setEnhanceModelStatus('ready');
      setEnhanceDownloadProgress(null);
      await refreshModelCacheState(settings.whisperModel, settings.enhanceModel);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to download local language model for Smart Mode.';
      setEnhanceModelStatus('error');
      setEnhanceModelError(msg);
      setEnhanceDownloadProgress(null);
    }
  }, [
    refreshModelCacheState,
    settings.enhanceModel,
    settings.useMetalOrVulkan,
    settings.whisperModel,
  ]);

  const handleClearModelCache = useCallback(async () => {
    textEnhancerRef.current?.dispose();
    textEnhancerRef.current = new LocalTextEnhancerController();
    await whisperRef.current?.clearCachedModels();
    setInferenceBackend(null);
    setCachedModelIds([]);
    setCachedEnhanceModelIds([]);
    setModelCacheBytes(0);
    setModelStatus('not-downloaded');
    setEnhanceModelStatus('not-downloaded');
    setModelError(null);
    setEnhanceModelError(null);
  }, []);

  const pushUndoSnapshot = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-14),
      {
        transcript: transcriptRef.current,
        rawTranscript: rawTranscriptRef.current,
        comparison: enhancementComparisonRef.current,
      },
    ]);
  }, []);

  const applyEnhancementToText = useCallback(
    async (
      mode: EnhancementMode,
      sourceText: string,
      options?: { recordUndo?: boolean }
    ) => {
      const cleanSource = sourceText.trim();
      if (!cleanSource) return;

      if (options?.recordUndo && transcriptRef.current.trim()) {
        pushUndoSnapshot();
      }

      if (mode === 'raw') {
        setTranscript(cleanSource);
        setEnhancementComparison(null);
        return;
      }

      if (mode === 'clean') {
        const cleaned = formatCleanTranscript(cleanSource, settings.language, {
          autoPunctuation: settings.autoPunctuation,
          removeFillerWords: settings.removeFillerWords,
        });
        setTranscript(cleaned);
        setEnhancementComparison({
          mode: 'clean',
          beforeText: cleanSource,
          afterText: cleaned,
          engineLabel: 'Clean Mode · Rule-based punctuation & formatting',
          language: settings.language,
          createdAt: new Date().toISOString(),
        });
        return;
      }

      // Smart Mode: real local LLM inference only (never faked with regex)
      if (enhanceModelStatusRef.current !== 'ready') {
        setEnhanceModelError(
          'Smart Mode requires downloading the local language model first. Click Download Local Language Model above, or switch to Clean/Raw Mode.'
        );
        return;
      }

      const ctrl = textEnhancerRef.current ?? new LocalTextEnhancerController();
      textEnhancerRef.current = ctrl;
      setIsEnhancing(true);
      setEnhanceModelError(null);

      try {
        const spec = getEnhanceModelSpec(settings.enhanceModel);
        const enhanced = await ctrl.enhanceText({
          text: cleanSource,
          language: settings.language,
          modelId: settings.enhanceModel,
          removeFillerWords: settings.removeFillerWords,
          useGpu: settings.useMetalOrVulkan,
        });

        setTranscript(enhanced.text);
        setEnhancementComparison({
          mode: 'smart',
          beforeText: cleanSource,
          afterText: enhanced.text,
          engineLabel: `Smart Mode · ${spec.name} (${enhanced.backend.toUpperCase()})`,
          processingTimeMs: enhanced.processingTimeMs,
          language: settings.language,
          createdAt: new Date().toISOString(),
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to run local Smart AI enhancement.';
        setEnhanceModelError(msg);
      } finally {
        setIsEnhancing(false);
      }
    },
    [
      pushUndoSnapshot,
      settings.autoPunctuation,
      settings.enhanceModel,
      settings.language,
      settings.removeFillerWords,
      settings.useMetalOrVulkan,
    ]
  );

  const handleEnhancementModeChange = useCallback(
    async (mode: EnhancementMode) => {
      updateSettings({ enhancementMode: mode });
      setEnhanceModelError(null);

      const source = rawTranscriptRef.current.trim() || transcriptRef.current.trim();
      if (!source) return;

      if (!rawTranscriptRef.current.trim()) {
        setRawTranscript(source);
      }

      if (mode === 'smart' && enhanceModelStatusRef.current !== 'ready') {
        setEnhanceModelError(
          'Download the local language model below to apply Smart Mode AI grammar improvement.'
        );
        return;
      }

      await applyEnhancementToText(mode, source, { recordUndo: true });
    },
    [applyEnhancementToText, updateSettings]
  );

  const handleEnhanceCurrentText = useCallback(async () => {
    const current = transcriptRef.current.trim();
    if (!current) return;
    const baseSource = rawTranscriptRef.current.trim() || current;
    if (!rawTranscriptRef.current.trim()) {
      setRawTranscript(current);
    }
    const targetMode: EnhancementMode =
      settings.enhancementMode === 'raw' ? 'clean' : settings.enhancementMode;
    await applyEnhancementToText(targetMode, baseSource, { recordUndo: true });
  }, [applyEnhancementToText, settings.enhancementMode]);

  const handleUndoChanges = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setTranscript(last.transcript);
      setRawTranscript(last.rawTranscript);
      setEnhancementComparison(last.comparison);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRestoreBeforeText = useCallback(
    (beforeText: string) => {
      if (!beforeText.trim()) return;
      pushUndoSnapshot();
      setTranscript(beforeText);
    },
    [pushUndoSnapshot]
  );

  const handleTranscriptManualChange = useCallback((val: string) => {
    setTranscript(val);
    if (!enhancementComparisonRef.current) {
      setRawTranscript(val);
    }
  }, []);

  const runLocalWhisperTranscription = useCallback(
    async (pcm16k: Float32Array) => {
      const ctrl = whisperRef.current ?? new WhisperTranscriptionController();
      whisperRef.current = ctrl;

      setErrorMessage(null);
      setEnhanceModelError(null);
      setRecordingState('processing');

      try {
        const result = await ctrl.transcribeBufferedAudio({
          pcm16k,
          sampleRate: 16000,
          language: settings.language,
          modelId: settings.whisperModel,
          enhancementMode: settings.enhancementMode,
          threads: settings.threads,
          useGpu: settings.useMetalOrVulkan,
          vadThreshold: settings.vadThreshold,
          autoPunctuation: settings.autoPunctuation,
          removeFillerWords: settings.removeFillerWords,
        });

        setInferenceBackend(result.backend);
        setLastTranscriptionMs(result.processingTimeMs);

        const rawSegment = result.rawText.trim();
        if (rawSegment) {
          if (transcriptRef.current.trim()) {
            pushUndoSnapshot();
          }

          const combinedRaw = rawTranscriptRef.current.trim()
            ? `${rawTranscriptRef.current.trim()} ${rawSegment}`
            : rawSegment;
          setRawTranscript(combinedRaw);

          if (settings.enhancementMode === 'raw') {
            setTranscript(combinedRaw);
            setEnhancementComparison(null);
            if (settings.autoCopyOnStop) {
              void copyTextToClipboard(combinedRaw);
            }
          } else if (settings.enhancementMode === 'clean') {
            const cleaned = formatCleanTranscript(combinedRaw, settings.language, {
              autoPunctuation: settings.autoPunctuation,
              removeFillerWords: settings.removeFillerWords,
            });
            setTranscript(cleaned);
            setEnhancementComparison({
              mode: 'clean',
              beforeText: combinedRaw,
              afterText: cleaned,
              engineLabel: 'Clean Mode · Rule-based punctuation & formatting',
              language: settings.language,
              createdAt: new Date().toISOString(),
            });
            if (settings.autoCopyOnStop) {
              void copyTextToClipboard(cleaned);
            }
          } else if (enhanceModelStatusRef.current === 'ready') {
            setRecordingState('idle');
            setIsEnhancing(true);
            try {
              const enhancer =
                textEnhancerRef.current ?? new LocalTextEnhancerController();
              textEnhancerRef.current = enhancer;
              const spec = getEnhanceModelSpec(settings.enhanceModel);
              const enhanced = await enhancer.enhanceText({
                text: combinedRaw,
                language: settings.language,
                modelId: settings.enhanceModel,
                removeFillerWords: settings.removeFillerWords,
                useGpu: settings.useMetalOrVulkan,
              });
              setTranscript(enhanced.text);
              setEnhancementComparison({
                mode: 'smart',
                beforeText: combinedRaw,
                afterText: enhanced.text,
                engineLabel: `Smart Mode · ${spec.name} (${enhanced.backend.toUpperCase()})`,
                processingTimeMs: enhanced.processingTimeMs,
                language: settings.language,
                createdAt: new Date().toISOString(),
              });
              if (settings.autoCopyOnStop) {
                void copyTextToClipboard(enhanced.text);
              }
            } catch (enhErr) {
              setTranscript(combinedRaw);
              setEnhanceModelError(
                enhErr instanceof Error
                  ? enhErr.message
                  : 'Local AI enhancement failed; raw speech transcript preserved.'
              );
            } finally {
              setIsEnhancing(false);
            }
          } else {
            // Smart mode selected without local LLM downloaded: show exact speech honestly
            setTranscript(combinedRaw);
            setEnhancementComparison(null);
            setEnhanceModelError(
              'Speech transcribed in Raw form because Smart Mode’s local language model is not downloaded yet. Download it below or switch to Clean Mode.'
            );
            if (settings.autoCopyOnStop) {
              void copyTextToClipboard(combinedRaw);
            }
          }
        } else {
          setErrorMessage(
            'No spoken words were detected in the recording. Try speaking closer to the microphone.'
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to transcribe audio locally.';
        setErrorMessage(msg);
      } finally {
        setRecordingState('idle');
      }
    },
    [
      copyTextToClipboard,
      pushUndoSnapshot,
      settings.autoCopyOnStop,
      settings.autoPunctuation,
      settings.enhanceModel,
      settings.enhancementMode,
      settings.language,
      settings.removeFillerWords,
      settings.threads,
      settings.useMetalOrVulkan,
      settings.vadThreshold,
      settings.whisperModel,
    ]
  );

  const handleTranscribeRecording = useCallback(() => {
    const pcm = pcm16kRef.current;
    if (!pcm || pcm.length === 0) {
      setErrorMessage('No recorded audio available in memory to transcribe.');
      return;
    }
    if (modelStatusRef.current !== 'ready') {
      setErrorMessage(
        'Speech model is not downloaded yet. Click Download AI Model to cache it locally before transcribing.'
      );
      return;
    }
    void runLocalWhisperTranscription(pcm);
  }, [runLocalWhisperTranscription]);

  const revokeCurrentClip = useCallback(() => {
    stopPlaybackInternal();
    if (recordedClipRef.current?.objectUrl) {
      URL.revokeObjectURL(recordedClipRef.current.objectUrl);
    }
    setRecordedClip(null);
    pcm16kRef.current = null;
  }, [stopPlaybackInternal]);

  const stopRecording = useCallback(async () => {
    recordingIntentRef.current = false;

    if (recordingStateRef.current === 'idle' && !isStartingRef.current) {
      return;
    }

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (recordingStateRef.current === 'listening') {
      elapsedMsRef.current += performance.now() - lastTickStartRef.current;
    }

    stopWaveformLoop();

    const finalized = audioEngineRef.current?.finalizeRecording() ?? null;
    await whisperRef.current?.notifyStreamStopped();
    if (settings.soundFeedback) playTactileTone('stop');

    if (finalized) {
      if (recordedClipRef.current?.objectUrl) {
        URL.revokeObjectURL(recordedClipRef.current.objectUrl);
      }
      pcm16kRef.current = finalized.pcm16k;
      setRecordedClip(finalized.clip);
      void saveWavClipToTauriDisk(finalized.clip.id, finalized.clip.blob);
      setElapsedSeconds(
        finalized.clip.durationSec >= 0.5
          ? Math.round(finalized.clip.durationSec)
          : Math.floor(elapsedMsRef.current / 1000)
      );

      if (modelStatusRef.current === 'ready') {
        await runLocalWhisperTranscription(finalized.pcm16k);
      } else {
        setRecordingState('idle');
        setErrorMessage(
          'Audio recorded locally in browser memory. Click Download AI Model to transcribe this recording offline with Whisper.'
        );
      }
    } else {
      setElapsedSeconds(Math.floor(elapsedMsRef.current / 1000));
      setRecordingState('idle');
    }
  }, [runLocalWhisperTranscription, settings.soundFeedback, stopWaveformLoop]);

  const startRecording = useCallback(async () => {
    if (
      recordingStateRef.current === 'listening' ||
      recordingStateRef.current === 'processing' ||
      isStartingRef.current
    ) {
      return;
    }

    isStartingRef.current = true;
    recordingIntentRef.current = true;
    setErrorMessage(null);
    revokeCurrentClip();

    const engine = audioEngineRef.current ?? new LocalAudioEngine();
    audioEngineRef.current = engine;

    const micResult = await engine.start(settings.selectedDeviceId, () => {
      if (
        recordingStateRef.current === 'listening' ||
        recordingStateRef.current === 'paused'
      ) {
        setErrorMessage(
          'Microphone input was disconnected during recording. Any captured audio has been preserved locally.'
        );
        void stopRecording();
      }
    });

    isStartingRef.current = false;

    if (!recordingIntentRef.current) {
      engine.discard();
      setRecordingState('idle');
      return;
    }

    if (!micResult.ok) {
      recordingIntentRef.current = false;
      setRecordingState('idle');
      stopWaveformLoop();
      setErrorMessage(
        micResult.errorMessage ??
          'Unable to access microphone. Please check browser permissions.'
      );
      return;
    }

    void engine.listInputDevices().then(setDevices);

    elapsedMsRef.current = 0;
    setElapsedSeconds(0);
    setRecordingState('listening');
    if (settings.soundFeedback) playTactileTone('start');

    startWaveformLoop();
    startRecordingTimer();

    await whisperRef.current?.notifyStreamStarted(
      settings.language,
      settings.whisperModel
    );
  }, [
    revokeCurrentClip,
    settings.language,
    settings.selectedDeviceId,
    settings.soundFeedback,
    settings.whisperModel,
    startRecordingTimer,
    startWaveformLoop,
    stopRecording,
    stopWaveformLoop,
  ]);

  const handleToggleRecord = useCallback(() => {
    if (recordingStateRef.current === 'processing') return;
    if (
      recordingStateRef.current === 'listening' ||
      recordingStateRef.current === 'paused'
    ) {
      void stopRecording();
    } else {
      void startRecording();
    }
  }, [startRecording, stopRecording]);

  const handlePauseResume = useCallback(async () => {
    if (recordingStateRef.current === 'listening') {
      elapsedMsRef.current += performance.now() - lastTickStartRef.current;
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      await audioEngineRef.current?.setPaused(true);
      stopWaveformLoop();
      setRecordingState('paused');
    } else if (recordingStateRef.current === 'paused') {
      await audioEngineRef.current?.setPaused(false);
      startWaveformLoop();
      startRecordingTimer();
      setRecordingState('listening');
    }
  }, [startRecordingTimer, startWaveformLoop, stopWaveformLoop]);

  const startPlaybackLoop = useCallback(
    (clip: RecordedAudioClip) => {
      stopPlaybackLoop();
      const tick = () => {
        const audio = playbackAudioRef.current;
        if (!audio || audio.paused || audio.ended) return;
        const current = audio.currentTime;
        setPlaybackTimeSec(current);
        const ratio =
          clip.durationSec > 0 ? Math.min(1, current / clip.durationSec) : 0;
        setWaveformLevels(
          samplePlaybackWaveform(clip.waveformPeaks, ratio, WAVEFORM_BARS)
        );
        playbackRafRef.current = requestAnimationFrame(tick);
      };
      playbackRafRef.current = requestAnimationFrame(tick);
    },
    [stopPlaybackLoop]
  );

  const handleTogglePlayback = useCallback(async () => {
    const clip = recordedClipRef.current;
    if (!clip || recordingStateRef.current !== 'idle') return;

    let audio = playbackAudioRef.current;
    if (!audio) {
      audio = new Audio();
      playbackAudioRef.current = audio;
    }

    if (audio.src !== clip.objectUrl) {
      audio.src = clip.objectUrl;
      audio.onended = () => {
        stopPlaybackLoop();
        setPlaybackState('idle');
        setPlaybackTimeSec(0);
        setWaveformLevels(IDLE_WAVEFORM);
      };
      audio.onerror = () => {
        stopPlaybackLoop();
        setPlaybackState('idle');
        setErrorMessage('Unable to play back the recorded audio in this browser.');
      };
    }

    if (playbackState === 'playing') {
      audio.pause();
      stopPlaybackLoop();
      setPlaybackState('paused');
      setWaveformLevels(IDLE_WAVEFORM);
      return;
    }

    try {
      await audio.play();
      setPlaybackState('playing');
      startPlaybackLoop(clip);
    } catch {
      setPlaybackState('idle');
      setErrorMessage('Audio playback was blocked by the browser.');
    }
  }, [playbackState, startPlaybackLoop, stopPlaybackLoop]);

  const handleSeekPlayback = useCallback(
    (timeSec: number) => {
      const clip = recordedClipRef.current;
      const audio = playbackAudioRef.current;
      if (!clip) return;
      const clamped = Math.max(0, Math.min(clip.durationSec, timeSec));
      if (audio && audio.src === clip.objectUrl) {
        audio.currentTime = clamped;
      }
      setPlaybackTimeSec(clamped);
      if (playbackState === 'playing') {
        const ratio = clip.durationSec > 0 ? clamped / clip.durationSec : 0;
        setWaveformLevels(
          samplePlaybackWaveform(clip.waveformPeaks, ratio, WAVEFORM_BARS)
        );
      }
    },
    [playbackState]
  );

  const handleClearRecording = useCallback(() => {
    if (recordingStateRef.current === 'processing') return;
    if (recordingStateRef.current !== 'idle') {
      recordingIntentRef.current = false;
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      stopWaveformLoop();
      audioEngineRef.current?.discard();
      void whisperRef.current?.notifyStreamStopped();
      setRecordingState('idle');
    }
    revokeCurrentClip();
    elapsedMsRef.current = 0;
    setElapsedSeconds(0);
    setErrorMessage(null);
  }, [revokeCurrentClip, stopWaveformLoop]);

  const handleSaveToHistory = useCallback(() => {
    const clean = transcript.trim();
    if (!clean) return;

    const entry: TranscriptEntry = {
      id: `note-${Date.now()}`,
      title: noteTitle.trim() || deriveTitle(clean, settings.language),
      text: clean,
      language: settings.language,
      durationSec: elapsedSeconds || Math.max(4, Math.round(countWords(clean) / 2.2)),
      wordCount: countWords(clean),
      createdAt: new Date().toISOString(),
      engine: runtimeEnv === 'tauri-whisper' ? 'whisper-cpp' : 'whisper-browser',
      modelId: settings.whisperModel,
    };

    setHistory((prev) => {
      const next = [entry, ...prev];
      saveHistory(next);
      void saveLocalDataToTauriDisk('history', next);
      return next;
    });
  }, [
    elapsedSeconds,
    noteTitle,
    runtimeEnv,
    settings.language,
    settings.whisperModel,
    transcript,
  ]);

  const handleClearCanvas = useCallback(() => {
    if (transcriptRef.current.trim()) {
      pushUndoSnapshot();
    }
    setNoteTitle('');
    setTranscript('');
    setRawTranscript('');
    setEnhancementComparison(null);
    setLastTranscriptionMs(null);
  }, [pushUndoSnapshot]);

  const cycleLanguage = useCallback(() => {
    const order: LanguageCode[] = ['auto', 'en', 'hi', 'hinglish'];
    const idx = order.indexOf(settings.language);
    const next = order[(idx + 1) % order.length];
    updateSettings({ language: next });
  }, [settings.language, updateSettings]);

  // Live Keyboard Shortcut Execution
  useEffect(() => {
    const findBinding = (id: ShortcutActionId) =>
      shortcuts.find((s) => s.id === id)?.keys ?? [];

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (matchesShortcut(e, findBinding('toggleDictation'))) {
        e.preventDefault();
        handleToggleRecord();
        return;
      }

      if (
        !isTypingField &&
        matchesShortcut(e, findBinding('pushToTalk')) &&
        !pushToTalkActiveRef.current
      ) {
        e.preventDefault();
        pushToTalkActiveRef.current = true;
        void startRecording();
        return;
      }

      if (matchesShortcut(e, findBinding('cycleLanguage'))) {
        e.preventDefault();
        cycleLanguage();
        return;
      }

      if (matchesShortcut(e, findBinding('copyTranscript'))) {
        e.preventDefault();
        void copyTextToClipboard(transcriptRef.current);
        return;
      }

      if (matchesShortcut(e, findBinding('toggleFloatingHud'))) {
        e.preventDefault();
        setIsHudMode((prev) => !prev);
        return;
      }

      if (matchesShortcut(e, findBinding('clearCanvas'))) {
        e.preventDefault();
        handleClearCanvas();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!pushToTalkActiveRef.current) return;
      const pttKeys = findBinding('pushToTalk');
      const mainKey = pttKeys.find(
        (k) => !['Alt', 'Shift', 'Control', 'Meta'].includes(k)
      );
      if (
        (mainKey === 'Space' && (e.code === 'Space' || e.key === ' ')) ||
        e.key === 'Shift' ||
        e.key === 'Alt' ||
        (mainKey && e.key.toUpperCase() === mainKey.toUpperCase())
      ) {
        pushToTalkActiveRef.current = false;
        void stopRecording();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    copyTextToClipboard,
    cycleLanguage,
    handleClearCanvas,
    handleToggleRecord,
    shortcuts,
    startRecording,
    stopRecording,
  ]);

  // Register OS-level Global Shortcuts when running inside Tauri 2 Windows Desktop
  useEffect(() => {
    if (runtimeEnv !== 'tauri-whisper') return;
    let cleanup = () => {};
    void syncTauriGlobalShortcuts(shortcuts, (actionId) => {
      if (actionId === 'toggleDictation') {
        handleToggleRecord();
      } else if (actionId === 'cycleLanguage') {
        cycleLanguage();
      } else if (actionId === 'toggleFloatingHud') {
        setIsHudMode((prev) => !prev);
      }
    }).then((dispose) => {
      cleanup = dispose;
    });

    return () => {
      cleanup();
    };
  }, [cycleLanguage, handleToggleRecord, runtimeEnv, shortcuts]);

  const activeShortcutLabel = useMemo(() => {
    const id: ShortcutActionId =
      settings.dictationMode === 'push-to-talk' ? 'pushToTalk' : 'toggleDictation';
    const binding = shortcuts.find((s) => s.id === id);
    return binding ? formatShortcutInline(binding.keys) : '⌥ Space';
  }, [settings.dictationMode, shortcuts]);

  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'dictate', label: 'Dictate' },
    { id: 'history', label: 'History' },
    { id: 'shortcuts', label: 'Shortcuts' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <div className="liquid-canvas min-h-screen flex flex-col text-[#181A1F] dark:text-[#F5F5F7] transition-colors duration-200">
      {/* Transparent Floating Liquid Glass Navigation Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-3 z-30 px-4 sm:px-6 pointer-events-none">
        <div className="glass-panel pointer-events-auto max-w-5xl mx-auto px-4 sm:px-6 h-14 rounded-2xl flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => {
              setIsHudMode(false);
              setActiveView('dictate');
            }}
            className="font-display text-[17px] font-semibold tracking-tight text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] rounded-lg"
          >
            WHISK FLOW
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav
            className="hidden md:flex items-center gap-2 text-[13.5px] font-medium"
            aria-label="Primary navigation"
          >
            {navItems.map((item) => {
              const active = !isHudMode && activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setIsHudMode(false);
                    setActiveView(item.id);
                  }}
                  className={`relative px-3.5 py-1.5 rounded-xl transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                    active
                      ? 'glass-subtle text-[#181A1F] dark:text-[#F5F5F7] font-semibold'
                      : 'text-[#5C606B] dark:text-[#9CA3AF] hover:text-[#181A1F] dark:hover:text-[#F5F5F7] hover:bg-white/30 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary glass action */}
          <button
            type="button"
            onClick={() => {
              setActiveView('dictate');
              setIsHudMode((prev) => !prev);
            }}
            className="glass-button h-9 px-4 rounded-xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            {isHudMode ? 'Full Workspace' : 'Compact HUD'}
          </button>
        </div>

        {/* Mobile Secondary Translucent Nav */}
        <nav
          className="md:hidden glass-panel pointer-events-auto max-w-5xl mx-auto mt-2 px-2 py-1.5 rounded-2xl flex items-center justify-around gap-1 text-[13px] font-medium"
          aria-label="Mobile navigation"
        >
          {navItems.map((item) => {
            const active = !isHudMode && activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setIsHudMode(false);
                  setActiveView(item.id);
                }}
                className={`flex-1 py-1.5 rounded-xl transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'glass-subtle text-[#181A1F] dark:text-[#F5F5F7] font-semibold'
                    : 'text-[#5C606B] dark:text-[#9CA3AF]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content Area with Fluid Transitions */}
      <main className="flex-1 px-4 sm:px-6 pt-7 pb-12 flex flex-col">
        <AnimatePresence mode="wait">
          {isHudMode ? (
            /* Floating visionOS Compact Desktop HUD Mode */
            <motion.div
              key="hud-mode"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="flex-1 flex flex-col items-center justify-center max-w-2xl mx-auto w-full gap-7 py-6"
            >
              <div className="text-center max-w-lg">
                <h1 className="font-display text-[28px] sm:text-[34px] font-semibold tracking-tight text-[#181A1F] dark:text-[#F5F5F7] [text-wrap:balance]">
                  Speak naturally, anywhere on your desktop
                </h1>
                <p className="mt-2.5 text-[15px] leading-relaxed text-[#5C606B] dark:text-[#9CA3AF]">
                  Private on-device Whisper speech recognition for English, हिन्दी, and Hinglish. Press {activeShortcutLabel} to record.
                </p>
              </div>

              {modelStatus !== 'ready' && (
                <div className="glass-panel w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl text-[13px]">
                  <span className="text-[#5C606B] dark:text-[#9CA3AF]">
                    Model status:{' '}
                    <strong className="text-[#181A1F] dark:text-[#F5F5F7]">
                      {modelStatus === 'downloading'
                        ? `Downloading (${downloadProgress?.percent ?? 0}%)`
                        : 'Not Downloaded'}
                    </strong>
                  </span>
                  {modelStatus !== 'downloading' && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadModel()}
                      className="glass-button-accent px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer shrink-0"
                    >
                      Download AI Model
                    </button>
                  )}
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="glass-panel w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl border-amber-500/30 bg-amber-500/10 text-[13px] text-[#92400E] dark:text-[#FCD34D]"
                >
                  <span>{errorMessage}</span>
                  <button
                    type="button"
                    onClick={() => setErrorMessage(null)}
                    className="glass-button px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {transcript && (
                <div className="glass-panel w-full rounded-[24px] p-5">
                  <p className="text-[15px] leading-relaxed text-[#181A1F] dark:text-[#F5F5F7]">
                    {transcript}
                  </p>
                </div>
              )}

              <FloatingVoiceBar
                recordingState={recordingState}
                playbackState={playbackState}
                playbackTimeSec={playbackTimeSec}
                recordedClip={recordedClip}
                waveformLevels={waveformLevels}
                elapsedSeconds={elapsedSeconds}
                language={settings.language}
                dictationMode={settings.dictationMode}
                shortcutLabel={activeShortcutLabel}
                hasTranscript={Boolean(transcript.trim())}
                isHudMode={true}
                onToggleRecord={handleToggleRecord}
                onPauseResume={() => void handlePauseResume()}
                onPushStart={() => void startRecording()}
                onPushEnd={() => void stopRecording()}
                onTogglePlayback={() => void handleTogglePlayback()}
                onClearRecording={handleClearRecording}
                onLanguageChange={(lang) => updateSettings({ language: lang })}
                onCopyTranscript={() => void copyTextToClipboard(transcript)}
                onToggleHudMode={() => setIsHudMode(false)}
              />
            </motion.div>
          ) : (
            <motion.div
              key={activeView}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="flex-1 flex flex-col"
            >
              {activeView === 'dictate' && (
                <DictateWorkspace
                  title={noteTitle}
                  transcript={transcript}
                  language={settings.language}
                  enhancementMode={settings.enhancementMode}
                  enhanceModel={settings.enhanceModel}
                  enhanceModelStatus={enhanceModelStatus}
                  enhanceDownloadProgress={enhanceDownloadProgress}
                  enhanceModelError={enhanceModelError}
                  isEnhancing={isEnhancing}
                  canUndo={undoStack.length > 0}
                  enhancementComparison={enhancementComparison}
                  dictationMode={settings.dictationMode}
                  recordingState={recordingState}
                  playbackState={playbackState}
                  playbackTimeSec={playbackTimeSec}
                  recordedClip={recordedClip}
                  waveformLevels={waveformLevels}
                  elapsedSeconds={elapsedSeconds}
                  selectedModel={settings.whisperModel}
                  modelStatus={modelStatus}
                  downloadProgress={downloadProgress}
                  modelError={modelError}
                  isOnline={isOnline}
                  inferenceBackend={inferenceBackend}
                  lastTranscriptionMs={lastTranscriptionMs}
                  runtimeEnv={runtimeEnv}
                  installerAvailability={installerAvailability}
                  devices={devices}
                  selectedDeviceId={settings.selectedDeviceId}
                  errorMessage={errorMessage}
                  onRefreshInstaller={refreshInstallerAvailability}
                  onTitleChange={setNoteTitle}
                  onTranscriptChange={handleTranscriptManualChange}
                  onLanguageChange={(lang) => updateSettings({ language: lang })}
                  onEnhancementModeChange={(mode) =>
                    void handleEnhancementModeChange(mode)
                  }
                  onDownloadEnhanceModel={() => void handleDownloadEnhanceModel()}
                  onEnhanceCurrentText={() => void handleEnhanceCurrentText()}
                  onUndoChanges={handleUndoChanges}
                  onRestoreBeforeText={handleRestoreBeforeText}
                  onDictationModeChange={(mode) =>
                    updateSettings({ dictationMode: mode })
                  }
                  onDeviceChange={(deviceId) =>
                    updateSettings({ selectedDeviceId: deviceId })
                  }
                  onDownloadModel={() => void handleDownloadModel()}
                  onTranscribeRecording={handleTranscribeRecording}
                  onStartRecording={() => void startRecording()}
                  onStopRecording={() => void stopRecording()}
                  onPauseResume={() => void handlePauseResume()}
                  onTogglePlayback={() => void handleTogglePlayback()}
                  onSeekPlayback={handleSeekPlayback}
                  onClearRecording={handleClearRecording}
                  onCopyText={(text) =>
                    void copyTextToClipboard(text ?? transcript)
                  }
                  onSaveToHistory={handleSaveToHistory}
                  onClearCanvas={handleClearCanvas}
                  onDismissError={() => setErrorMessage(null)}
                />
              )}

              {activeView === 'history' && (
                <HistoryView
                  entries={history}
                  onLoadIntoEditor={(entry) => {
                    setNoteTitle(entry.title);
                    setTranscript(entry.text);
                    setRawTranscript(entry.text);
                    setEnhancementComparison(null);
                    updateSettings({ language: entry.language });
                    setActiveView('dictate');
                  }}
                  onDeleteEntry={(id) => {
                    setHistory((prev) => {
                      const next = prev.filter((item) => item.id !== id);
                      saveHistory(next);
                      void saveLocalDataToTauriDisk('history', next);
                      return next;
                    });
                  }}
                  onClearAll={() => {
                    setHistory([]);
                    saveHistory([]);
                    void saveLocalDataToTauriDisk('history', []);
                  }}
                  onStartDictating={() => setActiveView('dictate')}
                />
              )}

              {activeView === 'shortcuts' && (
                <ShortcutsView
                  bindings={shortcuts}
                  onUpdateBinding={(id, keys) => {
                    setShortcuts((prev) => {
                      const next = prev.map((b) =>
                        b.id === id ? { ...b, keys } : b
                      );
                      saveShortcuts(next);
                      void saveLocalDataToTauriDisk('shortcuts', next);
                      return next;
                    });
                  }}
                  onResetDefaults={() => {
                    setShortcuts(DEFAULT_SHORTCUTS);
                    saveShortcuts(DEFAULT_SHORTCUTS);
                    void saveLocalDataToTauriDisk('shortcuts', DEFAULT_SHORTCUTS);
                  }}
                />
              )}

              {activeView === 'settings' && (
                <SettingsView
                  settings={settings}
                  devices={devices}
                  history={history}
                  cachedModelIds={cachedModelIds}
                  cachedEnhanceModelIds={cachedEnhanceModelIds}
                  modelCacheBytes={modelCacheBytes}
                  runtimeEnv={runtimeEnv}
                  installerAvailability={installerAvailability}
                  onRefreshInstaller={refreshInstallerAvailability}
                  onUpdateSettings={updateSettings}
                  onResetSettings={() => {
                    setSettings(DEFAULT_SETTINGS);
                    saveSettings(DEFAULT_SETTINGS);
                    void saveLocalDataToTauriDisk('settings', DEFAULT_SETTINGS);
                  }}
                  onClearModelCache={() => void handleClearModelCache()}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Anchored Floating Voice Recording Interface on Dictate View */}
      {!isHudMode && activeView === 'dictate' && (
        <div className="fixed bottom-4 left-0 right-0 z-20 px-4 pointer-events-none">
          <div className="pointer-events-auto">
            <FloatingVoiceBar
              recordingState={recordingState}
              playbackState={playbackState}
              playbackTimeSec={playbackTimeSec}
              recordedClip={recordedClip}
              waveformLevels={waveformLevels}
              elapsedSeconds={elapsedSeconds}
              language={settings.language}
              dictationMode={settings.dictationMode}
              shortcutLabel={activeShortcutLabel}
              hasTranscript={Boolean(transcript.trim())}
              isHudMode={false}
              onToggleRecord={handleToggleRecord}
              onPauseResume={() => void handlePauseResume()}
              onPushStart={() => void startRecording()}
              onPushEnd={() => void stopRecording()}
              onTogglePlayback={() => void handleTogglePlayback()}
              onClearRecording={handleClearRecording}
              onLanguageChange={(lang) => updateSettings({ language: lang })}
              onCopyTranscript={() => void copyTextToClipboard(transcript)}
              onToggleHudMode={() => setIsHudMode(true)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
