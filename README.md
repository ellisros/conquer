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
- **Progress:** three conquest objectives and one about your nation at a time pay gold. Your share of the world sets your rank (Settlement, Province, Kingdom, Empire, Great Power, Superpower), each paying a bonus. Destroying a country hands you its treasury. 351 career achievements are kept on the main menu.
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
- **More buildings:** farm, market, bank, university, power plant, monument, hospital, fortress, shipyard, war college, radar and arsenal (19 in all). Every building upgrades to level 5.
- **More weapons:** cluster missile, bunker buster, EMP, neutron bomb, firestorm, paratroopers, orbital laser and MIRV (11 in all).
- **Your nation:** 49 technologies in seven branches (`T`), 16 policies with a price each (`N`), 12 spy operations (`O`), and ministers who research, build, upgrade or settle for you (`G`). Past 10% of the world, overextension slows a country down.
- **Alliances:** gifts raise a rival's opinion; a treaty partner who likes you can become an ally and marches when you are attacked. You can also demand tribute or stop trading with someone.
- **World events:** 30 kinds, good and bad, for you and for rivals.
- **Match setup:** 7 modes (classic, blitz, domination, ten minutes, king of the hill, survival, kingslayer), 24 national traits, 30 special rules, 16 scenarios and a daily challenge that is the same for everyone.
- **Win:** depends on the mode. Classic: 40% of all land, or be the last country standing.
- **Map modes** (`V`): countries, relations, strength, wealth, science, traits, terrain.
- **Keys:** the in-game Guide lists all of them, along with every building, weapon, technology, policy, trait, event and rule. It is generated from the tables the game runs on.
- **Sound:** synthesised effects and a quiet generative score (Web Audio, no files). Volumes and mute are in the gear menu and persist.

## Worlds

Earth (2064×1090, real coastlines in Miller projection), Europe, North America, Asia (same pixel density, rasterised from Natural Earth) and seven kinds of generated world (random, Pangaea, archipelago, twin continents, ring, lakes, fjords), each with a seed. Because coastlines are real, continent sizes follow real geography.

## Layout

```
scripts/build-worlds.ts   Natural Earth -> src/data/worlds/*.json (RLE land masks)
src/world/                world loading, landmass labelling, ocean navigation grid, random world generator
src/sim/                  pure simulation: territory + edge lists, pixel attacks, boats, diplomacy, encirclement, economy, goals/ranks, buildings, rails, trade, AI, saves, balance, tests
src/render/               WebGL map layer and canvas overlay: tinted territory over terrain with solid borders, inscribed-radius labels, overlays for buildings/rails/boats/fronts/VFX
src/game/                 match controller (fixed-step loop, selection, actions, banners), saves, achievements
src/audio/                Web Audio synth: effects and ambient music
src/ui/                   React screens and HUD (Tailwind)
```

Performance notes: ownership is a single `Uint8Array`; every change goes through `setOwner`, which keeps per-country border lists current and queues the pixel for the renderer. Attacks use a priority-queue frontier over border pixels, so no code scans the whole map per tick. The map is drawn by a WebGL2 shader that receives only the changed rows; labels, buildings and effects go on a canvas above it. `npm run bench` times the simulation. No DOM element per pixel.

The simulation has no DOM or React dependency, which makes saves and headless AI-vs-AI test matches simple. Tuning numbers are in `src/sim/balance.ts`; technologies, traits, policies, events, rules, modes and scenarios are tables in `src/sim/content.ts`.

## Credits

Land shapes: [Natural Earth](https://www.naturalearthdata.com/) via `world-atlas`. Font: Montserrat (OFL). Gameplay inspired by Roblox WarFront; this is an independent project with original code and no WarFront assets.
