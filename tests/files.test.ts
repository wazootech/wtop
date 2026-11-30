import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createTranscripts } from "@/claude/files.ts";
import { assistant } from "./records.ts";

test("forgets a deleted transcript without complaining", async () => {
  const dir = await mkdtemp(`${tmpdir()}/wazootop-`);
  const errors = spyOn(console, "error").mockImplementation(() => {});
  try {
    const path = `${dir}/projects/demo/abcd.jsonl`;
    await Bun.write(path, assistant("Done.", "2026-01-01T00:00:00Z"));
    const transcripts = createTranscripts(dir);
    expect(await transcripts.find("abcd")).toBe(path);
    expect((await transcripts.read(path)).lastReply).toBe("Done.");
    await rm(path);
    // Deleted between finding and reading.
    expect(await transcripts.read(path)).toEqual({ prs: [] });
    expect(await transcripts.find("abcd")).toBeUndefined();
    expect(errors).not.toHaveBeenCalled();
    await Bun.write(path, assistant("Back.", "2026-01-02T00:00:00Z"));
    expect(await transcripts.find("abcd")).toBe(path);
    expect((await transcripts.read(path)).lastReply).toBe("Back.");
  } finally {
    errors.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
});
