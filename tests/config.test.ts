import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { configLocation } from "@/core/config.ts";

let home = "";
beforeEach(async () => {
  home = await mkdtemp(`${tmpdir()}/wtop-`);
});
afterEach(() => rm(home, { recursive: true, force: true }));

const make = async (folder: string) => {
  await mkdir(`${home}/.config/${folder}`, { recursive: true });
  await writeFile(`${home}/.config/${folder}/config.toml`, "");
};
const find = (flag?: string, env: NodeJS.ProcessEnv = {}) => configLocation(flag, env, home);
const wanted = (folder: string) => ({ path: `${home}/.config/${folder}/config.toml`, explicit: false });

test("with neither config, points at the new path, which is allowed to be missing", () => {
  expect(find()).toEqual(wanted("wtop"));
});

test("reads the new config when only it exists", async () => {
  await make("wtop");
  expect(find()).toEqual(wanted("wtop"));
});

test("falls back to the config from before the rename when only it exists", async () => {
  await make("wazootop");
  expect(find()).toEqual(wanted("wazootop"));
});

test("prefers the new config when both exist", async () => {
  await make("wtop");
  await make("wazootop");
  expect(find()).toEqual(wanted("wtop"));
});

test("--config and WTOP_CONFIG still win over both, in that order", async () => {
  await make("wtop");
  await make("wazootop");
  expect(find("a.toml", { WTOP_CONFIG: "b.toml" })).toEqual({ path: "a.toml", explicit: true });
  expect(find(undefined, { WTOP_CONFIG: "b.toml" })).toEqual({ path: "b.toml", explicit: true });
});
