// game/src/rules.js
// The rules engine for the roguelike: one job — advance the game state one action
// at a time, deterministically. It owns combat resolution (encounter odds plus the
// four tactical choices), gear effects (charges, per-foe counters, region gates),
// and quest/escape rules (the target tile, the pass-down gate after the quest, and
// death ending the run with its outcome). Encounters offer fight / sneak / gear /
// retreat, and every roll comes from the encounter's own named sub-stream so the
// same seed and choice always replay identically.

// ---- module imports ----
// MAX_HP caps player health; REGION_COUNT is the number of regions in the pass.
// FOES is the shared encounter roster; GEAR is the gear definitions (charges,
// gates, encounter bonuses); PAL is the colour palette used by rendering.
// rngFor returns a named, seeded, reproducible random-number stream.
// TILES holds the grid glyph constants; buildWorld creates all regions from a seed;
// mutateRegion reshapes a region when the pass changes behind the player.
import { MAX_HP, REGION_COUNT, FOES, GEAR, PAL } from './config.js';
import { rngFor } from './rng.js';
import { TILES, buildWorld, mutateRegion } from './worldgen.js';

// ---- screen constants ----
// Each screen name drives what the UI renders: title, play, the encounter panel,
// or the game-over screen.
export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_ENCOUNTER = 'encounter';
export const SCREEN_OVER = 'over';

// ---- choice constants ----
// The four tactical options shown in an encounter panel, in display order.
// fight and sneak roll against foe odds; gear spends a counter; retreat risks a
// parting swipe.
export const CHOICES = ['fight', 'sneak', 'gear', 'retreat'];

// ---- state creation ----
// createState builds a fresh run from a seed: it generates all nine regions,
// picks the quest deterministically from the seed, places the player at region 0's
// entry tile, and seeds the run log with the quest label.

export function createState(seed) {
  // Build all nine regions and pick the quest deterministically from the seed.
  const world = buildWorld(seed);
  return {
    // The world seed and the generated world.
    seed, world,
    // Always begin in play mode.
    screen: SCREEN_PLAY,
    // Start in region 0 (the Foothold Meadow).
    regionIndex: 0,
    // Start at region 0's entry tile.
    x: world.regions[0].entry.x, y: world.regions[0].entry.y,
    // Full health at the start of the run.
    hp: MAX_HP, maxHp: MAX_HP,
    // gearKey -> charges remaining (0 = passive item, always kept).
    gear: {},
    // Turn counter, starting at 1.
    turn: 1,
    // Set once the quest target is reached; required to exit the Summit.
    questDone: false,
    // null | 'victory' | 'dead'.
    outcome: null,
    // active ordinary encounter, null when not in an encounter.
    encounter: null,
    // Run log, trimmed to the last 40 entries.
    log: ['You set out along the mountain pass. ' + world.questInfo.label + '.'],
    // "THE PASS HAS CHANGED" banner with turns left.
    banner: null,
    // Set of region indexes visited so far; region 0 counts as visited at birth.
    visited: new Set([0]),
    // Tallies: encounters, fights, sneaks, gear uses, retreats, pass changes,
    // and cumulative damage taken.
    stats: { encounters: 0, fights: 0, sneaks: 0, gearUses: 0, retreats: 0, changes: 0, damage: 0 },
  };
  // Born here: a return visit to region 0 already counts as a backtrack.
  world.regions[0].visits = 1; // born here: a return visit is already a backtrack
}

// ---- gear queries ----
// hasGear reports whether the player carries a given gear key at all.

export function hasGear(state, key) {
  // A gear key is present when its entry is not undefined in the gear map.
  return state.gear[key] !== undefined;
}

// ---- logging ----
// log appends a line to the run log, keeping only the most recent 40 entries.

function log(state, line) {
  // Append the line to the run log.
  state.log.push(line);
  // Drop the oldest entry once the log exceeds 40 lines.
  if (state.log.length > 40) state.log.shift();
}

// ---- gear gates ----
// A region's gate only lets the geared through; the ungated take 3 damage pushing
// past. Returns { ok } when the gate is open, otherwise { ok: false, gear, cost }.

function gateCheck(state, region) {
  // No gate on this region: passage is free.
  if (!region.gate) return { ok: true };
  // Carry the required gear: cross unharmed.
  if (hasGear(state, region.gate)) return { ok: true, gear: region.gate };
  // No gate gear: crossing inflicts the toll.
  return { ok: false, gear: region.gate, cost: 3 };
}

// ---- odds shown in the encounter panel ----
// encounterOdds computes the live win chances for each tactical choice against a
// foe, applying gear bonuses and clamping every percentage between 10% and 95%.

export function encounterOdds(state, foe) {
  // Fight bonus stacks from the oak staff (+0.20) and iron lantern (+0.05).
  const fightBonus = (state.gear.staff !== undefined ? GEAR.staff.bonus.fight : 0)
    + (state.gear.lantern !== undefined ? GEAR.lantern.bonus.fight : 0);
  // Sneak bonus stacks from the wolf cloak (+0.20) and piton rope (+0.10).
  const sneakBonus = (state.gear.cloak !== undefined ? GEAR.cloak.bonus.sneak : 0)
    + (state.gear.rope !== undefined ? GEAR.rope.bonus.sneak : 0);
  // Which carried gear trivialises this foe, if any and with charges left.
  const gearKey = gearCounterFor(state, foe);
  return {
    // 0.75 base minus foe toughness, plus fight bonus, clamped to [0.10, 0.95].
    fight: Math.max(0.10, Math.min(0.95, 0.75 - foe.tough + fightBonus)),
    // 0.70 base minus foe sharpness, plus sneak bonus, clamped to [0.10, 0.95].
    sneak: Math.max(0.10, Math.min(0.95, 0.70 - foe.sharp + sneakBonus)),
    // The trivialising gear key, or null when none applies.
    gear: gearKey,
    // Flat 70% chance to retreat without harm.
    retreatClean: 0.70,
  };
}

// Which carried gear trivialises this foe, with charges left to spend.
// Lantern counters wights, rope counters lions, cloak counters goblins.
function gearCounterFor(state, foe) {
  // Lantern (charges > 0) trivialises wights.
  if (foe.id === 'wight' && state.gear.lantern > 0) return 'lantern';
  // Rope (present and charged) trivialises lions.
  if (foe.id === 'lion' && state.gear.rope !== undefined && state.gear.rope > 0) return 'rope';
  // Cloak (present and charged) trivialises goblins.
  if (foe.id === 'goblin' && state.gear.cloak !== undefined && state.gear.cloak > 0) return 'cloak';
  // No carried gear trivialises this foe.
  return null;
}

// ---- encounters ----
// beginEncounter picks the foe for the current region's encounter slot, rolls the
// encounter sub-stream so results are deterministic per seed and foe, and opens the
// encounter panel.

export function beginEncounter(state, foeIndex) {
  const region = state.world.regions[state.regionIndex];
  // Named sub-stream: foe<id> — the same seed always rolls the same foe here.
  const rng = rngFor(state.seed, `foe${region.foes[foeIndex].id}`);
  // Draw a foe at random from the shared foe roster.
  const foe = FOES[Math.floor(rng() * FOES.length)];
  // Store the active encounter (foe slot, foe data, live odds).
  state.encounter = { foeIndex, foe, odds: encounterOdds(state, foe) };
  // Switch to the encounter panel.
  state.screen = SCREEN_ENCOUNTER;
  // Count this encounter.
  state.stats.encounters += 1;
  log(state, `An ordinary encounter: ${foe.name} bars the trail.`);
}

// endEncounter marks the met foe dead and returns to play mode.

function endEncounter(state) {
  const region = state.world.regions[state.regionIndex];
  const f = region.foes[state.encounter.foeIndex];
  // Mark the met foe dead so it cannot be encountered again.
  if (f) f.alive = false;
  state.encounter = null;
  // Return to play mode.
  state.screen = SCREEN_PLAY;
}

// damage subtracts HP, records running damage, logs it, and ends the run as 'dead'
// if HP hits zero or below.

function damage(state, n, why) {
  // Subtract damage from HP and add to the running damage total.
  state.hp -= n;
  state.stats.damage += n;
  log(state, `You take ${n} damage (${why}). HP ${Math.max(0, state.hp)}/${state.maxHp}.`);
  // If HP reaches zero or below, end the run as dead.
  if (state.hp <= 0) endRun(state, 'dead');
}

// endRun records the outcome and switches to the game-over screen.

export function endRun(state, outcome) {
  // Record the run outcome.
  state.outcome = outcome;
  // Switch to the game-over screen.
  state.screen = SCREEN_OVER;
}

// ---- tactical resolution ----
// Resolve a tactical choice. Every roll comes from the encounter's own named sub-
// stream, so the same seed and the same choice always replay the same result.

export function resolveChoice(state, choice) {
  const enc = state.encounter;
  // No active encounter: nothing to resolve.
  if (!enc) return;
  // Named sub-stream: res<foe id>t<turn> — deterministic per seed, foe, and turn.
  const rng = rngFor(state.seed, `res${enc.foe.id}t${state.turn}`);
  const odds = enc.odds;
  // Track which stat the choice bumps: gear uses 'gearUses', others use '<choice>s'.
  const statKey = choice === 'gear' ? 'gearUses' : choice + 's';
  state.stats[statKey] += 1;
  if (choice === 'fight') {
    // Fight: win with odds.fight. On victory you recover loot as rations and heal up
    // to max HP; on failure the foe mauls you for 2..4 damage.
    if (rng() < odds.fight) {
      const heal = Math.min(enc.foe.loot, state.maxHp - state.hp);
      state.hp += heal;
      log(state, `You stand your ground and drive off ${enc.foe.name}. You recover ${enc.foe.loot} rations${heal > 0 ? ` and heal ${heal}` : ''}.`);
    } else {
      damage(state, 2 + Math.floor(rng() * 3), `${enc.foe.name} mauls you`);
    }
  } else if (choice === 'sneak') {
    // Sneak: win with odds.sneak for no damage and no loot; on failure take 1..3
    // damage as the foe catches your scent.
    if (rng() < odds.sneak) {
      log(state, `You slip past ${enc.foe.name} unseen. No damage, no loot.`);
    } else {
      damage(state, 1 + Math.floor(rng() * 2), `${enc.foe.name} catches your scent`);
    }
  } else if (choice === 'gear') {
    // Gear: if the trivialising gear has charges, spend one and pass unharmed;
    // otherwise the improvised trick fails for 2 damage.
    const key = odds.gear;
    if (key && state.gear[key] > 0) {
      state.gear[key] -= 1;
      log(state, `You use your ${GEAR[key].label}: ${enc.foe.name} recoils and lets you pass. (1 charge spent, ${state.gear[key]} left.)`);
    } else {
      damage(state, 2, 'your improvised trick fails');
    }
  } else if (choice === 'retreat') {
    // Retreat: clean with 70% odds, otherwise take 1 damage from a parting swipe.
    if (rng() < odds.retreatClean) {
      log(state, 'You fall back a step, unhurt, and give it the trail.');
    } else {
      damage(state, 1, 'a parting swipe as you retreat');
    }
  }
  endEncounter(state);
}

// ---- movement and turns ----
// tryMove attempts to move the player by (dx, dy), handling out-of-bounds,
// west-edge backtracking into previous regions, walls, and tile effects.

export function tryMove(state, dx, dy) {
  const region = state.world.regions[state.regionIndex];
  const nx = state.x + dx, ny = state.y + dy;
  // Off the top/bottom edge or past the right edge: cannot move there.
  if (ny < 0 || ny >= region.grid.length || nx >= region.grid[0].length) return;
  // Walking back west off the entry returns you through the pass you already crossed:
  // the previous region's gate — and the pass has changed there while you were away.
  if (nx < 0) {
    // Cannot go further west than region 0.
    if (state.regionIndex === 0) return; // cannot go further west than region 0
    state.regionIndex -= 1;
    const back = state.world.regions[state.regionIndex];
    state.x = back.exit.x - 1; state.y = back.exit.y;
    state.turn += 1;
    log(state, `You retrace your steps into ${back.name}.`);
    maybeMutate(state, back);
    return;
  }
  const tile = region.grid[ny][nx];
  if (tile === TILES.WALL) return; // walls block movement
  state.x = nx; state.y = ny;
  state.turn += 1;
  // Tick down the banner; dismiss it when its turns run out.
  if (state.banner) { state.banner.turns -= 1; if (state.banner.turns <= 0) state.banner = null; }
  stepInto(state, region, tile);
}

// stepInto handles what happens when the player steps onto a tile: caches, targets,
// gates, and foes on that tile.

function stepInto(state, region, tile) {
  if (tile === TILES.CACHE) {
    // Pick up the region's gear, set its charges, and clear the cache tile.
    const key = region.gear;
    state.gear[key] = GEAR[key].charges;
    region.grid[state.y][state.x] = TILES.FLOOR;
    region.cache = null;
    log(state, `Cache found: ${GEAR[key].label}${GEAR[key].charges > 0 ? ` (${GEAR[key].charges} charges)` : ''}.`);
    return;
  }
  if (tile === TILES.TARGET && !state.questDone) {
    // Reaching the quest target completes the quest and wins the run.
    state.questDone = true;
    // beast: drive the beast from the cirque; curse: light the lantern at the shrine;
    // relic: lift the Moonstone Bell from the Summit.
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
  // If an alive foe stands on this tile, begin an encounter with it.
  const foeIndex = region.foes.findIndex((f) => f.alive && f.x === state.x && f.y === state.y);
  if (foeIndex >= 0) { beginEncounter(state, foeIndex); return; }
}

// ---- region advancement ----
// advanceRegion moves the player into the next region east, checking the gate,
// applying gate damage if unmet, and recording the visit.

function advanceRegion(state) {
  // The east gate of the Summit: leave only after the quest is done.
  if (state.regionIndex >= REGION_COUNT - 1) {
    if (!state.questDone) { log(state, 'The pass down opens, but you cannot leave while the quest stands undone.'); return; }
    endRun(state, 'victory');
    return;
  }
  const next = state.world.regions[state.regionIndex + 1];
  const check = gateCheck(state, next);
  if (!check.ok) {
    // Push through ungated: take 3 damage, possibly dying.
    state.hp -= check.cost;
    state.stats.damage += check.cost;
    log(state, `You push into ${next.name} without ${check.gear} and the mountain takes its toll: ${check.cost} damage. Turn back or suffer.`);
    if (state.hp <= 0) { endRun(state, 'dead'); return; }
  } else if (check.gear) {
    // Gated and geared: cross unharmed.
    log(state, `Your ${check.gear} bite and hold: you cross into ${next.name} unharmed.`);
  } else {
    // No gate at all: cross unharmed.
    log(state, `You pass into ${next.name}.`);
  }
  state.regionIndex += 1;
  state.visited.add(state.regionIndex);
  state.x = next.entry.x; state.y = next.entry.y;
  state.turn += 1;
  // Backtracking later shows a changed pass: entering a region again mutates it.
  maybeMutate(state, next);
}

// ---- pass mutation ----
// maybeMutate reruns mutateRegion when re-entering a visited region: the pass has
// changed behind you. First visits are recorded but not mutated. When a change
// occurs, bump the change stat, show the banner, push to the change log, and log it.

export function maybeMutate(state, region) {
  if (region.visits === 0) { region.visits = 1; return; } // first visit: just mark it
  region.visits += 1;
  const record = mutateRegion(region, state.seed, state.turn);
  if (record) {
    state.stats.changes += 1;
    state.banner = { text: 'THE PASS HAS CHANGED', detail: record.detail, turns: 6 };
    state.world.changeLog.push(record);
    log(state, `THE PASS HAS CHANGED: ${record.detail}`);
  }
}

// ---- resting ----
// restAction heals 1 HP (up to max) and spends a turn. No-op when already at full HP.

export function restAction(state) {
  if (state.hp < state.maxHp) {
    state.hp = Math.min(state.maxHp, state.hp + 1);
    state.turn += 1;
    log(state, 'You rest against the stone and bind your wounds. +1 HP.');
  }
}
