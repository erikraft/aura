(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const MAX_FILE_BYTES = 30 * 1024 * 1024;
  const MAX_DURATION_SECONDS = 300;
  const MAX_DECODED_SAMPLES = 18_000_000;
  const FFT_SIZE = 2048;
  const FFT_BINS = FFT_SIZE / 2 + 1;
  const MAX_STFT_FRAMES = 480;
  const ALLOWED_EXTENSIONS = new Set([
    "aac", "aif", "aiff", "flac", "m4a", "mp3", "oga", "ogg", "opus", "wav", "weba", "webm"
  ]);

  const state = {
    file: null,
    objectUrl: null,
    audioBuffer: null,
    processing: false,
    pythonSource: "",
    lastMathPython: "",
    analysisResult: null,
    reconstructedBlob: null,
    reconstructedUrl: null,
    selectionToken: 0
  };

  let originalPlayer = null;
  let reconstructedPlayer = null;

  const isEnglish = () => (document.documentElement.lang || "pt-BR").toLowerCase().startsWith("en");
  const t = (pt, en) => isEnglish() ? en : pt;

  function notice(element, message, kind = "info") {
    if (!element) return;
    element.textContent = message;
    element.hidden = !message;
    element.dataset.kind = kind;
  }

  function formatNumber(value, digits = 4) {
    return new Intl.NumberFormat(isEnglish() ? "en-US" : "pt-BR", {
      maximumFractionDigits: digits,
      maximumSignificantDigits: 8
    }).format(value);
  }

  function formatDuration(seconds) {
    const whole = Math.floor(seconds);
    return String(Math.floor(whole / 60)).padStart(2, "0") + ":" +
      String(whole % 60).padStart(2, "0");
  }

  function formatBytes(bytes) {
    return bytes < 1024 * 1024
      ? formatNumber(bytes / 1024, 1) + " KB"
      : formatNumber(bytes / (1024 * 1024), 1) + " MB";
  }

  function getExtension(name) {
    const dot = name.lastIndexOf(".");
    return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  }

  function nextPaint() {
    return new Promise((resolve) => requestAnimationFrame(resolve));
  }

  function fftInPlace(real, imaginary) {
    const length = real.length;
    if (length < 2 || (length & (length - 1)) !== 0) {
      throw new Error("FFT length must be a power of two.");
    }

    let reversed = 0;
    for (let index = 1; index < length; index += 1) {
      let bit = length >> 1;
      while (reversed & bit) {
        reversed ^= bit;
        bit >>= 1;
      }
      reversed ^= bit;
      if (index < reversed) {
        [real[index], real[reversed]] = [real[reversed], real[index]];
        [imaginary[index], imaginary[reversed]] = [imaginary[reversed], imaginary[index]];
      }
    }

    for (let size = 2; size <= length; size <<= 1) {
      const half = size >> 1;
      const angle = -2 * Math.PI / size;
      const stepReal = Math.cos(angle);
      const stepImaginary = Math.sin(angle);
      for (let start = 0; start < length; start += size) {
        let twiddleReal = 1;
        let twiddleImaginary = 0;
        for (let offset = 0; offset < half; offset += 1) {
          const even = start + offset;
          const odd = even + half;
          const oddReal = real[odd] * twiddleReal - imaginary[odd] * twiddleImaginary;
          const oddImaginary = real[odd] * twiddleImaginary + imaginary[odd] * twiddleReal;
          const evenReal = real[even];
          const evenImaginary = imaginary[even];
          real[even] = evenReal + oddReal;
          imaginary[even] = evenImaginary + oddImaginary;
          real[odd] = evenReal - oddReal;
          imaginary[odd] = evenImaginary - oddImaginary;
          const nextReal = twiddleReal * stepReal - twiddleImaginary * stepImaginary;
          twiddleImaginary = twiddleReal * stepImaginary + twiddleImaginary * stepReal;
          twiddleReal = nextReal;
        }
      }
    }
  }

  async function analyzeStft(channels, sampleRate) {
    const sampleCount = channels[0].length;
    const availableFrames = Math.max(1, Math.floor((sampleCount - FFT_SIZE) / 512) + 1);
    const frameCount = Math.min(MAX_STFT_FRAMES, availableFrames);
    const frameStarts = Array.from({ length: frameCount }, (_, index) => {
      if (frameCount === 1) return 0;
      return Math.round(index * Math.max(0, sampleCount - FFT_SIZE) / (frameCount - 1));
    });
    const window = new Float64Array(FFT_SIZE);
    for (let index = 0; index < FFT_SIZE; index += 1) {
      window[index] = 0.5 - 0.5 * Math.cos(2 * Math.PI * index / (FFT_SIZE - 1));
    }

    const windowSum = window.reduce((sum, value) => sum + value, 0);
    const average = new Float64Array(FFT_BINS);
    const spectrogram = new Float32Array(frameCount * FFT_BINS);
    const real = new Float64Array(FFT_SIZE);
    const imaginary = new Float64Array(FFT_SIZE);
    let processedFrames = 0;

    for (let frame = 0; frame < frameCount; frame += 1) {
      const start = frameStarts[frame];
      const frameMagnitudes = new Float64Array(FFT_BINS);

      for (let channel = 0; channel < channels.length; channel += 1) {
        const samples = channels[channel];
        real.fill(0);
        imaginary.fill(0);
        for (let index = 0; index < FFT_SIZE; index += 1) {
          real[index] = (samples[start + index] || 0) * window[index];
        }
        fftInPlace(real, imaginary);
        for (let bin = 0; bin < FFT_BINS; bin += 1) {
          const oneSidedScale = bin === 0 || bin === FFT_SIZE / 2
            ? 1 / windowSum
            : 2 / windowSum;
          const magnitude = Math.hypot(real[bin], imaginary[bin]) * oneSidedScale;
          frameMagnitudes[bin] += magnitude / channels.length;
        }
      }

      for (let bin = 0; bin < FFT_BINS; bin += 1) {
        const value = frameMagnitudes[bin];
        average[bin] += value / frameCount;
        spectrogram[frame * FFT_BINS + bin] = value;
      }
      processedFrames += 1;
      if ((processedFrames & 7) === 0) await nextPaint();
    }

    const frequencies = Float64Array.from({ length: FFT_BINS }, (_, bin) => bin * sampleRate / FFT_SIZE);
    const frameTimes = Float64Array.from(frameStarts, (start) => (start + FFT_SIZE / 2) / sampleRate);
    return { average, spectrogram, frequencies, frameTimes, frameCount };
  }

  async function measureSignal(buffer) {
    const channels = Array.from(
      { length: buffer.numberOfChannels },
      (_, channel) => buffer.getChannelData(channel)
    );
    let peak = 0;
    let squareSum = 0;
    let sampleCount = 0;

    for (const samples of channels) {
      for (let start = 0; start < samples.length; start += 262144) {
        const end = Math.min(samples.length, start + 262144);
        for (let index = start; index < end; index += 1) {
          const value = samples[index];
          peak = Math.max(peak, Math.abs(value));
          squareSum += value * value;
        }
        sampleCount += end - start;
        await nextPaint();
      }
    }

    const rms = Math.sqrt(squareSum / Math.max(1, sampleCount));
    const spectrum = await analyzeStft(channels, buffer.sampleRate);
    return {
      channels,
      sampleRate: buffer.sampleRate,
      duration: buffer.duration,
      sampleCount,
      peak,
      rms,
      ...spectrum
    };
  }

  function findSpectralPeaks(average, frequencies) {
    const peaks = [];
    let maximum = 0;
    for (let index = 1; index < average.length - 1; index += 1) {
      if (frequencies[index] < 20) continue;
      maximum = Math.max(maximum, average[index]);
    }
    const floor = maximum * 0.012;
    for (let index = 2; index < average.length - 2; index += 1) {
      const value = average[index];
      if (frequencies[index] < 20 || value < floor) continue;
      if (value >= average[index - 1] && value > average[index + 1]) {
        peaks.push({ frequency: frequencies[index], magnitude: value });
      }
    }
    peaks.sort((a, b) => b.magnitude - a.magnitude);
    return peaks.slice(0, 8);
  }

  function drawWaveform(canvas, samples, duration) {
    const context = prepareCanvas(canvas);
    if (!context) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    context.clearRect(0, 0, width, height);
    drawGrid(context, width, height);
    const center = height / 2;
    const columns = Math.max(1, Math.floor(width));
    const step = samples.length / columns;
    context.strokeStyle = "#71e6a0";
    context.lineWidth = 1.1;
    context.beginPath();
    for (let x = 0; x < columns; x += 1) {
      const start = Math.floor(x * step);
      const end = Math.max(start + 1, Math.min(samples.length, Math.floor((x + 1) * step)));
      let low = 1;
      let high = -1;
      for (let index = start; index < end; index += 1) {
        low = Math.min(low, samples[index]);
        high = Math.max(high, samples[index]);
      }
      context.moveTo(x + 0.5, center - high * center * 0.88);
      context.lineTo(x + 0.5, center - low * center * 0.88);
    }
    context.stroke();
    context.fillStyle = "#b8b0bc";
    context.font = "10px monospace";
    context.fillText("0s", 6, height - 7);
    context.fillText(formatDuration(duration), Math.max(6, width - 52), height - 7);
  }

  function drawSpectrum(canvas, average, frequencies, sampleRate) {
    const context = prepareCanvas(canvas);
    if (!context) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    context.clearRect(0, 0, width, height);
    drawGrid(context, width, height);
    const minFrequency = 20;
    const maxFrequency = sampleRate / 2;
    const minLog = Math.log10(minFrequency);
    const maxLog = Math.log10(maxFrequency);
    const maxMagnitude = Math.max(...average);
    const barWidth = Math.max(1, width / Math.min(average.length, 900));
    context.strokeStyle = "#b894ed";
    context.lineWidth = Math.max(1, barWidth * 0.8);
    context.beginPath();
    for (let bin = 1; bin < average.length; bin += 1) {
      const frequency = frequencies[bin];
      if (frequency < minFrequency) continue;
      const x = (Math.log10(frequency) - minLog) / (maxLog - minLog) * width;
      const magnitude = maxMagnitude > 0
        ? Math.log1p(average[bin] * 1000) / Math.log1p(maxMagnitude * 1000)
        : 0;
      const y = height - 8 - magnitude * (height - 24);
      context.moveTo(x, height - 8);
      context.lineTo(x, y);
    }
    context.stroke();
    context.fillStyle = "#b8b0bc";
    context.font = "10px monospace";
    context.fillText("20 Hz", 6, height - 7);
    context.fillText(Math.round(maxFrequency / 1000) + " kHz", Math.max(6, width - 55), height - 7);
  }

  function drawSpectrogram(canvas, spectrum, frequencies, sampleRate, frameCount, duration, channelCount) {
    const context = prepareCanvas(canvas);
    if (!context) return;

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const pixelWidth = canvas.width;
    const pixelHeight = canvas.height;
    const ratio = pixelWidth / Math.max(1, width);
    const image = context.createImageData(pixelWidth, pixelHeight);
    const imageData = image.data;
    const bins = frequencies.length;
    const minFrequency = 20;
    const maxFrequency = sampleRate / 2;
    const minDb = -120;
    const maxDb = 0;
    const margin = { left: 82, right: 82, top: 42, bottom: 54 };
    const plotLeft = Math.round(margin.left * ratio);
    const plotTop = Math.round(margin.top * ratio);
    const plotRight = Math.max(plotLeft + 1, pixelWidth - Math.round(margin.right * ratio));
    const plotBottom = Math.max(plotTop + 1, pixelHeight - Math.round(margin.bottom * ratio));
    const plotWidth = plotRight - plotLeft;
    const plotHeight = plotBottom - plotTop;
    const safeMaxFrequency = Math.max(minFrequency * 1.01, maxFrequency);
    const logRange = Math.log(safeMaxFrequency / minFrequency);
    const palette = [
      [0.00, 0, 0, 0],
      [0.12, 16, 5, 35],
      [0.28, 56, 14, 92],
      [0.45, 119, 25, 115],
      [0.62, 190, 48, 83],
      [0.76, 235, 105, 39],
      [0.88, 252, 181, 54],
      [0.96, 255, 230, 145],
      [1.00, 255, 255, 245]
    ];

    // The canvas is black outside the plot, like a technical spectrogram print.
    for (let index = 3; index < imageData.length; index += 4) imageData[index] = 255;

    const colorForLevel = (level) => {
      let left = palette[0];
      let right = palette[palette.length - 1];
      for (let index = 1; index < palette.length; index += 1) {
        if (level <= palette[index][0]) {
          left = palette[index - 1];
          right = palette[index];
          break;
        }
      }
      const fraction = Math.max(0, Math.min(1,
        (level - left[0]) / Math.max(0.000001, right[0] - left[0])
      ));
      return [
        Math.round(left[1] + (right[1] - left[1]) * fraction),
        Math.round(left[2] + (right[2] - left[2]) * fraction),
        Math.round(left[3] + (right[3] - left[3]) * fraction)
      ];
    };

    const colorCache = Array.from({ length: 121 }, (_, index) => colorForLevel(index / 120));
    const maxBin = Math.max(1, bins - 1);
    const frequencyStep = sampleRate / FFT_SIZE;

    for (let x = 0; x < plotWidth; x += 1) {
      const frame = frameCount > 1
        ? Math.min(frameCount - 1, Math.round(x / Math.max(1, plotWidth - 1) * (frameCount - 1)))
        : 0;
      const frameOffset = frame * bins;
      for (let y = 0; y < plotHeight; y += 1) {
        const normalizedY = y / Math.max(1, plotHeight - 1);
        const frequency = safeMaxFrequency * Math.exp(-normalizedY * logRange);
        const bin = Math.min(maxBin, Math.max(0, Math.round(frequency / frequencyStep)));
        const magnitude = spectrum[frameOffset + bin] || 0;
        const dbfs = magnitude > 0
          ? Math.max(minDb, Math.min(maxDb, 20 * Math.log10(magnitude)))
          : minDb;
        const levelIndex = Math.max(0, Math.min(120, Math.round(dbfs - minDb)));
        const color = colorCache[levelIndex];
        const offset = ((plotTop + y) * pixelWidth + plotLeft + x) * 4;
        imageData[offset] = color[0];
        imageData[offset + 1] = color[1];
        imageData[offset + 2] = color[2];
        imageData[offset + 3] = 255;
      }
    }

    context.putImageData(image, 0, 0);

    context.save();
    context.textBaseline = "middle";
    context.fillStyle = "#f0edf3";
    context.strokeStyle = "rgba(255,255,255,.88)";
    context.lineWidth = 1;
    context.font = "10px monospace";

    const left = plotLeft / ratio;
    const top = plotTop / ratio;
    const plotCssWidth = plotWidth / ratio;
    const plotCssHeight = plotHeight / ratio;
    const right = plotRight / ratio;
    const bottom = plotBottom / ratio;

    // Thin white plot frame and restrained grid lines.
    context.strokeRect(left + 0.5, top + 0.5, plotCssWidth - 1, plotCssHeight - 1);
    context.strokeStyle = "rgba(255,255,255,.2)";
    context.lineWidth = 0.7;

    const frequencyTickCandidates = plotCssHeight < 60
      ? [20, 500, 5000]
      : plotCssHeight < 110
        ? [20, 100, 500, 1000, 5000]
        : [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
    const frequencyTicks = frequencyTickCandidates
      .filter((value) => value >= minFrequency && value < safeMaxFrequency);
    frequencyTicks.push(safeMaxFrequency);
    const uniqueFrequencyTicks = [...new Set(frequencyTicks.map((value) => Math.round(value)))].sort((a, b) => a - b);

    uniqueFrequencyTicks.forEach((frequency) => {
      const y = top + Math.log(safeMaxFrequency / frequency) / logRange * plotCssHeight;
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      const label = frequency >= 1000
        ? (frequency >= 10000 ? (frequency / 1000).toFixed(0) : (frequency / 1000).toFixed(1)) + " kHz"
        : formatNumber(frequency, 0) + " Hz";
      context.textAlign = "right";
      context.fillStyle = "#f0edf3";
      context.fillText(label, left - 8, y);
    });

    // Top-edge time ticks; their positions always span the actual clip duration.
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const timeSteps = plotCssWidth < 320 ? 2 : 4;
    context.textAlign = "center";
    context.fillStyle = "#f0edf3";
    for (let index = 0; index <= timeSteps; index += 1) {
      const x = left + plotCssWidth * index / timeSteps;
      context.strokeStyle = "rgba(255,255,255,.36)";
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x, top + 5);
      context.stroke();
      const seconds = safeDuration * index / timeSteps;
      const stamp = safeDuration >= 60
        ? formatDuration(seconds)
        : seconds.toFixed(2) + "s";
      context.fillText(stamp, x, Math.max(10, top - 15));
    }

    context.fillStyle = "#ffffff";
    context.font = "600 10px monospace";
    context.textAlign = "center";
    context.fillText("TIME", left + plotCssWidth / 2, Math.min(height - 31, bottom + 17));

    context.save();
    context.translate(17, top + plotCssHeight / 2);
    context.rotate(-Math.PI / 2);
    context.fillText("FREQUENCY (Hz)", 0, 0);
    context.restore();

    // dBFS gradient and labels on the right side.
    const barWidth = 9;
    const barX = Math.min(width - 22, right + 23);
    const gradient = context.createLinearGradient(0, top, 0, bottom);
    for (let index = palette.length - 1; index >= 0; index -= 1) {
      const stop = palette[index];
      gradient.addColorStop(1 - stop[0], "rgb(" + stop[1] + "," + stop[2] + "," + stop[3] + ")");
    }
    context.fillStyle = gradient;
    context.fillRect(barX, top, barWidth, plotCssHeight);
    context.strokeStyle = "rgba(255,255,255,.8)";
    context.strokeRect(barX + 0.5, top + 0.5, barWidth - 1, plotCssHeight - 1);
    context.font = "9px monospace";
    context.textAlign = "left";
    context.fillStyle = "#f0edf3";
    const dbStep = plotCssHeight < 60 ? 40 : plotCssHeight < 100 ? 30 : 20;
    for (let db = 0; db >= -120; db -= dbStep) {
      const y = top + (maxDb - db) / (maxDb - minDb) * plotCssHeight;
      context.beginPath();
      context.moveTo(barX + barWidth, y);
      context.lineTo(barX + barWidth + 4, y);
      context.stroke();
      context.fillText(String(db), barX + barWidth + 6, y);
    }
    context.save();
    context.translate(width - 10, top + plotCssHeight / 2);
    context.rotate(Math.PI / 2);
    context.font = "600 10px monospace";
    context.textAlign = "center";
    context.fillText("dBFS", 0, 0);
    context.restore();

    context.font = "8px monospace";
    context.textAlign = "left";
    context.fillStyle = "#c6c0cb";
    context.fillText("CREATED BY AURA LABORATORY", 8, height - 9);
    context.textAlign = "right";
    const channelLabel = channelCount === 1 ? "mono" : channelCount === 2 ? "stereo" : String(channelCount || 0) + " ch";
    context.fillText(Math.round(sampleRate) + " Hz : " + channelLabel, width - 8, height - 9);
    context.restore();
  }

  function prepareCanvas(canvas) {
    if (!canvas) return null;
    const width = Math.max(1, Math.floor(canvas.clientWidth));
    const height = Math.max(1, Math.floor(canvas.clientHeight));
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    return context;
  }

  function drawGrid(context, width, height) {
    context.strokeStyle = "rgba(184,176,188,.12)";
    context.lineWidth = 1;
    context.beginPath();
    for (let index = 1; index < 5; index += 1) {
      const y = height * index / 5;
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    context.stroke();
  }

  function updateAnalysisView(result) {
    $("lab-duration").textContent = formatDuration(result.duration);
    $("lab-sample-rate").textContent = formatNumber(result.sampleRate, 0) + " Hz";
    $("lab-channels").textContent = String(result.channels.length);
    $("lab-sample-count").textContent = formatNumber(result.sampleCount, 0);
    $("lab-rms").textContent = formatNumber(result.rms, 6);
    $("lab-peak").textContent = formatNumber(result.peak, 6);

    const first = result.channels[0];
    $("lab-sample-values").textContent = Array.from(first.slice(0, 12), (value, index) =>
      "x_1[" + index + "] = " + value.toFixed(7)
    ).join("\n");
    $("lab-signal-equation").textContent =
      "x_c[n] = PCM_c[n],  t[n] = n / " + result.sampleRate + " s";
    $("lab-stft-equation").textContent =
      "X_c[m,k] = Σ x_c[mH+r] · w[r] · e^(−j·2π·k·r/" + FFT_SIZE + ")";

    drawWaveform($("lab-waveform"), first, result.duration);
    drawSpectrum($("lab-spectrum"), result.average, result.frequencies, result.sampleRate);
    drawSpectrogram($("lab-spectrogram"), result.spectrogram, result.frequencies, result.sampleRate, result.frameCount, result.duration, result.channels.length);

    const peaks = findSpectralPeaks(result.average, result.frequencies);
    const peakContainer = $("lab-frequency-peaks");
    peakContainer.replaceChildren();
    if (!peaks.length) {
      const empty = document.createElement("span");
      empty.className = "lab-peak-empty";
      empty.textContent = t("Nenhum pico dominante foi detectado.", "No dominant peaks were detected.");
      peakContainer.append(empty);
    } else {
      peaks.forEach((peak) => {
        const item = document.createElement("span");
        item.className = "lab-frequency-chip";
        item.innerHTML = "<strong>" + formatNumber(peak.frequency, 1) + " Hz</strong><small>" +
          t("magnitude", "magnitude") + " " + formatNumber(peak.magnitude, 5) + "</small>";
        peakContainer.append(item);
      });
    }
    if (originalPlayer) originalPlayer.refresh();
    if (reconstructedPlayer) reconstructedPlayer.refresh();
  }

  function makePythonSource(filename) {
    const safeName = JSON.stringify(filename).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    return [
      '"""AURA Laboratory — bit-preserving audio copy and mathematical analysis.',
      "",
      "The source file is copied byte-for-byte. The analysis only reads decoded PCM.",
      "It does not filter, normalize, time-stretch, pitch-shift or overwrite the source.",
      "",
      "Install: python -m pip install numpy scipy matplotlib librosa",
      "For some codecs, install FFmpeg as well. Keep this script beside the source audio.",
      '"""',
      "from pathlib import Path",
      "import shutil",
      "import librosa",
      "import matplotlib.pyplot as plt",
      "import numpy as np",
      "from scipy.signal import find_peaks, stft",
      "",
      "AUDIO_FILE = Path(" + safeName + ")",
      "if not AUDIO_FILE.is_file():",
      '    raise FileNotFoundError(f"Audio not found: {AUDIO_FILE}. Keep it beside this script.")',
      "",
      "# This is a byte-identical copy; it is not re-encoded.",
      'COPY_FILE = AUDIO_FILE.with_name(AUDIO_FILE.stem + "_original_copy" + AUDIO_FILE.suffix)',
      "if COPY_FILE.resolve() != AUDIO_FILE.resolve():",
      "    shutil.copy2(AUDIO_FILE, COPY_FILE)",
      "",
      "# Decode to float PCM for measurement only; keep the source file untouched.",
      "signal, sample_rate = librosa.load(AUDIO_FILE, sr=None, mono=False, dtype=np.float32)",
      "if signal.ndim == 1:",
      "    signal = signal[np.newaxis, :]",
      "channel_count, sample_count = signal.shape",
      "duration = sample_count / sample_rate",
      "time = np.arange(sample_count, dtype=np.float64) / sample_rate",
      "rms = float(np.sqrt(np.mean(np.square(signal, dtype=np.float64))))",
      "peak = float(np.max(np.abs(signal)))",
      "",
      "print(f'Sample rate: {sample_rate} Hz')",
      "print(f'Channels: {channel_count}')",
      "print(f'Duration: {duration:.6f} s')",
      "print(f'RMS: {rms:.8f}; peak: {peak:.8f}')",
      "print(f'Byte-identical source copy: {COPY_FILE}')",
      "print('Discrete signal model: x_c[n] = decoded PCM sample; t[n] = n / sample_rate')",
      "",
      "# STFT per channel; the mean magnitude is only a visualization/measurement.",
      "window_size = min(2048, max(2, sample_count))",
      "hop_size = max(1, window_size // 4)",
      "stft_input = signal if sample_count >= window_size else np.pad(signal, ((0, 0), (0, window_size - sample_count)))",
      "spectra = []",
      "for channel in stft_input:",
      "    frequencies, frame_times, transformed = stft(",
      "        channel, fs=sample_rate, window='hann', nperseg=window_size,",
      "        noverlap=window_size-hop_size, boundary=None, padded=False",
      "    )",
      "    spectra.append(np.abs(transformed))",
      "spectrogram = np.mean(np.stack(spectra, axis=0), axis=0)",
      "mean_spectrum = np.mean(spectrogram, axis=1)",
      "peak_indices, _ = find_peaks(mean_spectrum)",
      "floor = max(1e-9, float(mean_spectrum.max()) * 0.012)",
      "peak_indices = [i for i in peak_indices if frequencies[i] >= 20 and mean_spectrum[i] >= floor]",
      "peak_indices = sorted(peak_indices, key=lambda i: mean_spectrum[i], reverse=True)[:8]",
      "print('Dominant frequency bins (estimates, not guaranteed musical notes):')",
      "for index in peak_indices:",
      "    print(f'  {frequencies[index]:.2f} Hz — magnitude {mean_spectrum[index]:.8f}')",
      "",
      "# Render waveform, mean spectrum and STFT without changing playback samples.",
      "fig, axes = plt.subplots(3, 1, figsize=(13, 11), constrained_layout=True)",
      "stride = max(1, sample_count // 200_000)",
      "axes[0].plot(time[::stride], signal[0, ::stride], linewidth=0.45)",
      "axes[0].set(title='Original decoded waveform — channel 1', xlabel='Time (s)', ylabel='Amplitude')",
      "axes[0].grid(alpha=0.2)",
      "axes[1].plot(frequencies[1:], mean_spectrum[1:], linewidth=0.7, color='#b894ed')",
      "axes[1].set(title='Mean magnitude spectrum', xlabel='Frequency (Hz)', ylabel='Magnitude')",
      "axes[1].set_xscale('log')",
      "axes[1].grid(alpha=0.2)",
      "db = np.clip(20 * np.log10(np.maximum(spectrogram, 1e-6)), -120, 0)",
      "frame_start = float(frame_times[0]) if frame_times.size else 0.0",
      "frame_end = float(frame_times[-1] + (hop_size / sample_rate if frame_times.size > 1 else window_size / sample_rate)) if frame_times.size else max(duration, 1 / sample_rate)",
      "image = axes[2].imshow(db, origin='lower', aspect='auto', extent=(frame_start, frame_end, 0, sample_rate / 2), cmap='magma', vmin=-120, vmax=0)",
      "axes[2].set(title='STFT spectrogram — averaged across channels', xlabel='Time (s)', ylabel='Frequency (Hz)')",
      "if sample_rate / 2 > 20:",
      "    axes[2].set_yscale('log')",
      "    axes[2].set_ylim(20, sample_rate / 2)",
      "fig.colorbar(image, ax=axes[2], label='Magnitude (dBFS)')",
      "plt.show()",
      "print('No playback samples were modified; the original file remains unchanged.')",
      ""
    ].join("\n");
  }

  async function copyText(value) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return;
    }
    const fallback = document.createElement("textarea");
    fallback.value = value;
    fallback.setAttribute("readonly", "");
    fallback.style.position = "fixed";
    fallback.style.opacity = "0";
    document.body.append(fallback);
    fallback.select();
    const copied = document.execCommand("copy");
    fallback.remove();
    if (!copied) throw new Error(t("O navegador não permitiu copiar.", "The browser denied clipboard access."));
  }

  function downloadText(filename, content) {
    const url = URL.createObjectURL(new Blob([content], { type: "text/x-python;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function readAudioDuration(url) {
    return new Promise((resolve) => {
      const probe = document.createElement("audio");
      let settled = false;
      const finish = (duration) => {
        if (settled) return;
        settled = true;
        probe.removeAttribute("src");
        probe.load();
        resolve(Number.isFinite(duration) && duration > 0 ? duration : null);
      };
      probe.preload = "metadata";
      probe.addEventListener("loadedmetadata", () => finish(probe.duration), { once: true });
      probe.addEventListener("error", () => finish(null), { once: true });
      probe.src = url;
      probe.load();
      window.setTimeout(() => finish(null), 4000);
    });
  }


  function createPcmWavBlob(audioBuffer) {
    const channels = audioBuffer.numberOfChannels;
    const frames = audioBuffer.length;
    const bitsPerSample = 16;
    const bytesPerSample = bitsPerSample / 8;
    const blockAlign = channels * bytesPerSample;
    const dataSize = frames * blockAlign;
    if (!channels || !frames || dataSize > 0xFFFFFFFF - 36) {
      throw new Error(t("Não foi possível criar o WAV: tamanho de áudio inválido.", "Could not create WAV: invalid audio size."));
    }

    const bytes = new ArrayBuffer(44 + dataSize);
    const view = new DataView(bytes);
    const writeText = (offset, value) => {
      for (let index = 0; index < value.length; index += 1) {
        view.setUint8(offset + index, value.charCodeAt(index));
      }
    };

    writeText(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeText(8, "WAVE");
    writeText(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, audioBuffer.sampleRate, true);
    view.setUint32(28, audioBuffer.sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeText(36, "data");
    view.setUint32(40, dataSize, true);

    const channelData = Array.from(
      { length: channels },
      (_, channel) => audioBuffer.getChannelData(channel)
    );
    let offset = 44;
    for (let frame = 0; frame < frames; frame += 1) {
      for (let channel = 0; channel < channels; channel += 1) {
        const sample = Math.max(-1, Math.min(1, channelData[channel][frame]));
        const encoded = sample < 0
          ? Math.round(sample * 0x8000)
          : Math.round(sample * 0x7FFF);
        view.setInt16(offset, encoded, true);
        offset += bytesPerSample;
      }
    }

    return new Blob([bytes], { type: "audio/wav" });
  }

  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function drawPlayerWaveform(canvas, samples, currentTime, duration) {
    if (!canvas) return;
    if (samples && samples.length) {
      drawWaveform(canvas, samples, duration);
    } else {
      const context = prepareCanvas(canvas);
      if (!context) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      context.clearRect(0, 0, width, height);
      drawGrid(context, width, height);
    }

    const context = prepareCanvas(canvas);
    if (!context) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
    const x = progress * width;
    context.strokeStyle = "#edc95f";
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(x, 3);
    context.lineTo(x, height - 3);
    context.stroke();
  }

  function wireAudioPlayer(config) {
    const audio = $(config.audioId);
    const button = $(config.buttonId);
    const seek = $(config.seekId);
    const volume = $(config.volumeId);
    const status = $(config.statusId);
    const time = $(config.timeId);
    const canvas = $(config.canvasId);

    const update = () => {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const currentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      const hasSource = Boolean(audio.getAttribute("src"));
      const label = audio.paused
        ? t("Reproduzir", "Play")
        : t("Pausar", "Pause");

      button.disabled = !hasSource;
      button.querySelector("span").textContent = label;
      button.setAttribute("aria-label", label);
      button.querySelector("i").className = audio.paused
        ? "fa-solid fa-play"
        : "fa-solid fa-pause";
      status.textContent = audio.error
        ? t("● ERRO DE ÁUDIO", "● AUDIO ERROR")
        : audio.ended
          ? t("● CONCLUÍDO", "● COMPLETE")
          : audio.paused
            ? t("● PRONTO", "● READY")
            : t("● TOCANDO", "● PLAYING");
      status.classList.toggle("is-playing", !audio.paused && !audio.error);
      time.textContent = formatDuration(currentTime) + " / " + formatDuration(duration);
      seek.value = duration > 0 ? String(Math.round(currentTime / duration * 1000)) : "0";
      seek.disabled = !hasSource || duration <= 0;
      drawPlayerWaveform(
        canvas,
        config.getSamples(),
        currentTime,
        duration || config.getFallbackDuration()
      );
    };

    button.addEventListener("click", () => {
      if (!audio.getAttribute("src")) return;
      if (audio.paused) {
        audio.play().catch((error) => {
          console.error("AURA Laboratory playback failed.", error);
          status.textContent = t("● ERRO DE ÁUDIO", "● AUDIO ERROR");
          status.classList.remove("is-playing");
        });
      } else {
        audio.pause();
      }
    });

    seek.addEventListener("input", () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = audio.duration * (Number(seek.value) / 1000);
      }
    });

    volume.addEventListener("input", () => {
      audio.volume = Math.max(0, Math.min(1, Number(volume.value)));
    });
    audio.volume = Math.max(0, Math.min(1, Number(volume.value)));

    ["loadedmetadata", "durationchange", "timeupdate", "play", "pause", "ended", "error"].forEach((eventName) => {
      audio.addEventListener(eventName, update);
    });

    return {
      setSource(url) {
        audio.pause();
        audio.src = url;
        audio.load();
        update();
      },
      clear() {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        update();
      },
      refresh: update
    };
  }

  function redrawAnalysisCanvases() {
    const result = state.analysisResult;
    if (!result || $("lab-panel-audio").hidden) return;
    drawWaveform($("lab-waveform"), result.channels[0], result.duration);
    drawSpectrum($("lab-spectrum"), result.average, result.frequencies, result.sampleRate);
    drawSpectrogram(
      $("lab-spectrogram"),
      result.spectrogram,
      result.frequencies,
      result.sampleRate,
      result.frameCount,
      result.duration,
      result.channels.length
    );
    if (originalPlayer) originalPlayer.refresh();
    if (reconstructedPlayer) reconstructedPlayer.refresh();
  }


  function updateDropzoneSelection(file, checking = false) {
    const dropzone = $("lab-dropzone");
    if (!dropzone) return;
    const icon = dropzone.querySelector(".lab-upload-icon i");
    const title = dropzone.querySelector("strong");
    const filename = dropzone.querySelector(".lab-dropzone-file");
    const hint = dropzone.querySelector("small");

    if (!file) {
      dropzone.classList.remove("is-selected");
      title.textContent = t("Arraste seu áudio até aqui", "Drop your audio here");
      filename.textContent = t("ou escolha um arquivo no dispositivo", "or choose a file from your device");
      hint.textContent = t(
        "MP3, WAV, OGG, FLAC, M4A e formatos decodificáveis pelo navegador · até 30 MB, 5 minutos e 18 milhões de amostras PCM totais (estéreo/alta taxa pode atingir o limite antes)",
        "MP3, WAV, OGG, FLAC, M4A and browser-decodable formats · up to 30 MB, 5 minutes and 18 million total PCM samples (stereo/high sample rates may reach the limit sooner)"
      );
      dropzone.removeAttribute("aria-label");
      if (icon) icon.className = "fa-solid fa-file-audio";
      return;
    }

    dropzone.classList.add("is-selected");
    title.textContent = checking
      ? t("Arquivo selecionado · verificando", "File selected · checking")
      : t("Áudio selecionado", "Audio selected");
    filename.textContent = file.name;
    hint.textContent = formatBytes(file.size) + " · " + (file.type || t("tipo não identificado", "unknown type")) +
      " · " + t("Clique para substituir o arquivo", "Click to replace this file");
    dropzone.setAttribute("aria-label",
      t("Áudio selecionado: ", "Audio selected: ") + file.name + ". " +
      t("Clique para selecionar outro arquivo.", "Click to choose another file.")
    );
    if (icon) icon.className = checking ? "fa-solid fa-spinner fa-spin" : "fa-solid fa-file-circle-check";
  }

  async function handleAudioFile(file) {
    if (!file || state.processing) return;
    notice($("lab-audio-error"), "");

    const extension = getExtension(file.name);
    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      notice($("lab-audio-error"), t(
        "O arquivo está vazio ou ultrapassa o limite de 30 MB.",
        "The file is empty or exceeds the 30 MB limit."
      ), "error");
      return;
    }
    if (!file.type.startsWith("audio/") && !ALLOWED_EXTENSIONS.has(extension)) {
      notice($("lab-audio-error"), t(
        "Selecione um arquivo de áudio compatível.",
        "Choose a supported audio file."
      ), "error");
      return;
    }

    const selectionToken = ++state.selectionToken;
    updateDropzoneSelection(file, true);
    const nextUrl = URL.createObjectURL(file);
    const metadataDuration = await readAudioDuration(nextUrl);
    if (selectionToken !== state.selectionToken) {
      URL.revokeObjectURL(nextUrl);
      return;
    }
    if (metadataDuration !== null && metadataDuration > MAX_DURATION_SECONDS) {
      URL.revokeObjectURL(nextUrl);
      updateDropzoneSelection(state.file);
      notice($("lab-audio-error"), t(
        "O limite de duração é de 5 minutos.",
        "The duration limit is 5 minutes."
      ), "error");
      return;
    }

    $("lab-audio-results").hidden = true;
    $("lab-analyze-button").disabled = true;
    state.audioBuffer = null;
    state.analysisResult = null;
    state.pythonSource = "";
    if (state.reconstructedUrl) URL.revokeObjectURL(state.reconstructedUrl);
    state.reconstructedUrl = null;
    state.reconstructedBlob = null;
    if (originalPlayer) originalPlayer.clear();
    if (reconstructedPlayer) reconstructedPlayer.clear();
    $("lab-download-reconstructed").disabled = true;
    $("lab-generated-player").hidden = true;
    $("lab-python-state").textContent = t("● AGUARDANDO ANÁLISE", "● WAITING FOR ANALYSIS");
    state.file = file;
    updateDropzoneSelection(file);
    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = nextUrl;
    $("lab-original-audio").src = state.objectUrl;
    $("lab-original-audio").load();
    $("lab-file-name").textContent = file.name;
    $("lab-file-meta").textContent = formatBytes(file.size) + " · " + (file.type || t("tipo não identificado", "unknown type"));
    $("lab-analysis-state").textContent = t("● ARQUIVO SELECIONADO", "● FILE SELECTED");
    $("lab-analyze-button").disabled = false;
  }

  async function analyzeSelectedAudio() {
    if (!state.file || state.processing) return;
    state.processing = true;
    const button = $("lab-analyze-button");
    button.disabled = true;
    button.textContent = t("Analisando…", "Analyzing…");
    $("lab-analysis-state").textContent = t("● ANALISANDO", "● ANALYZING");
    notice($("lab-audio-error"), "");

    let context = null;
    try {
      const bytes = await state.file.arrayBuffer();
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error(t(
        "Este navegador não oferece suporte à decodificação de áudio Web Audio.",
        "This browser does not support Web Audio decoding."
      ));
      context = new AudioContextClass();
      const buffer = await context.decodeAudioData(bytes.slice(0));
      if (buffer.duration > MAX_DURATION_SECONDS) {
        throw new Error(t("O limite de duração é de 5 minutos.", "The duration limit is 5 minutes."));
      }
      if (buffer.length * buffer.numberOfChannels > MAX_DECODED_SAMPLES) {
        throw new Error(t(
          "O áudio decodificado tem amostras demais para o limite seguro deste navegador.",
          "The decoded audio exceeds this browser's safe sample limit."
        ));
      }
      state.audioBuffer = buffer;
      const result = await measureSignal(buffer);
      state.analysisResult = result;

      state.reconstructedBlob = createPcmWavBlob(buffer);
      if (state.reconstructedUrl) URL.revokeObjectURL(state.reconstructedUrl);
      state.reconstructedUrl = URL.createObjectURL(state.reconstructedBlob);

      if (originalPlayer) originalPlayer.setSource(state.objectUrl);
      if (reconstructedPlayer) reconstructedPlayer.setSource(state.reconstructedUrl);
      $("lab-original-title").textContent = state.file.name;
      $("lab-original-meta").textContent = t(
        "Arquivo original · " + formatBytes(state.file.size) + " · sem alterações",
        "Original file · " + formatBytes(state.file.size) + " · untouched"
      );
      $("lab-reconstructed-title").textContent = t("Áudio reconstruído matematicamente", "Mathematically reconstructed audio");
      $("lab-reconstructed-meta").textContent =
        formatNumber(buffer.sampleRate, 0) + " Hz · " + buffer.numberOfChannels + " " +
        t("canal(is) · WAV PCM 16 bits", "channel(s) · 16-bit PCM WAV");
      $("lab-download-reconstructed").disabled = false;
      $("lab-generated-player").hidden = false;

      state.pythonSource = makePythonSource(state.file.name);
      $("lab-python-code").textContent = state.pythonSource;
      $("lab-copy-python").disabled = false;
      $("lab-download-python").disabled = false;
      $("lab-python-state").textContent = t("● SCRIPT GERADO", "● SCRIPT GENERATED");

      $("lab-audio-results").hidden = false;
      $("lab-analysis-state").textContent = t("● ANÁLISE CONCLUÍDA", "● ANALYSIS COMPLETE");
      await nextPaint();
      updateAnalysisView(result);
      await nextPaint();
      $("lab-audio-results").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      console.error("AURA Laboratory audio analysis failed.", error);
      notice($("lab-audio-error"), error && error.message ? error.message : t(
        "Não foi possível decodificar este arquivo. Tente WAV ou outro formato compatível com o navegador.",
        "This file could not be decoded. Try WAV or another format supported by your browser."
      ), "error");
      $("lab-analysis-state").textContent = t("● FALHA NA ANÁLISE", "● ANALYSIS FAILED");
    } finally {
      if (context && context.state !== "closed") {
        try { await context.close(); } catch (error) { console.warn("AudioContext close failed.", error); }
      }
      state.processing = false;
      button.disabled = !state.file;
      button.innerHTML = '<i class="fa-solid fa-wave-square" aria-hidden="true"></i> ' +
        t("Analisar áudio", "Analyze audio");
    }
  }

  function clearAudio() {
    state.selectionToken += 1;
    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    if (state.reconstructedUrl) URL.revokeObjectURL(state.reconstructedUrl);
    state.file = null;
    updateDropzoneSelection(null);
    state.objectUrl = null;
    state.audioBuffer = null;
    state.analysisResult = null;
    state.reconstructedBlob = null;
    state.reconstructedUrl = null;
    state.pythonSource = "";
    if (originalPlayer) originalPlayer.clear();
    if (reconstructedPlayer) reconstructedPlayer.clear();
    $("lab-audio-file").value = "";
    $("lab-generated-player").hidden = true;
    $("lab-download-reconstructed").disabled = true;
    $("lab-audio-results").hidden = true;
    $("lab-analyze-button").disabled = true;
    $("lab-analysis-state").textContent = t("● AGUARDANDO ÁUDIO", "● WAITING FOR AUDIO");
    $("lab-python-code").textContent = t("Envie um áudio para gerar o código Python.", "Upload audio to generate Python code.");
    $("lab-copy-python").disabled = true;
    $("lab-download-python").disabled = true;
    $("lab-python-state").textContent = t("● AGUARDANDO ANÁLISE", "● WAITING FOR ANALYSIS");
    $("lab-python-code").textContent = t("Envie um áudio para gerar o código Python.", "Upload audio to generate Python code.");
    notice($("lab-audio-error"), "");
  }

  class MathParser {
    constructor(expression) {
      if (typeof expression !== "string" || expression.length > 256) {
        throw new Error(t("A expressão deve ter até 256 caracteres.", "The expression must be 256 characters or fewer."));
      }
      this.tokens = this.tokenize(expression);
      this.index = 0;
      if (this.tokens.length > 128) throw new Error(t("A expressão tem tokens demais.", "The expression has too many tokens."));
    }

    tokenize(expression) {
      const tokens = [];
      let cursor = 0;
      while (cursor < expression.length) {
        if (/\s/.test(expression[cursor])) { cursor += 1; continue; }
        const rest = expression.slice(cursor);
        const number = rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
        const name = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/);
        if (number) {
          tokens.push({ type: "number", value: Number(number[0]) });
          cursor += number[0].length;
        } else if (name) {
          tokens.push({ type: "name", value: name[0].toLowerCase() });
          cursor += name[0].length;
        } else if ("+-*/%^(),".includes(expression[cursor])) {
          tokens.push({ type: "symbol", value: expression[cursor] });
          cursor += 1;
        } else {
          throw new Error(t("Caractere inválido na posição ", "Invalid character at position ") + cursor + ".");
        }
      }
      tokens.push({ type: "end", value: "" });
      return tokens;
    }

    peek(value) { return this.tokens[this.index].value === value; }
    take() { return this.tokens[this.index++]; }
    expect(value) {
      if (!this.peek(value)) throw new Error(t("Esperado: ", "Expected: ") + value);
      this.take();
    }

    parse() {
      const node = this.additive(0);
      if (this.tokens[this.index].type !== "end") throw new Error(t("Há conteúdo após o cálculo.", "Unexpected content after the expression."));
      if (!Number.isFinite(node.value)) throw new Error(t("O resultado não é finito.", "The result is not finite."));
      return node;
    }

    additive(depth) {
      this.guardDepth(depth);
      let node = this.multiplicative(depth + 1);
      while (this.peek("+") || this.peek("-")) {
        const operator = this.take().value;
        const right = this.multiplicative(depth + 1);
        node = this.binary(node, right, operator);
      }
      return node;
    }

    multiplicative(depth) {
      this.guardDepth(depth);
      let node = this.unary(depth + 1);
      while (this.peek("*") || this.peek("/") || this.peek("%")) {
        const operator = this.take().value;
        const right = this.unary(depth + 1);
        node = this.binary(node, right, operator);
      }
      return node;
    }

    unary(depth) {
      this.guardDepth(depth);
      if (this.peek("+") || this.peek("-")) {
        const operator = this.take().value;
        const value = this.unary(depth + 1);
        return { value: operator === "-" ? -value.value : value.value, code: (operator === "-" ? "-" : "+") + "(" + value.code + ")" };
      }
      return this.power(depth + 1);
    }

    power(depth) {
      this.guardDepth(depth);
      const left = this.primary(depth + 1);
      if (this.peek("^")) {
        this.take();
        const right = this.unary(depth + 1);
        return this.binary(left, right, "^");
      }
      return left;
    }

    primary(depth) {
      this.guardDepth(depth);
      const token = this.take();
      if (token.type === "number") {
        if (!Number.isFinite(token.value)) throw new Error(t("Número inválido.", "Invalid number."));
        return { value: token.value, code: String(token.value) };
      }
      if (token.value === "(") {
        const node = this.additive(depth + 1);
        this.expect(")");
        return { value: node.value, code: "(" + node.code + ")" };
      }
      if (token.type === "name") {
        const constants = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };
        if (Object.prototype.hasOwnProperty.call(constants, token.value)) {
          const code = token.value === "pi" ? "math.pi" : token.value === "tau" ? "math.tau" : "math.e";
          return { value: constants[token.value], code };
        }
        const functions = {
          sin: { fn: Math.sin, code: "math.sin", min: 1, max: 1 },
          cos: { fn: Math.cos, code: "math.cos", min: 1, max: 1 },
          tan: { fn: Math.tan, code: "math.tan", min: 1, max: 1 },
          sqrt: { fn: Math.sqrt, code: "math.sqrt", min: 1, max: 1 },
          abs: { fn: Math.abs, code: "abs", min: 1, max: 1 },
          exp: { fn: Math.exp, code: "math.exp", min: 1, max: 1 },
          ln: { fn: Math.log, code: "math.log", min: 1, max: 1 },
          log10: { fn: Math.log10, code: "math.log10", min: 1, max: 1 },
          floor: { fn: Math.floor, code: "math.floor", min: 1, max: 1 },
          ceil: { fn: Math.ceil, code: "math.ceil", min: 1, max: 1 },
          min: { fn: Math.min, code: "min", min: 2, max: 8 },
          max: { fn: Math.max, code: "max", min: 2, max: 8 }
        };
        const definition = functions[token.value];
        if (!definition) throw new Error(t("Nome ou função não permitida: ", "Unknown or disallowed name: ") + token.value);
        this.expect("(");
        const args = [];
        if (!this.peek(")")) {
          do {
            args.push(this.additive(depth + 1));
            if (!this.peek(",")) break;
            this.take();
          } while (true);
        }
        this.expect(")");
        if (args.length < definition.min || args.length > definition.max) {
          throw new Error(t("Quantidade de argumentos inválida para ", "Invalid argument count for ") + token.value + ".");
        }
        const value = definition.fn(...args.map((arg) => arg.value));
        const code = definition.code + "(" + args.map((arg) => arg.code).join(", ") + ")";
        if (!Number.isFinite(value)) throw new Error(t("A função gerou um resultado inválido.", "The function produced an invalid result."));
        return { value, code };
      }
      throw new Error(t("Expressão incompleta ou inválida.", "Incomplete or invalid expression."));
    }

    binary(left, right, operator) {
      let value;
      let symbol = operator;
      if (operator === "+") value = left.value + right.value;
      else if (operator === "-") value = left.value - right.value;
      else if (operator === "*") value = left.value * right.value;
      else if (operator === "/") {
        if (right.value === 0) throw new Error(t("Divisão por zero.", "Division by zero."));
        value = left.value / right.value;
      } else if (operator === "%") {
        if (right.value === 0) throw new Error(t("Resto por zero.", "Modulo by zero."));
        value = left.value % right.value;
        return { value, code: "math.fmod(" + left.code + ", " + right.code + ")" };
      } else {
        if (Math.abs(right.value) > 1000) throw new Error(t("Expoente muito grande.", "Exponent is too large."));
        value = Math.pow(left.value, right.value);
        symbol = "**";
      }
      if (!Number.isFinite(value)) throw new Error(t("O resultado não é finito.", "The result is not finite."));
      return { value, code: "(" + left.code + " " + symbol + " " + right.code + ")" };
    }

    guardDepth(depth) {
      if (depth > 32) throw new Error(t("A expressão é muito profunda.", "The expression is too deeply nested."));
    }
  }

  function calculateMath() {
    notice($("lab-math-error"), "");
    $("lab-math-output").hidden = true;
    try {
      const expression = $("lab-math-input").value.trim();
      if (!expression) throw new Error(t("Digite uma expressão matemática.", "Enter a mathematical expression."));
      const result = new MathParser(expression).parse();
      const python = "import math\n\nresult = " + result.code + "\nprint(result)\n";
      state.lastMathPython = python;
      $("lab-math-result").textContent = formatNumber(result.value, 10);
      $("lab-math-result-raw").textContent = result.value.toPrecision(12);
      $("lab-math-python").textContent = python;
      $("lab-math-output").hidden = false;
    } catch (error) {
      notice($("lab-math-error"), error.message || t("Não foi possível calcular.", "Could not calculate."), "error");
    }
  }

  function initializeTabs() {
    document.querySelectorAll("[data-lab-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        const selected = button.dataset.labTab;
        document.querySelectorAll("[data-lab-tab]").forEach((tab) => {
          const active = tab === button;
          tab.classList.toggle("is-active", active);
          tab.setAttribute("aria-selected", String(active));
        });
        document.querySelectorAll("[data-lab-panel]").forEach((panel) => {
          panel.hidden = panel.dataset.labPanel !== selected;
        });
        if (selected === "audio") window.requestAnimationFrame(redrawAnalysisCanvases);
      });
    });
  }

  function initializeUpload() {
    const input = $("lab-audio-file");
    const dropzone = $("lab-dropzone");
    input.addEventListener("change", () => handleAudioFile(input.files && input.files[0]));
    dropzone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        input.click();
      }
    });
    ["dragenter", "dragover"].forEach((eventName) => {
      dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropzone.classList.add("is-dragging");
      });
    });
    ["dragleave", "drop"].forEach((eventName) => {
      dropzone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropzone.classList.remove("is-dragging");
      });
    });
    dropzone.addEventListener("drop", (event) => {
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) handleAudioFile(file);
    });
    $("lab-analyze-button").addEventListener("click", analyzeSelectedAudio);
    $("lab-clear-audio").addEventListener("click", clearAudio);
    $("lab-copy-python").addEventListener("click", async () => {
      try {
        await copyText(state.pythonSource);
        $("lab-copy-python").textContent = t("Código copiado!", "Code copied!");
      } catch (error) {
        notice($("lab-audio-error"), error.message, "error");
      }
    });
    $("lab-download-python").addEventListener("click", () => {
      if (state.pythonSource && state.file) {
        downloadText(state.file.name.replace(/\.[^.]+$/, "") + "-aura-analysis.py", state.pythonSource);
      }
    });
    $("lab-download-reconstructed").addEventListener("click", () => {
      if (state.reconstructedBlob && state.file) {
        downloadBlob(state.file.name.replace(/\.[^.]+$/, "") + "-aura-reconstructed.wav", state.reconstructedBlob);
      }
    });
  }

  function initializeCalculator() {
    $("lab-math-calculate").addEventListener("click", calculateMath);
    $("lab-math-input").addEventListener("keydown", (event) => {
      if (event.key === "Enter") calculateMath();
    });
    document.querySelectorAll("[data-example]").forEach((button) => {
      button.addEventListener("click", () => {
        $("lab-math-input").value = button.dataset.example;
        calculateMath();
      });
    });
    $("lab-copy-math-python").addEventListener("click", async () => {
      try {
        await copyText(state.lastMathPython);
        $("lab-copy-math-python").textContent = t("Copiado!", "Copied!");
      } catch (error) {
        notice($("lab-math-error"), error.message, "error");
      }
    });
  }

  function initialize() {
    if (!$("lab-audio-file") || !$("lab-math-input")) return;
    initializeTabs();
    initializeUpload();
    initializeCalculator();
    originalPlayer = wireAudioPlayer({
      audioId: "lab-original-audio",
      buttonId: "lab-original-play",
      seekId: "lab-original-seek",
      volumeId: "lab-original-volume",
      statusId: "lab-original-status",
      timeId: "lab-original-time",
      canvasId: "lab-original-visualizer",
      getSamples: () => state.audioBuffer ? state.audioBuffer.getChannelData(0) : null,
      getFallbackDuration: () => state.audioBuffer ? state.audioBuffer.duration : 0
    });
    reconstructedPlayer = wireAudioPlayer({
      audioId: "lab-reconstructed-audio",
      buttonId: "lab-reconstructed-play",
      seekId: "lab-reconstructed-seek",
      volumeId: "lab-reconstructed-volume",
      statusId: "lab-reconstructed-status",
      timeId: "lab-reconstructed-time",
      canvasId: "lab-reconstructed-visualizer",
      getSamples: () => state.audioBuffer ? state.audioBuffer.getChannelData(0) : null,
      getFallbackDuration: () => state.audioBuffer ? state.audioBuffer.duration : 0
    });
    let resizeFrame = 0;
    window.addEventListener("resize", () => {
      window.cancelAnimationFrame(resizeFrame);
      resizeFrame = window.requestAnimationFrame(redrawAnalysisCanvases);
    }, { passive: true });
    window.addEventListener("beforeunload", () => {
      if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
      if (state.reconstructedUrl) URL.revokeObjectURL(state.reconstructedUrl);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();