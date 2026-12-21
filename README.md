# robmcelhinney.com personal site

Minimal React + Vite personal portfolio site.

## Scripts

- `npm run dev` starts the local Vite dev server.
- `npm run build` builds production assets into `dist/`.
- `npm run preview` previews the production build locally.
- `npm run deploy` publishes `dist/` with `gh-pages`.

## Add a game

Put the game's `index.html` and its assets in `public/games/<slug>/`. Use relative paths for its assets so they load from that folder. Add the title, URL (`./games/<slug>/index.html`), and English and Chinese descriptions to the `games` list in `src/components/App.js`. Include `index.html` so the link also works on the Vite dev server.
