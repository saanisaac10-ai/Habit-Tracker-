# Meowscles

Minimalist iPhone 13 workout habit tracker PWA with a reactive mascot, tactile rotary duration dial, custom cat mood scale, sassy cat validation quotes, coral grid + constellation summaries, and optional Firestore Cloud Sync.

## Files
- `index.html` — Complete self-contained app (all cat artwork embedded so it runs anywhere with zero build step).
- `manifest.json` — PWA manifest for full-screen iOS Home Screen launch.
- `icons/` — `apple-touch-icon.png` (180x180) and `icon-512.png` (512x512) app icons.
- `assets/` — Extracted PNG artwork (`meowscles_cat.png`, `mood_1.png`–`mood_5.png`) for future edits.

## Install on iPhone 13
1. Push this folder to GitHub (enable **Settings → Pages → Deploy from branch `main` / root**), or drag the folder to Netlify Drop / Vercel.
2. Open the live `https://` URL in **Safari** on your iPhone 13.
3. Tap **Share → Add to Home Screen → Add**.

## Optional Cloud Sync
Open **Settings** (top-right) inside the app and enter your Firebase **Project ID** and a personal **Sync Key** to sync logs via Firestore REST API.
