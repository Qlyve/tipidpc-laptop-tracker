import { spawn } from "node:child_process";
import { createLocalAppServer } from "./server";

function openInDefaultBrowser(url: string): void {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], {
      detached: true,
      stdio: "ignore"
    }).unref();
    return;
  }
  const opener = process.platform === "darwin" ? "open" : "xdg-open";
  spawn(opener, [url], { detached: true, stdio: "ignore" }).unref();
}

async function isTrackerAlreadyRunning(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    if (!res.ok) {
      return false;
    }
    const data = (await res.json()) as { ok?: boolean; app?: string };
    return data.ok === true && data.app === "tipidpc-laptop-tracker";
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const shouldOpen = process.argv.includes("--open");
  const requestedPort = Number(process.env.PORT ?? 4173);
  const port = Number.isFinite(requestedPort) ? requestedPort : 4173;
  const app = createLocalAppServer();

  try {
    const info = await app.listen(port, "127.0.0.1");
    console.log(`TipidPC Laptop Tracker running at ${info.url}`);
    console.log("Keep this window open while syncing (or click Quit App in the browser).");
    if (shouldOpen) {
      openInDefaultBrowser(info.url);
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "EADDRINUSE") {
      if (await isTrackerAlreadyRunning(port)) {
        const existingUrl = `http://127.0.0.1:${port}`;
        console.log(`TipidPC Laptop Tracker is already running at ${existingUrl}`);
        if (shouldOpen) {
          openInDefaultBrowser(existingUrl);
        }
        return;
      }
      const fallback = await app.listen(0, "127.0.0.1");
      console.log(`TipidPC Laptop Tracker running at ${fallback.url}`);
      if (shouldOpen) {
        openInDefaultBrowser(fallback.url);
      }
      return;
    }
    throw error;
  }
}

void main();
