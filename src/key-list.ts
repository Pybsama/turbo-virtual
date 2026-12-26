/** The logical order of row keys in a list. Immutable. */
export class KeyList {
  readonly keys: readonly string[];
  readonly #indexes: ReadonlyMap<string, number>;

  /**
   * Reads a list from its JSON attribute form.
   *
   * @throws TypeError when the value is not a JSON array of unique, non-empty strings.
   */
  static parse(json: string | null): KeyList {
    let value: unknown;
    try {
      value = JSON.parse(json ?? "");
    } catch (cause) {
      throw new TypeError("Keys must be a JSON array", { cause });
    }
    if (!Array.isArray(value) || !value.every((key) => typeof key === "string" && key !== "")) {
      throw new TypeError("Keys must be a JSON array of non-empty strings");
    }
    const list = new KeyList(value);
    if (list.#indexes.size !== list.size) throw new TypeError("Keys must be unique");
    return list;
  }

  /** @param keys - Unique, non-empty keys in list order. */
  constructor(keys: readonly string[] = []) {
    this.keys = [...keys];
    this.#indexes = new Map(this.keys.map((key, index) => [key, index]));
  }

  /** Number of keys. */
  get size(): number {
    return this.keys.length;
  }

  /** Whether the list contains `key`. */
  has(key: string): boolean {
    return this.#indexes.has(key);
  }

  /** Position of `key`, or -1 when absent. */
  indexOf(key: string): number {
    return this.#indexes.get(key) ?? -1;
  }

  /** Key at `index`, if any. */
  at(index: number): string | undefined {
    return this.keys.at(index);
  }

  /**
   * Returns a new list with `key` at `index`, clamped to the bounds of the list.
   * The key must not already be in the list.
   */
  // For the stream support planned next; no caller yet.
  insert(key: string, index: number): KeyList {
    const clamped = Math.max(0, Math.min(index, this.size));
    return new KeyList(this.keys.toSpliced(clamped, 0, key));
  }

  /** Returns a new list without `key`, or this list when the key is absent. */
  // For the stream support planned next; no caller yet.
  remove(key: string): KeyList {
    if (!this.has(key)) return this;
    return new KeyList(this.keys.toSpliced(this.indexOf(key), 1));
  }

  /**
   * Finds the nearest key of `previous` that this list still has: `key` itself,
   * else the next one after it, else the one before. Returns null when there is none.
   */
  survivor(key: string, previous: KeyList): string | null {
    if (this.has(key)) return key;
    const from = previous.indexOf(key);
    if (from === -1) return null;
    const kept = (candidate: string) => this.has(candidate);
    return (
      previous.keys.slice(from + 1).find(kept) ??
      previous.keys.slice(0, from).findLast(kept) ??
      null
    );
  }
}
