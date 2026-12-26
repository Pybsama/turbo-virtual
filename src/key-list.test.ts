import { describe, expect, test } from "vitest";
import { KeyList } from "./key-list.ts";

describe("KeyList", () => {
  const abc = new KeyList(["a", "b", "c", "d"]);

  test("lookups", () => {
    expect(abc.indexOf("c")).toBe(2);
    expect(abc.indexOf("x")).toBe(-1);
    expect(abc.at(9)).toBeUndefined();
  });

  test("insert and remove return new lists", () => {
    expect(abc.insert("x", 1).keys).toEqual(["a", "x", "b", "c", "d"]);
    expect(abc.insert("x", 99).keys).toEqual(["a", "b", "c", "d", "x"]);
    expect(abc.remove("b").keys).toEqual(["a", "c", "d"]);
    expect(abc.remove("x")).toBe(abc);
    expect(abc.keys).toEqual(["a", "b", "c", "d"]);
  });

  test("survivor prefers the key, then the next, then the previous", () => {
    expect(new KeyList(["d", "b"]).survivor("b", abc)).toBe("b");
    expect(new KeyList(["a", "d"]).survivor("b", abc)).toBe("d");
    expect(new KeyList(["a"]).survivor("c", abc)).toBe("a");
    expect(new KeyList([]).survivor("c", abc)).toBeNull();
  });

  test("parse rejects bad input", () => {
    for (const bad of [null, "", "{", "{}", "[1]", '["a","a"]', '[""]']) {
      expect(() => KeyList.parse(bad)).toThrow(TypeError);
    }
    expect(KeyList.parse('["a","b"]').keys).toEqual(["a", "b"]);
  });
});
