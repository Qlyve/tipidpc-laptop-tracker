import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { build as esbuild } from "esbuild";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

function mv3ExtensionPlugin(): Plugin {
  const htmlRenames: Record<string, string> = {
    "src/popup/index.html": "popup.html",
    "src/options/index.html": "options.html",
    "src/offscreen/offscreen.html": "offscreen.html"
  };

  return {
    name: "mv3-extension-build",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const [fileName, chunk] of Object.entries(bundle)) {
        const targetName = htmlRenames[fileName];
        if (targetName && chunk.type === "asset" && typeof chunk.source === "string") {
          chunk.fileName = targetName;
          chunk.source = chunk.source
            .replace(/(?:\.\.\/)+assets\//g, "./assets/")
            .replace(/(["'])\/assets\//g, "$1./assets/")
            .replace(/(?:\.\.\/)+icons\//g, "./icons/")
            .replace(/(["'])\/icons\//g, "$1./icons/");
          delete bundle[fileName];
          bundle[targetName] = chunk;
        }
      }
    },
    async writeBundle(outputOptions) {
      const outDir = outputOptions.dir ?? resolve(rootDir, "dist");
      const contentEntry = resolve(rootDir, "src/extractor/contentScript.ts");
      const swEntry = resolve(rootDir, "src/background/serviceWorker.ts");

      if (existsSync(contentEntry)) {
        await esbuild({
          entryPoints: [contentEntry],
          bundle: true,
          format: "iife",
          platform: "browser",
          target: "es2022",
          outfile: resolve(outDir, "contentScript.js"),
          sourcemap: false,
          minify: false
        });
      }

      if (existsSync(swEntry)) {
        await esbuild({
          entryPoints: [swEntry],
          bundle: true,
          format: "iife",
          platform: "browser",
          target: "es2022",
          outfile: resolve(outDir, "serviceWorker.js"),
          sourcemap: false,
          minify: false
        });
      }
    }
  };
}

function resolveAvailableHtmlInputs(): Record<string, string> {
  const candidates: Record<string, string> = {
    popup: resolve(rootDir, "src/popup/index.html"),
    options: resolve(rootDir, "src/options/index.html"),
    offscreen: resolve(rootDir, "src/offscreen/offscreen.html")
  };

  const inputs: Record<string, string> = {};
  for (const [name, filePath] of Object.entries(candidates)) {
    if (existsSync(filePath)) {
      inputs[name] = filePath;
    }
  }
  return inputs;
}

export default defineConfig({
  base: "./",
  publicDir: "public",
  plugins: [mv3ExtensionPlugin()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: resolveAvailableHtmlInputs(),
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]"
      }
    }
  }
});
