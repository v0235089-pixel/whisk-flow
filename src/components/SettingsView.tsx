import React, { useState } from 'react';
import {
  Check,
  Cpu,
  Download,
  HardDrive,
  Monitor,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  AppSettings,
  AudioInputDevice,
  EnhanceModelId,
  ThemePreference,
  TranscriptEntry,
  WhisperModelId,
} from '../types/voice';
import {
  ENHANCE_MODEL_CATALOG,
  WHISPER_MODEL_CATALOG,
  downloadTextFile,
  getLocalStorageBytes,
} from '../services/localStore';
import { RuntimeEnvironment } from '../services/whisperBridge';
import { InstallerAvailability } from '../services/installerService';
import { InstallWindowsBanner } from './InstallWindowsBanner';

interface SettingsViewProps {
  settings: AppSettings;
  devices: AudioInputDevice[];
  history: TranscriptEntry[];
  cachedModelIds: WhisperModelId[];
  cachedEnhanceModelIds: EnhanceModelId[];
  modelCacheBytes: number;
  runtimeEnv: RuntimeEnvironment;
  installerAvailability: InstallerAvailability;
  onRefreshInstaller: () => Promise<InstallerAvailability> | void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onClearModelCache: () => void;
}

const THEME_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  devices,
  history,
  cachedModelIds,
  cachedEnhanceModelIds,
  modelCacheBytes,
  runtimeEnv,
  installerAvailability,
  onRefreshInstaller,
  onUpdateSettings,
  onResetSettings,
  onClearModelCache,
}) => {
  const [resetDone, setResetDone] = useState(false);
  const storageBytes = getLocalStorageBytes();
  const storageKB = (storageBytes / 1024).toFixed(1);
  const cacheMB = (modelCacheBytes / (1024 * 1024)).toFixed(1);

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'WHISK FLOW',
      settings,
      history,
    };
    downloadTextFile(
      'whisk-flow-backup.json',
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  };

  const handleReset = () => {
    onResetSettings();
    setResetDone(true);
    window.setTimeout(() => setResetDone(false), 1600);
  };

  return (
    <section className="w-full max-w-4xl mx-auto flex flex-col gap-6 pb-24">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#181A1F] dark:text-[#F5F5F7]">
            Settings
          </h1>
          <p className="mt-1 text-[14px] text-[#555B66] dark:text-[#9BA1AE]">
            Configure appearance, local Whisper speech models, Smart Mode language models, and audio preferences.
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="glass-button inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          {resetDone ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>Preferences Reset</span>
            </>
          ) : (
            <>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Preferences</span>
            </>
          )}
        </button>
      </div>

      {/* Windows Desktop Installer / Native App Status */}
      {runtimeEnv !== 'tauri-whisper' ? (
        <InstallWindowsBanner
          availability={installerAvailability}
          onRefresh={onRefreshInstaller}
          compact
        />
      ) : (
        <div className="glass-panel rounded-[28px] p-6 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl glass-subtle flex items-center justify-center shrink-0">
            <Monitor className="w-5 h-5 text-[#16A34A]" />
          </div>
          <div>
            <h2 className="text-[15px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
              WHISK FLOW Desktop App Active
            </h2>
            <p className="mt-0.5 text-[13px] text-[#555B66] dark:text-[#9BA1AE]">
              Running natively inside the Windows Tauri desktop runtime with local storage and global shortcuts.
            </p>
          </div>
        </div>
      )}

      {/* Section 1: Appearance */}
      <div className="glass-panel rounded-[28px] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[16px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
            Appearance
          </h2>
          <p className="mt-0.5 text-[13px] text-[#555B66] dark:text-[#9BA1AE]">
            Switch between frosted porcelain light and obsidian Liquid Glass themes.
          </p>
        </div>

        <div
          className="glass-subtle inline-flex items-center p-1 rounded-2xl self-start sm:self-auto"
          role="group"
          aria-label="Color theme"
        >
          {THEME_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = settings.theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateSettings({ theme: opt.id })}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[13px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white/80 dark:bg-white/[0.16] text-[#181A1F] dark:text-[#F5F5F7] shadow-xs'
                    : 'text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 2: Local Whisper Model Architecture */}
      <div className="glass-panel rounded-[28px] overflow-hidden">
        <div className="p-6 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#181A1F] dark:text-[#F5F5F7]" />
            <h2 className="text-[16px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
              Local Whisper Speech Models
            </h2>
          </div>
          <p className="mt-1 text-[13px] text-[#555B66] dark:text-[#9BA1AE]">
            Select the quantized Whisper speech recognition model cached locally in your browser or Tauri runtime. Audio never leaves your device.
          </p>
        </div>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
          {WHISPER_MODEL_CATALOG.map((model) => {
            const selected = settings.whisperModel === model.id;
            const isCached = cachedModelIds.includes(model.id);
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => onUpdateSettings({ whisperModel: model.id })}
                className={`w-full text-left px-6 py-4 flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-white/45 dark:bg-white/[0.08]'
                    : 'hover:bg-white/25 dark:hover:bg-white/[0.03]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
                      {model.name}
                    </span>
                    {model.recommended && (
                      <span className="text-[12px] font-medium text-[#2563EB] dark:text-[#818CF8]">
                        Recommended
                      </span>
                    )}
                    {isCached && (
                      <span className="text-[12px] font-medium text-[#16A34A]">
                        Cached Offline
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
                    <span className="font-mono">{model.hfRepoId}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">~{model.browserSizeMB} MB</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">~{model.ramGB} GB RAM</span>
                    <span aria-hidden="true">·</span>
                    <span>{model.languages}</span>
                    <span aria-hidden="true">·</span>
                    <span>{model.speedRating}</span>
                  </div>
                </div>

                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 transition-all ${
                    selected
                      ? 'bg-gradient-to-br from-[#3B82F6] to-[#7C3AED] border-white/50 text-white shadow-sm'
                      : 'border-black/20 dark:border-white/25 bg-white/40 dark:bg-white/5'
                  }`}
                >
                  {selected && <Check className="w-3 h-3 stroke-[2.5]" />}
                </div>
              </button>
            );
          })}
        </div>

        {/* Engine Hardware Controls */}
        <div className="p-6 border-t border-black/[0.06] dark:border-white/[0.08] grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label
              htmlFor="models-dir"
              className="block text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7]"
            >
              Local Models Directory (Tauri)
            </label>
            <input
              id="models-dir"
              type="text"
              value={settings.modelsDirectory}
              onChange={(e) => onUpdateSettings({ modelsDirectory: e.target.value })}
              className="glass-subtle mt-1.5 w-full h-10 px-3.5 rounded-xl font-mono text-[12px] text-[#181A1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between text-[13px]">
                <label
                  htmlFor="cpu-threads"
                  className="font-medium text-[#181A1F] dark:text-[#F5F5F7]"
                >
                  CPU Threads
                </label>
                <span className="font-mono tabular-nums text-[#555B66] dark:text-[#9BA1AE]">
                  {settings.threads}
                </span>
              </div>
              <input
                id="cpu-threads"
                type="range"
                min={2}
                max={16}
                step={1}
                value={settings.threads}
                onChange={(e) => onUpdateSettings({ threads: Number(e.target.value) })}
                className="mt-3 w-full accent-[#3B82F6] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[13px]">
                <label
                  htmlFor="vad-slider"
                  className="font-medium text-[#181A1F] dark:text-[#F5F5F7]"
                >
                  VAD Sensitivity
                </label>
                <span className="font-mono tabular-nums text-[#555B66] dark:text-[#9BA1AE]">
                  {settings.vadThreshold.toFixed(2)}
                </span>
              </div>
              <input
                id="vad-slider"
                type="range"
                min={0.15}
                max={0.85}
                step={0.05}
                value={settings.vadThreshold}
                onChange={(e) => onUpdateSettings({ vadThreshold: Number(e.target.value) })}
                className="mt-3 w-full accent-[#3B82F6] cursor-pointer"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: Local Smart Enhancement Language Models */}
      <div className="glass-panel rounded-[28px] overflow-hidden">
        <div className="p-6 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#2563EB] dark:text-[#818CF8]" />
            <h2 className="text-[16px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
              Smart Mode Local Language Models
            </h2>
          </div>
          <p className="mt-1 text-[13px] text-[#555B66] dark:text-[#9BA1AE]">
            Select the on-device instruction language model used by Smart Mode for real grammar and sentence improvement. Requires downloading once for offline use.
          </p>
        </div>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
          {ENHANCE_MODEL_CATALOG.map((model) => {
            const selected = settings.enhanceModel === model.id;
            const isCached = cachedEnhanceModelIds.includes(model.id);
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => onUpdateSettings({ enhanceModel: model.id })}
                className={`w-full text-left px-6 py-4 flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-white/45 dark:bg-white/[0.08]'
                    : 'hover:bg-white/25 dark:hover:bg-white/[0.03]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
                      {model.name}
                    </span>
                    {model.recommended && (
                      <span className="text-[12px] font-medium text-[#2563EB] dark:text-[#818CF8]">
                        Recommended
                      </span>
                    )}
                    {isCached && (
                      <span className="text-[12px] font-medium text-[#16A34A]">
                        Cached Offline
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
                    <span className="font-mono">{model.hfRepoId}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">~{model.browserSizeMB} MB</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">~{model.ramGB} GB RAM</span>
                    <span aria-hidden="true">·</span>
                    <span>{model.languages}</span>
                    <span aria-hidden="true">·</span>
                    <span>{model.speedRating}</span>
                  </div>
                </div>

                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 transition-all ${
                    selected
                      ? 'bg-gradient-to-br from-[#3B82F6] to-[#7C3AED] border-white/50 text-white shadow-sm'
                      : 'border-black/20 dark:border-white/25 bg-white/40 dark:bg-white/5'
                  }`}
                >
                  {selected && <Check className="w-3 h-3 stroke-[2.5]" />}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 4: Audio & Glass Toggle Switches */}
      <div className="glass-panel rounded-[28px] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
        <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-[14px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
              Default Microphone Input
            </h3>
            <p className="text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
              Captured at 16kHz mono Float32 PCM for Whisper inference.
            </p>
          </div>
          <select
            aria-label="Default microphone input"
            value={settings.selectedDeviceId}
            onChange={(e) => onUpdateSettings({ selectedDeviceId: e.target.value })}
            className="glass-subtle h-9 px-3 rounded-xl text-[13px] text-[#181A1F] dark:text-[#F5F5F7] max-w-[260px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
          >
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId} className="bg-white dark:bg-[#141722]">
                {d.label}
              </option>
            ))}
          </select>
        </div>

        {(
          [
            {
              key: 'useMetalOrVulkan',
              title: 'GPU Acceleration (WebGPU / Metal)',
              desc: 'Use hardware GPU acceleration for Whisper and Smart Mode when supported.',
            },
            {
              key: 'autoPunctuation',
              title: 'Clean Mode Auto-Punctuation & Capitalization',
              desc: 'Automatically format sentence endings across English, Hindi (।), and Hinglish.',
            },
            {
              key: 'removeFillerWords',
              title: 'Remove Filler Words',
              desc: 'Strip verbal pauses ("um", "uh", "matlab") in Clean and Smart modes.',
            },
            {
              key: 'autoCopyOnStop',
              title: 'Auto-Copy on Stop',
              desc: 'Place finalized transcript on the clipboard automatically when transcription finishes.',
            },
            {
              key: 'soundFeedback',
              title: 'Tactile Acoustic Chimes',
              desc: 'Play subtle locally synthesized tones when starting or stopping recording.',
            },
          ] as const
        ).map((item) => {
          const checked = settings[item.key];
          return (
            <div
              key={item.key}
              className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-white/25 dark:hover:bg-white/[0.02] transition-colors"
            >
              <div>
                <h3 className="text-[14px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
                  {item.title}
                </h3>
                <p className="text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
                  {item.desc}
                </p>
              </div>

              {/* Liquid Glass Toggle Switch */}
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={item.title}
                onClick={() => onUpdateSettings({ [item.key]: !checked })}
                className={`relative w-12 h-7 rounded-full backdrop-blur-md transition-all duration-200 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                  checked
                    ? 'bg-gradient-to-r from-[#3B82F6]/85 to-[#7C3AED]/80 border border-white/45 shadow-[0_6px_16px_-4px_rgba(79,70,229,0.45),inset_0_1px_0_rgba(255,255,255,0.4)]'
                    : 'bg-white/45 dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/[0.15] shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)]'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white/95 border border-white/80 shadow-[0_2px_6px_rgba(15,23,42,0.2)] transition-transform duration-200 ease-out ${
                    checked ? 'translate-x-[23px]' : 'translate-x-[3px]'
                  }`}
                />
              </button>
            </div>
          );
        })}
      </div>

      {/* Section 5: Local Storage & Backup */}
      <div className="glass-panel rounded-[28px] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <HardDrive className="w-5 h-5 text-[#555B66] dark:text-[#9BA1AE] mt-0.5 shrink-0" />
          <div>
            <h2 className="text-[15px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
              Local Device Storage
            </h2>
            <p className="mt-0.5 text-[13px] text-[#555B66] dark:text-[#9BA1AE]">
              <span className="font-mono tabular-nums">{storageKB} KB</span> notes ·{' '}
              <span className="font-mono tabular-nums">{cacheMB} MB</span> cached local AI weights ·{' '}
              <span className="tabular-nums">{history.length}</span> saved transcripts
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          {modelCacheBytes > 0 && (
            <button
              type="button"
              onClick={onClearModelCache}
              className="glass-button inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium text-[#DC2626] dark:text-[#F87171] whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Model Cache</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportBackup}
            className="glass-button inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON Backup</span>
          </button>
        </div>
      </div>
    </section>
  );
};
