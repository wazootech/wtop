// What a request must carry before the web view acts, on with `wtop web --send`. The threat is a web page open in the
// owner's browser: it can make the browser send a request to 127.0.0.1 or the tailnet name, even if it cannot read the
// answer. These checks refuse such requests. They do not stop programs on this computer, which can read the page, and
// so the token, as the owner can. README, "Sending from the web view", says what that means.
import { timingSafeEqual } from "node:crypto";
import type { Tailnet } from "@/web/access.ts";

/** The header the page sends the token in. A custom header also forces a browser to ask before a cross-site request. */
export const TOKEN_HEADER = "x-wtop-token";

/** A new random token, made once per process and handed only to the page, inside its own GET response. */
export const createToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");

/** The origin the page was served from, for a request `allowed` has accepted. Serve gives the phone HTTPS. */
export function servedOrigin(request: Request, tailnet?: Tailnet): string {
  const host = request.headers.get("host") ?? "";
  return tailnet && host.toLowerCase() === tailnet.host ? `https://${tailnet.host}` : `http://${host}`;
}

/** Compares in constant time, so timing cannot reveal the token a character at a time. */
function sameToken(given: string | null, token: string): boolean {
  const [a, b] = [Buffer.from(given ?? ""), Buffer.from(token)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Why a request may not act, or undefined when it may. Call it after `allowed` (Host, proxy, and login checks).
 * A form or a plain cross-site `fetch` can send only form or text bodies with no custom headers, and always sends the
 * attacking page's Origin (or `null`), so each of the checks below refuses it on its own.
 */
export function refuseAction(request: Request, token: string, tailnet?: Tailnet): string | undefined {
  const { headers } = request;
  if (request.method !== "POST") return "only POST requests act";
  const type = headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return "the request is not JSON";
  // Browsers send Origin with every POST. Without one, the caller is not a browser on this page, so it is refused.
  if (headers.get("origin") !== servedOrigin(request, tailnet)) return "the request did not come from this page";
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return "the request did not come from this page";
  if (!sameToken(headers.get(TOKEN_HEADER), token)) return "the request has no valid token. Reload the page";
  return undefined;
}

/** The page with the token in a meta tag, and its one script allowed by a nonce instead of by `unsafe-inline`. */
export function pageWithToken(html: string, token: string): { body: string; csp: string } {
  const nonce = createToken();
  const body = html
    .replace("<script>", `<script nonce="${nonce}">`)
    .replace("</title>", `</title>\n    <meta name="wtop-send" content="${token}" />`);
  const csp =
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; connect-src 'self'; ` +
    "img-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
  return { body, csp };
}
