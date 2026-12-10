// game/src/rules.js
// The rules engine for the roguelike: one job — advance the game state one action
// at a time, deterministically.
// It owns: combat resolution (encounter odds + tactical choice outcomes), gear
// effects (charges, counters per foe, gear-gated region gates), and quest/escape
// rules (the quest's true clue at each target tile, the pass-down gate after the
// quest, and death ending the run with its outcome).
// Encounters offer four shown-odds tactical choices: fight / sneak / use gear /
// retreat. Every roll comes from the encounter's own named sub-stream, so the same
// seed and the same choice always replay the same result.
import { MAX_HP, REGION_COUNT, FOES, GEAR, PAL } from './config.js';
import { rngFor } from './rng.js';
import { TILES, buildWorld, mutateRegion } from './worldgen.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_ENCOUNTER = 'encounter';
export const SCREEN_OVER = 'over';

export const CHOICES = ['fight', 'sneak', 'gear', 'retreat'];

export function createState(seed) {
  const world = buildWorld(seed);
  return {
    seed, world,
    screen: SCREEN_PLAY,
    regionIndex: 0,
    x: world.regions[0].entry.x, y: world.regions[0].entry.y,
    hp: MAX_HP, maxHp: MAX_HP,
    gear: {},            // gearKey -> charges remaining (0 = passive item, always kept)
    turn: 1,
    questDone: false,
    outcome: null,       // null | 'victory' | 'dead'
    encounter: null,     // active ordinary encounter
    log: ['You set out along the mountain pass. ' + world.questInfo.label + '.'],
    banner: null,        // "THE PASS HAS CHANGED" banner with turns left
    visited: new Set([0]),
    stats: { encounters: 0, fights: 0, sneaks: 0, gearUses: 0, retreats: 0, changes: 0, damage: 0 },
  };
  world.regions[0].visits = 1; // born here: a return visit is already a backtrack
}

export function hasGear(state, key) {
  return state.gear[key] !== undefined;
}

function log(state, line) {
  state.log.push(line);
  if (state.log.length > 40) state.log.shift();
}

// ---- gear gates ----
// A region's gate only lets the geared through; the ungated take 3 damage pushing past.
function gateCheck(state, region) {
  if (!region.gate) return { ok: true };
  if (hasGear(state, region.gate)) return { ok: true, gear: region.gate };
  return { ok: false, gear: region.gate, cost: 3 };
}

// ---- odds shown in the encounter panel ----
export function encounterOdds(state, foe) {
  const fightBonus = (state.gear.staff !== undefined ? GEAR.staff.bonus.fight : 0)
    + (state.gear.lantern !== undefined ? GEAR.lantern.bonus.fight : 0);
  const sneakBonus = (state.gear.cloak !== undefined ? GEAR.cloak.bonus.sneak : 0)
    + (state.gear.rope !== undefined ? GEAR.rope.bonus.sneak : 0);
  const gearKey = gearCounterFor(state, foe);
  return {
    fight: Math.max(0.10, Math.min(0.95, 0.75 - foe.tough + fightBonus)),
    sneak: Math.max(0.10, Math.min(0.95, 0.70 - foe.sharp + sneakBonus)),
    gear: gearKey,
    retreatClean: 0.70,
  };
}

// Which carried gear trivialises this foe, with charges left to spend.
function gearCounterFor(state, foe) {
  if (foe.id === 'wight' && state.gear.lantern > 0) return 'lantern';
  if (foe.id === 'lion' && state.gear.rope !== undefined && state.gear.rope > 0) return 'rope';
  if (foe.id === 'goblin' && state.gear.cloak !== undefined && state.gear.cloak > 0) return 'cloak';
  return null;
}

export function beginEncounter(state, foeIndex) {
  const region = state.world.regions[state.regionIndex];
  const rng = rngFor(state.seed, `foe${region.foes[foeIndex].id}`);
  const foe = FOES[Math.floor(rng() * FOES.length)];
  state.encounter = { foeIndex, foe, odds: encounterOdds(state, foe) };
  state.screen = SCREEN_ENCOUNTER;
  state.stats.encounters += 1;
  log(state, `An ordinary encounter: ${foe.name} bars the trail.`);
}

function endEncounter(state) {
  const region = state.world.regions[state.regionIndex];
  const f = region.foes[state.encounter.foeIndex];
  if (f) f.alive = false;
  state.encounter = null;
  state.screen = SCREEN_PLAY;
}

function damage(state, n, why) {
  state.hp -= n;
  state.stats.damage += n;
  log(state, `You take ${n} damage (${why}). HP ${Math.max(0, state.hp)}/${state.maxHp}.`);
  if (state.hp <= 0) endRun(state, 'dead');
}

export function endRun(state, outcome) {
  state.outcome = outcome;
  state.screen = SCREEN_OVER;
}

// Resolve a tactical choice. Every roll comes from the encounter's own named sub-stream,
// so the same seed and the same choice always replay the same result.
export function resolveChoice(state, choice) {
  const enc = state.encounter;
  if (!enc) return;
  const rng = rngFor(state.seed, `res${enc.foe.id}t${state.turn}`);
  const odds = enc.odds;
  const statKey = choice === 'gear' ? 'gearUses' : choice + 's';
  state.stats[statKey] += 1;
  if (choice === 'fight') {
    if (rng() < odds.fight) {
      const heal = Math.min(enc.foe.loot, state.maxHp - state.hp);
      state.hp += heal;
      log(state, `You stand your ground and drive off ${enc.foe.name}. You recover ${enc.foe.loot} rations${heal > 0 ? ` and heal ${heal}` : ''}.`);
    } else {
      damage(state, 2 + Math.floor(rng() * 3), `${enc.foe.name} mauls you`);
    }
  } else if (choice === 'sneak') {
    if (rng() < odds.sneak) {
      log(state, `You slip past ${enc.foe.name} unseen. No damage, no loot.`);
    } else {
      damage(state, 1 + Math.floor(rng() * 2), `${enc.foe.name} catches your scent`);
    }
  } else if (choice === 'gear') {
    const key = odds.gear;
    if (key && state.gear[key] > 0) {
      state.gear[key] -= 1;
      log(state, `You use your ${GEAR[key].label}: ${enc.foe.name} recoils and lets you pass. (1 charge spent, ${state.gear[key]} left.)`);
    } else {
      damage(state, 2, 'your improvised trick fails');
    }
  } else if (choice === 'retreat') {
    if (rng() < odds.retreatClean) {
      log(state, 'You fall back a step, unhurt, and give it the trail.');
    } else {
      damage(state, 1, 'a parting swipe as you retreat');
    }
  }
  endEncounter(state);
}

// ---- movement and turns ----
export function tryMove(state, dx, dy) {
  const region = state.world.regions[state.regionIndex];
  const nx = state.x + dx, ny = state.y + dy;
  if (ny < 0 || ny >= region.grid.length || nx >= region.grid[0].length) return;
  // Walking back west off the entry returns you through the pass you already crossed:
  // the previous region's gate — and the pass has changed there while you were away.
  if (nx < 0) {
    if (state.regionIndex === 0) return;
    state.regionIndex -= 1;
    const back = state.world.regions[state.regionIndex];
    state.x = back.exit.x - 1; state.y = back.exit.y;
    state.turn += 1;
    log(state, `You retrace your steps into ${back.name}.`);
    maybeMutate(state, back);
    return;
  }
  const tile = region.grid[ny][nx];
  if (tile === TILES.WALL) return;
  state.x = nx; state.y = ny;
  state.turn += 1;
  if (state.banner) { state.banner.turns -= 1; if (state.banner.turns <= 0) state.banner = null; }
  stepInto(state, region, tile);
}

function stepInto(state, region, tile) {
  if (tile === TILES.CACHE) {
    const key = region.gear;
    state.gear[key] = GEAR[key].charges;
    region.grid[state.y][state.x] = TILES.FLOOR;
    region.cache = null;
    log(state, `Cache found: ${GEAR[key].label}${GEAR[key].charges > 0 ? ` (${GEAR[key].charges} charges)` : ''}.`);
    return;
  }
  if (tile === TILES.TARGET && !state.questDone) {
    state.questDone = true;
    log(state, state.world.quest === 'beast'
      ? 'You circle the beast unseen and drive it from the cirque. The quest is done.'
      : state.world.quest === 'curse'
        ? 'You light the lantern before the cold shrine; the curse breaks with a sound like ice letting go.'
        : 'You lift the Moonstone Bell from the Summit. The quest is done.');
    endRun(state, 'victory');
    return;
  }
  if (tile === TILES.GATE) {
    advanceRegion(state);
    return;
  }
  const foeIndex = region.foes.findIndex((f) => f.alive && f.x === state.x && f.y === state.y);
  if (foeIndex >= 0) { beginEncounter(state, foeIndex); return; }
}

function advanceRegion(state) {
  if (state.regionIndex >= REGION_COUNT - 1) {
    // The east gate of the Summit: leave only after the quest.
    if (!state.questDone) { log(state, 'The pass down opens, but you cannot leave while the quest stands undone.'); return; }
    endRun(state, 'victory');
    return;
  }
  const next = state.world.regions[state.regionIndex + 1];
  const check = gateCheck(state, next);
  if (!check.ok) {
    state.hp -= check.cost;
    state.stats.damage += check.cost;
    log(state, `You push into ${next.name} without ${check.gear} and the mountain takes its toll: ${check.cost} damage. Turn back or suffer.`);
    if (state.hp <= 0) { endRun(state, 'dead'); return; }
  } else if (check.gear) {
    log(state, `Your ${check.gear} bite and hold: you cross into ${next.name} unharmed.`);
  } else {
    log(state, `You pass into ${next.name}.`);
  }
  state.regionIndex += 1;
  state.visited.add(state.regionIndex);
  state.x = next.entry.x; state.y = next.entry.y;
  state.turn += 1;
  // Backtracking later shows a changed pass: entering a region again mutates it.
  maybeMutate(state, next);
}

// Re-entry into any visited region (backtrack) reruns mutateRegion: the pass has changed.
export function maybeMutate(state, region) {
  if (region.visits === 0) { region.visits = 1; return; }
  region.visits += 1;
  const record = mutateRegion(region, state.seed, state.turn);
  if (record) {
    state.stats.changes += 1;
    state.banner = { text: 'THE PASS HAS CHANGED', detail: record.detail, turns: 6 };
    state.world.changeLog.push(record);
    log(state, `THE PASS HAS CHANGED: ${record.detail}`);
  }
}

export function restAction(state) {
  if (state.hp < state.maxHp) {
    state.hp = Math.min(state.maxHp, state.hp + 1);
    state.turn += 1;
    log(state, 'You rest against the stone and bind your wounds. +1 HP.');
  }
}
