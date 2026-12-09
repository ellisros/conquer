# CONQUER

A real-time country-conquest game for the browser, inspired by the pace and presentation of Roblox WarFront. The world is a 2064×1090 pixel-art map where **every pixel is a unit of territory**. Start with a small patch, expand, build an economy and out-fight AI countries until you hold 40% of the land.

Everything runs client-side. No accounts, no backend. Saves live in `localStorage`.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # simulation, world and AI tests (Vitest)
npm run build      # static site in dist/
npm run maps       # regenerate src/data/worlds/*.json from Natural Earth
```

`.github/workflows/deploy.yml` publishes to GitHub Pages on every push to `main`.

## How to play

- **Start:** after setup the match opens in a spawn phase: click any free land to place your starting disc (click again to move it), then press Start. Up to 200 AI countries begin as small pixel discs spread over every continent.
- **Map:** wheel/pinch to zoom down to single pixels, drag to pan. Click a tile for owner info, click a building for its panel. AI countries are fictional and generated each match; yours is called **You**. Most land starts unclaimed.
- **Attack:** click unclaimed land or a rival and troops march at once; click again to reinforce. Right-click or long-press inspects instead. The *Send* slider sets how much of your army goes. Troops capture pixels outward from your border in a clean wave; captured land glows briefly in your colour. Enemy land costs far more than empty land, and both sides lose soldiers (casualties come out of population). Each front shows as a pill above the dock: click it to fly there, `×` to retreat the survivors. Rivals leave you alone for a short peace window at the start (180/90/60/30 s by difficulty).
- **Boats:** land you can't walk to is invaded by sea. A troop boat sails from your nearest coast, lands, and opens a front. You get 2 boats plus 1 per Port.
- **Army and economy:** population is your strength. The *Army* slider sets how much of it serves: troops train toward that target, everyone else works and pays gold. A war footing trains faster but earns less. Gold buys buildings and, in a pinch, mercenaries (expensive, capped by population).
- **Diplomacy:** propose a peace treaty from a rival's panel: no attacks either way for 180 s. Acceptance depends on your army, their other wars and their temperament. Rivals losing to you may offer peace (accept or decline from the card). Treaties can be broken, at a cost in trust; strong warlords sometimes break them too.
- **Awareness:** minimap (`M`, wide screens), red edge arrows for off-screen attacks and boats heading for you.
- **Encirclement:** a landlocked pocket surrounded by one country surrenders to it all at once. Small enclaves of a rival collapse the same way.
- **Progress:** three objectives at a time pay gold. Your share of the world sets your rank (Settlement, Province, Kingdom, Empire, Great Power, Superpower), each paying a bonus. Destroying a country hands you its treasury. Career achievements are kept on the main menu.
- **AI personalities:** warlords, builders, traders, turtles and opportunists. Select a country to see its temperament and whether your strike force outnumbers it.
- **Buildings** (bottom bar or `C` `F` `P` `D` `B` `A` `S`, then click your land; `Esc` cancels):
  - **City:** raises max population.
  - **Factory:** gold income (with upkeep) and builds animated **railroads** to nearby cities, ports and factories. Intact rail links speed up troop recovery and conquest. Cutting a line (enemy takes the land under it) breaks the link.
  - **Port:** coast only. Sends trade ships to other ports, paying gold on arrival (more for foreign ports and long routes; the partner earns a share). More ports mean more simultaneous routes. Ports also let your troops land on other landmasses.
  - **Defence post:** guards a radius (shown when selected). Attackers pay more per pixel inside it, and the post fires projectiles at nearby invaders, recapturing a few pixels at limited intervals. Neighbouring posts support each other.
  - **Barracks:** trains troops faster (stacks up to a cap).
  - **Air defence:** shoots at enemy missiles aimed inside its radius, then reloads. Bigger warheads are harder to hit; overlapping sites back each other up.
  - **Missile silo:** launches strategic weapons; reloads after each launch, more silos mean more launches.
- **Missiles** (dock or `Q` `E` `R` with a silo, then click any target): *missile strike* (kills troops, buildings, mauls armies; land stays), *atom bomb* and *hydrogen bomb* (burn the area back to unclaimed, radioactive land that can't be absorbed by encirclement until the fallout fades). Missiles fly visibly; the target gets a siren and a marker. Big AI powers build silos and air defence mid-game (none on Easy early, more on Hard/Expert).
- **Win:** 40% of all land, or be the last country standing.
- **Keys:** `Q`/`E`/`R` arm a missile, `Space` pause, `1`-`4` speed, `Tab` stats, `Esc` cancel/menu, `+`/`-` zoom, `H` find my country, `M` minimap, `Delete` demolish selected building.
- **Sound:** synthesised effects and a quiet generative score (Web Audio, no files). Volumes and mute are in the gear menu and persist.

## Worlds

Earth (2064×1090, real coastlines in Miller projection), Europe, North America, Asia (same pixel density, rasterised from Natural Earth) and a seeded random world. Because coastlines are real, continent sizes follow real geography.

## Layout

```
scripts/build-worlds.ts   Natural Earth -> src/data/worlds/*.json (RLE land masks)
src/world/                world loading, landmass labelling, ocean navigation grid, random world generator
src/sim/                  pure simulation: territory + edge lists, pixel attacks, boats, diplomacy, encirclement, economy, goals/ranks, buildings, rails, trade, AI, saves, balance, tests
src/render/               canvas renderer: tinted territory over terrain with solid borders, inscribed-radius labels, overlays for buildings/rails/boats/fronts/VFX
src/game/                 match controller (fixed-step loop, selection, actions, banners), saves, achievements
src/audio/                Web Audio synth: effects and ambient music
src/ui/                   React screens and HUD (Tailwind)
```

Performance notes: ownership is a single `Uint8Array`; every change goes through `setOwner`, which keeps per-country border lists current and queues the pixel for the renderer. Attacks use a priority-queue frontier over border pixels, so no code scans the whole map per tick. The renderer repaints only changed 64px tiles and draws everything onto one canvas. No DOM element per pixel.

The simulation has no DOM or React dependency, which makes saves and headless AI-vs-AI test matches simple. All tuning numbers are in `src/sim/balance.ts`.

## Credits

Land shapes: [Natural Earth](https://www.naturalearthdata.com/) via `world-atlas`. Font: Montserrat (OFL). Gameplay inspired by Roblox WarFront; this is an independent project with original code and no WarFront assets.
