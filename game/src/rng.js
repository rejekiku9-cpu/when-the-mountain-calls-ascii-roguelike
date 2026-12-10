// Seeded pseudo-random number generator (xorshift). This file's job: every world,
// encounter roll and pass-change in the game comes from this one stream, so any
// seed always replays the same sequence. Named sub-streams (rngFor) let systems
// draw without stealing each other's rolls.
export function createRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rng() {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** A named sub-stream so systems never steal each other's rolls: rngFor(seed, 'name'). */
export function rngFor(seed, name) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return createRng((seed ^ h) >>> 0);
}

// Pick a random element from a list using this stream.
export function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

// True with the given probability (0..1) using this stream.
export function roll(rng, prob) {
  return rng() < prob;
}
