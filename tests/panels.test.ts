import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createArranger, orDefault } from "@/core/arrange.ts";
import { configLocation, DEFAULT_CONFIG, parseConfig } from "@/core/config.ts";
import { findJq, matchPanels } from "@/core/jq.ts";
import { customLayout, defaultLayout, type Layout, REST } from "@/core/layout.ts";
import { session } from "./records.ts";

const sessions = [
  session({ key: "waited-less", status: "needs", waitingSince: 3000, lastActivity: 3000 }),
  session({ key: "waited-more", status: "needs", waitingSince: 1000, lastActivity: 1000 }),
  session({ key: "never-timed", status: "needs" }),
  session({ key: "busy", status: "working", lastActivity: 5000, folder: "café" }),
  session({ key: "older", status: "recent", lastActivity: 2000 }),
  session({ key: "newer", status: "recent", lastActivity: 4000, lastReply: "secret words" }),
  session({ key: "quiet", status: "parked", lastActivity: 10 }),
  session({ key: "over", status: "done", lastActivity: 20 }),
];
const shape = (layout: Layout) => layout.panels.map(({ name, collapsed, keys }) => ({ name, collapsed, keys }));

test("reads the config the person chose, and otherwise their own config folder", () => {
  expect(configLocation("a.toml", { WTOP_CONFIG: "b.toml" }, "/home/me")).toEqual({ path: "a.toml", explicit: true });
  expect(configLocation(undefined, { WTOP_CONFIG: "b.toml" }, "/home/me")).toEqual({ path: "b.toml", explicit: true });
  const fallback = { path: "/home/me/.config/wazootop/config.toml", explicit: false };
  expect(configLocation(undefined, { WTOP_CONFIG: "" }, "/home/me")).toEqual(fallback);
});

test("explains what is wrong with a config", () => {
  const panel = (body: string) => `[[panel]]\n${body}`;
  expect(parseConfig(panel("name = 'A'\nwhere = '.status == \"done\"'\ncollapsed = true"))).toHaveLength(1);
  expect(() => parseConfig("")).toThrow("no [[panel]]");
  expect(() => parseConfig("theme = 'dark'")).toThrow('unknown setting "theme"');
  expect(() => parseConfig(panel("where = 'true'"))).toThrow("needs a name");
  expect(() => parseConfig(panel("name = 'A'"))).toThrow('needs a "where"');
  expect(() => parseConfig(panel("name = 'A'\nwhere = 'true'\ncolour = 'red'"))).toThrow('unknown setting "colour"');
  expect(() => parseConfig(panel("name = 'A'\nwhere = 'true'\nreverse = 'yes'"))).toThrow("must be a boolean");
  const twice = panel("name = 'A'\nwhere = 'true'\n") + panel("name = 'a'\nwhere = 'true'");
  expect(() => parseConfig(twice)).toThrow("already used");
  expect(() => parseConfig(panel(`name = '${REST}'\nwhere = 'true'`))).toThrow("already used");
  expect(() => parseConfig("[[panel]")).toThrow();
});

test("gives each session to the first panel that matches, and the rest to a last panel", () => {
  const specs = [
    { name: "A", where: "-" },
    { name: "B", where: "-", collapsed: true },
  ];
  const layout = customLayout(
    specs,
    [
      ["busy", "busy"],
      ["busy", "over"],
    ],
    sessions,
  );
  expect(shape(layout).slice(0, 2)).toEqual([
    { name: "A", collapsed: false, keys: ["busy"] },
    { name: "B", collapsed: true, keys: ["over"] },
  ]);
  expect(layout.panels[2]).toMatchObject({ name: REST, collapsed: false });
  expect(layout.panels.flatMap((panel) => panel.keys).sort()).toEqual(sessions.map((s) => s.key).sort());
});

test("says how to get jq when it is missing", () => {
  expect(matchPanels([{ name: "A", where: "true" }], [], null)).rejects.toThrow("https://jqlang.org");
});

describe.skipIf(!findJq())("with jq", () => {
  const records = sessions.map((s) => ({ id: s.key, status: s.status, folder: s.folder }));

  test("allows comments, unicode, and sorting in queries", async () => {
    const specs = [{ name: "A", where: '.folder == "café" # a comment', sort: ".id # another" }];
    expect(await matchPanels(specs, records)).toEqual([["busy"]]);
  });

  test("names the panel whose query is wrong", () => {
    const specs = [
      { name: "Fine", where: "true" },
      { name: "Broken", where: ".status ==" },
    ];
    expect(matchPanels(specs, records)).rejects.toThrow('panel "Broken"');
  });

  test("gives up on a query that never ends", () => {
    expect(matchPanels([{ name: "Loop", where: "last(repeat(1))" }], records)).rejects.toThrow("longer than");
  }, 20_000);

  test("reads the config again when it changes, and reports one that breaks", async () => {
    const dir = await mkdtemp(`${tmpdir()}/wazootop-`);
    const path = `${dir}/config.toml`;
    try {
      const arrange = createArranger({ path, explicit: false });
      expect(await arrange(sessions)).toEqual(defaultLayout(sessions));
      expect(createArranger({ path, explicit: true })(sessions)).rejects.toThrow("cannot read the config");
      await Bun.write(path, DEFAULT_CONFIG);
      const custom = await arrange(sessions);
      expect(custom.custom).toBe(true);
      // The printed config reproduces the default panels exactly.
      expect(shape(custom)).toEqual(shape(defaultLayout(sessions)));
      await Bun.write(path, "[[panel]]\nname = 'Mine'\nwhere = '.messages == null'\n");
      expect((await arrange(sessions)).panels.map((panel) => panel.name)).toEqual(["Mine"]);
      await Bun.write(path, "[[panel]]\nname = 'Mine'\n");
      expect(arrange(sessions)).rejects.toThrow(`invalid config ${path}`);
      const fallback = await orDefault(arrange)(sessions);
      expect(fallback).toMatchObject({ custom: false, error: expect.stringContaining('needs a "where"') });
      expect(shape(fallback)).toEqual(shape(defaultLayout(sessions)));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
