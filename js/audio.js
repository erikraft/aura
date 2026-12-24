/*
 * AURA reference-audio reconstruction.
 * Browser translation of the supplied NumPy/SciPy renderer:
 * 90 BPM, 44.1 kHz, semitone-to-frequency mapping, six formula layers,
 * polyBLEP sawtooth, 90-sample anti-click envelope and reference mix.
 */
(() => {
  "use strict";

  const SR = 44100;
  const BEAT = 2 / 3;
  const N = Math.floor(36 * BEAT * SR);
  const DURATION = N / SR;
  const CHUNK_SIZE = 65536;

  const ATTACKS = [0, 0.75, 1.5, 2.5, 3, 3.5, 4];
  const CHORD_OFFSETS = [0, 7, 12];
  const K = [
    [10, 10, 10, 10, 10, 5],
    [6, 6, 6, 6, 13, 13],
    [11, 11, 11, 11, 11, 6],
    [5, 5, 5, 5, 13, 11]
  ];
  const M = [
    Array.from("...6666655563235", (v) => v === "." ? null : Number(v)),
    Array.from("5555555655566666", Number),
    Array.from("6555555655532325", Number),
    Array.from("5555655656532323", Number)
  ];
  const L = [
    [-14, -14, -14, -14, -14, -14, -14, -7],
    [-6, -6, -6, -6, -6, -6, -11, -11],
    [-13, -13, -13, -13, -13, -13, -13, -6],
    [-7, -7, -7, -7, -7, -7, -11, -13]
  ];
  const D = [-26, -30, -25, -31];
  const SIDECHAIN = [0, 3.5, 4, 8, 11.75, 12, 14];
  const IMPACTS = [-1, -0.25, 0, 3.5, 4, 8, 11.75, 12, 14, 14.75, 15, 15.75];

  if (M.some((row) => row.length !== 16) || L.some((row) => row.length !== 8)) {
    throw new Error("AURA score tables have invalid dimensions.");
  }

  const A = {
    ctx: null,
    master: null,
    analyser: null,
    buffer: null,
    source: null,
    playing: false,
    preparing: false,
    startedAt: 0,
    offset: 0,
    volume: 0.72
  };

  const mod = (value, divisor) => ((value % divisor) + divisor) % divisor;
  const frac = (value) => value - Math.floor(value);
  const hzFromSemitones = (y) => 440 * Math.pow(2, (y - 12) / 12);

  function pitchIntro(i) {
    const x = i / SR / BEAT;
    if (x >= 3.95) return NaN;
    return 11
      - 6.3 / (1 + Math.exp(6.7 * (x - 0.56)))
      + 15 * Math.exp(-17 * x)
      + 1.4 * Math.exp(-400 * Math.pow(x - 0.33, 2));
  }

  function pitchChords(i, h) {
    const x = i / SR / BEAT;
    const t = x - 4;
    if (t < 0) return NaN;

    const tau = mod(t, 4);
    const bar = Math.floor(t / 4) % 4;

    for (let k = 0; k < 6; k += 1) {
      const u = tau - ATTACKS[k];
      const length = Math.min(0.9, ATTACKS[k + 1] - ATTACKS[k] - 0.04);
      if (u >= 0 && u < length) {
        return K[bar][k] + 5 * Math.exp(-30 * u) + h;
      }
    }
    return NaN;
  }

  function pitchMelody(i) {
    const x = i / SR / BEAT;
    const t = x - 4;
    if (t < 0) return NaN;

    const tau = mod(t, 4);
    const bar = Math.floor(t / 4) % 4;
    const step = Math.floor(4 * tau);
    const degree = M[bar][step];
    if (degree === null || degree === undefined) return NaN;
    return degree + (t < 16 ? 12 : 0);
  }

  function pitchBass(i) {
    const x = i / SR / BEAT;
    const t = x - 4;
    const v = frac(x);
    const tau = mod(t, 4);
    const bar = mod(Math.floor(t / 4), 4);
    let y = NaN;

    if (t >= 0 && t < 15) {
      y = L[bar][Math.floor(2 * tau)];
    } else if (t >= 16 && v < 0.27) {
      y = 30 * Math.exp(-12 * v) + 24 * Math.exp(-40 * v) - 30;
    } else if (t >= 16 && v >= 0.3) {
      const octaveLift = Math.floor(4 * tau) === 9 && t < 28 ? 12 : 0;
      y = D[bar] + octaveLift + 1.5 * Math.sin(76 * Math.PI * x);
    }

    if (t < 30.75) {
      for (let j = 0; j < SIDECHAIN.length; j += 1) {
        const age = t - 16 - SIDECHAIN[j];
        const length = j === SIDECHAIN.length - 1 ? 0.6 : 0.3;
        if (age >= 0 && age < length) return NaN;
      }
    }
    return y;
  }

  function pitchImpacts(i) {
    const x = i / SR / BEAT;
    for (let j = 0; j < IMPACTS.length; j += 1) {
      const event = IMPACTS[j];
      const age = x - 20 - event;
      const nominalLength = event >= 0 && event < 14 ? 0.3 : 0.6;
      const nextGap = j + 1 < IMPACTS.length ? IMPACTS[j + 1] - event : Infinity;
      const length = Math.min(nominalLength, nextGap);
      if (age >= 0 && age < length) {
        return 47 * Math.exp(-22 * age)
          - 23
          + 9 * Math.exp(-12 * age) * Math.sin(320 * Math.PI * x);
      }
    }
    return NaN;
  }

  function pitchPercussion(i) {
    const x = i / SR / BEAT;
    const t = x - 4;
    if (t < 16) return NaN;

    const position = frac(t);
    if (position >= 0.06 && position < 0.27) {
      return 9.7 + 90 * position * position;
    }
    if (position >= 0.5 && position < 0.72) {
      return 38 + 9 * Math.sin(700 * Math.PI * t);
    }
    return NaN;
  }

  function evaluate(i) {
    const index = Math.trunc(Number(i));
    if (!Number.isFinite(index) || index < 0 || index >= N) return null;
    return {
      y1: pitchIntro(index),
      y2: CHORD_OFFSETS.map((h) => pitchChords(index, h)),
      y3: pitchMelody(index),
      y4: pitchBass(index),
      y5: pitchImpacts(index),
      y6: pitchPercussion(index)
    };
  }

  function yieldToBrowser() {
    return new Promise((resolve) => window.setTimeout(resolve, 0));
  }

  async function addSawLayer(mix, pitchAt, weight) {
    const raw = new Float64Array(N);
    const active = new Uint8Array(N);
    let phase = 0;

    for (let start = 0; start < N; start += CHUNK_SIZE) {
      const end = Math.min(N, start + CHUNK_SIZE);
      for (let i = start; i < end; i += 1) {
        const y = pitchAt(i);
        const on = Number.isFinite(y);
        const frequency = hzFromSemitones(on ? y : 0);
        const dt = frequency / SR;

        phase = mod(phase + dt, 1);
        let wave = 2 * phase - 1;

        // PolyBLEP correction at both sawtooth discontinuities.
        if (phase < dt) {
          const z = phase / dt;
          wave -= z + z - z * z - 1;
        }
        if (phase > 1 - dt) {
          const z = (phase - 1) / dt;
          wave -= z * z + z + z + 1;
        }

        raw[i] = wave;
        active[i] = on ? 1 : 0;
      }
      if (end < N) await yieldToBrowser();
    }

    // Match np.convolve(on, ones(90)/90, "same"):
    // the centered 90-sample window spans i-45 through i+44.
    let activeInWindow = 0;
    for (let j = 0; j < 45; j += 1) activeInWindow += active[j];

    for (let start = 0; start < N; start += CHUNK_SIZE) {
      const end = Math.min(N, start + CHUNK_SIZE);
      for (let i = start; i < end; i += 1) {
        if (active[i]) mix[i] += raw[i] * (activeInWindow / 90) * weight;
        if (i - 45 >= 0) activeInWindow -= active[i - 45];
        if (i + 45 < N) activeInWindow += active[i + 45];
      }
      if (end < N) await yieldToBrowser();
    }
  }

  async function renderReferenceBuffer() {
    const mix = new Float64Array(N);

    await addSawLayer(mix, pitchIntro, 0.35);
    for (const h of CHORD_OFFSETS) {
      await addSawLayer(mix, (i) => pitchChords(i, h), 0.14);
    }
    await addSawLayer(mix, pitchMelody, 0.18);
    await addSawLayer(mix, pitchBass, 0.35);
    await addSawLayer(mix, pitchImpacts, 0.45);
    await addSawLayer(mix, pitchPercussion, 0.2);

    let peak = 0;
    for (let i = 0; i < N; i += 1) {
      mix[i] = Math.tanh(1.3 * mix[i]);
      peak = Math.max(peak, Math.abs(mix[i]));
    }
    if (!Number.isFinite(peak) || peak <= 0) {
      throw new Error("The AURA renderer produced an empty audio signal.");
    }

    const buffer = A.ctx.createBuffer(1, N, SR);
    const channel = buffer.getChannelData(0);
    const normalization = 0.9 / peak;
    for (let i = 0; i < N; i += 1) channel[i] = mix[i] * normalization;
    return buffer;
  }

  function init() {
    if (A.ctx) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw new Error("Web Audio is not supported by this browser.");

    A.ctx = new Context();
    A.master = A.ctx.createGain();
    A.master.gain.setValueAtTime(A.volume, A.ctx.currentTime);

    A.analyser = A.ctx.createAnalyser();
    A.analyser.fftSize = 2048;
    A.analyser.smoothingTimeConstant = 0.78;

    A.master.connect(A.analyser);
    A.analyser.connect(A.ctx.destination);
  }

  function elapsed() {
    if (!A.ctx || !A.playing) return A.offset;
    return Math.min(DURATION, A.offset + (A.ctx.currentTime - A.startedAt));
  }

  async function play() {
    if (A.playing) return;
    if (A.preparing) throw new Error("AURA audio is already being rendered.");

    init();
    await A.ctx.resume();

    if (!A.buffer) {
      A.preparing = true;
      try {
        A.buffer = await renderReferenceBuffer();
      } finally {
        A.preparing = false;
      }
    }

    await A.ctx.resume();
    if (A.offset >= DURATION) A.offset = 0;

    const source = A.ctx.createBufferSource();
    source.buffer = A.buffer;
    source.connect(A.master);
    source.onended = () => {
      if (A.source !== source) return;
      A.source = null;
      A.playing = false;
      A.offset = 0;
      source.disconnect();
      document.dispatchEvent(new Event("aura-audio-ended"));
    };

    A.source = source;
    A.startedAt = A.ctx.currentTime;
    A.playing = true;
    source.start(0, A.offset);
  }

  function pause() {
    if (!A.playing || !A.ctx) return;

    A.offset = elapsed();
    A.playing = false;

    const source = A.source;
    A.source = null;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch (error) {
        console.warn("AURA source was already stopped.", error);
      }
      source.disconnect();
    }
    A.ctx.suspend().catch((error) => console.warn("Could not suspend AURA audio.", error));
  }

  function setVolume(value) {
    const volume = Number(value);
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) return;
    A.volume = volume;
    if (A.master && A.ctx) {
      A.master.gain.setTargetAtTime(volume, A.ctx.currentTime, 0.025);
    }
  }

  window.AuraAudio = {
    play,
    pause,
    setVolume,
    elapsed,
    evaluate,
    get playing() { return A.playing; },
    get preparing() { return A.preparing; },
    get analyser() { return A.analyser; },
    get duration() { return DURATION; }
  };
})();