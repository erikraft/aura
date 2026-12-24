# AURA — ErikrafT

Static mathematical-sound experiment for GitHub Pages.

## GitHub Pages
Publish the repository root from `main` in Settings → Pages. The existing `CNAME` identifies `aura.erikraft.com`. No build step, Vercel function, server or backend is required.

## Clean URLs
- Home: `/`
- Privacy: `/privacy/`
- Terms: `/terms/`
- Audio reconstruction guide: `/como-o-som-e-gerado/`
- English home: `/en/`
- English privacy: `/en/privacy/`
- English terms: `/en/terms/`
- English audio reconstruction guide: `/en/como-o-som-e-gerado/`

Legal pages use folder `index.html` files, which GitHub Pages serves without an `.html` suffix. Legacy `.html` pages redirect to the clean URLs.

## Audio
No MP3, OGG or WAV file is downloaded or streamed. The browser synthesizes notes with the Web Audio API and visualizes the actual output. The reference omits the K/M/L/d lookup values, k index, complete definitions of u/v/w and a unique curve-to-pitch mapping. The live player executes the six-layer reference reconstruction locally in the browser: 90 BPM, 44.1 kHz, semitone-to-frequency conversion, polyBLEP sawtooth voices, a 90-sample anti-click envelope, the supplied layer mix weights, tanh saturation and peak normalization. The Python/NumPy/SciPy file in `assets/docs/` is the reference implementation of the same reconstruction; the browser runs a JavaScript translation and does not fetch a pre-rendered audio file.

## AURA Laboratory
- Portuguese: `/laboratorio/` and `/br/laboratorio/`
- English: `/en/laboratorio/`
- Audio upload is browser-local. The original media is played from its original Blob URL; decoded PCM is measured and displayed as a waveform, average spectrum and sampled STFT spectrogram. No filtering, normalization, resampling, time stretching or pitch shifting is applied to playback.
- The mathematical model is the discrete-time signal `x_c[n]` plus a Short-Time Fourier Transform. This represents arbitrary decodable sound, including speech, without claiming that a short analytic formula can reproduce every recording.
- The generated Python script references the uploaded filename, makes a byte-for-byte copy with `shutil.copy2`, then analyzes decoded PCM with Librosa, NumPy, SciPy and Matplotlib. The visitor must keep the original audio beside the copied/downloaded script. Python is not executed by the site.
- The calculator uses a restricted parser and an allowlist of real-valued operators, constants and functions. It does not evaluate user input through `eval` or execute arbitrary JavaScript.
- Browser upload limits: 30 MiB, 5 minutes, and 18 million decoded channel samples. Actual codec support depends on the visitor's browser audio decoder.

## Consent and ads
The cookie UI reuses the main ErikrafT site CSS and `ek-pixel-switch`. It contains essential storage and Google AdSense only—no Analytics category or provider. AdSense is preselected in the dialog but is not loaded until the visitor explicitly accepts or saves the enabled choice. Configure a Google-certified CMP where required by Google.

The design CSS, cookie CSS, favicon, logo, language flags, cookie icon and font are reused from `erikraft/site`.
