import { expect, test } from "bun:test";

/** Starts the view in a pseudo-terminal and collects everything it writes. */
function start() {
  let output = "";
  const decoder = new TextDecoder();
  const child = Bun.spawn([process.execPath, `${import.meta.dir}/view-app.ts`], {
    cwd: `${import.meta.dir}/..`,
    env: { ...process.env, TERM: "xterm-256color" },
    terminal: { cols: 80, rows: 12, data: (_terminal, data) => void (output += decoder.decode(data)) },
  });
  const terminal = child.terminal!;
  let seen = 0;
  /** Waits for text written since the last match. */
  async function sees(text: string) {
    for (let waited = 0; waited < 8000; waited += 20) {
      const at = output.indexOf(text, seen);
      if (at >= 0) return void (seen = at + text.length);
      await Bun.sleep(20);
    }
    throw new Error(`never saw "${text}" in ${JSON.stringify(output.slice(-600))}`);
  }
  return { child, terminal, sees, output: () => output };
}

test("works in a real terminal: draw, select, open, resize, and quit", async () => {
  const view = start();
  try {
    await view.sees("Bravo task");
    // Past the empty Working heading and the Recent heading to Bravo, then open it.
    view.terminal.write("jjj");
    view.terminal.write("\r");
    await view.sees("bbbb2222 ·");
    // Only changed cells are drawn, so look for the text that opening Alpha adds.
    view.terminal.write("\u001b");
    view.terminal.write("kkk\r");
    await view.sees("Waiting on");
    view.terminal.resize(20, 12);
    // The renderer may move the cursor over the spaces between words, so look for the last word alone.
    await view.sees("small");
    view.terminal.resize(80, 12);
    await view.sees("Alpha task");
    view.terminal.write("q");
    await view.sees("view closed by key");
    expect(await view.child.exited).toBe(0);
    // Windows rewrites a program's control sequences, so they can only be checked elsewhere.
    if (process.platform !== "win32") {
      expect(view.output()).toContain("\u001b[?1049h");
      expect(view.output().lastIndexOf("\u001b[?1049l")).toBeGreaterThan(view.output().lastIndexOf("Alpha task"));
    }
  } finally {
    view.child.kill();
    view.terminal.close();
  }
}, 30_000);

test("treats Ctrl-C as quit and restores the terminal", async () => {
  const view = start();
  try {
    await view.sees("Alpha task");
    view.terminal.write("\u0003");
    await view.sees("view closed by key");
    expect(await view.child.exited).toBe(0);
  } finally {
    view.child.kill();
    view.terminal.close();
  }
}, 30_000);

// The view is the terminal's own program here, so there is no job control and the system ignores the request.
test.skipIf(process.platform === "win32")(
  "comes back after a suspend request that the system ignores",
  async () => {
    const view = start();
    try {
      await view.sees("Alpha task");
      view.terminal.write("\u001a");
      await view.sees("\u001b[?1049l");
      await view.sees("Alpha task");
      view.terminal.write("q");
      await view.sees("view closed by key");
    } finally {
      view.child.kill();
      view.terminal.close();
    }
  },
  30_000,
);

test.skipIf(process.platform === "win32")(
  "restores the terminal when terminated",
  async () => {
    const view = start();
    try {
      await view.sees("Alpha task");
      view.child.kill("SIGTERM");
      await view.sees("\u001b[?1049l");
      expect(await view.child.exited).toBe(143);
    } finally {
      view.child.kill();
      view.terminal.close();
    }
  },
  30_000,
);
