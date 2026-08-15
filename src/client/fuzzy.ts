/**
 * Fuzzy matcher for the '/' skill menu: case-insensitive subsequence scoring
 * in the fzy/fzf family, tuned for hyphenated skill names. Pure functions, no
 * dependencies. The ranking sort is score-descending with an ascending-name
 * tiebreak so the menu is deterministic across keystrokes.
 */

/** Separator characters that grant a word-boundary bonus at the following position. */
const SEPARATORS = new Set(['-', '_', ' ', '/', '.', '+'])

/**
 * Score weights: a leading hit dominates, then consecutive runs, then word
 * boundaries, then spread. Consecutive outranks boundary so a name farming
 * one boundary bonus per separator ("m-a-r-k-d-o-w-n") cannot beat the name
 * that contains the query as a run ("markdown-to-html").
 */
const SCORE_FIRST = 8
const SCORE_CONSECUTIVE = 5
const SCORE_BOUNDARY = 4
const SCORE_BASE = 1

/**
 * Score one candidate name against a query. The empty query scores 0 on every
 * name (the "show everything" case); a query that is not a subsequence of the
 * name returns null.
 * @param name - Candidate skill name.
 * @param query - Raw query text typed after '/'.
 * @returns the match score (higher is better), or null when the query cannot match.
 */
export function fuzzyScore(name: string, query: string): number | null {
  if (query === '') return 0
  const text = name.toLowerCase()
  const needle = query.toLowerCase()
  let score = 0
  let ti = 0
  let prevHit = -2
  for (let qi = 0; qi < needle.length; qi++) {
    const ch = needle[qi]
    const idx = text.indexOf(ch, ti)
    if (idx === -1) return null
    score += idx === 0
      ? SCORE_FIRST
      : idx === prevHit + 1
        ? SCORE_CONSECUTIVE
        : SEPARATORS.has(text[idx - 1])
          ? SCORE_BOUNDARY
          : SCORE_BASE
    prevHit = idx
    ti = idx + 1
  }
  // Reward short, tight targets: the same query compressed into fewer
  // characters leaves less noise between the hits.
  score += Math.max(0, SCORE_BOUNDARY - Math.trunc((text.length - needle.length) / 8))
  return score
}

/**
 * Rank items whose key matches the query, best first; ties break by ascending
 * key. The empty query returns every item in catalog order (the upstream
 * prefix source did the same via startsWith('')).
 * @param items - Full candidate list.
 * @param query - Raw query text typed after '/'.
 * @param keyOf - Extracts the match key (the skill name).
 * @returns the matching items, best match first.
 */
export function rankBy<T>(items: readonly T[], query: string, keyOf: (item: T) => string): T[] {
  if (query === '') return [...items]
  const scored: { item: T; score: number; key: string }[] = []
  for (const item of items) {
    const key = keyOf(item)
    const score = fuzzyScore(key, query)
    if (score === null) continue
    scored.push({ item, score, key })
  }
  scored.sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return scored.map(entry => entry.item)
}
