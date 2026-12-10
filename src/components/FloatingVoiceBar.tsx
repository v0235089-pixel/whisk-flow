import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import {
  DictationMode,
  LanguageCode,
  PlaybackState,
  RecordedAudioClip,
  RecordingState,
} from '../types/voice';
import { AudioWaveform } from './AudioWaveform';

interface FloatingVoiceBarProps {
  recordingState: RecordingState;
  playbackState: PlaybackState;
  playbackTimeSec: number;
  recordedClip: RecordedAudioClip | null;
  waveformLevels: number[];
  elapsedSeconds: number;
  language: LanguageCode;
  dictationMode: DictationMode;
  shortcutLabel: string;
  hasTranscript: boolean;
  isHudMode: boolean;
  onToggleRecord: () => void;
  onPauseResume: () => void;
  onPushStart: () => void;
  onPushEnd: () => void;
  onTogglePlayback: () => void;
  onClearRecording: () => void;
  onLanguageChange: (lang: LanguageCode) => void;
  onCopyTranscript: () => void;
  onToggleHudMode: () => void;
}

const LANGUAGE_OPTIONS: Array<{ id: LanguageCode; short: string; label: string }> = [
  { id: 'auto', short: 'AUTO', label: 'Auto Detect' },
  { id: 'en', short: 'EN', label: 'English' },
  { id: 'hi', short: 'HI', label: 'हिन्दी' },
  { id: 'hinglish', short: 'HINGLISH', label: 'Hinglish' },
];

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const FloatingVoiceBar: React.FC<FloatingVoiceBarProps> = ({
  recordingState,
  playbackState,
  playbackTimeSec,
  recordedClip,
  waveformLevels,
  elapsedSeconds,
  language,
  dictationMode,
  shortcutLabel,
  hasTranscript,
  isHudMode,
  onToggleRecord,
  onPauseResume,
  onPushStart,
  onPushEnd,
  onTogglePlayback,
  onClearRecording,
  onLanguageChange,
  onCopyTranscript,
  onToggleHudMode,
}) => {
  const [copied, setCopied] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  const isActive = recordingState === 'listening' || recordingState === 'paused';
  const isListening = recordingState === 'listening';
  const isProcessing = recordingState === 'processing';
  const isPlaying = playbackState === 'playing';
  const isPlaybackPaused = playbackState === 'paused';

  const displaySeconds = isActive
    ? elapsedSeconds
    : isPlaying || isPlaybackPaused
      ? Math.floor(playbackTimeSec)
      : recordedClip
        ? Math.max(1, Math.round(recordedClip.durationSec))
        : elapsedSeconds;

  const handleCopy = () => {
    onCopyTranscript();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    setOffset({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      className="w-full flex flex-col items-center gap-2.5 select-none"
      style={
        isHudMode
          ? {
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
            }
          : undefined
      }
    >
      {/* Floating translucent status ribbon */}
      {(isActive || isProcessing || isPlaying || isPlaybackPaused) && (
        <div className="glass-panel max-w-xl px-4 py-1.5 rounded-2xl transition-opacity duration-150">
          <p className="text-[12.5px] leading-relaxed text-[#181A1F] dark:text-[#F5F5F7] text-center truncate max-w-[460px]">
            {isProcessing ? (
              <span className="text-[#2563EB] dark:text-[#818CF8] font-medium">
                Transcribing locally with Whisper…
              </span>
            ) : recordingState === 'paused' ? (
              <span className="text-[#555B66] dark:text-[#9BA1AE]">
                Recording paused — resume or stop to transcribe locally
              </span>
            ) : isActive ? (
              <span className="text-[#555B66] dark:text-[#9BA1AE]">
                Recording locally from microphone…
              </span>
            ) : isPlaying ? (
              <span className="text-[#2563EB] dark:text-[#818CF8] font-medium">
                Playing local recording ({formatDuration(playbackTimeSec)} /{' '}
                {formatDuration(Math.max(1, Math.round(recordedClip?.durationSec ?? 0)))})
              </span>
            ) : (
              <span className="text-[#555B66] dark:text-[#9BA1AE]">
                Playback paused ({formatDuration(playbackTimeSec)} /{' '}
                {formatDuration(Math.max(1, Math.round(recordedClip?.durationSec ?? 0)))})
              </span>
            )}
          </p>
        </div>
      )}

      {/* Main visionOS Liquid Glass Floating Capsule */}
      <div
        onPointerDown={isHudMode ? handlePointerDown : undefined}
        onPointerMove={isHudMode ? handlePointerMove : undefined}
        onPointerUp={isHudMode ? handlePointerUp : undefined}
        className={`glass-panel group flex items-center justify-between gap-3 sm:gap-4 px-3 py-2 rounded-[28px] transition-transform duration-150 ${
          isHudMode
            ? 'cursor-grab active:cursor-grabbing max-w-[680px] w-full'
            : 'max-w-[720px] w-full'
        }`}
      >
        {/* Left: Circular Glass Microphone Button + Pause / Playback Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {dictationMode === 'push-to-talk' ? (
            <button
              type="button"
              disabled={isProcessing}
              onPointerDown={(e) => {
                if (isProcessing) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                onPushStart();
              }}
              onPointerUp={() => onPushEnd()}
              onPointerCancel={() => onPushEnd()}
              className={`relative flex items-center gap-2 h-11 px-4 rounded-full font-medium text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                isListening
                  ? 'glass-mic-orb-recording text-white scale-[0.98]'
                  : 'glass-mic-orb text-[#181A1F] dark:text-[#F5F5F7]'
              }`}
              title="Hold to record"
            >
              <Mic className="w-4 h-4" />
              <span>
                {isProcessing
                  ? 'Transcribing…'
                  : isListening
                    ? 'Release to Stop'
                    : 'Hold to Record'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isProcessing}
              onClick={onToggleRecord}
              aria-label={isActive ? 'Stop recording' : 'Start recording'}
              title={isActive ? 'Stop recording' : 'Start recording'}
              className={`relative flex items-center justify-center w-11 h-11 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] cursor-pointer shrink-0 disabled:opacity-50 ${
                isActive
                  ? 'glass-mic-orb-recording text-white'
                  : 'glass-mic-orb text-[#181A1F] dark:text-[#F5F5F7]'
              }`}
            >
              {isListening && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border border-red-400/70 animate-glass-pulse"
                />
              )}
              {isActive ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-5 h-5" />}
            </button>
          )}

          {isActive && dictationMode === 'hands-free' && (
            <button
              type="button"
              onClick={onPauseResume}
              aria-label={recordingState === 'paused' ? 'Resume recording' : 'Pause recording'}
              className="glass-button flex items-center justify-center w-10 h-10 rounded-full text-[#181A1F] dark:text-[#F5F5F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] cursor-pointer shrink-0"
              title={recordingState === 'paused' ? 'Resume recording' : 'Pause recording'}
            >
              {recordingState === 'paused' ? (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              ) : (
                <Pause className="w-4 h-4" />
              )}
            </button>
          )}

          {!isActive && !isProcessing && recordedClip && (
            <>
              <button
                type="button"
                onClick={onTogglePlayback}
                aria-label={isPlaying ? 'Pause playback' : 'Play recorded audio'}
                title={isPlaying ? 'Pause playback' : 'Play recording'}
                className={`flex items-center justify-center w-10 h-10 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] cursor-pointer shrink-0 ${
                  isPlaying
                    ? 'glass-button-accent text-white'
                    : 'glass-button text-[#181A1F] dark:text-[#F5F5F7]'
                }`}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onClearRecording}
                aria-label="Clear recording"
                title="Clear recording"
                className="glass-button flex items-center justify-center w-9 h-9 rounded-full text-[#555B66] dark:text-[#9BA1AE] hover:text-[#DC2626] dark:hover:text-[#F87171] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] cursor-pointer shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        {/* Center: Glowing Acoustic Waveform + Timer */}
        <div className="flex items-center justify-center gap-3 flex-1 min-w-0 px-1">
          <div className="flex-1 flex justify-center overflow-hidden">
            <AudioWaveform
              levels={waveformLevels}
              state={recordingState}
              isPlaying={isPlaying}
              compact
            />
          </div>
          <span className="font-mono text-xs tabular-nums text-[#555B66] dark:text-[#9BA1AE] shrink-0">
            {formatDuration(displaySeconds)}
          </span>
        </div>

        {/* Right: Translucent Language Switcher + Quick Copy + HUD Expand */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="glass-subtle hidden sm:flex items-center p-0.5 rounded-full"
            role="group"
            aria-label="Transcription language"
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const selected = language === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onLanguageChange(opt.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                    selected
                      ? 'bg-white/80 dark:bg-white/[0.16] text-[#181A1F] dark:text-[#F5F5F7] shadow-xs'
                      : 'text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7]'
                  }`}
                  title={opt.label}
                >
                  {opt.short}
                </button>
              );
            })}
          </div>

          {hasTranscript && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy transcript"
              className="glass-button flex items-center justify-center w-9 h-9 rounded-full text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              title="Copy transcript"
            >
              {copied ? <Check className="w-4 h-4 text-[#16A34A]" /> : <Copy className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleHudMode}
            aria-label={isHudMode ? 'Expand full workspace' : 'Switch to floating HUD'}
            className="glass-button flex items-center justify-center w-9 h-9 rounded-full text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            title={isHudMode ? 'Expand workspace' : 'Float compact HUD'}
          >
            {isHudMode ? <Maximize2 className="w-4 h-4" /> : <Minimize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Quiet metadata caption below bar */}
      <div className="flex items-center gap-2 text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
        <span>Shortcut {shortcutLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{dictationMode === 'hands-free' ? 'Hands-free' : 'Push to talk'}</span>
        {isHudMode && (
          <>
            <span aria-hidden="true">·</span>
            <span>Drag bar to reposition</span>
          </>
        )}
      </div>
    </div>
  );
};
