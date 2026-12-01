// Who may read the web view. By default, only this computer. With tailnet access, also the people on an allowlist whose
// requests arrive through Tailscale Serve: https://tailscale.com/kb/1312/serve#identity-headers

/** Tailnet access: requests for `host` that Tailscale Serve forwards from one of `logins`. */
export interface Tailnet {
  /** The name the phone opens, such as `example-pc.example.ts.net`, lowercase, with `:port` if not 443. */
  host: string;
  /** Tailscale login names, such as `alice@example.com`, compared exactly. */
  logins: ReadonlySet<string>;
}

// Headers a proxy adds. Browsers never send them, so a request with one did not come straight from this computer.
// Tailscale Serve always adds X-Forwarded-Host, so this refuses anything it forwards to the local rule.
const PROXIED = [
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "tailscale-user-login",
  "tailscale-funnel-request",
  "tailscale-headers-info",
];

/** Whether to answer the request. Every request passes through here before anything else. */
export function allowed(request: Request, port: number, tailnet?: Tailnet): boolean {
  const { headers } = request;
  const host = headers.get("host");
  if (!host) return false;
  // Funnel traffic comes from the public internet. Tailscale marks it with this header and never adds an identity.
  if (headers.has("tailscale-funnel-request")) return false;
  if (tailnet && host.toLowerCase() === tailnet.host) return throughServe(headers, tailnet);
  // Rejecting other Host values stops a web page from reading this data through DNS rebinding.
  const local = [`127.0.0.1:${port}`, `localhost:${port}`];
  return local.includes(host) && !PROXIED.some((name) => headers.has(name));
}

// Tailscale Serve sets X-Forwarded-Host to the Host it received, removes any identity header a client sent, and adds
// Tailscale-User-Login only for a tailnet user (not a tagged device, not Funnel). A missing login means refuse.
function throughServe(headers: Headers, tailnet: Tailnet): boolean {
  if (headers.get("x-forwarded-host")?.toLowerCase() !== tailnet.host) return false;
  const login = headers.get("tailscale-user-login");
  return login !== null && tailnet.logins.has(login);
}
