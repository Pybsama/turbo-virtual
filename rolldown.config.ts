import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { BuildOptions } from "rolldown";

const root = fileURLToPath(new URL(".", import.meta.url));
const notice = readFileSync(`${root}node_modules/@tanstack/virtual-core/LICENSE`, "utf8");

export default [
  {
    cwd: root,
    input: "src/index.ts",
    external: ["@tanstack/virtual-core"],
    transform: { target: "es2023" },
    output: { file: "dist/index.js", format: "es" },
  },
  {
    cwd: root,
    input: "src/index.ts",
    transform: {
      target: "es2023",
      // virtual-core reads this, and there is no bundler to replace it downstream.
      define: { "process.env.NODE_ENV": '"production"' },
    },
    output: {
      file: "dist/turbo-virtual.bundle.js",
      format: "es",
      // The file is also used on its own, and has virtual-core in it.
      postBanner: `/*!\nIncludes @tanstack/virtual-core:\n\n${notice.trim()}\n*/`,
    },
  },
] satisfies BuildOptions[];
