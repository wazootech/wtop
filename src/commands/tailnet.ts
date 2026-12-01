// The options of `wtop web --tailnet`, which lets allowlisted people read the web view through `tailscale serve`.
import type { ParseArgsOptionsConfig } from "node:util";
import type { Tailnet } from "@/web/access.ts";
import { UsageError } from "./options.ts";

export const TAILNET_OPTIONS = {
  tailnet: { type: "boolean" },
  allow: { type: "string", multiple: true },
  host: { type: "string" },
} satisfies ParseArgsOptionsConfig;

interface Values {
  tailnet?: boolean;
  allow?: string[];
  host?: string;
}

// A Tailscale Serve name, with a port when it is not 443. Serve only has HTTPS certificates for *.ts.net names.
const TS_NET = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.ts\.net(:\d{1,5})?$/;

/** Tailnet access as the options ask for it, or undefined without `--tailnet`. It refuses an empty allowlist. */
export async function tailnetAccess(values: Values, detect = detectHost): Promise<Tailnet | undefined> {
  if (!values.tailnet) {
    if (values.allow || values.host) throw new UsageError("--allow and --host only apply with --tailnet");
    return undefined;
  }
  const logins = (values.allow ?? []).flatMap((value) => value.split(",")).map((login) => login.trim());
  if (!logins.some(Boolean)) {
    throw new UsageError("--tailnet needs at least one --allow <login>, such as --allow alice@example.com");
  }
  if (logins.includes("")) throw new UsageError("--allow got an empty login name");
  const host = (values.host ?? (await detect()))?.toLowerCase();
  if (host === undefined) {
    throw new Error("could not read this computer's tailnet name from `tailscale status`; pass --host <name>.ts.net");
  }
  if (!TS_NET.test(host)) throw new UsageError(`--host "${host}" is not a *.ts.net name`);
  return { host, logins: new Set(logins) };
}

const isObj = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** This computer's MagicDNS name, from `tailscale status --json`, which only reads. */
export async function detectHost(): Promise<string | undefined> {
  try {
    const child = Bun.spawn(["tailscale", "status", "--json"], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    const [text, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    if (code !== 0) return undefined;
    const status: unknown = JSON.parse(text);
    const self = isObj(status) ? status.Self : undefined;
    const name = isObj(self) ? self.DNSName : undefined;
    return typeof name === "string" && name ? name.replace(/\.$/, "") : undefined;
  } catch {
    return undefined; // Tailscale is missing, stopped, or printed something unexpected
  }
}
