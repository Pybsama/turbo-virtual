import { execFileSync } from "node:child_process";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build, type BuildOptions } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));

const shared: BuildOptions = {
  absWorkingDir: root,
  entryPoints: ["src/index.ts"],
  bundle: true,
  format: "esm",
  target: "es2023",
  logLevel: "warning",
};

/** Writes `dist/`. Also Playwright's global setup, hence the default export. */
export default async function buildPackage(): Promise<void> {
  await rm(`${root}dist`, { recursive: true, force: true });
  await build({
    ...shared,
    outfile: "dist/index.js",
    external: ["@tanstack/virtual-core"],
  });
  const notice = await readFile(`${root}node_modules/@tanstack/virtual-core/LICENSE`, "utf8");
  await build({
    ...shared,
    outfile: "dist/turbo-virtual.bundle.js",
    // The file is also used on its own, and has virtual-core in it.
    banner: { js: `/*!\nIncludes @tanstack/virtual-core:\n\n${notice.trim()}\n*/` },
    // virtual-core reads this, and there is no bundler to replace it downstream.
    define: { "process.env.NODE_ENV": '"production"' },
  });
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
