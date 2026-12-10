// Game tuning constants for When the Mountain Calls.
//
// Every number, string, and palette value that shapes the game world lives here,
// in one place, so nothing is hard-coded into game logic itself:
//   - canvas grid metrics   (font size, cell dimensions, map width/height)
//   - region roster         (names, themes, dangers, gear gates)
//   - gear                  (glyphs, labels, charges, gates, encounter bonuses)
//   - gear spawn regions    (which region each piece of gear starts in)
//   - quests                (labels, targets, clues, false rumours)
//   - foes                  (names, glyphs, tough/sharp odds, loot)
//   - colour palette        (ground, text, danger colours, etc.)
//
// Edit these constants to rebalance the game; worldgen and encounter logic read
// from here and never mutate these objects.
export const FONT_SIZE = 16;
export const FONT = '"DejaVu Sans Mono", "Menlo", monospace';
export const CELL_W = 10.5; // per-glyph advance measured for a 16px monospace font
export const CELL_H = 19;

export const MAP_COLS = 46;
export const MAP_ROWS = 22;

export const REGION_COUNT = 9;

export const MAX_HP = 20;

// The nine regions of the pass, west to east. Each names itself and the danger it holds.
export const REGIONS = [
  { name: 'Foothold Meadow', theme: 'meadow', danger: 'stray wolves' },
  { name: 'Switchback Trail', theme: 'trail', danger: 'falling scree' },
  { name: 'Trading Post Shelf', theme: 'camp', danger: 'deserters' },
  { name: 'The Icefall', theme: 'ice', danger: 'cold and ice trolls', gate: 'crampons' },
  { name: 'Cloudstep Ledges', theme: 'ledge', danger: 'mountain lions' },
  { name: 'The Rope Bridge', theme: 'bridge', danger: 'wind and goblins', gate: 'rope' },
  { name: 'Shrine Hollow', theme: 'shrine', danger: 'crevasse wights', gate: 'lantern' },
  { name: 'Beastfen Cirque', theme: 'cirque', danger: 'the cirque beast' },
  { name: 'Summit of the Pass', theme: 'summit', danger: 'thin air and greed' },
];

// Gear found in caches. `gates` names the region indexes (0-based) it unlocks;
// `bonus` shapes encounter odds; charges limit how often it trivialises an encounter.
export const GEAR = {
  crampons: { glyph: 'c', label: 'crampons', charges: 0, gates: [3], bonus: { fight: 0.05 } },
  rope: { glyph: 'r', label: 'piton rope', charges: 0, gates: [5], bonus: { sneak: 0.10 } },
  lantern: { glyph: 'l', label: 'iron lantern', charges: 3, gates: [6], bonus: { fight: 0.05 } },
  staff: { glyph: 's', label: 'oak staff', charges: 0, gates: [], bonus: { fight: 0.20 } },
  cloak: { glyph: 'k', label: 'wolf cloak', charges: 0, gates: [], bonus: { sneak: 0.20 } },
  salve: { glyph: 'h', label: 'healing salve', charges: 2, gates: [], bonus: {} },
};

// Where each gear piece waits, keyed by region index (0-based). Worldgen applies
// its own seeded jitter on top of these anchor regions.
export const GEAR_SPOTS = { crampons: 2, rope: 4, lantern: 5, staff: 1, cloak: 3, salve: 6 };

// The three quests a seed may set, with the true clue written for each.
export const QUESTS = {
  relic: {
    label: 'RECOVER THE RELIC',
    target: 'the Moonstone Bell',
    clue: 'A dying climber\'s note: "The Moonstone Bell rests on the Summit. The Icefall devours the bootless — take crampons from the Trading Post Shelf."',
    rumour: 'Rumour overheard: "The Bell is buried in Shrine Hollow." (This is hearsay, and false.)',
  },
  curse: {
    label: 'BREAK THE CURSE',
    target: 'the cold shrine',
    clue: 'An old pilaster reads: "The curse breaks only at the shrine in Shrine Hollow. Its dark eats unlit flames — carry an iron lantern from the Rope Bridge."',
    rumour: 'Rumour overheard: "Prayer alone breaks the curse." (This is hearsay, and false.)',
  },
  beast: {
    label: 'DRIVE OUT THE BEAST',
    target: 'the cirque beast',
    clue: 'A hunter\'s tally scratched in bark: "The beast dens in Beastfen Cirque. A wolf cloak from the Icefall lets you circle it unseen."',
    rumour: 'Rumour overheard: "The beast fears fire above all." (This is hearsay, and false.)',
  },
};

// Ordinary encounters. Every one offers four tactical choices whose odds are shown live.
export const FOES = [
  { id: 'wolf', name: 'a lean gray wolf', glyph: 'w', tough: 0.30, sharp: 0.25, loot: 2 },
  { id: 'lion', name: 'a mountain lion', glyph: 'm', tough: 0.40, sharp: 0.35, loot: 3 },
  { id: 'troll', name: 'an ice troll', glyph: 'T', tough: 0.55, sharp: 0.30, loot: 4 },
  { id: 'goblin', name: 'a wind goblin', glyph: 'g', tough: 0.25, sharp: 0.45, loot: 2 },
  { id: 'wight', name: 'a crevasse wight', glyph: 'W', tough: 0.45, sharp: 0.20, loot: 4 },
  { id: 'bandit', name: 'a deserting bandit', glyph: 'B', tough: 0.35, sharp: 0.30, loot: 5 },
];

// Palette: dark slate ground, warm amber highlights, cold cyan for ice, red for danger.
export const PAL = {
  bg: '#0e1116', ground: '#2a3140', wall: '#5a6577', floor: '#161b24',
  text: '#c8d2e0', dim: '#6b7889', amber: '#e8b04b', cyan: '#6fd3e8',
  red: '#e05a4e', green: '#7ec96a', white: '#f2f5fa', panel: '#12161d',
  changed: '#d98fe0',
};
