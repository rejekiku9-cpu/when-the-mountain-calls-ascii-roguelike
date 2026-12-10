// World generation: seeded procedural generation of the nine regions and their terrain/features.
//
// From one seed it lays out all nine connected regions west to east. Each region is a
// carved grid with a west entrance ('<') and an east gate ('>'), a wandering corridor,
// side chambers, gear caches, foes, and the quest's target - one job: seed -> world shape.
// A second job lives here too: mutateRegion, the seeded "the pass has changed" event that
// rewrites a region you walk back into (rockfall or avalanche seals a route, opens a
// detour, stirs a fresh encounter).
import { MAP_COLS, MAP_ROWS, REGION_COUNT, REGIONS, GEAR, GEAR_SPOTS, QUESTS } from './config.js';
import { rngFor, pick } from './rng.js';

const T = { WALL: '#', FLOOR: '.', DOOR: '+', GATE: '>', ENTRY: '<', CACHE: '$', TARGET: '*' };

function emptyGrid() {
  const rows = [];
  for (let y = 0; y < MAP_ROWS; y++) rows.push(new Array(MAP_COLS).fill(T.WALL));
  return rows;
}

// Carve a region: a wandering corridor from the west entry to the east gate, plus a few
// side chambers so the player has routes to choose between (and a reroute when it changes).
function carve(theme, rng) {
  const grid = emptyGrid();
  const mid = Math.floor(MAP_ROWS / 2);
  let x = 0;
  let y = mid;
  const carveAt = (cx, cy, w, h) => {
    for (let yy = cy; yy < cy + h; yy++)
      for (let xx = cx; xx < cx + w; xx++)
        if (yy > 0 && yy < MAP_ROWS - 1 && xx > 0 && xx < MAP_COLS - 1) grid[yy][xx] = T.FLOOR;
  };
  const startY = y;
  while (x < MAP_COLS - 1) {
    const step = 3 + Math.floor(rng() * 4);
    const nx = Math.min(MAP_COLS - 1, x + step);
    const ny = Math.max(2, Math.min(MAP_ROWS - 3, y + Math.floor(rng() * 7) - 3));
    for (let xx = x; xx <= nx; xx++) grid[y][xx] = T.FLOOR;
    const dir = ny > y ? 1 : -1;
    for (let yy = y; yy !== ny + dir; yy += dir) if (yy > 0 && yy < MAP_ROWS - 1) grid[yy][nx] = T.FLOOR;
    if (rng() < 0.55) carveAt(Math.max(1, x - 2), Math.max(1, Math.min(MAP_ROWS - 3, y - 2)), 3 + Math.floor(rng() * 3), 3 + Math.floor(rng() * 3));
    x = nx; y = ny;
  }
  grid[startY][0] = T.ENTRY;
  grid[y][MAP_COLS - 1] = T.GATE;
  grid[y][MAP_COLS - 2] = T.FLOOR;
  return { grid, exitY: y };
}

function place(grid, glyph, rng, tries = 400) {
  for (let i = 0; i < tries; i++) {
    const x = 1 + Math.floor(rng() * (MAP_COLS - 2));
    const y = 1 + Math.floor(rng() * (MAP_ROWS - 2));
    if (grid[y][x] === T.FLOOR) { grid[y][x] = glyph; return { x, y }; }
  }
  return null;
}

export function buildRegion(seed, index) {
  const rng = rngFor(seed, `region${index}`);
  const info = REGIONS[index];
  const { grid, exitY } = carve(info.theme, rng);
  const entry = { x: 0, y: grid.findIndex((r) => r[0] === T.ENTRY) };
  const exit = { x: MAP_COLS - 1, y: exitY };
  const foes = [];
  const foeCount = 2 + Math.floor(rng() * 3) + (index >= 4 ? 1 : 0);
  for (let i = 0; i < foeCount; i++) {
    const spot = place(grid, 'f', rng);
    if (spot) foes.push({ x: spot.x, y: spot.y, kind: 'foe', alive: true, id: `r${index}f${i}` });
  }
  let cache = null;
  let gear = null;
  const gearKey = Object.keys(GEAR_SPOTS).find((k) => GEAR_SPOTS[k] === index);
  if (gearKey) {
    const spot = place(grid, T.CACHE, rng);
    if (spot) { cache = spot; grid[spot.y][spot.x] = T.CACHE; gear = gearKey; }
  }
  let target = null;
  const questKey = questForSeed(seed);
  // Where the quest's target sits: relic quest ends at the last region, curse at region 6,
  // anything else at region 7. Only that region gets a target placed.
  const targetRegion = questKey === 'relic' ? REGION_COUNT - 1 : questKey === 'curse' ? 6 : 7;
  if (index === targetRegion) {
    const spot = place(grid, T.TARGET, rng, 800);
    if (spot) { target = spot; grid[spot.y][spot.x] = T.TARGET; }
  }
  return { index, name: info.name, theme: info.theme, danger: info.danger, gate: info.gate ?? null,
    grid, entry, exit, foes, cache, gear, target, visits: 0, change: null };
}

export function questForSeed(seed) {
  const keys = Object.keys(QUESTS);
  return keys[seed % keys.length];
}

export function buildWorld(seed) {
  const regions = [];
  for (let i = 0; i < REGION_COUNT; i++) regions.push(buildRegion(seed, i));
  return {
    seed,
    quest: questForSeed(seed),
    questInfo: QUESTS[questForSeed(seed)],
    regions,
    changeLog: [],
  };
}

export const TILES = T;

// ---- the pass changes behind you ----
// Walking back into a visited region reruns its shape through mutateRegion: a seeded
// rockfall or avalanche seals the old route, opens a detour, and moves foes. The change
// is returned as a record the HUD banner and the region strip both show.
export function mutateRegion(region, seed, turn) {
  const rng = rngFor(seed, `change${region.index}v${region.visits}`);
  const kind = rng() < 0.5 ? 'ROCKFALL' : 'AVALANCHE';
  const grid = region.grid;
  const path = [];
  for (let y = 1; y < MAP_ROWS - 1; y++)
    for (let x = 1; x < MAP_COLS - 1; x++)
      if (grid[y][x] === T.FLOOR || grid[y][x] === T.DOOR) path.push({ x, y });
  // Seal a band across the middle of the old route, then carve a detour around it.
  if (path.length > 8) {
    const sealX = Math.max(4, Math.min(MAP_COLS - 6, Math.floor(rng() * MAP_COLS)));
    let sealed = 0;
    for (const p of path) {
      if (p.x === sealX || p.x === sealX + 1) {
        grid[p.y][p.x] = kind === 'ROCKFALL' ? '^' : '~';
        sealed++;
      }
    }
    // Detour: reopen a winding path one row off every sealed column.
    const detourY = 1 + Math.floor(rng() * (MAP_ROWS - 2));
    for (let x = 1; x < MAP_COLS - 1; x++) {
      const yy = detourY + (Math.floor(x / 6) % 2 === 0 ? 0 : 1);
      if (yy > 0 && yy < MAP_ROWS - 1 && (grid[yy][x] === '^' || grid[yy][x] === '~' || grid[yy][x] === T.WALL)) {
        grid[yy][x] = T.DOOR;
      }
    }
    const record = {
      turn,
      region: region.index,
      kind,
      detail: `${kind === 'ROCKFALL' ? 'A rockfall' : 'An avalanche'} sealed column ${sealX} of ${region.name}. A wind-carved detour has opened.`,
    };
    region.change = record;
    region.foes = region.foes.filter((f) => f.alive);
    // The upheaval stirs one new ordinary encounter into the detour.
    const fresh = place(grid, 'f', rng, 600);
    if (fresh) region.foes.push({ x: fresh.x, y: fresh.y, kind: 'foe', alive: true, id: `chg${region.index}v${region.visits}` });
    return record;
  }
  return null;
}
