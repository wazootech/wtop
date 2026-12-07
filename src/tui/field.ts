// Editing a one-line text field from key names: the search field and the message field.

const segmenter = new Intl.Segmenter();
const characters = (text: string) => Array.from(segmenter.segment(text), (part) => part.segment);

/** A key that types one character. Named keys such as `up` are longer than one character. */
export const typed = (key: string) => characters(key).length === 1 && !/\p{Cc}/u.test(key);

/**
 * The field's text after a key, or undefined when the key does not edit text. A paste arrives whole, with its line
 * breaks and tabs made spaces and other control characters dropped.
 */
export function editField(text: string, key: string, max: number, pasted?: string): string | undefined {
  if (key === "backspace") return characters(text).slice(0, -1).join("");
  if (key === "paste") {
    const clean = (pasted ?? "").replace(/[\r\n\t]+/g, " ").replace(/\p{Cc}/gu, "");
    return (text + clean).slice(0, max);
  }
  if (typed(key)) return (text + key).slice(0, max);
  return undefined;
}
