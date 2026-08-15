import { describe, expect, it } from 'vitest'
import { fuzzyScore, rankBy } from '../src/client/fuzzy.ts'

/** A slice of a real-world skill catalog (names matter, descriptions do not). */
const catalog = [
  'baoyu-compress-image',
  'baoyu-markdown-to-html',
  'baoyu-url-to-markdown',
  'baoyu-format-markdown',
  'markdown-to-html',
  'obsidian-markdown',
  'web-to-markdown',
  'skill-creator',
  'make-skill-template',
]

describe('fuzzyScore', () => {
  it('scores every name equally for the empty query', () => {
    for (const name of catalog) expect(fuzzyScore(name, '')).toBe(0)
  })

  it('matches a mid-name word the prefix matcher would miss', () => {
    // The motivating case: '/markdown' must find 'baoyu-markdown-to-html'.
    expect(fuzzyScore('baoyu-markdown-to-html', 'markdown')).not.toBeNull()
  })

  it('matches scattered subsequences', () => {
    expect(fuzzyScore('baoyu-markdown-to-html', 'mdhtml')).not.toBeNull()
    expect(fuzzyScore('baoyu-markdown-to-html', 'bmth')).not.toBeNull()
  })

  it('is case-insensitive', () => {
    expect(fuzzyScore('baoyu-markdown-to-html', 'MARKDOWN')).not.toBeNull()
    expect(fuzzyScore('Skill-Creator', 'skillcreator')).not.toBeNull()
  })

  it('returns null when the query is not a subsequence', () => {
    expect(fuzzyScore('skill-creator', 'zzz')).toBeNull()
    expect(fuzzyScore('baoyu-markdown-to-html', 'html2md')).toBeNull()
  })

  it('ranks a leading hit above a boundary hit above a mid-word hit', () => {
    const first = fuzzyScore('markdown-to-html', 'm')
    const boundary = fuzzyScore('web-to-markdown', 'm')
    const midWord = fuzzyScore('compress', 'm')
    expect(first).not.toBeNull()
    expect(boundary).not.toBeNull()
    expect(midWord).not.toBeNull()
    expect(first!).toBeGreaterThan(boundary!)
    expect(boundary!).toBeGreaterThan(midWord!)
  })

  it('ranks tight consecutive runs above scattered hits', () => {
    const tight = fuzzyScore('markdown-to-html', 'markdown')
    const scattered = fuzzyScore('m-a-r-k-d-o-w-n-x', 'markdown')
    expect(tight).not.toBeNull()
    expect(scattered).not.toBeNull()
    expect(tight!).toBeGreaterThan(scattered!)
  })
})

describe('rankBy', () => {
  it('returns every item in catalog order for the empty query', () => {
    expect(rankBy(catalog, '', x => x)).toEqual(catalog)
  })

  it('surfaces the prefixed twin above the fuzzy twins for /markdown', () => {
    const ranked = rankBy(catalog, 'markdown', x => x)
    expect(ranked).toContain('baoyu-markdown-to-html')
    expect(ranked).toContain('web-to-markdown')
    // 'markdown-to-html' owns the leading hit, so it wins.
    expect(ranked[0]).toBe('markdown-to-html')
  })

  it('filters out non-matches', () => {
    const ranked = rankBy(catalog, 'skill', x => x)
    expect(ranked).toContain('skill-creator')
    expect(ranked).not.toContain('markdown-to-html')
  })

  it('breaks score ties by ascending name', () => {
    const ranked = rankBy(['zebra-skill', 'alpha-skill'], 'skill', x => x)
    expect(ranked).toEqual(['alpha-skill', 'zebra-skill'])
  })

  it('ranks objects by the extracted key', () => {
    const skills = [
      { name: 'baoyu-compress-image', description: 'x' },
      { name: 'baoyu-markdown-to-html', description: 'y' },
    ]
    const ranked = rankBy(skills, 'mdhtml', s => s.name)
    expect(ranked.map(s => s.name)).toEqual(['baoyu-markdown-to-html'])
  })
})
