// The live view's `s` key under `wtop --send`: the web view's send, through the same checks in src/actions/prepare.ts.
// Loaded only lazily by src/cli.ts, so the live view without --send never loads action code (`lint:imports`).
import { createLedger } from "@/actions/ledger.ts";
import { prepareSend, type SendDeps } from "@/actions/prepare.ts";
import { findTarget, machineSources } from "@/actions/target.ts";
import type { Outcome } from "@/actions/run.ts";
import type { Sender } from "@/tui/send.ts";

const PREVIEW = 40;

/** What each outcome means, in the web view's words. */
const OUTCOMES: Record<Outcome, string> = {
  sent: "Sent. It continues in the background.",
  copy: "Claude Code started a copy instead of continuing it. The copy has the message; claude agents lists it.",
  failed: "claude reported an error, so the message may not have been sent.",
};

export function liveSender(deps: SendDeps = { sources: machineSources(), ledger: createLedger() }): Sender {
  const prepare = async (key: string, message: string) =>
    prepareSend(await findTarget(key, deps.sources), message, deps);
  return {
    async prepare(key, message) {
      const { argv, plan } = await prepare(key, message);
      const shown = message.length > PREVIEW ? `${message.slice(0, PREVIEW)}…` : message;
      return {
        command: `${argv.join(" ")} '${shown}'  (in ${plan.cwd})`,
        // Every check again: the session may have started while the question was on screen.
        send: async () => {
          const { outcome } = await (await prepare(key, message)).run();
          // A copy has the message too, so its draft goes, and a resend cannot deliver it twice.
          return { sent: outcome !== "failed", said: OUTCOMES[outcome] };
        },
      };
    },
  };
}
