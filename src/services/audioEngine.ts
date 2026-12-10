import {
  AudioInputDevice,
  MicrophonePermissionState,
  RecordedAudioClip,
} from '../types/voice';

export type MicStartErrorCode =
  | 'unsupported'
  | 'permission-denied'
  | 'not-found'
  | 'in-use'
  | 'security-blocked'
  | 'unknown';

export interface MicStartResult {
  ok: boolean;
  errorCode?: MicStartErrorCode;
  errorMessage?: string;
}

export interface FinalizedAudioResult {
  clip: RecordedAudioClip;
  pcm16k: Float32Array;
}

function writeAsciiString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Encodes mono Float32 PCM samples into a standard 16-bit PCM RIFF/WAV Blob in local memory.
 */
function encodeWavBlob(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAsciiString(view, 8, 'WAVE');
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function downsampleTo16k(samples: Float32Array, sourceRate: number): Float32Array {
  if (samples.length === 0) return new Float32Array(0);
  if (sourceRate === 16000) return new Float32Array(samples);

  const ratio = sourceRate / 16000;
  const targetLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(targetLen);

  for (let i = 0; i < targetLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += samples[j];
      count += 1;
    }
    out[i] = count > 0 ? sum / count : samples[Math.min(samples.length - 1, start)];
  }
  return out;
}

function computeWaveformPeaks(samples: Float32Array, barCount = 32): number[] {
  if (samples.length === 0) {
    return new Array(barCount).fill(0.12);
  }
  const blockSize = Math.max(1, Math.floor(samples.length / barCount));
  const peaks: number[] = [];

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    let maxAmp = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(samples[j]);
      if (abs > maxAmp) maxAmp = abs;
    }
    const normalized = Math.min(1, Math.max(0.12, Math.pow(maxAmp, 0.72) * 1.15));
    peaks.push(normalized);
  }
  return peaks;
}

function mapGetUserMediaError(err: unknown): {
  errorCode: MicStartErrorCode;
  errorMessage: string;
} {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name: unknown }).name)
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      errorCode: 'permission-denied',
      errorMessage:
        'Microphone permission was denied. Allow microphone access in your browser site settings and click Start Recording again.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      errorCode: 'not-found',
      errorMessage:
        'No microphone was detected on this device. Connect a microphone and try again.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      errorCode: 'in-use',
      errorMessage:
        'Your microphone is busy or blocked by another application. Close other audio apps and try again.',
    };
  }
  if (name === 'SecurityError' || name === 'AbortError') {
    return {
      errorCode: 'security-blocked',
      errorMessage:
        'Microphone access was blocked by browser security settings. Ensure you are on HTTPS or localhost.',
    };
  }
  return {
    errorCode: 'unknown',
    errorMessage:
      'Unable to access the microphone. Check your browser permissions and audio input device.',
  };
}

export class LocalAudioEngine {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private pcmChunks: Float32Array[] = [];
  private nativeSampleRate = 48000;
  private frequencyBins: Uint8Array<ArrayBuffer> | null = null;
  private timeDomainSamples: Uint8Array<ArrayBuffer> | null = null;
  private isPaused = false;

  async queryPermissionState(): Promise<MicrophonePermissionState> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unsupported';
    }
    if (!navigator.permissions?.query) {
      return 'unknown';
    }
    try {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (status.state === 'granted') return 'granted';
      if (status.state === 'denied') return 'denied';
      if (status.state === 'prompt') return 'prompt';
      return 'unknown';
    } catch {
      return 'unknown';
    }
  }

  async listInputDevices(): Promise<AudioInputDevice[]> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return [{ deviceId: 'default', label: 'System Default Microphone' }];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId || `mic-${idx}`,
          label: d.label || `Microphone ${idx + 1}`,
        }));
      return audioInputs.length > 0
        ? audioInputs
        : [{ deviceId: 'default', label: 'System Default Microphone' }];
    } catch {
      return [{ deviceId: 'default', label: 'System Default Microphone' }];
    }
  }

  async start(
    deviceId?: string,
    onUnexpectedTrackEnd?: () => void
  ): Promise<MicStartResult> {
    this.stop();
    this.pcmChunks = [];
    this.isPaused = false;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return {
        ok: false,
        errorCode: 'unsupported',
        errorMessage:
          'Microphone capture is unavailable in this browser context. Use HTTPS or localhost with MediaDevices support.',
      };
    }

    const baseAudioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };

    try {
      const primaryConstraints: MediaStreamConstraints = {
        audio:
          deviceId && deviceId !== 'default'
            ? { ...baseAudioConstraints, deviceId: { exact: deviceId } }
            : baseAudioConstraints,
      };

      try {
        this.stream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
      } catch (err) {
        const errName =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name: unknown }).name)
            : '';
        if (errName === 'OverconstrainedError' && deviceId && deviceId !== 'default') {
          this.stream = await navigator.mediaDevices.getUserMedia({
            audio: baseAudioConstraints,
          });
        } else {
          throw err;
        }
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      this.audioContext = new AudioCtx();
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }
      this.nativeSampleRate = this.audioContext.sampleRate;

      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.76;
      this.frequencyBins = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeDomainSamples = new Uint8Array(this.analyser.fftSize);

      this.source = this.audioContext.createMediaStreamSource(this.stream);
      this.source.connect(this.analyser);

      // Capture raw Float32 PCM chunks in local memory while muting output via 0-gain node
      this.scriptProcessor = this.audioContext.createScriptProcessor(4096, 1, 1);
      this.silentGain = this.audioContext.createGain();
      this.silentGain.gain.value = 0;

      this.scriptProcessor.onaudioprocess = (event) => {
        if (this.isPaused) return;
        const inputData = event.inputBuffer.getChannelData(0);
        this.pcmChunks.push(new Float32Array(inputData));
      };

      this.source.connect(this.scriptProcessor);
      this.scriptProcessor.connect(this.silentGain);
      this.silentGain.connect(this.audioContext.destination);

      const audioTracks = this.stream.getAudioTracks();
      if (audioTracks[0] && onUnexpectedTrackEnd) {
        audioTracks[0].onended = () => {
          onUnexpectedTrackEnd();
        };
      }

      return { ok: true };
    } catch (err) {
      this.stop();
      const mapped = mapGetUserMediaError(err);
      return {
        ok: false,
        errorCode: mapped.errorCode,
        errorMessage: mapped.errorMessage,
      };
    }
  }

  async setPaused(paused: boolean): Promise<void> {
    this.isPaused = paused;
    if (!this.audioContext) return;
    try {
      if (paused && this.audioContext.state === 'running') {
        await this.audioContext.suspend();
      } else if (!paused && this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }
    } catch {
      // Ignore state transition errors if context is closing
    }
  }

  /**
   * Returns normalized bar levels (0..1) from real microphone FFT + time-domain RMS data
   */
  sampleWaveform(barCount: number): number[] {
    if (
      !this.analyser ||
      !this.frequencyBins ||
      !this.timeDomainSamples ||
      this.isPaused
    ) {
      return new Array(barCount).fill(0.1);
    }

    this.analyser.getByteFrequencyData(this.frequencyBins);
    this.analyser.getByteTimeDomainData(this.timeDomainSamples);

    // Compute overall RMS volume from time-domain samples for responsive speech dynamics
    let sumSq = 0;
    for (let i = 0; i < this.timeDomainSamples.length; i++) {
      const centered = (this.timeDomainSamples[i] - 128) / 128;
      sumSq += centered * centered;
    }
    const rms = Math.sqrt(sumSq / this.timeDomainSamples.length);
    const rmsBoost = Math.min(1, rms * 3.8);

    const result: number[] = [];
    const usableBins = Math.min(this.frequencyBins.length, 48);
    const step = usableBins / barCount;

    for (let i = 0; i < barCount; i++) {
      const idx = Math.min(usableBins - 1, Math.floor(i * step));
      const fftNorm = this.frequencyBins[idx] / 255;
      const blended = fftNorm * 0.68 + rmsBoost * 0.52;
      const shaped = Math.min(1, Math.max(0.1, Math.pow(blended, 0.78)));
      result.push(shaped);
    }
    return result;
  }

  /**
   * Merges captured Float32 PCM chunks, encodes a playable local WAV Blob,
   * and produces 16kHz mono Float32 PCM for future Whisper.cpp inference.
   */
  finalizeRecording(): FinalizedAudioResult | null {
    const chunks = this.pcmChunks;
    const sampleRate = this.nativeSampleRate || 48000;
    this.stop();

    if (chunks.length === 0) {
      return null;
    }

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    if (totalLen === 0) {
      return null;
    }

    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const pcm16k = downsampleTo16k(merged, sampleRate);
    const wavBlob = encodeWavBlob(merged, sampleRate);
    const objectUrl = URL.createObjectURL(wavBlob);
    const durationSec = merged.length / sampleRate;

    const clip: RecordedAudioClip = {
      id: `rec-${Date.now()}`,
      blob: wavBlob,
      objectUrl,
      mimeType: 'audio/wav',
      durationSec,
      sampleRate,
      channelCount: 1,
      pcm16kLength: pcm16k.length,
      byteSize: wavBlob.size,
      waveformPeaks: computeWaveformPeaks(merged, 32),
      createdAt: new Date().toISOString(),
    };

    this.pcmChunks = [];
    return { clip, pcm16k };
  }

  stop(): void {
    try {
      if (this.scriptProcessor) {
        this.scriptProcessor.onaudioprocess = null;
        this.scriptProcessor.disconnect();
      }
      this.silentGain?.disconnect();
      this.source?.disconnect();
      this.analyser?.disconnect();
      this.stream?.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      if (this.audioContext && this.audioContext.state !== 'closed') {
        void this.audioContext.close();
      }
    } catch {
      // ignore cleanup errors
    } finally {
      this.scriptProcessor = null;
      this.silentGain = null;
      this.source = null;
      this.analyser = null;
      this.stream = null;
      this.audioContext = null;
      this.frequencyBins = null;
      this.timeDomainSamples = null;
      this.isPaused = false;
    }
  }

  discard(): void {
    this.pcmChunks = [];
    this.stop();
  }
}

/**
 * Generates an animated waveform slice from recorded audio peaks during local playback.
 */
export function samplePlaybackWaveform(
  peaks: number[],
  progressRatio: number,
  barCount = 32
): number[] {
  if (peaks.length === 0) {
    return new Array(barCount).fill(0.14);
  }
  const headIndex = progressRatio * (barCount - 1);
  return Array.from({ length: barCount }, (_, i) => {
    const base = peaks[i % peaks.length] ?? 0.25;
    const dist = Math.abs(i - headIndex);
    const focus = Math.max(0.35, 1 - dist * 0.14);
    return Math.min(1, Math.max(0.14, base * focus));
  });
}

/**
 * Plays a quiet, tactile harmonic cue synthesized 100% offline via Web Audio API
 */
export function playTactileTone(kind: 'start' | 'stop' | 'copy'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';

    if (kind === 'start') {
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.08); // E5
    } else if (kind === 'stop') {
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.09); // A4
    } else {
      osc.frequency.setValueAtTime(783.99, now); // G5
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.06); // A5
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);

    setTimeout(() => {
      void ctx.close();
    }, 220);
  } catch {
    // Ignore if audio context blocked
  }
}
