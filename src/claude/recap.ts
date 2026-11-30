// A sentence that opens with "Next," or "Next step:", and the looser "so next you ..." in the middle of one.
const LEADING_NEXT = /^next(?:\s+(?:step|action))?(?:\s*[,:]|\s+is\b)\s*/i;
const INLINE_NEXT = /\bnext(?:\s+(?:step|action))?(?:\s*[,:]|\s+is\b|(?=\s+(?:you|i|we)\b))\s*/i;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Pulls the next step out of a recap. The recap keeps whatever is not shown as the next step. */
export function splitRecap(recap: string): { recap?: string; nextStep?: string } {
  const sentences = recap.split(/(?<=[.!?])\s+/);
  const index = sentences.findLastIndex((sentence) => LEADING_NEXT.test(sentence));
  if (index >= 0) {
    const step = sentences.slice(index).join(" ").replace(LEADING_NEXT, "");
    return { recap: sentences.slice(0, index).join(" ") || undefined, nextStep: capitalize(step) };
  }
  const inline = INLINE_NEXT.exec(recap);
  const step = inline ? recap.slice(inline.index + inline[0].length).trim() : "";
  return step ? { recap, nextStep: capitalize(step) } : { recap };
}
