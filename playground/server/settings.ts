// How `/rows` answers, for the whole server and so for every tab. Not part of what a
// server owes the element: this is here to see what the element does meanwhile.

/** Every way, and what the pages call it. */
export const ROWS_MODES = {
  normal: "at once",
  slow: "after 800 ms",
  held: "when released",
  failing: "with an error (503)",
};

export type RowsMode = keyof typeof ROWS_MODES;

let mode: RowsMode = "normal";
const held = new Set<() => void>();

export function isRowsMode(name: string): name is RowsMode {
  return Object.hasOwn(ROWS_MODES, name);
}

export function rowsMode(): RowsMode {
  return mode;
}

/** Changes how rows answer from now on, and answers what the old way still held. */
export function setRowsMode(next: RowsMode): void {
  mode = next;
  release();
}

export function heldCount(): number {
  return held.size;
}

/** Keeps an answer until it is released. The function returned forgets it. */
export function hold(answer: () => void): () => void {
  held.add(answer);
  return () => held.delete(answer);
}

export function release(): void {
  const answers = [...held];
  held.clear();
  for (const answer of answers) answer();
}
