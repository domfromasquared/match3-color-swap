# Color Swap Duel

A match-three game with 3D cut gems, a 30-stage campaign, AI duels and online 1v1.

## Run it

```bash
npm install
npm start
```

Open http://localhost:3000. Set `PORT` to use another port. There is no build step.

## What's in it

- **Campaign:** five realms, 30 stages, up to three stars each. Every sixth stage is a duel with the realm's guardian.
- **Duels:** five AI rivals who play a real board under your rules, shown live beside yours.
- **Play a friend:** create a room and share the six-letter code. Both players get the same starting board and the same falling gems.
- **Solo runs:** high score, score race or cargo run, with personal bests.
- **Power gems:** four in a row makes a Beam, an L or T makes a Nova, five in a row makes a Prism. Swap two together to fuse them.
- **Spells:** breaking gems charges Ember, Tempest, Prism and, in duels, Frost.
- **Controls:** drag or tap; or arrow keys and Enter, 1–4 for spells, H for a hint, Escape to pause, M to mute.

Progress and settings are saved in the browser.

## Code map

| Path | What it does |
| --- | --- |
| `src/core/` | Rules, AI and stage list. No graphics, so it also runs in Node |
| `src/render/` | 3D stage, gem cutting, shaders and effects |
| `src/session.js` | One play-through: turns, timers, winning and losing |
| `src/main.js`, `src/hud.js` | Screens, input and the in-game display |
| `src/audio.js` | Music and effects, all synthesised |
| `src/net.js`, `server/` | Online rooms over WebSocket |
| `vendor/` | three.js and fonts, with their licences |

Stages live in `src/core/levels.js`. After changing one, run `npm run balance` to see how often a mid-skill bot clears it.

## Tests

```bash
npm test
```

## Hosting

The live game runs at https://match3-color-swap.onrender.com. Copies on Vercel and GitHub Pages only serve files, so `src/net.js` points their online play at that server. If it moves, change the address there.

Any Node host that supports WebSockets works; the start command is `npm start`. Rooms are held in memory, so run a single instance. Scores in online play are reported by each player's browser, which is fine between friends but not cheat-proof.
