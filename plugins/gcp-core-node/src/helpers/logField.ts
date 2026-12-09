import { redactText } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { cutWhole } from './cutWhole';

/**
 * Characters that show nothing, or change how the text around them reads, by Unicode class: control characters (Cc:
 * C0, DEL, C1, NEL), format characters (Cf: zero-width, bidirectional marks, embeddings, overrides and isolates, soft
 * hyphen, word joiner, invisible operators, BOM, tags…), line and paragraph separators (Zl, Zp), surrogate halves
 * (Cs), every default-ignorable code point (variation selectors, Hangul fillers, combining grapheme joiner…),
 * private-use and unassigned code points (Co, Cn: no glyph a reader can trust), and the Braille blank (U+2800, a blank
 * glyph that is none of these).
 */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Co}\p{Cn}\u2800]/u;

/**
 * A caller-supplied value written into a structured log field: redacted (`redactText`, SUITE.md §5 "Logs"), every
 * INVISIBLE character turned into a space (so it cannot forge a line, and reads as what it holds), capped at `max`
 * UTF-16 code units, never inside a surrogate pair (linear time).
 */
export function logField(value: unknown, max = 200): string {
  let flat = '';
  for (const ch of redactText(String(value ?? ''))) flat += INVISIBLE.test(ch) ? ' ' : ch;
  return flat.length > max ? `${cutWhole(flat, max)}…` : flat;
}
