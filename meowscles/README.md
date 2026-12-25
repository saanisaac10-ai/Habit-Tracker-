# Meowscles

A small workout habit tracker for the iPhone home screen, with a judgmental cat. No build step.

## Files
- `index.html`, `styles.css`: the page and its look.
- `js/core.js`: dates, streaks, analysis and merging. No page access, covered by `npm test`.
- `js/sync.js`: keeps the phone and the cloud the same; changes wait on the phone until the cloud confirms them.
- `js/cloud.js`: Google sign-in and Firestore. Field names must match `../firestore.rules`.
- `js/app.js`: the screens. `js/icons.js`, `js/quotes.js`: icons and the cat's opinions.
- `sw.js`: lets the app open without a connection. Add any new file to its `SHELL` list.
- `assets/`, `icons/`: artwork.

Data is stored in the browser under `meowscles_prod_v2`, in the same format as the first version.

## Run it
`npm install`, `npm run dev`, then open http://localhost:3000. `npm test` runs the checks.
