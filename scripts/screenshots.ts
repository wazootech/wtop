/**
 * Draws the README screenshots from made-up sessions: the live view as an SVG terminal, and the web view in dark and
 * light through headless Chrome. Run with `bun run screenshots` from the repository root. Set CHROME to the browser's
 * path when it is not in the usual place.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Listener } from "@/core/feed.ts";
import { press } from "@/tui/press.ts";
import { screen } from "@/tui/screen.ts";
import { initialState, withSessions } from "@/tui/state.ts";
import { serve } from "@/web/server.ts";
import { demoSessions } from "./screenshots/demo.ts";
import { terminalSvg } from "./screenshots/terminal-svg.ts";

const OUT = "docs/screenshots";
const TERMINAL = { columns: 100, rows: 21 };
const WINDOW = { width: 1100, height: 360 };

const CHROMES: Record<string, string[]> = {
  win32: [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  ],
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
  linux: ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
};

async function findChrome(): Promise<string> {
  for (const path of [process.env.CHROME ?? "", ...(CHROMES[process.platform] ?? [])]) {
    if (path && (await Bun.file(path).exists())) return path;
  }
  throw new Error("no Chrome found: set CHROME to its path");
}

/** Saves a screenshot of `url` with the page's color scheme set, so the web view shows its dark or light theme. */
async function shoot(chrome: string, url: string, scheme: "dark" | "light", file: string): Promise<void> {
  const profile = await mkdtemp(join(tmpdir(), "wtop-shot-"));
  const args = [
    "--headless",
    "--disable-gpu",
    "--hide-scrollbars",
    `--user-data-dir=${profile}`,
    `--blink-settings=preferredColorScheme=${scheme === "dark" ? 0 : 1}`,
    `--window-size=${WINDOW.width},${WINDOW.height}`,
    "--force-device-scale-factor=2",
    "--timeout=3000",
    `--screenshot=${join(process.cwd(), file)}`,
    url,
  ];
  const run = Bun.spawn([chrome, ...args], { stdout: "ignore", stderr: "ignore" });
  const code = await run.exited;
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  if (code !== 0 || !(await Bun.file(file).exists())) throw new Error(`Chrome failed on ${file}`);
}

const now = Date.now();
const sessions = demoSessions(now);

// Enter opens the selected session, the one that needs you, so the picture shows its details too.
const state = press(withSessions(initialState(), { sessions }, now), "enter", 1).state;
const lines = screen(state, TERMINAL, now).lines;
await Bun.write(`${OUT}/tui.svg`, terminalSvg(lines, TERMINAL.columns, "wtop"));

const feed = { subscribe: (listener: Listener) => (listener({ sessions }), () => {}) };
const server = serve(feed, 0);
try {
  const chrome = await findChrome();
  for (const scheme of ["dark", "light"] as const) {
    await shoot(chrome, `http://127.0.0.1:${server.port}/`, scheme, `${OUT}/web-${scheme}.png`);
  }
} finally {
  void server.stop(true);
}
console.log(`wrote ${OUT}/tui.svg, web-dark.png, and web-light.png`);
