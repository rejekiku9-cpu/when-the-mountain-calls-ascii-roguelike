// Entry point for When the Mountain Calls.
//
// Wires the whole game together: builds state, input, and renderer, then runs
// either the real-time play loop (runGame) or a one-off screenshot scene
// (runShot, triggered by ?shot=cover|encounter|changed|end). In the play loop
// each frame reads one pending input, advances state one action at a time, and
// repaints; screenshot scenes paint twice and signal readiness via
// window.__shotReady.

// Pull in everything the entry point needs to orchestrate:
//   rules.js   – game state, movement, encounters, screen constants
//   input.js   – keyboard/mouse to action queue
//   render.js  – canvas drawing
//   shots.js   – staged screenshot scenes (cover, encounter, changed, end)
import { createState, tryMove, resolveChoice, SCREEN_TITLE, SCREEN_PLAY, SCREEN_ENCOUNTER, SCREEN_OVER, CHOICES } from './rules.js';
import { createInput } from './input.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

// Read the query string to decide what to run and with which seed.
// ?shot=NAME renders a single scene for screenshot capture; otherwise the full
// game loop starts. ?seed=N seeds the worldgen (defaults to today's date).
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 20261211;

// Grab the canvas the renderer will draw into, build the renderer and the input
// reader attached to the window so keystrokes reach the game.
const canvas = document.getElementById('game');
const renderer = createRenderer(canvas);
const input = createInput(window);

// Run a single screenshot scene: stage the named shot with the given seed,
// paint it twice (warm-up frame plus capture frame), then either POST the
// canvas PNG to a local dev server (upload=...) or just set __shotReady so
// the test harness knows the frame is ready.
function runShot(name) {
  const { state, screen } = stageShot(name, seed);
  state.screen = screen;
  let painted = 0;
  // `upload` is dev-only: when present the rendered frame is POSTed as a PNG
  // blob to http://localhost:8124/<upload> so screenshots can be saved off.
  const upload = params.get('upload');
  function paint() {
    renderer.draw(state);
    painted += 1;
    // Paint twice: first frame warms up the canvas, second is the captured one.
    if (painted < 2) { requestAnimationFrame(paint); return; }
    if (upload) {
      canvas.toBlob((blob) => {
        fetch('http://localhost:8124/' + upload, { method: 'POST', body: blob })
          .then(() => { window.__shotReady = true; })
          .catch(() => { window.__shotReady = true; });
      }, 'image/png');
    } else {
      window.__shotReady = true;
    }
  }
  requestAnimationFrame(paint);
}

// The real play loop. Runs one animation frame at a time: drains every pending
// input action one at a time, advancing the state machine (title -> play ->
// encounter -> game over -> restart), then repaints the canvas.
function runGame() {
  const state = createState(seed);
  state.screen = SCREEN_TITLE;
  function frame() {
    requestAnimationFrame(frame);   // schedule the next frame before anything else
    let act = input.take();         // pull the oldest queued action, if any
    while (act) {                   // drain the whole queue this frame
      if (state.screen === SCREEN_TITLE) {
        if (act.kind === 'confirm') state.screen = SCREEN_PLAY;
      } else if (state.screen === SCREEN_PLAY) {
        if (act.kind === 'move') tryMove(state, act.dx, act.dy);
        else if (act.kind === 'confirm') state.screen = SCREEN_PLAY;
      } else if (state.screen === SCREEN_ENCOUNTER) {
        if (act.kind === 'choice') resolveChoice(state, CHOICES[act.pick]);
        else if (act.kind === 'confirm') resolveChoice(state, 'fight');
      } else if (state.screen === SCREEN_OVER) {
        if (act.kind === 'confirm') window.location.search = `?seed=${state.seed}`;
      }
      act = input.take();
    }
    renderer.draw(state);
  }
  requestAnimationFrame(frame);
}

// Route: a ?shot query parameter runs a screenshot scene; otherwise start the game.
if (shot) runShot(shot);
else runGame();
