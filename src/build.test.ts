// Tests what is in `dist/`: run `npm run build` first, as `npm run check` does.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { expect, test } from "vitest";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));

const read = (file: string) => readFile(dist + file, "utf8");

/** The modules that a built file imports, statically or dynamically. */
async function importsOf(file: string): Promise<Set<string>> {
  const { metafile } = await build({
    entryPoints: [dist + file],
    bundle: true,
    format: "esm",
    packages: "external",
    metafile: true,
    write: false,
    logLevel: "silent",
  });
  const imports = Object.values(metafile.inputs).flatMap((input) => input.imports);
  return new Set(imports.map(({ path }) => path));
}

test("the bundle is self-contained", async () => {
  expect(await read("turbo-virtual.bundle.js")).not.toContain("process.env");
  expect(await importsOf("turbo-virtual.bundle.js")).toEqual(new Set());
});

test("the module build keeps virtual-core external", async () => {
  expect(await importsOf("index.js")).toEqual(new Set(["@tanstack/virtual-core"]));
});

test("the types cover the element and its page source", async () => {
  const types = await read("index.d.ts");
  const lists = /export (?:type )?\{([^}]*)\}/g;
  const exported = [...types.matchAll(lists)]
    .flatMap(([, names]) => names!.split(","))
    .map((name) => name.trim());
  expect(exported.toSorted()).toEqual([
    "HttpPageSource",
    "LoadErrorDetail",
    "Page",
    "PageRow",
    "PageSource",
    "Place",
    "RevealAlign",
    "RevealOptions",
    "StaleDetail",
    "TurboVirtualListElement",
  ]);
  // Such as `export *` or an exported declaration.
  expect(types.replaceAll(lists, "")).not.toMatch(/\bexport\b/);
});
