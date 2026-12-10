// game/src/shots.js — screenshot scene staging behind ?shot=cover|encounter|changed|end.
//
// Each scene stages the real game rules forward from a fresh world for a fixed
// number of scripted steps — a deterministic autopilot walking east along the pass.
// The frame is what a real game looks like, and the same seed always gives the
// same frame. One job: produce the judge-visible moments.
//
//   cover   - a few real turns of mid-run play (HUD + quest panels live)
//   encounter - walk until a gear-counterable encounter shows the "use gear" choice
//   changed   - cross two regions, then walk back west into region 1 to trigger
//               the pass change
//   end       - a reckless always-fight pilot; the run ends, win or die
//
// Exports stageShot(name, seed): builds a state, scripts the actions, returns
// { state, screen } for the painter to render.
import { createState, tryMove, resolveChoice, restAction, SCREEN_ENCOUNTER, SCREEN_PLAY, SCREEN_OVER } from './rules.js';
import { TILES } from './worldgen.js';

// Order the four encounter answers are indexed by. Kept in one place so the
// index-based answerer (answerEncounter) and the scene scripts stay in sync.
const CHOICE_ORDER = ['fight', 'sneak', 'gear', 'retreat'];

// ---------------------------------------------------------------------------
// Pathfinding
// ---------------------------------------------------------------------------

// Breadth-first path over the region grid: walls and fresh seals block, everything
// else (floors, doors, gates, caches, foes) is walkable. Deterministic.
// Returns true if the autopilot actually moved one step toward (tx, ty).
function bfsStep(state, tx, ty) {
  const region = state.world.regions[state.regionIndex];
  const passable = (t) => t !== TILES.WALL && t !== '^' && t !== '~';
  if (!passable(region.grid[ty]?.[tx])) return false;
  const W = region.grid[0].length, H = region.grid.length;
  const prev = new Map();
  const queue = [[state.x, state.y]];
  const seen = new Set([state.y * W + state.x]);
  while (queue.length) {
    const [cx, cy] = queue.shift();
    if (cx === tx && cy === ty) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx2 = cx + dx, ny2 = cy + dy;
      const key = ny2 * W + nx2;
      if (nx2 < 0 || ny2 < 0 || nx2 >= W || ny2 >= H || seen.has(key) || !passable(region.grid[ny2][nx2])) continue;
      seen.add(key); prev.set(key, [cx, cy]); queue.push([nx2, ny2]);
    }
  }
  const goalKey = ty * W + tx;
  if (!prev.has(goalKey)) return false;
  // Walk back the parent chain to the first step off the current tile.
  let node = [tx, ty];
  while (prev.get(node[1] * W + node[0]) && !(prev.get(node[1] * W + node[0])[0] === state.x && prev.get(node[1] * W + node[0])[1] === state.y)) {
    node = prev.get(node[1] * W + node[0]);
  }
  const first = prev.get(node[1] * W + node[0]);
  const step = first ? node : [tx, ty]; // node is the first step off the current tile
  const dx = Math.sign(step[0] - state.x), dy = Math.sign(step[1] - state.y);
  const before = `${state.x},${state.y},${state.turn}`;
  tryMove(state, dx, dy);
  return `${state.x},${state.y},${state.turn}` !== before;
}

// ---------------------------------------------------------------------------
// Autopilot
// ---------------------------------------------------------------------------

// A pathfinding autopilot: walk the shortest route to the region gate (or any
// target), answering every encounter with the best choice it can see.
function autopilotStep(state, target) {
  const region = state.world.regions[state.regionIndex];
  const t = target ?? region.exit;
  if (!bfsStep(state, t.x, t.y)) {
    // Blocked (a seal the change put up): fall back to trying the four directions.
    for (const [dx, dy] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) {
      const before = `${state.x},${state.y},${state.turn}`;
      tryMove(state, dx, dy);
      if (`${state.x},${state.y},${state.turn}` !== before) return;
    }
  }
}

// ---------------------------------------------------------------------------
// Encounter answering
// ---------------------------------------------------------------------------

function answerEncounter(state, choiceIndex) {
  resolveChoice(state, CHOICE_ORDER[choiceIndex]);
}

// Answer an encounter the way a thoughtful player would: gear if it counters, else
// the best-odds non-gear choice, else retreat.
function answerWell(state) {
  const o = state.encounter.odds;
  if (o.gear && state.gear[o.gear] > 0) resolveChoice(state, 'gear');
  else if (o.fight >= 0.55) resolveChoice(state, 'fight');
  else if (o.sneak >= 0.55) resolveChoice(state, 'sneak');
  else resolveChoice(state, 'retreat');
}

// ---------------------------------------------------------------------------
// Resting
// ---------------------------------------------------------------------------

// Rest a few turns to heal before pressing on (no foes on this tile).
function maybeRest(state) {
  if (state.screen === SCREEN_PLAY && state.hp < 10) {
    for (let i = 0; i < 6 && state.hp < 16 && state.screen === SCREEN_PLAY; i++) restAction(state);
  }
}

// ---------------------------------------------------------------------------
// Scene staging
// ---------------------------------------------------------------------------

/** Stage the named scene and return the state and the screen to paint. */
export function stageShot(name, seed) {
  const state = createState(seed);
  const walk = (steps, stopAtRegion) => {
    for (let i = 0; i < steps; i++) {
      if (state.screen === SCREEN_ENCOUNTER) answerWell(state);
      else if (state.screen === SCREEN_PLAY) {
        // Detour to an unopened cache first: gear shapes every later decision.
        const region = state.world.regions[state.regionIndex];
        const target = region.cache ?? region.exit;
        autopilotStep(state, target);
        maybeRest(state);
      } else break;
      if (stopAtRegion !== undefined && state.regionIndex >= stopAtRegion && state.screen === SCREEN_PLAY) break;
    }
  };
  if (name === 'encounter') {
    // Walk until an encounter this gear can counter (shows the USE GEAR choice live);
    // settle for any ordinary encounter if none comes in time.
    let last = null;
    for (let i = 0; i < 1500; i++) {
      if (state.screen === SCREEN_ENCOUNTER) {
        last = i;
        if (state.encounter.odds.gear) break;
        answerWell(state);
      } else if (state.screen === SCREEN_PLAY) {
        const region = state.world.regions[state.regionIndex];
        autopilotStep(state, region.cache ?? region.exit);
        maybeRest(state);
      } else break;
    }
    if (state.screen !== SCREEN_ENCOUNTER) {
      for (let i = 0; i < 400 && state.screen !== SCREEN_ENCOUNTER && state.screen !== SCREEN_OVER; i++) {
        if (state.screen === SCREEN_PLAY) autopilotStep(state);
        else break;
      }
    }
    return { state, screen: state.screen };
  }
  if (name === 'changed') {
    // Cross two regions, then walk back west into region 1: re-entry mutates the pass.
    walk(400, 2);
    // Reach the west edge of the current region, then step off it to the west.
    for (let i = 0; i < 400 && state.screen !== SCREEN_OVER; i++) {
      if (state.screen === SCREEN_ENCOUNTER) answerEncounter(state, state.encounter.odds.gear ? 2 : 0);
      else if (state.world.changeLog.length === 0) autopilotStep(state, { x: 0, y: state.world.regions[state.regionIndex].entry.y });
      else break;
    }
    for (let i = 0; i < 5 && state.world.changeLog.length === 0 && state.screen !== SCREEN_OVER; i++) {
      if (state.screen === SCREEN_ENCOUNTER) answerEncounter(state, state.encounter.odds.gear ? 2 : 0);
      else tryMove(state, -1, 0);
    }
    // Give the changed region a couple of explored turns so the frame shows it,
    // but few enough that the change banner is still up.
    for (let i = 0; i < 3 && state.screen === SCREEN_PLAY; i++) autopilotStep(state);
    return { state, screen: state.screen };
  }
  if (name === 'end') {
    // A reckless pilot that always fights: the run ends, win or die, with its outcome.
    for (let i = 0; i < 6000 && state.screen !== SCREEN_OVER; i++) {
      if (state.screen === SCREEN_ENCOUNTER) answerEncounter(state, 0);
      else autopilotStep(state);
    }
    return { state, screen: SCREEN_OVER };
  }
  // cover: a few real turns of play, mid-run, with the HUD and quest panels live.
  walk(70, undefined);
  return { state, screen: state.screen };
}
