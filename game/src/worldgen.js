// World generation: seeded procedural generation of the nine regions and their
// terrain/features.
//
// From one seed it lays out all nine connected regions west to east. Each region
// is a carved grid with a west entrance ('<') and an east gate ('>'), a wandering
// corridor, side chambers, gear caches, foes, and the quest's target. One job:
// turn a seed into a world shape.
//
// A second job lives here too: mutateRegion, the seeded "the pass has changed"
// event. When the player walks back into a visited region it rewrites that
// region's shape (rockfall or avalanche seals a route, opens a detour, stirs a
// fresh encounter) and returns a record shown on the HUD banner and region strip.

// Pull in world layout constants (map size, region count, region themes, gear,
// gear spots, quests) and the seeded RNG helpers.
import { MAP_COLS, MAP_ROWS, REGION_COUNT, REGIONS, GEAR, GEAR_SPOTS, QUESTS } from './config.js';
import { rngFor, pick } from './rng.js';

// Tile glyph table: maps each terrain/feature name to the single character
// used inside a region grid. Exported as TILES so other modules can reference
// tiles without duplicating glyphs.
const T = { WALL: '#', FLOOR: '.', DOOR: '+', GATE: '>', ENTRY: '<', CACHE: '$', TARGET: '*' };

// Build a fresh blank grid: every cell is a wall, sized MAP_ROWS x MAP_COLS.
// Carving functions dig out floors on top of this.
function emptyGrid() {
  const rows = [];
  for (let y = 0; y < MAP_ROWS; y++) rows.push(new Array(MAP_COLS).fill(T.WALL));
  return rows;
}

// Carve one region: a wandering corridor from the west entry to the east gate,
// plus a few side chambers so the player has routes to choose between (and a
// reroute when the region later changes).
//
// Returns { grid, exitY } where exitY is the row the gate ends up on.
function carve(theme, rng) {
  const grid = emptyGrid();
  const mid = Math.floor(MAP_ROWS / 2);
  let x = 0;
  let y = mid;
  // Dig a solid rectangular block of floor into the grid, staying clear of the
  // outer border so rooms never touch the edge.
  const carveAt = (cx, cy, w, h) => {
    for (let yy = cy; yy < cy + h; yy++)
      for (let xx = cx; xx < cx + w; xx++)
        if (yy > 0 && yy < MAP_ROWS - 1 && xx > 0 && xx < MAP_COLS - 1) grid[yy][xx] = T.FLOOR;
  };
  const startY = y;
  // Main corridor loop: march eastward, one segment at a time, until reaching
  // the gate column. Each segment walks horizontally then jogs vertically by a
  // small random amount, and may carve a side chamber.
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

// Place one glyph at a random floor cell. Tries up to `tries` times to find an
// empty floor spot; returns null if none found (e.g. a tiny room). Used for
// foes, caches, and targets alike.
function place(grid, glyph, rng, tries = 400) {
  for (let i = 0; i < tries; i++) {
    const x = 1 + Math.floor(rng() * (MAP_COLS - 2));
    const y = 1 + Math.floor(rng() * (MAP_ROWS - 2));
    if (grid[y][x] === T.FLOOR) { grid[y][x] = glyph; return { x, y }; }
  }
  return null;
}

// Build a single region by index: carve it, then scatter foes, optionally a
// gear cache, and optionally the quest target depending on which region hosts
// the active quest.
export function buildRegion(seed, index) {
  const rng = rngFor(seed, `region${index}`);
  const info = REGIONS[index];
  const { grid, exitY } = carve(info.theme, rng);
  const entry = { x: 0, y: grid.findIndex((r) => r[0] === T.ENTRY) };
  const exit = { x: MAP_COLS - 1, y: exitY };
  const foes = [];
  // Earlier regions are safer; regions 4+ get one extra foe.
  const foeCount = 2 + Math.floor(rng() * 3) + (index >= 4 ? 1 : 0);
  for (let i = 0; i < foeCount; i++) {
    const spot = place(grid, 'f', rng);
    if (spot) foes.push({ x: spot.x, y: spot.y, kind: 'foe', alive: true, id: `r${index}f${i}` });
  }
  let cache = null;
  let gear = null;
  // Find which gear (if any) is assigned to this region via GEAR_SPOTS.
  const gearKey = Object.keys(GEAR_SPOTS).find((k) => GEAR_SPOTS[k] === index);
  if (gearKey) {
    const spot = place(grid, T.CACHE, rng);
    if (spot) { cache = spot; grid[spot.y][spot.x] = T.CACHE; gear = gearKey; }
  }
  let target = null;
  // Where the quest's target sits: relic quest ends at the last region, curse
  // at region 6, anything else at region 7. Only that region gets a target.
  const questKey = questForSeed(seed);
  const targetRegion = questKey === 'relic' ? REGION_COUNT - 1 : questKey === 'curse' ? 6 : 7;
  if (index === targetRegion) {
    const spot = place(grid, T.TARGET, rng, 800);
    if (spot) { target = spot; grid[spot.y][spot.x] = T.TARGET; }
  }
  return { index, name: info.name, theme: info.theme, danger: info.danger, gate: info.gate ?? null,
    grid, entry, exit, foes, cache, gear, target, visits: 0, change: null };
}

// Pick which quest applies to this world from the seed: cycle through QUESTS
// keys by seed modulo key count, so every seed deterministically picks a quest.
export function questForSeed(seed) {
  const keys = Object.keys(QUESTS);
  return keys[seed % keys.length];
}

// Build the entire world: one region per index, plus the chosen quest, its info,
// and an empty change log that mutateRegion appends to.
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

// Export the tile glyph table so consumers can read TILES.WALL, TILES.FLOOR,
// etc. instead of magic characters.
export const TILES = T;

// ---- the pass changes behind you ----
// Walking back into a visited region reruns its shape through mutateRegion: a
// seeded rockfall or avalanche seals the old route, opens a detour, and moves
// foes. The change is returned as a record the HUD banner and the region strip
// both show.

// Mutate a region the player is re-entering: seal a vertical band across the
// old route with a rockfall or avalanche, carve a winding detour around it,
// stir up one fresh foe in the detour, and return a change record describing
// what happened. Returns null if the route is too short to meaningfully seal.
export function mutateRegion(region, seed, turn) {
  const rng = rngFor(seed, `change${region.index}v${region.visits}`);
  const kind = rng() < 0.5 ? 'ROCKFALL' : 'AVALANCHE';
  const grid = region.grid;
  // Collect every traversable cell (floor or door) as candidates for sealing.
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
    // Detour: reopen a winding path one row off every sealed column, zig-zagging
    // so it is never a straight shot past the blockage.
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
