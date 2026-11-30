import { DEFAULT_CONFIG } from "@/core/config.ts";
import { parse, rejectExtra } from "./options.ts";

/** Prints the default panels as a config file to copy and edit. */
export async function config(args: string[]): Promise<void> {
  rejectExtra(parse(args, {}).positionals);
  process.stdout.write(DEFAULT_CONFIG);
}
