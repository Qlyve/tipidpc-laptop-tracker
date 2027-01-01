import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const outDir = resolve(rootDir, "dist-local");
mkdirSync(outDir, { recursive: true });

await Promise.all([
  esbuild({
    entryPoints: [resolve(rootDir, "src/local/serverCli.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    packages: "external",
    outfile: resolve(outDir, "server.mjs"),
    sourcemap: false,
    minify: false
  }),
  esbuild({
    entryPoints: [resolve(rootDir, "src/local/cliSync.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    packages: "external",
    outfile: resolve(outDir, "sync.mjs"),
    sourcemap: false,
    minify: false
  })
]);

console.log("Built dist-local/server.mjs and dist-local/sync.mjs");
