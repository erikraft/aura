(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const canvas = $("aura-visualizer");
  if (!canvas) return;

  const context = canvas.getContext("2d");
  const colors = ["#edc95f", "#71e6a0", "#b894ed", "#66c9ec", "#ee6975", "#efa36c"];
  const button = $("audio-play");
  const buttonLabel = button.querySelector("span");
  const status = $("audio-status");
  let width = 0;
  let height = 0;

  function isEnglish() {
    return (document.documentElement.lang || "").toLowerCase().startsWith("en");
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function update(on) {
    const label = isEnglish() ? (on ? "Pause" : "Play") : (on ? "Pausar" : "Reproduzir");
    buttonLabel.textContent = label;
    button.setAttribute("aria-label", label);
    $("audio-play-icon").className = on ? "fa-solid fa-pause" : "fa-solid fa-play";
    status.textContent = isEnglish() ? (on ? "● PLAYING" : "● PAUSED") : (on ? "● TOCANDO" : "● PAUSADO");
    status.classList.toggle("is-playing", on);
    status.classList.remove("is-preparing");
  }

  function setPreparing(on) {
    button.disabled = on;
    button.setAttribute("aria-busy", String(on));
    if (!on) {
      status.classList.remove("is-preparing");
      return;
    }
    buttonLabel.textContent = isEnglish() ? "Rendering audio…" : "Gerando áudio…";
    button.setAttribute("aria-label", buttonLabel.textContent);
    status.textContent = isEnglish() ? "● RENDERING" : "● GERANDO";
    status.classList.remove("is-playing");
    status.classList.add("is-preparing");
  }

  function draw() {
    context.clearRect(0, 0, width, height);
    context.strokeStyle = "rgba(184,176,188,.16)";
    for (let i = 1; i < 5; i += 1) {
      const y = height * i / 5;
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }

    const analyser = window.AuraAudio?.analyser;
    if (analyser && window.AuraAudio.playing) {
      const values = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(values);
      const liveGradient = context.createLinearGradient(0, 0, width, 0);
      colors.forEach((color, index) => {
        liveGradient.addColorStop(index / (colors.length - 1), color);
      });
      context.strokeStyle = liveGradient;
      context.lineWidth = 2.6;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.shadowColor = liveGradient;
      context.shadowBlur = 10;
      context.beginPath();
      values.forEach((value, i) => {
        const x = i / (values.length - 1) * width;
        const y = height / 2 + (value - 128) / 128 * height * 0.36;
        if (i === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.stroke();
      context.shadowBlur = 0;
    } else {
      colors.forEach((color, index) => {
        context.beginPath();
        context.strokeStyle = color;
        context.globalAlpha = 0.48;
        for (let x = 0; x < width; x += 1) {
          const y = height / 2
            + Math.sin(x * 0.012 + index * 0.75)
            * Math.sin(x * 0.0035 + index * 0.4)
            * height * 0.19;
          if (x === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.stroke();
      });
      context.globalAlpha = 1;
    }

    if (window.AuraAudio) {
      const seconds = AuraAudio.elapsed();
      $("audio-elapsed").textContent =
        String(Math.floor(seconds / 60)).padStart(2, "0") + ":" +
        String(Math.floor(seconds % 60)).padStart(2, "0");
    }
    requestAnimationFrame(draw);
  }

  button.addEventListener("click", async () => {
    if (window.AuraAudio.playing) {
      window.AuraAudio.pause();
      update(false);
      return;
    }

    setPreparing(true);
    try {
      await window.AuraAudio.play();
      update(true);
    } catch (error) {
      update(false);
      status.textContent = isEnglish() ? "● AUDIO ERROR" : "● ERRO DE ÁUDIO";
      status.classList.remove("is-playing", "is-preparing");
      console.error("AURA playback failed.", error);
    } finally {
      setPreparing(false);
    }
  });

  $("audio-volume").addEventListener("input", (event) => {
    window.AuraAudio.setVolume(event.target.value);
  });

  document.addEventListener("aura-audio-ended", () => update(false));
  window.addEventListener("resize", resize);
  resize();
  draw();
})();