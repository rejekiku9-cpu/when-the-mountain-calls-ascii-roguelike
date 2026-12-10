// Keyboard input: turns raw DOM key events into the game's action vocabulary.
// Arrows/WASD move one keyboard turn, number keys pick an encounter's tactical
// choice, R rests, Enter/Space confirms screens, and mouse clicks also confirm.
// One job: translate raw key events into the small set of actions the game
// loop understands (move, choice, rest, confirm).
//
// Action kinds are bitmask flags so callers can combine or test them cheaply:
// MOVE shifts the player, CHOICE selects a numbered encounter option,
// REST spends a turn to recover, and CONFIRM advances UI screens.

// Bitmask constants naming each kind of player action the game understands.
// Exported so rules.js and main.js can test against them without importing the
// queue machinery.
export const ACTION_MOVE = 1, ACTION_CHOICE = 2, ACTION_REST = 4, ACTION_CONFIRM = 8;

// Map of physical keys to movement deltas. Covers both arrow keys and WASD,
// in upper- and lower-case so the controls feel forgiving regardless of
// keyboard layout or shift state.
// Each entry is [dx, dy] in grid coordinates: negative y is up the screen.
const MOVES = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
};

// Build an input reader that turns key and mouse events on `target` into a FIFO
// queue of action objects. The game loop drains this queue one action per frame
// via take(), so no input is ever dropped even if it arrives between frames.
export function createInput(target) {
  // FIFO of pending actions waiting to be consumed by the game loop.
  const queue = [];
  // Append one action to the tail of the queue.
  const push = (a) => queue.push(a);

  // Keyboard listener: classify the keypress and enqueue exactly one action,
  // preventing the browser's default scrolling/selection for game keys.
  target.addEventListener('keydown', (e) => {
    if (MOVES[e.key]) { push({ kind: 'move', dx: MOVES[e.key][0], dy: MOVES[e.key][1] }); e.preventDefault(); }
    else if (e.key >= '1' && e.key <= '4') push({ kind: 'choice', pick: Number(e.key) - 1 });
    else if (e.key === 'r' || e.key === 'R') push({ kind: 'rest' });
    else if (e.key === ' ' || e.key === 'Enter') { push({ kind: 'confirm' }); e.preventDefault(); }
  });

  // Mouse listener: any click counts as a confirm action (advances menus/dialogs).
  target.addEventListener('mousedown', () => push({ kind: 'confirm' }));

  // Public surface: take() removes and returns the oldest pending action, or
  // null when the queue is empty. No other mutators are exposed so the queue
  // can only be fed by the listeners above.
  return {
    take() { return queue.length ? queue.shift() : null; },
  };
}
