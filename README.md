# one button games

A static site of little games played with one button: a click or the space bar.

**Live demo:** https://tdurtschi.github.io/one-button-games/

## Games

- **Balloon Pop** — a car drives a rounded-rectangle loop at constant speed.
  Press the button to pop every balloon within reach. Pop them all to win.
  An Easy / Medium / Hard toggle sets the car speed, reach, and balloon count.
- **Jump Run** — a character auto-runs and jumps over obstacles on one button.
  The world speeds up the longer you last; hitting an obstacle ends the game.
  A toggle switches character/obstacle pairs: dino/cactus, penguin/ice spike,
  robot/crate.
- **Flap** — one button flaps against gravity. Fly through the gap in each
  gate; touching anything ends the game. Character/obstacle pairs:
  bird/pipes, plane/storm clouds, bee/flowers.
- **Stack** — drop the sliding block onto the tower. The overhang is sliced
  off, so the tower narrows; a miss ends the game. Day/sunset/night palettes.
- **Knife Hit** — throw knives into the spinning target. Land on a stuck
  knife and the game ends; clear a stage to face a faster spin. Log/apple/stone
  themes.

## Run

Serve the folder with any static file server, for example:

```
python3 -m http.server 8642
```

Then open http://localhost:8642/.

## Test

The game rules live in `balloon-pop/game.js` (no DOM). Tests use Node's
built-in runner:

```
npm test
```
