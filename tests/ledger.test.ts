// The sent-ledger under contention: of claims made at once, exactly one wins, even when an expired claim is in the way.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { COOLDOWN_MS, createLedger, diskFiles, type Files } from "@/actions/ledger.ts";

const ID = "00000001-aaaa-4bbb-8ccc-dddddddddddd";
let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(`${tmpdir()}/wtop-ledger-`);
});
afterEach(async () => await rm(dir, { recursive: true, force: true }));

/** A claim file as every past send leaves behind: older than the cooldown. */
async function expired(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  await writeFile(`${folder}/${ID}`, "");
  const old = new Date(Date.now() - 2 * COOLDOWN_MS);
  await utimes(`${folder}/${ID}`, old, old);
}

const outcome = (claim: Promise<void>) =>
  claim.then(
    () => "won",
    (error: Error) => error.message,
  );
/** A few turns of the event loop, so the second claim starts at a different step of the first. */
const ticks = (n: number) => new Promise<void>((done) => (n ? setImmediate(() => ticks(n - 1).then(done)) : done()));

test("a takeover never removes a claim that another process has just made", async () => {
  await expired(dir);
  // Process A stops just before it removes the expired claim; process B claims in that gap.
  let reached = () => {};
  let resume = () => {};
  const atRemove = new Promise<void>((done) => (reached = done));
  const gate = new Promise<void>((done) => (resume = done));
  const paused: Files = {
    ...diskFiles,
    async remove(path) {
      if (path.endsWith(ID)) {
        reached();
        await gate;
      }
      return diskFiles.remove(path);
    },
  };
  const a = outcome(createLedger(dir, COOLDOWN_MS, Date.now, paused).claim(ID));
  await atRemove;
  const b = await outcome(createLedger(dir, COOLDOWN_MS, Date.now, { ...diskFiles }).claim(ID));
  resume();
  const results = [await a, b];
  expect(results.filter((result) => result === "won")).toEqual(["won"]);
  expect(results.find((result) => result !== "won")).toContain("another wtop is claiming");
});

test("of two claims at once over an expired claim, exactly one wins, in one process or two", async () => {
  for (let trial = 0; trial < 150; trial++) {
    const folder = `${dir}/${trial}`;
    await expired(folder);
    // The same Files is one process, whose claims wait for each other; two Files are two processes.
    const second = trial % 2 ? diskFiles : { ...diskFiles };
    const results = await Promise.all([
      outcome(createLedger(folder).claim(ID)),
      ticks(trial % 7).then(() => outcome(createLedger(folder, COOLDOWN_MS, Date.now, second).claim(ID))),
    ]);
    expect(results.filter((result) => result === "won")).toEqual(["won"]);
    // In one process the second claim waits for the first, so it sees the new claim and says how long to wait.
    if (second === diskFiles) expect(results.find((result) => result !== "won")).toContain("moments ago");
  }
});

test("a lock left by a process that died is cleared, so the session is not held for good", async () => {
  await expired(dir);
  await writeFile(`${dir}/${ID}.lock`, "");
  const ledger = createLedger(dir);
  await expect(ledger.claim(ID)).rejects.toThrow("another wtop is claiming");
  const old = new Date(Date.now() - 60_000);
  await utimes(`${dir}/${ID}.lock`, old, old);
  await expect(ledger.claim(ID)).rejects.toThrow("Try again soon"); // this attempt clears the stale lock
  await ledger.claim(ID);
  expect(await ledger.wait(ID)).toBeGreaterThan(COOLDOWN_MS - 60_000);
});

test("release gives a claim back, and only a full session id names a file", async () => {
  const ledger = createLedger(dir);
  await ledger.claim(ID);
  await ledger.release(ID);
  expect(await ledger.wait(ID)).toBe(0);
  await ledger.release(ID); // nothing to give back
  await ledger.claim(ID);
  await expect(ledger.release("../escape")).rejects.toThrow("not a full session id");
});
