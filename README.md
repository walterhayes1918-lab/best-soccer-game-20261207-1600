# Sunday Derby

[![make.fun bounty](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/walterhayes1918-lab/best-soccer-game-20261207-1600/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/walterhayes1918-lab/best-soccer-game-20261207-1600/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

Sunday Derby is an original top-down 5v5 soccer game: the Ember Foxes host the Harbor Gulls in a 3-minute derby on a striped Sunday-league pitch, with packed stands, paper advertising boards, and a crowd that erupts when the net ripples. Its signature mechanism is charge-and-bend shooting — hold SPACE to fill a power ring, release to strike, then bend the ball in flight with the arrow keys — plus a glowing through-pass lane (hold X) that leads your best-placed teammate.

## How to play

- **Move** — WASD or Arrow keys.
- **Charge shot** — Hold SPACE to fill the power ring around your player, release to shoot toward the opponent goal. Aim up or down with the arrow keys as you release; while the ball is flying (first ~0.8s), the arrow keys bend its path.
- **Pass lane** — Hold X to see a glowing lane to your best-placed teammate, release to lead them with the pass.
- **Click a teammate** — pass directly to them. **Click empty grass** — switch control to the nearest player to the ball.
- **Tackle** — run into the ball carrier to poke the ball loose.
- **P** pause · **M** mute · **R** restart the match · **ENTER** kick off from the title screen.

Goals trigger a GOAL! banner with the scorer's name, a confetti burst, a crowd cheer and a screen shake. The ball going out anywhere else is a kick-in. Full time at 03:00 shows the result card — press R to play again.

## How to run locally

```bash
python3 -m http.server 8000 --directory game
```

Then open http://localhost:8000/ in desktop Chrome. The game is fully static and offline — no network requests, no external assets.

## Screenshots

| State | Screenshot |
|---|---|
| Title screen over the live pitch | ![Title](screenshots/1-title.jpg) |
| Live play at 01:12, 1-0, charging a shot | ![Match](screenshots/2-match.jpg) |
| GOAL celebration, 2-1, confetti mid-air | ![Goal](screenshots/3-goal.jpg) |
| Full time, result card, 2-1 | ![Full time](screenshots/4-fulltime.jpg) |

## Tech notes

- Phaser 4.2.1, vendored under `game/vendor/` — the only library file, unmodified.
- All art is drawn in code (Phaser Graphics / generated shapes): striped pitch, goals with net hatching, spectator stands, players, ball, HUD. No image files.
- All sound is synthesized WebAudio (kick thump, whistle, crowd-cheer noise, UI blip). No audio files.
- URL params: `?seed=N` seeds the gameplay RNG (after boot); `?shot=title|match|goal|fulltime` stages the four screenshot states through the real game logic.
- Flexoki palette throughout: warm Paper `#FFFCF0`, Black `#100F0F`, muted red/blue/green with yellow and orange accents.

## Licence

MIT — see [LICENSE](LICENSE).
