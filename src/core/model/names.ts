/** Name normalisation. Keep in sync with key() in tools/compare_official.py. */

/** Lift and slope type prefixes, optionally followed by a seat count: "TSD6", "TCD10", "TK", "Télésiège"… */
const TYPE_PREFIX =
  /^(?:piste|telesiege debrayable|telesiege|telecabine|teleski|telepherique|funiculaire|tapis|funitel|tsd|tsf|tse|ts|tcd|tc|tkd|tke|tk|tph|tpf|funi)\d*\s+/

/** French articles, as whole words anywhere: "Boulevard des Echauds" and "Bd Echauds" share a key. */
const ARTICLE = /\b(?:de|des|du|la|le|les|l|d)\b/g

/** Lowercase, no accents, œ → oe, æ → ae, punctuation → spaces. "Télésiège du Lac" → "telesiege du lac". */
export function fold(s: string): string {
  return s
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'Oe')
    .replace(/æ/g, 'ae')
    .replace(/Æ/g, 'Ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]+/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * fold() without type prefixes and articles, to match names across sources:
 * "TSD6 Aiguille Rouge" → "aiguille rouge", "Le Mur" → "mur", "Dent de Burgin" → "dent burgin".
 */
export function key(s: string): string {
  const f = fold(s)
  const k = f.replace(TYPE_PREFIX, '').replace(ARTICLE, ' ').replace(/\s+/g, ' ').trim()
  return k || f
}
