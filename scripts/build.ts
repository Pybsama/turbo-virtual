import { execFileSync } from "node:child_process";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "rolldown";
import config from "../rolldown.config.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Writes `dist/`. Also Playwright's global setup, hence the default export. */
export default async function buildPackage(): Promise<void> {
  await rm(`${root}dist`, { recursive: true, force: true });
  await build(config);
  // Declarations only; --ignoreConfig keeps tests and scripts out of dist.
  execFileSync(
    process.execPath,
    [
      `${root}node_modules/typescript/bin/tsc`,
      "--ignoreConfig",
      "--declaration",
      "--emitDeclarationOnly",
      "--allowImportingTsExtensions",
      "--strict",
      "--target",
      "es2023",
      "--lib",
      "es2023,dom,dom.iterable",
      "--module",
      "preserve",
      "--rootDir",
      "src",
      "--outDir",
      "dist",
      "src/index.ts",
    ],
    { cwd: root, stdio: "inherit" },
  );
  await rewriteTypeImports();
}

/** Points the declarations at `.js` files; tsc rewrites imports in what it emits as JavaScript only. */
async function rewriteTypeImports(): Promise<void> {
  const files = (await readdir(`${root}dist`)).filter((file) => file.endsWith(".d.ts"));
  for (const file of files) {
    const path = `${root}dist/${file}`;
    const types = await readFile(path, "utf8");
    await writeFile(path, types.replaceAll(/((?:from |import\()"\.[^"]*)\.ts"/g, '$1.js"'));
  }
}

if (import.meta.main) await buildPackage();
