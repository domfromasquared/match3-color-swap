# match3-color-swap

A mobile-first Match-3 swap game with 1v1 multiplayer rooms (Vercel Functions + Upstash Redis).

## Features
- Touch drag or tap-to-swap
- Only swaps that create a match are allowed
- Cascades + combo multiplier
- Specials: Striped (row/col), Wrapped (3x3), Color Bomb (clear color)
- Cargo objective (not swappable): drop it to bottom for bonus points
- 1v1 Duel: ready up, server-timed round, best score wins, play again forever

---

## Setup

### 1) Create an Upstash Redis database
Get:
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`

### 2) Local dev (recommended)
```bash
npm install
npx vercel dev
