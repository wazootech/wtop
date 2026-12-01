// Resume commands are shown for a person to copy. These tests hand the quoted words to real shells to prove that each
// one reads back exactly the folder it was given. Product code never does this.
import { expect, test } from "bun:test";
import { quotePosix, quotePowerShell, runIn } from "@/core/shell.ts";

const FOLDERS = [
  "/work/plain",
  "C:\\Users\\demo\\my project",
  '/work/it\'s $(touch pwned) `id` "quoted" ;&|<>*?[x]',
  "C:\\work\\\u2018curly\u2019 \u201aquotes\u201b $env:PATH",
  "/work/caf\u00e9 \u{1f600}",
];

test("quotes a folder as one word for each shell", () => {
  expect(quotePosix("it's")).toBe("'it'\\''s'");
  expect(quotePowerShell("it's \u2019")).toBe("'it''s \u2019\u2019'");
  expect(runIn("/work/a b", "claude --resume x")).toEqual({
    posix: "cd -- '/work/a b' && claude --resume x",
    powershell: "Set-Location -LiteralPath '/work/a b'; claude --resume x",
  });
  for (const unsafe of ["", "/work/a\nb", "/work/a\rb", "/work/\u0007", "/work/\u202eb", "/work/a\u2028b"]) {
    expect(runIn(unsafe, "claude --resume x")).toBeUndefined();
  }
});

const sh = Bun.which("sh");
test.skipIf(!sh)("sh reads back each folder exactly", () => {
  for (const folder of FOLDERS) {
    const child = Bun.spawnSync([sh ?? "sh", "-c", `printf %s ${quotePosix(folder)}`]);
    expect(child.stdout.toString()).toBe(folder);
  }
});

const powershell = Bun.which("pwsh") ?? Bun.which("powershell");
test.skipIf(!powershell)(
  "PowerShell reads back each folder exactly",
  () => {
    for (const folder of FOLDERS) {
      // Compare inside PowerShell, so console encodings cannot get in the way.
      const expected = Buffer.from(folder, "utf8").toString("base64");
      const decoded = `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${expected}'))`;
      const script = `if (${quotePowerShell(folder)} -ceq ${decoded}) { 'same' } else { 'different' }`;
      const child = Bun.spawnSync([powershell ?? "pwsh", "-NoProfile", "-NonInteractive", "-Command", script]);
      expect(child.stdout.toString().trim()).toBe("same");
    }
  },
  60_000,
);
