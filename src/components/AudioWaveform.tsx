import React from 'react';
import { RecordingState } from '../types/voice';

interface AudioWaveformProps {
  levels: number[];
  state: RecordingState;
  isPlaying?: boolean;
  compact?: boolean;
}

export const AudioWaveform: React.FC<AudioWaveformProps> = ({
  levels,
  state,
  isPlaying = false,
  compact = false,
}) => {
  const isListening = state === 'listening';
  const isPaused = state === 'paused';
  const isProcessing = state === 'processing';
  const isAnimated = isListening || isPlaying;

  return (
    <div
      className={`relative flex items-center justify-center ${
        compact ? 'gap-[3px] h-8' : 'gap-[5px] h-14'
      }`}
      aria-label={
        isListening
          ? 'Live microphone audio waveform'
          : isPlaying
            ? 'Recorded audio playback waveform'
            : isProcessing
              ? 'Processing local Whisper transcription'
              : isPaused
                ? 'Recording paused'
                : 'Audio waveform idle'
      }
      role="img"
    >
      {/* Subtle ambient glow behind active waveform */}
      {(isAnimated || isProcessing) && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 inset-y-1 rounded-full blur-xl opacity-45 dark:opacity-55 bg-gradient-to-r from-[#3B82F6]/35 via-[#6366F1]/40 to-[#8B5CF6]/35"
        />
      )}

      {levels.map((level, index) => {
        const center = (levels.length - 1) / 2;
        const distFromCenter = Math.abs(index - center) / Math.max(1, center);
        const envelope = 1 - distFromCenter * 0.4;

        const targetScale = isAnimated
          ? Math.max(0.16, Math.min(1, level * envelope))
          : isProcessing
            ? 0.28 + 0.18 * Math.sin(index * 0.72)
            : isPaused
              ? 0.18
              : 0.14;

        return (
          <span
            key={index}
            className={`relative block rounded-full origin-center transition-transform duration-100 ease-out ${
              compact ? 'w-[2.5px] h-7' : 'w-[3.5px] h-12'
            } ${
              isAnimated || isProcessing
                ? 'bg-gradient-to-t from-[#3B82F6] via-[#6366F1] to-[#8B5CF6] shadow-[0_0_10px_rgba(99,102,241,0.5)]'
                : 'bg-[#181A1F]/18 dark:bg-white/20'
            }`}
            style={{
              transform: `scaleY(${targetScale.toFixed(3)})`,
            }}
          />
        );
      })}
    </div>
  );
};
