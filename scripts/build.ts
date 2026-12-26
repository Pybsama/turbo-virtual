import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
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
  await build({
    ...shared,
    outfile: "dist/turbo-virtual.bundle.js",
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
}

if (import.meta.main) await buildPackage();
