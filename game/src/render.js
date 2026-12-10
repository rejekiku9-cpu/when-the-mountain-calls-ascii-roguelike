// game/src/render.js — ASCII/canvas renderer.
// This file turns game state into pixels on a single canvas, drawn as monospace ASCII.
// It is the view layer: one job — state → pixels. There is no DOM beyond the canvas.
//
// What it paints each frame:
//   • The map: nine region tilesets (walls, floors, doors, gates, entries, caches,
//     targets, rockfall/avalanche seals, foes, player @).
//   • The header strip: seed, turn, HP, and the nine connected regions (visited /
//     changed marked with ✱).
//   • Right-hand UI panels: QUEST, GEAR, THE TRAIL log, pass-change banner, run-end
//     outcome, credits line.
//   • Overlays: title screen, four-odds encounter panel (1-4), run-end screen.
//
// Nothing here mutates game state; it only reads from `state` and draws.
import { FONT, FONT_SIZE, CELL_W, CELL_H, MAP_COLS, MAP_ROWS, REGION_COUNT, PAL, GEAR, QUESTS, FOES } from './config.js';
import { TILES } from './worldgen.js';
import { SCREEN_TITLE, SCREEN_PLAY, SCREEN_ENCOUNTER, SCREEN_OVER } from './rules.js';

// Fixed canvas geometry in pixels. The map is drawn at MAP_X / MAP_Y and the HUD
// panels sit to its right at HUD_X.
const CW = 13.5, CH = 19;
const MAP_X = 16, MAP_Y = 102;
const HUD_X = MAP_X + MAP_COLS * CW + 18;
const CANVAS_W = 1280, CANVAS_H = 640;

// Build a renderer bound to a canvas element. Returns { draw, size }.
// `draw(state)` paints one full frame for the given game state.
export function createRenderer(canvas) {
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');
  ctx.font = `${FONT_SIZE}px ${FONT}`;
  ctx.textBaseline = 'top'; // all y positions measure from the top of each glyph

  // Draw a single glyph at (x, y) in `color`, at font size `px` (default FONT_SIZE).
  const glyph = (ch, x, y, color, px = FONT_SIZE) => {
    ctx.fillStyle = color;
    ctx.font = `${px}px ${FONT}`;
    ctx.fillText(ch, x, y);
  };
  // Draw a string `str` at (x, y) in `color`, at size `px`, optionally bold.
  const text = (str, x, y, color, px = FONT_SIZE, bold = false) => {
    ctx.fillStyle = color;
    ctx.font = `${bold ? 'bold ' : ''}${px}px ${FONT}`;
    ctx.fillText(str, x, y);
  };
  // Draw a bordered panel rectangle with an optional title chip at the top.
  const panel = (x, y, w, h, title) => {
    ctx.fillStyle = PAL.panel;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = PAL.wall;
    ctx.lineWidth = 1;
    // Half-pixel offset keeps the 1px stroke crisp on the pixel grid.
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    if (title) {
      ctx.fillStyle = PAL.bg;
      ctx.fillRect(x + 6, y - 8, title.length * 7.6 + 10, 16);
      text(title, x + 11, y - 8, PAL.amber, FONT_SIZE - 1, true);
    }
  };

  // Paint the current region's tile grid plus foes and the player @ marker.
  function drawMap(state) {
    const region = state.world.regions[state.regionIndex];
    panel(MAP_X - 8, MAP_Y - 8, MAP_COLS * CW + 16, MAP_ROWS * CH + 16, `REGION ${state.regionIndex + 1}/9 — ${region.name.toUpperCase()}`);
    for (let y = 0; y < MAP_ROWS; y++) {
      for (let x = 0; x < MAP_COLS; x++) {
        const t = region.grid[y][x];
        const px = MAP_X + x * CW, py = MAP_Y + y * CH;
        let ch = t, color = PAL.dim;
        if (t === TILES.WALL) { ch = region.theme === 'ice' ? '▒' : region.theme === 'meadow' ? '"' : '#'; color = PAL.wall; }
        else if (t === TILES.FLOOR) { ch = '.'; color = PAL.ground; }
        else if (t === TILES.DOOR) { ch = '+'; color = PAL.cyan; }
        else if (t === TILES.GATE) { ch = '>'; color = PAL.amber; }
        else if (t === TILES.ENTRY) { ch = '<'; color = PAL.amber; }
        else if (t === TILES.CACHE) { ch = '$'; color = PAL.green; }
        else if (t === TILES.TARGET) { ch = '*'; color = PAL.white; }
        else if (t === '^') { ch = '^'; color = PAL.red; }         // rockfall seal
        else if (t === '~') { ch = '~'; color = PAL.changed; }     // avalanche seal
        else if (t === 'f') { ch = FOES[0].glyph; color = PAL.red; ch = '?'; }
        glyph(ch, px, py, color);
      }
    }
    // Draw alive foes over their tiles so an encounter you can see coming is visible.
    ctx.font = `${FONT_SIZE}px ${FONT}`;
    for (const f of region.foes) {
      if (f.alive) glyph('!', MAP_X + f.x * CW, MAP_Y + f.y * CH, PAL.red);
    }
    glyph('@', MAP_X + state.x * CW, MAP_Y + state.y * CH, PAL.white, FONT_SIZE + 2);
  }

  // Paint the top header: game title, seed/turn/HP line, and the nine-region strip.
  function drawHeader(state) {
    text('WHEN THE MOUNTAIN CALLS — the ASCII roguelike', 16, 14, PAL.white, 18, true);
    text(`seed ${state.seed}  ·  turn ${state.turn}  ·  HP ${Math.max(0, state.hp)}/${state.maxHp}`, 560, 16, PAL.text);
    // Region strip: nine connected nodes; visited-and-changed nodes carry a ✱.
    const sx = 16, sy = 58;
    for (let i = 0; i < REGION_COUNT; i++) {
      const r = state.world.regions[i];
      const x = sx + i * 66;
      const visited = state.visited.has(i);
      const here = i === state.regionIndex;
      ctx.strokeStyle = here ? PAL.amber : visited ? PAL.cyan : PAL.wall;
      ctx.lineWidth = here ? 2 : 1;
      ctx.strokeRect(x, sy, 56, 22);
      text(`${i + 1}`, x + 4, sy + 5, here ? PAL.amber : visited ? PAL.cyan : PAL.dim, 13, true);
      if (r.change) text('✱', x + 40, sy + 4, PAL.changed, 14, true);
      if (i < REGION_COUNT - 1) text('—', x + 57, sy + 5, PAL.dim, 13);
    }
    if (state.world.regions[state.regionIndex].change) {
      text('✱ = changed since you last walked through (the pass moves behind you)', 640, sy + 6, PAL.changed, 12);
    }
  }

  // Paint the QUEST panel: current quest label, target, wrapped clue, rumour tail.
  function drawQuestPanel(state) {
    const x = HUD_X, y = MAP_Y - 8, w = CANVAS_W - x - 16;
    panel(x, y, w, 172, 'QUEST');
    const q = state.world.questInfo;
    const done = state.questDone;
    text(done ? 'QUEST COMPLETE' : q.label, x + 10, y + 10, done ? PAL.green : PAL.amber, 14, true);
    text(`target: ${q.target}`, x + 10, y + 30, PAL.text);
    const words = q.clue.split(' ');
    let line = '', ly = y + 50;
    for (const wd of words) {
      if ((line + wd).length > 44) { text(line, x + 10, ly, PAL.cyan); line = ''; ly += 17; }
      line += wd + ' ';
    }
    text(line, x + 10, ly, PAL.cyan);
    text('TRUE CLUE ↑', x + 10, ly + 17, PAL.dim, 11);
    const rw = q.rumour;
    text(rw.slice(0, 47) + '…', x + 10, y + 140, PAL.dim, 11);
  }

  // Paint the GEAR panel: carried gear, each item's label, charges, and gates it opens.
  function drawGearPanel(state) {
    const x = HUD_X, y = MAP_Y + 178, w = CANVAS_W - x - 16;
    panel(x, y, w, 96, 'GEAR (gates danger)');
    const keys = Object.keys(state.gear);
    if (keys.length === 0) text('(empty hands — find caches $ in the pass)', x + 10, y + 12, PAL.dim);
    keys.forEach((k, i) => {
      const g = GEAR[k];
      const col = i % 2, row = Math.floor(i / 2);
      const gate = g.gates.length ? ` · opens REGION ${g.gates.map((n) => n + 1).join(', ')}` : '';
      const chg = g.charges > 0 ? ` [${state.gear[k]} charges]` : '';
      text(`${g.glyph} ${g.label}${chg}${gate}`, x + 10 + col * 210, y + 12 + row * 20, PAL.green);
    });
  }

  // Paint THE TRAIL log panel: the last 9 log lines, newest last.
  function drawLog(state) {
    const x = HUD_X, y = MAP_Y + 286, w = CANVAS_W - x - 16;
    panel(x, y, w, 188, 'THE TRAIL (latest words last)');
    const lines = state.log.slice(-9);
    lines.forEach((l, i) => {
      text(l.slice(0, 58), x + 10, y + 12 + i * 19, i === lines.length - 1 ? PAL.white : PAL.dim);
    });
  }

  // Paint the pass-change banner across the bottom of the map area, if one is active.
  function drawBanner(state) {
    if (!state.banner) return;
    const w = 700, x = (CANVAS_W - w) / 2, y = MAP_Y + MAP_ROWS * CH + 18;
    ctx.fillStyle = PAL.changed;
    ctx.fillRect(x, y, w, 44);
    ctx.fillStyle = PAL.bg;
    text(`✱ ${state.banner.text} ✱`, x + 16, y + 4, PAL.bg, 16, true);
    text(state.banner.detail.slice(0, 96), x + 16, y + 24, PAL.bg, 12);
  }

  // Paint the encounter overlay: foe name and the four answer choices with odds.
  function drawEncounter(state) {
    const enc = state.encounter;
    const w = 640, h = 300;
    const x = (CANVAS_W - w) / 2, y = 150;
    ctx.fillStyle = 'rgba(6,8,12,0.86)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    panel(x, y, w, h, 'AN ORDINARY ENCOUNTER — a real choice, each odds shown');
    text(enc.foe.name, x + 20, y + 16, PAL.red, 17, true);
    const o = enc.odds;
    const rows = [
      [`1  FIGHT    ${Math.round(o.fight * 100)}% win  → drive it off, recover ${enc.foe.loot} rations; lose = 2-4 dmg`],
      [`2  SNEAK    ${Math.round(o.sneak * 100)}% slip by → pass unseen; caught = 1-2 dmg`],
      o.gear
        ? [`3  USE GEAR (${GEAR[o.gear].label})  100% → it recoils; spends 1 charge (${state.gear[o.gear]} left)`]
        : [`3  USE GEAR  — nothing carried counters this foe`],
      [`4  RETREAT  ${Math.round(o.retreatClean * 100)}% clean → fall back a step; 30% take 1 dmg`],
    ];
    rows.forEach((r, i) => {
      const active = o.gear || i !== 2;
      text(r[0], x + 20, y + 56 + i * 40, active ? (i === 2 ? PAL.changed : PAL.white) : PAL.dim, 14, i === 2);
    });
    text('HP ' + Math.max(0, state.hp) + '/' + state.maxHp + '  ·  the choice you make changes how this ends', x + 20, y + h - 44, PAL.amber, 13);
    text('press 1 · 2 · 3 · 4', x + 20, y + h - 24, PAL.dim, 13);
  }

  // Paint the run-end overlay: victory or death, plus the run's stats summary.
  function drawOver(state) {
    const w = 720, h = 320;
    const x = (CANVAS_W - w) / 2, y = 170;
    panel(x, y, w, h, 'THE RUN ENDS');
    if (state.outcome === 'victory') {
      text('OUTCOME: THE QUEST IS DONE', x + 24, y + 18, PAL.green, 22, true);
      text(state.world.questInfo.label + ' — ' + state.world.questInfo.target, x + 24, y + 52, PAL.white, 15);
    } else {
      text('OUTCOME: DEATH ON THE PASS', x + 24, y + 18, PAL.red, 22, true);
      text('Your bones join the pass. The mountain keeps its dead.', x + 24, y + 52, PAL.text, 15);
    }
    const s = state.stats;
    const rows = [
      `seed ${state.seed} · region ${state.regionIndex + 1}/9 · turn ${state.turn} · HP ${Math.max(0, state.hp)}/${state.maxHp}`,
      `encounters ${s.encounters} (fights ${s.fights} · sneaks ${s.sneaks} · gear uses ${s.gearUses} · retreats ${s.retreats})`,
      `pass changed behind you ${s.changes}× · damage taken ${s.damage}`,
      `gear carried: ${Object.keys(state.gear).map((k) => GEAR[k].label).join(', ') || 'none'}`,
      'press Enter to walk the pass again',
    ];
    rows.forEach((r, i) => text(r, x + 24, y + 90 + i * 26, i === 0 ? PAL.amber : PAL.text, 14));
  }

  // Paint the title screen: game name, seed note, and control hints.
  function drawTitle(state) {
    text('WHEN THE MOUNTAIN CALLS', 360, 250, PAL.white, 34, true);
    text(`seed ${state.seed} · one quest per seed · nine connected regions · the pass changes behind you`, 360, 300, PAL.text, 14);
    text('Arrows/WASD move @ one keyboard turn · 1-4 answer encounters · R rest · Enter begin', 360, 330, PAL.dim, 14);
  }

  // Paint the credits line along the bottom edge of the canvas.
  function drawCredits() {
    text('CREDITS: all art is original hand-drawn ASCII made for this game — no third-party pack used. Original roguelike, not a fork or port.', 16, CANVAS_H - 22, PAL.dim, 12);
  }

  // The single frame entry point: clear the canvas and dispatch to the right
  // sub-painter based on `state.screen`, then always paint the credits line.
  function draw(state) {
    ctx.fillStyle = PAL.bg;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    if (state.screen === SCREEN_TITLE) drawTitle(state);
    else {
      drawHeader(state);
      drawMap(state);
      drawQuestPanel(state);
      drawGearPanel(state);
      drawLog(state);
      if (state.screen === SCREEN_ENCOUNTER) drawEncounter(state);
      if (state.banner && state.screen === SCREEN_PLAY) drawBanner(state);
      if (state.screen === SCREEN_OVER) drawOver(state);
    }
    drawCredits();
  }

  return { draw, size: { w: CANVAS_W, h: CANVAS_H } };
}
