// Keyboard input: arrows/WASD move one keyboard turn, number keys pick an encounter's
// tactical choice, R rests, Enter confirms screens. One job: turn raw key events into
// the game's action vocabulary.
export const ACTION_MOVE = 1, ACTION_CHOICE = 2, ACTION_REST = 4, ACTION_CONFIRM = 8;

const MOVES = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
};

export function createInput(target) {
  const queue = [];
  const push = (a) => queue.push(a);
  target.addEventListener('keydown', (e) => {
    if (MOVES[e.key]) { push({ kind: 'move', dx: MOVES[e.key][0], dy: MOVES[e.key][1] }); e.preventDefault(); }
    else if (e.key >= '1' && e.key <= '4') push({ kind: 'choice', pick: Number(e.key) - 1 });
    else if (e.key === 'r' || e.key === 'R') push({ kind: 'rest' });
    else if (e.key === ' ' || e.key === 'Enter') { push({ kind: 'confirm' }); e.preventDefault(); }
  });
  target.addEventListener('mousedown', () => push({ kind: 'confirm' }));
  return {
    take() { return queue.length ? queue.shift() : null; },
  };
}
