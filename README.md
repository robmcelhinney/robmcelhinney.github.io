# robmcelhinney.com personal site

Minimal React + Vite personal portfolio site.

## Scripts

- `npm run dev` starts the local Vite dev server.
- `npm run build` builds production assets into `build/`.
- `npm run preview` previews the production build locally.
- `npm run deploy` builds the site and publishes `build/` to `master` for GitHub Pages.
- `npm run ipfs` builds the site, pins `build/` to your local IPFS node, and prints the directory CID. It uses the same relative URLs as the GitHub Pages build.

For IPFS, install Kubo and run `ipfs init` once if you haven't initialized a local repository. Open the result at `http://localhost:8080/ipfs/<CID>/` while your Kubo daemon is running.

## Add a game

Put the game's `index.html` and its assets in `public/games/<slug>/`. Use relative paths for its assets so they load from that folder. Add the title, URL (`./games/<slug>/index.html`), and English and Chinese descriptions to the `games` list in `src/components/App.jsx`. Include `index.html` so the link also works on the Vite dev server.
