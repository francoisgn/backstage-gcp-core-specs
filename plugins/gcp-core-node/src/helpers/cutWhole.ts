/** The first `max` UTF-16 code units of `text`, one fewer when the cut would leave half of a surrogate pair. */
export function cutWhole(text: string, max: number): string {
  const end = max > 0 && /[\uD800-\uDBFF]/.test(text[max - 1] ?? '') ? max - 1 : max;
  return text.slice(0, Math.max(0, end));
}
