// Boot and the one loop: input becomes keyboard turns, the state advances one action at
// a time, and the renderer paints. ?shot=cover|encounter|changed|end stages a screenshot
// scene instead (paints twice, sets window.__shotReady).
import { createState, tryMove, resolveChoice, SCREEN_TITLE, SCREEN_PLAY, SCREEN_ENCOUNTER, SCREEN_OVER, CHOICES } from './rules.js';
import { createInput } from './input.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 20261211;

const canvas = document.getElementById('game');
const renderer = createRenderer(canvas);
const input = createInput(window);

function runShot(name) {
  const { state, screen } = stageShot(name, seed);
  state.screen = screen;
  let painted = 0;
  const upload = params.get('upload'); // dev-only: POST the rendered frame to a local server
  function paint() {
    renderer.draw(state);
    painted += 1;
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

function runGame() {
  const state = createState(seed);
  state.screen = SCREEN_TITLE;
  let started = false;
  function frame() {
    requestAnimationFrame(frame);
    let act = input.take();
    while (act) {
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

if (shot) runShot(shot);
else runGame();
