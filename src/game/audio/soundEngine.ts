export type AudioMood = 'calm' | 'crisis';
export type CrisisAmbientType = 'sparks' | 'steam' | 'radar';
export type RadioSpeaker = 'vance' | 'kronos' | 'mako';

type AudioAssetKey =
  | 'musicCalm'
  | 'musicCrisis'
  | 'pttOpen'
  | 'pttClose'
  | 'machineClack'
  | 'launch'
  | 'bulkheadSeal'
  | 'shortCircuit'
  | 'sirenRollback'
  | 'uiClick';

const AUDIO_ASSET_URLS: Readonly<Record<AudioAssetKey, string>> = {
  musicCalm: '/audio/music-calm-loop.ogg',
  musicCrisis: '/audio/music-crisis-loop.ogg',
  pttOpen: '/audio/sfx-ptt-open.ogg',
  pttClose: '/audio/sfx-ptt-close.ogg',
  machineClack: '/audio/sfx-machine-clack.ogg',
  launch: '/audio/sfx-launch.ogg',
  bulkheadSeal: '/audio/sfx-bulkhead-seal.ogg',
  shortCircuit: '/audio/sfx-short-circuit.ogg',
  sirenRollback: '/audio/sfx-siren-rollback.ogg',
  uiClick: '/audio/sfx-ui-click.ogg',
};

// Fallback chord sets used only while OGG loops are still loading
const FALLBACK_CALM_CHORDS: readonly number[][] = [
  [146.83, 220.0, 261.63, 329.63],
  [116.54, 174.61, 220.0, 293.66],
  [174.61, 220.0, 261.63, 329.63],
  [130.81, 196.0, 246.94, 293.66],
];

const FALLBACK_CRISIS_CHORDS: readonly number[][] = [
  [146.83, 174.61, 220.0, 329.63],
  [116.54, 146.83, 174.61, 220.0],
  [98.0, 146.83, 174.61, 233.08],
  [110.0, 164.81, 196.0, 261.63],
];

// D minor pentatonic steps for pipeline stage feedback (D5-F5-G5-A5-C6)
const STAGE_PASS_NOTES: readonly number[] = [587.33, 698.46, 783.99, 880.0, 1046.5];

// Crystalline star chime triad for mission completion (C6-E6-G6)
const STAR_CHIME_NOTES: readonly number[] = [1046.5, 1318.51, 1567.98];

const PTT_OPEN_RATES: Readonly<Record<RadioSpeaker, number>> = {
  vance: 1.0,
  kronos: 1.16,
  mako: 0.88,
};

const PTT_CLOSE_RATES: Readonly<Record<RadioSpeaker, number>> = {
  vance: 1.0,
  kronos: 1.14,
  mako: 0.9,
};

const CALM_MUSIC_GAIN = 0.28;
const CRISIS_MUSIC_GAIN = 0.26;
const REVERB_SEND_LEVEL = 0.28;
// setTargetAtTime reaches ~95% of target in 3 time constants (~1.35s)
const MOOD_CROSSFADE_TAU = 0.45;
const RADIO_BEEP_COOLDOWN_MS = 120;

interface PlaySampleOptions {
  volume?: number;
  playbackRate?: number;
  pan?: number;
  reverbSend?: number;
  delaySec?: number;
}

class OrbitSoundEngine {
  private ctx: AudioContext | null = null;
  private sfxEnabled = true;
  private musicEnabled = true;
  private mood: AudioMood = 'calm';
  private crisisType: CrisisAmbientType = 'sparks';

  private compressor: DynamicsCompressorNode | null = null;
  private sfxGain: GainNode | null = null;
  private calmGain: GainNode | null = null;
  private crisisGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private buffers: Partial<Record<AudioAssetKey, AudioBuffer>> = {};
  private preloadStarted = false;

  private calmLoopSource: AudioBufferSourceNode | null = null;
  private crisisLoopSource: AudioBufferSourceNode | null = null;
  private musicLoopsStarted = false;

  private fallbackMusicTimer: number | null = null;
  private fallbackChordIndex = 0;
  private foleyTimer: number | null = null;
  private foleyStep = 0;
  private lastRadioBeepMs = 0;

  setEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(enabled ? 1 : 0.0001, now, 0.03);
    }
    if (!enabled) {
      this.stopCrisisFoley();
    } else if (this.mood === 'crisis' && this.ctx && this.ctx.state === 'running') {
      this.startCrisisFoley();
    }
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!enabled) {
      this.stopAmbient();
    } else if (this.ctx && this.ctx.state === 'running') {
      this.startAmbient();
    }
  }

  setSceneAudio(mood: AudioMood, crisisType: CrisisAmbientType = 'sparks'): void {
    const moodChanged = this.mood !== mood;
    const typeChanged = this.crisisType !== crisisType;
    this.mood = mood;
    this.crisisType = crisisType;
    if (typeChanged) {
      this.foleyStep = 0;
    }

    if (mood === 'calm') {
      this.stopCrisisFoley();
    } else if (this.sfxEnabled && this.ctx && this.ctx.state === 'running') {
      this.startCrisisFoley();
    }

    if (moodChanged && this.ctx && this.ctx.state === 'running') {
      this.applyMusicBusGains(this.ctx, MOOD_CROSSFADE_TAU);
      if (this.musicEnabled && !this.musicLoopsStarted) {
        this.restartFallbackAmbientLoop();
      }
    }
  }

  unlockAndStartAmbient(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.musicEnabled) {
      this.startAmbient();
    }
    if (this.mood === 'crisis' && this.sfxEnabled) {
      this.startCrisisFoley();
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }

    if (!this.compressor || !this.sfxGain || !this.calmGain || !this.crisisGain || !this.reverbSendGain) {
      this.initMixGraph(this.ctx);
    }

    if (!this.preloadStarted) {
      this.preloadAssets(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private initMixGraph(ctx: AudioContext): void {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.008, ctx.currentTime);
    compressor.release.setValueAtTime(0.2, ctx.currentTime);
    compressor.connect(ctx.destination);

    const sfxGain = ctx.createGain();
    sfxGain.gain.setValueAtTime(this.sfxEnabled ? 1 : 0.0001, ctx.currentTime);
    sfxGain.connect(compressor);

    const calmGain = ctx.createGain();
    calmGain.gain.setValueAtTime(
      this.musicEnabled && this.mood === 'calm' ? CALM_MUSIC_GAIN : 0.0001,
      ctx.currentTime,
    );
    calmGain.connect(compressor);

    const crisisGain = ctx.createGain();
    crisisGain.gain.setValueAtTime(
      this.musicEnabled && this.mood === 'crisis' ? CRISIS_MUSIC_GAIN : 0.0001,
      ctx.currentTime,
    );
    crisisGain.connect(compressor);

    // Spatial stereo ConvolverNode driven by a 1.8s warm lowpassed IR
    const reverbNode = ctx.createConvolver();
    reverbNode.buffer = this.createImpulseResponse(ctx, 1.8);

    const reverbSendGain = ctx.createGain();
    reverbSendGain.gain.setValueAtTime(REVERB_SEND_LEVEL, ctx.currentTime);
    reverbSendGain.connect(reverbNode);
    reverbNode.connect(compressor);

    this.compressor = compressor;
    this.sfxGain = sfxGain;
    this.calmGain = calmGain;
    this.crisisGain = crisisGain;
    this.reverbNode = reverbNode;
    this.reverbSendGain = reverbSendGain;
  }

  private createImpulseResponse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(rate * durationSec));
    const buffer = ctx.createBuffer(2, length, rate);

    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      const damp = ch === 0 ? 0.24 : 0.21;
      for (let i = 0; i < length; i += 1) {
        const progress = i / length;
        // Soft onset avoids harsh early metallic burst, smooth exponential decay
        const onset = Math.min(1, i / (rate * 0.012));
        const decay = Math.pow(1 - progress, 2.8) * Math.exp(-progress * 1.4);
        const white = Math.random() * 2 - 1;
        // Simple one-pole lowpass softens highs over the tail
        const alpha = damp * (1 - progress * 0.55) + 0.06;
        lp = lp + alpha * (white - lp);
        data[i] = lp * onset * decay;
      }
    }
    return buffer;
  }

  private preloadAssets(ctx: AudioContext): void {
    this.preloadStarted = true;
    if (typeof fetch !== 'function') return;

    const entries = Object.entries(AUDIO_ASSET_URLS) as [AudioAssetKey, string][];
    entries.forEach(([key, url]) => {
      fetch(url)
        .then((res) => {
          if (!res.ok) return null;
          return res.arrayBuffer();
        })
        .then((arrayBuffer) => {
          if (!arrayBuffer) return null;
          return ctx.decodeAudioData(arrayBuffer.slice(0));
        })
        .then((decoded) => {
          if (!decoded) return;
          this.buffers[key] = decoded;
          if (key === 'musicCalm' || key === 'musicCrisis') {
            this.tryStartSyncedMusicLoops();
          }
        })
        .catch(() => {
          // Graceful silence/fallback if asset fails to fetch or decode
        });
    });
  }

  private tryStartSyncedMusicLoops(): void {
    if (this.musicLoopsStarted || !this.ctx || !this.calmGain || !this.crisisGain) return;
    const calmBuf = this.buffers.musicCalm;
    const crisisBuf = this.buffers.musicCrisis;
    if (!calmBuf || !crisisBuf) return;

    // Stop fallback synthetic loop as soon as real OGG loops are ready
    this.stopFallbackMusicTimer();

    const startTime = this.ctx.currentTime + 0.06;

    const calmSrc = this.ctx.createBufferSource();
    calmSrc.buffer = calmBuf;
    calmSrc.loop = true;
    calmSrc.connect(this.calmGain);
    calmSrc.start(startTime);

    const crisisSrc = this.ctx.createBufferSource();
    crisisSrc.buffer = crisisBuf;
    crisisSrc.loop = true;
    crisisSrc.connect(this.crisisGain);
    crisisSrc.start(startTime);

    this.calmLoopSource = calmSrc;
    this.crisisLoopSource = crisisSrc;
    this.musicLoopsStarted = true;

    this.applyMusicBusGains(this.ctx, MOOD_CROSSFADE_TAU);
  }

  private applyMusicBusGains(ctx: AudioContext, timeConstant: number): void {
    if (!this.calmGain || !this.crisisGain) return;
    const now = ctx.currentTime;
    const calmTarget = this.musicEnabled && this.mood === 'calm' ? CALM_MUSIC_GAIN : 0.0001;
    const crisisTarget = this.musicEnabled && this.mood === 'crisis' ? CRISIS_MUSIC_GAIN : 0.0001;

    this.calmGain.gain.cancelScheduledValues(now);
    this.calmGain.gain.setTargetAtTime(calmTarget, now, timeConstant);

    this.crisisGain.gain.cancelScheduledValues(now);
    this.crisisGain.gain.setTargetAtTime(crisisTarget, now, timeConstant);
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 1.2);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.noiseBuffer;
  }

  private connectSpatialOutput(
    ctx: AudioContext,
    source: AudioNode,
    destination: AudioNode,
    pan = 0,
    reverbSend = 0,
  ): void {
    const clampedPan = Math.max(-1, Math.min(1, pan));
    let tail: AudioNode = source;
    if (clampedPan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clampedPan, ctx.currentTime);
      source.connect(panner);
      tail = panner;
    }
    tail.connect(destination);

    if (reverbSend > 0 && this.reverbSendGain && this.sfxEnabled) {
      const sendGain = ctx.createGain();
      sendGain.gain.setValueAtTime(reverbSend, ctx.currentTime);
      tail.connect(sendGain);
      sendGain.connect(this.reverbSendGain);
    }
  }

  private playBufferSample(key: AudioAssetKey, options: PlaySampleOptions = {}): boolean {
    if (!this.sfxEnabled) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return false;

    const buffer = this.buffers[key];
    if (!buffer) return false;

    if (this.musicEnabled && !this.musicLoopsStarted && this.fallbackMusicTimer === null) {
      this.startAmbient();
    }

    const { volume = 0.85, playbackRate = 1.0, pan = 0, reverbSend = 0, delaySec = 0 } = options;
    const now = ctx.currentTime + delaySec;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(Math.max(0.25, Math.min(4, playbackRate)), now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    src.connect(gain);

    this.connectSpatialOutput(ctx, gain, this.sfxGain, pan, reverbSend);
    src.start(now);
    return true;
  }

  private startAmbient(): void {
    if (!this.musicEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.applyMusicBusGains(ctx, MOOD_CROSSFADE_TAU);
    if (this.buffers.musicCalm && this.buffers.musicCrisis) {
      this.tryStartSyncedMusicLoops();
      return;
    }
    if (!this.musicLoopsStarted && this.fallbackMusicTimer === null) {
      this.startFallbackAmbient();
    }
  }

  private restartFallbackAmbientLoop(): void {
    this.stopFallbackMusicTimer();
    this.startFallbackAmbient();
  }

  private startFallbackAmbient(): void {
    if (!this.musicEnabled || this.musicLoopsStarted || this.fallbackMusicTimer !== null) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const triggerPad = () => {
      if (!this.musicEnabled || this.musicLoopsStarted || !this.ctx) return;
      const crisisMode = this.mood === 'crisis';
      const targetBus = crisisMode ? this.crisisGain : this.calmGain;
      if (!targetBus) return;

      const now = this.ctx.currentTime;
      const chords = crisisMode ? FALLBACK_CRISIS_CHORDS : FALLBACK_CALM_CHORDS;
      const chord = chords[this.fallbackChordIndex % chords.length];
      this.fallbackChordIndex += 1;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(crisisMode ? 320 : 540, now);
      filter.frequency.linearRampToValueAtTime(crisisMode ? 520 : 880, now + 2.6);
      filter.frequency.linearRampToValueAtTime(crisisMode ? 280 : 480, now + 5.6);
      filter.connect(targetBus);

      const dur = 6.2;
      chord.forEach((freq, i) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const vg = this.ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        const peak = i === 0 ? 0.11 : 0.065;
        vg.gain.setValueAtTime(0.0001, now);
        vg.gain.linearRampToValueAtTime(peak, now + 1.5);
        vg.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(vg);
        vg.connect(filter);
        osc.start(now);
        osc.stop(now + dur + 0.1);
      });
    };

    triggerPad();
    this.fallbackMusicTimer = window.setInterval(triggerPad, 5800);
  }

  private stopFallbackMusicTimer(): void {
    if (this.fallbackMusicTimer !== null) {
      window.clearInterval(this.fallbackMusicTimer);
      this.fallbackMusicTimer = null;
    }
  }

  private stopAmbient(): void {
    this.stopFallbackMusicTimer();
    if (this.ctx) {
      this.applyMusicBusGains(this.ctx, 0.25);
    }
  }

  private startCrisisFoley(): void {
    if (this.foleyTimer !== null || !this.sfxEnabled) return;
    const scheduleNext = () => {
      // Comfortable 5.5s to 9.5s spacing avoids ear fatigue during long sessions
      const delayMs = 5500 + Math.round(Math.random() * 4000);
      this.foleyTimer = window.setTimeout(() => {
        this.foleyTimer = null;
        if (this.mood !== 'crisis' || !this.sfxEnabled || !this.ctx || this.ctx.state !== 'running') {
          return;
        }
        const step = this.foleyStep;
        this.foleyStep += 1;
        const pan = -0.55 + Math.random() * 1.1;
        const rareSpark = step > 0 && Math.random() < 0.2;

        if (this.crisisType === 'steam') {
          if (rareSpark) {
            this.playSparkCrackle(0.029, pan);
          } else {
            this.playSteamHiss(0.032, pan);
          }
        } else if (this.crisisType === 'radar') {
          if (rareSpark) {
            this.playSparkCrackle(0.029, pan);
          } else {
            this.playRadarPing(0.029, pan);
          }
        } else {
          this.playSparkCrackle(0.035 + (step % 2) * 0.009, pan);
        }
        scheduleNext();
      }, delayMs);
    };

    scheduleNext();
  }

  private stopCrisisFoley(): void {
    if (this.foleyTimer !== null) {
      window.clearTimeout(this.foleyTimer);
      this.foleyTimer = null;
    }
  }

  private playSparkCrackle(volume = 0.036, pan = 0): void {
    if (!this.sfxEnabled || !this.ctx || this.ctx.state !== 'running' || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2600 + Math.random() * 1600, now);
    filter.Q.setValueAtTime(3.0, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    gain.gain.setValueAtTime(volume * 0.8, now + 0.11);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.185);

    src.connect(filter);
    filter.connect(gain);
    this.connectSpatialOutput(ctx, gain, this.sfxGain, pan, 0.28);
    src.start(now, Math.random() * 0.5, 0.22);
  }

  private playSteamHiss(volume = 0.032, pan = 0): void {
    if (!this.sfxEnabled || !this.ctx || this.ctx.state !== 'running' || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(620, now + 0.44);
    filter.Q.setValueAtTime(1.7, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

    src.connect(filter);
    filter.connect(gain);
    this.connectSpatialOutput(ctx, gain, this.sfxGain, pan, 0.34);
    src.start(now, Math.random() * 0.4, 0.48);
  }

  private playRadarPing(volume = 0.029, pan = 0): void {
    if (!this.sfxEnabled || !this.ctx || this.ctx.state !== 'running') return;
    this.playTone(987.77, 987.77, 0.14, 'sine', volume, 0, undefined, pan, 0.42);
    this.playTone(987.77, 976.0, 0.14, 'sine', volume * 0.65, 0.2, undefined, pan, 0.42);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0,
    lowpassHz?: number,
    pan = 0,
    reverbSend = 0,
  ): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    if (this.musicEnabled && !this.musicLoopsStarted && this.fallbackMusicTimer === null) {
      this.startAmbient();
    }

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, durationSec * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    if (lowpassHz) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(lowpassHz, now);
      filter.Q.setValueAtTime(0.8, now);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }
    this.connectSpatialOutput(ctx, gain, this.sfxGain, pan, reverbSend);

    osc.start(now);
    osc.stop(now + durationSec + 0.03);
  }

  playClick(): void {
    const rate = 0.96 + Math.random() * 0.08;
    if (this.playBufferSample('uiClick', { volume: 0.65, playbackRate: rate })) {
      return;
    }
    this.playTone(320 * rate, 160 * rate, 0.045, 'triangle', 0.1, 0, 1200);
  }

  playRadioBeep(speaker: RadioSpeaker = 'vance'): void {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastRadioBeepMs < RADIO_BEEP_COOLDOWN_MS) return;
    this.lastRadioBeepMs = nowMs;
    this.playPttOpen(speaker);
  }

  playPttOpen(speaker: RadioSpeaker = 'vance'): void {
    const rate = PTT_OPEN_RATES[speaker] ?? 1.0;
    if (this.playBufferSample('pttOpen', { volume: 0.62, playbackRate: rate, reverbSend: 0.1 })) {
      return;
    }
    this.playTone(420 * rate, 260 * rate, 0.04, 'triangle', 0.075, 0, 1600);
  }

  playPttClose(speaker: RadioSpeaker = 'vance'): void {
    const rate = PTT_CLOSE_RATES[speaker] ?? 1.0;
    if (this.playBufferSample('pttClose', { volume: 0.55, playbackRate: rate, reverbSend: 0.1 })) {
      return;
    }
    this.playTone(260 * rate, 140 * rate, 0.05, 'triangle', 0.05, 0, 1200);
  }

  playMachineAttach(): void {
    const rate = 0.97 + Math.random() * 0.06;
    if (this.playBufferSample('machineClack', { volume: 0.78, playbackRate: rate, reverbSend: 0.16 })) {
      return;
    }
    this.playTone(145, 72, 0.07, 'triangle', 0.15, 0, 900);
  }

  playLaunch(): void {
    if (this.playBufferSample('launch', { volume: 0.76, reverbSend: 0.18 })) {
      return;
    }
    this.playTone(220, 520, 0.2, 'sine', 0.14, 0, 1400, 0, 0.18);
  }

  playStagePass(step = 0): void {
    const idx = Math.max(0, Math.min(STAGE_PASS_NOTES.length - 1, Math.floor(step)));
    const note = STAGE_PASS_NOTES[idx];
    const pan = -0.3 + idx * 0.15;
    this.playTone(note, note, 0.14, 'sine', 0.075, 0, 2600, pan, 0.36);
  }

  playFilterReject(): void {
    this.playTone(220, 125, 0.14, 'sawtooth', 0.08, 0, 1300, 0, 0.24);
  }

  playSuccess(stars: 1 | 2 | 3 = 3, streak = 0): void {
    this.stopCrisisFoley();
    const semitones = streak > 1 ? Math.min(7, streak - 1) : 0;
    const pitchMult = Math.pow(2, semitones / 12);

    const playedSeal = this.playBufferSample('bulkheadSeal', { volume: 0.85, reverbSend: 0.24 });
    if (!playedSeal) {
      this.playTone(95, 52, 0.22, 'triangle', 0.22, 0, 480, 0, 0.25);
    }

    // Stereo crystalline chime cascade scaled by stars and Balatro-style streak pitch
    const count = Math.max(1, Math.min(STAR_CHIME_NOTES.length, Math.round(stars)));
    const chimePans: readonly number[] = [-0.38, 0.04, 0.42];
    for (let i = 0; i < count; i += 1) {
      const freq = STAR_CHIME_NOTES[i] * pitchMult;
      const delay = 0.28 + i * 0.115;
      const pan = chimePans[i] ?? 0;
      const tail = i === count - 1 ? 0.58 : 0.44;
      this.playTone(freq, freq, tail, 'sine', 0.082, delay, 4200, pan, 0.45);
      this.playTone(freq * 2, freq * 2, 0.22, 'sine', 0.022, delay, 5000, -pan * 0.6, 0.38);
    }

    if (streak >= 2) {
      this.playTone(
        1567.98 * pitchMult,
        2093.0 * pitchMult,
        0.5,
        'sine',
        0.055,
        0.28 + count * 0.115,
        4600,
        0.18,
        0.48,
      );
    }
  }

  playError(): void {
    this.ensureContext();
    if (this.playBufferSample('shortCircuit', { volume: 0.78, reverbSend: 0.16 })) {
      return;
    }
    this.playSparkCrackle(0.055, -0.2);
    this.playTone(190, 120, 0.2, 'triangle', 0.14, 0, 900, 0, 0.14);
  }

  playSiren(): void {
    if (this.playBufferSample('sirenRollback', { volume: 0.76, reverbSend: 0.2 })) {
      return;
    }
    for (let i = 0; i < 3; i += 1) {
      this.playTone(540, 380, 0.16, 'sawtooth', 0.1, i * 0.22, 1250, 0, 0.22);
    }
  }
}

export const soundEngine = new OrbitSoundEngine();
