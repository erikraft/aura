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
No MP3, OGG or WAV file is downloaded or streamed. The browser synthesizes notes with the Web Audio API and visualizes the actual output. The reference omits the K/M/L/d lookup values, k index, complete definitions of u/v/w and a unique curve-to-pitch mapping. The live player is a separate 84 BPM Web Audio interpretation using triangle/sine oscillators. The 90 BPM sawtooth/polyBLEP Python renderer is documented as a reconstruction of the supplied reference audio, not as the live player's current synthesis engine.

## Consent and ads
The cookie UI reuses the main ErikrafT site CSS and `ek-pixel-switch`. It contains essential storage and Google AdSense only—no Analytics category or provider. AdSense is preselected in the dialog but is not loaded until the visitor explicitly accepts or saves the enabled choice. Configure a Google-certified CMP where required by Google.

The design CSS, cookie CSS, favicon, logo, language flags, cookie icon and font are reused from `erikraft/site`.
