// Runs the live view in a real terminal with made-up sessions, for the pseudo-terminal test.
import type { Listener } from "@/core/feed.ts";
import { runView } from "@/tui/app.ts";
import { session } from "./records.ts";

const sessions = [
  session({ key: "aaaa1111", title: "Alpha task", status: "needs", needs: "approve alpha" }),
  session({ key: "bbbb2222", title: "Bravo task" }),
];

await runView({
  color: false,
  matches: () => true,
  feed: { subscribe: (listener: Listener) => (listener({ sessions }), () => {}), refresh: () => {} },
});
process.stdout.write("view closed by key\n");
