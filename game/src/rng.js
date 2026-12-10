// Seeded pseudo-random number generator: a small xorshift. One job: every world,
// encounter roll and pass-change comes from this stream, so a seed always replays.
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

export function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

export function roll(rng, prob) {
  return rng() < prob;
}
