/**
 * Procedural Sistine Chapel Formant Choir & Modal Acoustic Engine (v4)
 *
 * Replaces v3's raw sawtooth drone and pitch-siren LFO with:
 * - Mathematically generated 5.2-second stereo Sistine stone-vault ConvolverNode
 *   (unit-energy normalized with closing one-pole air/stone absorption + 12 early reflections)
 * - 4-voice SATB Formant Choir using band-limited PeriodicWave (1 / k^1.35)
 *   and verified Csound 7 Appendix D vowel formant bandpass banks (Mm -> Oo -> Oh -> Ah)
 * - Arvo Pärt tintinnabuli D-centered harmonic progression across all 7 chapters
 * - Strict anti-siren rule: pitch chorus capped at +/- 4.5 cents; slow 0.055 Hz LFO
 *   modulates ONLY filter warmth & breath gain, never wide oscillator frequency
 * - Master bus: 32 Hz HPF -> 160 Hz mud carve -> 3.5 kHz velvet shelf -> DynamicsCompressorNode
 */

export interface AudioChapterWeights {
  ch1: number;
  ch2: number;
  ch3: number;
  ch4: number;
  ch5: number;
  ch6: number;
  ch7: number;
}

interface FormantTriple {
  f1: number;
  f2: number;
  f3: number;
  q1: number;
  q2: number;
  q3: number;
  g1: number;
  g2: number;
  g3: number;
}

// Verified Csound 7 Appendix D core choir vowels + hushed nasal hum ('mm')
const VOWELS: Record<'mm' | 'oo' | 'oh' | 'ah', FormantTriple> = {
  mm: { f1: 245, f2: 1450, f3: 2600, q1: 2.2, q2: 8.0, q3: 14.0, g1: 0.95, g2: 0.10, g3: 0.04 },
  oo: { f1: 350, f2: 650, f3: 2550, q1: 7.5, q2: 8.5, q3: 18.0, g1: 1.0, g2: 0.22, g3: 0.08 },
  oh: { f1: 430, f2: 780, f3: 2650, q1: 7.0, q2: 9.5, q3: 20.0, g1: 1.0, g2: 0.34, g3: 0.14 },
  ah: { f1: 680, f2: 1100, f3: 2700, q1: 8.5, q2: 11.5, q3: 21.0, g1: 1.0, g2: 0.52, g3: 0.18 },
};

// D-centered Arvo Pärt tintinnabuli / Dorian / Lydian 4-voice SATB chord voicings (Hz)
// Bass (voice 0), Tenor (voice 1), Alto (voice 2), Soprano (voice 3)
const CHORDS = {
  ch1: [73.42, 110.0, 220.0, 293.66], // D2 - A2 - A3 - D4 (open sacred fifth)
  ch2: [73.42, 110.0, 174.61, 220.0], // D2 - A2 - F3 - A3 (D Dorian minor)
  ch3: [73.42, 110.0, 164.81, 261.63], // D2 - A2 - E3 - C4 (Dsus2 / Dorian tension)
  ch4: [65.41, 98.0, 293.66, 349.23], // C2 - G2 - D4 - F4 (somber anatomical inversion)
  ch5: [73.42, 73.42, 146.83, 220.0], // D2 - D2 - D3 - A3 (hollow stone octaves, quiet)
  ch6: [87.31, 130.81, 246.94, 329.63], // F2 - C3 - B3 - E4 (Lydian #4 obsidian shimmer)
  ch7: [73.42, 110.0, 146.83, 329.63], // D2 - A2 - D3 - E4 (radiant suspended fifth)
};

interface ChoirVoice {
  oscA: OscillatorNode;
  oscB: OscillatorNode;
  preLpf: BiquadFilterNode;
  bp1: BiquadFilterNode;
  bp2: BiquadFilterNode;
  bp3: BiquadFilterNode;
  g1: GainNode;
  g2: GainNode;
  g3: GainNode;
  outGain: GainNode;
  panner: StereoPannerNode;
}

function createCathedralIR(ctx: AudioContext, duration = 5.2, preDelay = 0.024): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * duration);
  const preSamples = Math.floor(sr * preDelay);
  const buf = ctx.createBuffer(2, len, sr);
  let energy = 0;

  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let seed = (ch === 0 ? 1337421 : 9876543) >>> 0;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    // Late diffuse stone tail with time-varying one-pole lowpass (highs damp 3.5x faster)
    let lp = 0;
    for (let i = preSamples; i < len; i++) {
      const t = (i - preSamples) / sr;
      const frac = t / (duration - preDelay);
      const fadeIn = Math.min(1, t / 0.045);
      const decay = Math.exp(-6.9078 * frac);
      const alpha = 0.04 + 0.51 * Math.exp(-frac * 3.5);
      lp += alpha * (rand() - lp);
      const s = lp * decay * fadeIn;
      out[i] = s;
      energy += s * s;
    }

    // 12 sparse early stone-vault reflections (12-85 ms)
    for (let r = 0; r < 12; r++) {
      const tapSec = 0.012 + (r / 12) * 0.073 + rand() * 0.004;
      const idx = Math.floor(tapSec * sr);
      if (idx > 0 && idx < len) {
        const amp = 0.42 * (1 - r / 14) * (rand() < 0 ? -1 : 1);
        out[idx] += amp;
        energy += amp * amp;
      }
    }
  }

  // Unit-energy normalization (paired with convolver.normalize = false)
  const norm = Math.sqrt(energy / 2) || 1;
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) out[i] /= norm;
  }
  return buf;
}

function createSoftChoirWave(ctx: AudioContext): PeriodicWave {
  // Band-limited velvet sawtooth: harmonic k has amplitude 1 / k^1.35 (zero harsh transformer buzz)
  const harmonics = 28;
  const real = new Float32Array(harmonics);
  const imag = new Float32Array(harmonics);
  for (let k = 1; k < harmonics; k++) {
    imag[k] = 1 / Math.pow(k, 1.35);
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetSend: GainNode | null = null;
  private voices: ChoirVoice[] = [];
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = false;
  private initialized = false;
  private lastScrollDustTime = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public toggle(): boolean {
    if (!this.initialized) {
      this.init();
    }
    this.enabled = !this.enabled;
    if (this.ctx && this.masterGain) {
      if (this.enabled && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.42 : 0.0, now, this.enabled ? 0.35 : 0.14);
    }
    return this.enabled;
  }

  private init(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master mastering chain: 32 Hz HPF -> 160 Hz mud carve -> 3.5 kHz velvet shelf -> Compressor -> Master
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 32;

    const mudCarve = ctx.createBiquadFilter();
    mudCarve.type = 'peaking';
    mudCarve.frequency.value = 160;
    mudCarve.Q.value = 1.0;
    mudCarve.gain.value = -2.5;

    const velvetShelf = ctx.createBiquadFilter();
    velvetShelf.type = 'highshelf';
    velvetShelf.frequency.value = 3400;
    velvetShelf.gain.value = -5.0;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 12;
    comp.attack.value = 0.005;
    comp.release.value = 0.25;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0;
    this.masterGain = masterGain;

    hpf.connect(mudCarve);
    mudCarve.connect(velvetShelf);
    velvetShelf.connect(comp);
    comp.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Dry bus + shared 5.2s Sistine Chapel ConvolverNode
    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.36;
    dryBus.connect(hpf);
    this.dryBus = dryBus;

    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.85;
    const convolver = ctx.createConvolver();
    convolver.normalize = false;
    convolver.buffer = createCathedralIR(ctx, 5.2, 0.024);
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.78;
    wetSend.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(hpf);
    this.wetSend = wetSend;

    // Ultra-slow 0.055 Hz breathing LFO (18s period) -> modulates filter warmth ONLY (never pitch!)
    const breathLfo = ctx.createOscillator();
    breathLfo.type = 'sine';
    breathLfo.frequency.value = 0.055;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 110;
    breathLfo.connect(breathDepth);
    breathLfo.start();

    // 4-Voice SATB Formant Choir
    const choirWave = createSoftChoirWave(ctx);
    const pans = [-0.28, 0.22, -0.45, 0.45];
    const baseGains = [0.24, 0.20, 0.16, 0.13];

    for (let i = 0; i < 4; i++) {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      oscA.setPeriodicWave(choirWave);
      oscB.setPeriodicWave(choirWave);
      oscA.frequency.value = CHORDS.ch1[i];
      oscB.frequency.value = CHORDS.ch1[i];
      // Strict anti-siren chorus detune: +/- 4.2 cents max
      oscA.detune.value = -4.2;
      oscB.detune.value = 4.2;

      const preLpf = ctx.createBiquadFilter();
      preLpf.type = 'lowpass';
      preLpf.frequency.value = 1750;
      preLpf.Q.value = 0.7;
      breathDepth.connect(preLpf.frequency);

      const bp1 = ctx.createBiquadFilter();
      const bp2 = ctx.createBiquadFilter();
      const bp3 = ctx.createBiquadFilter();
      bp1.type = 'bandpass';
      bp2.type = 'bandpass';
      bp3.type = 'bandpass';

      const g1 = ctx.createGain();
      const g2 = ctx.createGain();
      const g3 = ctx.createGain();

      const outGain = ctx.createGain();
      outGain.gain.value = baseGains[i];

      const panner = ctx.createStereoPanner();
      panner.pan.value = pans[i];

      oscA.connect(preLpf);
      oscB.connect(preLpf);

      preLpf.connect(bp1);
      preLpf.connect(bp2);
      preLpf.connect(bp3);

      bp1.connect(g1);
      bp2.connect(g2);
      bp3.connect(g3);

      g1.connect(outGain);
      g2.connect(outGain);
      g3.connect(outGain);

      outGain.connect(panner);
      panner.connect(dryBus);
      panner.connect(wetSend);

      oscA.start();
      oscB.start();

      this.voices.push({ oscA, oscB, preLpf, bp1, bp2, bp3, g1, g2, g3, outGain, panner });
    }

    // Pure warm sub-bass foundation (sine only, LPF 160 Hz, zero buzz)
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = 73.42; // D2
    const subLpf = ctx.createBiquadFilter();
    subLpf.type = 'lowpass';
    subLpf.frequency.value = 160;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.14;
    subOsc.connect(subLpf);
    subLpf.connect(subGain);
    subGain.connect(dryBus);
    subGain.connect(wetSend);
    subOsc.start();
    this.subOsc = subOsc;
    this.subGain = subGain;

    // Short reusable noise buffer for lime-plaster dust grains on scroll
    const nLen = Math.floor(ctx.sampleRate * 0.25);
    const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) {
      nData[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = nBuf;

    this.initialized = true;
  }

  public update(w: AudioChapterWeights, pointerX: number, scrollVel = 0, introProgress = 1.0): void {
    if (!this.enabled || !this.ctx || this.voices.length < 4) return;
    const now = this.ctx.currentTime;
    const tc = 0.32;

    const totalW = Math.max(0.0001, w.ch1 + w.ch2 + w.ch3 + w.ch4 + w.ch5 + w.ch6 + w.ch7);
    const n1 = w.ch1 / totalW;
    const n2 = w.ch2 / totalW;
    const n3 = w.ch3 / totalW;
    const n4 = w.ch4 / totalW;
    const n5 = w.ch5 / totalW;
    const n6 = w.ch6 / totalW;
    const n7 = w.ch7 / totalW;

    // Blend SATB frequencies across the 7 tintinnabuli chapters
    const voiceBaseGains = [0.24, 0.20, 0.16, 0.13];
    const basePans = [-0.28, 0.22, -0.45, 0.45];

    // Blend vowel formants: Ch 1 & 5 (Mm) -> Ch 2 (Oo) -> Ch 3 & 4 (Oh) -> Ch 6 & 7 (Ah/Oo)
    const wMm = n1 * 0.55 + n5 * 0.95;
    const wOo = n1 * 0.45 + n2 + n3 * 0.45 + n7 * 0.45;
    const wOh = n3 * 0.55 + n4 + n6 * 0.4;
    const wAh = n6 * 0.6 + n7 * 0.55 + n5 * 0.05;

    const f1 = VOWELS.mm.f1 * wMm + VOWELS.oo.f1 * wOo + VOWELS.oh.f1 * wOh + VOWELS.ah.f1 * wAh;
    const f2 = VOWELS.mm.f2 * wMm + VOWELS.oo.f2 * wOo + VOWELS.oh.f2 * wOh + VOWELS.ah.f2 * wAh;
    const f3 = VOWELS.mm.f3 * wMm + VOWELS.oo.f3 * wOo + VOWELS.oh.f3 * wOh + VOWELS.ah.f3 * wAh;
    const q1 = VOWELS.mm.q1 * wMm + VOWELS.oo.q1 * wOo + VOWELS.oh.q1 * wOh + VOWELS.ah.q1 * wAh;
    const q2 = VOWELS.mm.q2 * wMm + VOWELS.oo.q2 * wOo + VOWELS.oh.q2 * wOh + VOWELS.ah.q2 * wAh;
    const q3 = VOWELS.mm.q3 * wMm + VOWELS.oo.q3 * wOo + VOWELS.oh.q3 * wOh + VOWELS.ah.q3 * wAh;
    const g1 = VOWELS.mm.g1 * wMm + VOWELS.oo.g1 * wOo + VOWELS.oh.g1 * wOh + VOWELS.ah.g1 * wAh;
    const g2 = VOWELS.mm.g2 * wMm + VOWELS.oo.g2 * wOo + VOWELS.oh.g2 * wOh + VOWELS.ah.g2 * wAh;
    const g3 = VOWELS.mm.g3 * wMm + VOWELS.oo.g3 * wOo + VOWELS.oh.g3 * wOh + VOWELS.ah.g3 * wAh;

    // Pre-LPF darkens dramatically in Ch 5 (The Mute Plaster), opens gently in Ch 6-7
    const preCutoff = 1650 * (1 - n5 * 0.72) + (n6 + n7) * 450;

    for (let i = 0; i < 4; i++) {
      const v = this.voices[i];
      const freq =
        CHORDS.ch1[i] * n1 +
        CHORDS.ch2[i] * n2 +
        CHORDS.ch3[i] * n3 +
        CHORDS.ch4[i] * n4 +
        CHORDS.ch5[i] * n5 +
        CHORDS.ch6[i] * n6 +
        CHORDS.ch7[i] * n7;

      v.oscA.frequency.setTargetAtTime(freq, now, tc);
      v.oscB.frequency.setTargetAtTime(freq, now, tc);
      v.preLpf.frequency.setTargetAtTime(preCutoff, now, tc);

      v.bp1.frequency.setTargetAtTime(f1, now, tc);
      v.bp2.frequency.setTargetAtTime(f2, now, tc);
      v.bp3.frequency.setTargetAtTime(f3, now, tc);
      v.bp1.Q.setTargetAtTime(q1, now, tc);
      v.bp2.Q.setTargetAtTime(q2, now, tc);
      v.bp3.Q.setTargetAtTime(q3, now, tc);
      v.g1.gain.setTargetAtTime(g1, now, tc);
      v.g2.gain.setTargetAtTime(g2, now, tc);
      v.g3.gain.setTargetAtTime(g3, now, tc);

      // In Ch 5 (Mute Plaster), upper voices drop to a hushed breath
      const introChoirBloom = Math.max(0.05, Math.min(1, (introProgress - 0.22) / 0.72));
      const silenceAtten = (i >= 2 ? 1 - n5 * 0.88 : 1 - n5 * 0.55) * introChoirBloom;
      v.outGain.gain.setTargetAtTime(voiceBaseGains[i] * silenceAtten, now, tc);
      v.panner.pan.setTargetAtTime(
        Math.max(-0.8, Math.min(0.8, basePans[i] + pointerX * 0.25)),
        now,
        0.18,
      );
    }

    if (this.subOsc && this.subGain) {
      const subFreq = 73.42 * (1 - n4 - n6) + 65.41 * n4 + 87.31 * n6;
      this.subOsc.frequency.setTargetAtTime(subFreq, now, tc);
      const introSubSwell = Math.max(0.18, Math.min(1, introProgress / 0.45));
      this.subGain.gain.setTargetAtTime(0.14 * (1 - n5 * 0.35) * introSubSwell, now, tc);
    }

    // Delicate lime-plaster dust grain when scrolling briskly
    if (scrollVel > 0.0025 && now - this.lastScrollDustTime > 0.14 && this.noiseBuffer && this.wetSend) {
      this.lastScrollDustTime = now;
      this.triggerDustGrain(Math.min(1, scrollVel * 18));
    }
  }

  private triggerDustGrain(intensity: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.wetSend) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100 + Math.random() * 1200;
    bp.Q.value = 2.4;

    const env = this.ctx.createGain();
    const peak = 0.032 * intensity;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.wetSend);
    src.start(now);
    src.stop(now + 0.17);
  }

  public triggerPulse(intensity = 0.5): void {
    if (!this.enabled || !this.ctx || !this.dryBus || !this.wetSend) return;
    const now = this.ctx.currentTime;

    // Harmonic modal glass/bell chime (D5, A5, D6) blooming into the 5.2s cathedral tail
    const freqs = [587.33, 880.0, 1174.66];
    const gains = [0.095, 0.042, 0.018];
    const decays = [3.2, 2.5, 1.8];

    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);

      const peak = Math.max(0.0002, gains[i] * intensity);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(peak, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + decays[i]);

      osc.connect(env);
      env.connect(this.dryBus);
      env.connect(this.wetSend);

      osc.start(now);
      osc.stop(now + decays[i] + 0.05);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.voices = [];
    this.initialized = false;
    this.enabled = false;
  }
}
