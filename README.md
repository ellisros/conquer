# CONQUER

A real-time, map-based country conquest game for the browser, inspired by the pace and presentation of Roblox WarFront. Pick a country, out-expand AI empires on a pixel-art world map, and take 60% of it.

Everything runs client-side. No accounts, no backend. Saves live in `localStorage`.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # simulation, map and AI tests (Vitest)
npm run build      # static site in dist/
```

The build uses relative asset paths, so `dist/` works on GitHub Pages, itch.io or any static host. `.github/workflows/deploy.yml` publishes to GitHub Pages on every push to `main` (enable Pages → Source: GitHub Actions in the repo settings).

## How to play

- **Invade:** click a neighbouring enemy or unclaimed country. Your army marches in using the *Send %* slider. Hover first: the tooltip says whether you are sending enough.
- **Combat:** a Lanchester-style exchange. Concentration wins: a force twice the defence wins with most of its troops alive. Sea crossings are 25% weaker. Retreat from the Attacks panel.
- **Economy:** population earns money and feeds your army. Click your own country to build **cities** (more population and income) or **fortify** (stronger defence).
- **Win:** hold 60% of the world (weighted by territory size) or be the last empire standing.
- **Keys:** `Space` pause, `1`-`4` speed, `Tab` stats, `Esc` menu, wheel/pinch zoom, drag to pan.

## Maps

Earth, Europe, North America, Asia (real borders from Natural Earth, rasterised to pixel grids) and a seeded random world. Neighbours come from the pixel borders; island nations are linked across short sea gaps so every map is fully connected.

## Layout

```
scripts/build-maps.ts   Natural Earth -> src/data/maps/*.json (run: npm run maps)
src/maps/               map builder (neighbours, sea links, label anchors), random world generator
src/sim/                pure game simulation: state, step, combat, actions, AI, balance numbers, tests
src/render/mapView.ts   canvas pixel renderer, pan/zoom, picking, invasion arrows
src/game/               match controller (fixed-step loop) and localStorage saves
src/ui/                 React screens and HUD (Tailwind)
```

The simulation has no DOM or React dependency and is fully serialisable, which is what makes saves and headless AI-vs-AI test matches simple. All tuning numbers are in `src/sim/balance.ts`.

## Credits

Country shapes: [Natural Earth](https://www.naturalearthdata.com/) via `world-atlas`; country names via `world-countries`. Font: Montserrat (OFL). Gameplay inspired by Roblox WarFront; this is an independent project with original code and no WarFront assets.
