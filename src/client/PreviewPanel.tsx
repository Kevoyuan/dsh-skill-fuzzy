// Skill preview overlay entry: mirrors the slash pipeline's menu store and
// renders the highlighted candidate's full description beside the candidate
// menu. The menu row itself truncates descriptions to a single ellipsized
// line; this panel gives them room to breathe (name + wrapped description),
// positioned right of the open menu and hidden when space runs out.

import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { useAnchoredMaxHeight } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { InputTriggerCandidate, MenuState } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import css from './PreviewPanel.module.css'
import type { SkillCandidate } from './index.ts'
import type { SkillKey } from './locales.ts'

/** Injected business face: the per-session menu store the slash MenuView renders from. */
export interface PreviewPanelInjected {
  readonly menu: SnapshotStore<MenuState>
}

/** Full panel props: the injected face plus this package's locale seat. */
export type PreviewPanelProps = PreviewPanelInjected & PropsLocale<'skill'>

/** Static left offset when the sibling menu cannot be measured (the 537px design cap plus the 8px gap). */
const FALLBACK_LEFT = 545

/** Design cap on the panel height, matching the candidate menu's cap. */
const MAX_HEIGHT = 320

/** Below this much free space beside the menu the panel hides rather than squeeze. */
const MIN_SPACE = 220

/** The highlighted ready candidate, or null while closed / pending / unhighlighted. */
function highlightedCandidate(state: MenuState): InputTriggerCandidate | null {
  if (!state.open || state.highlight === null) return null
  const group = state.groups.find(g => g.source === state.highlight!.source)
  if (group === undefined || group.status !== 'ready') return null
  return group.items[state.highlight.index] ?? null
}

/**
 * Preview text for one candidate: this plugin's skill candidates carry their
 * description on the extended `detail` field (keeping the menu row clean);
 * other groups' candidates still use the standard `description`.
 */
function previewText(item: InputTriggerCandidate): string | undefined {
  return (item as SkillCandidate).detail ?? item.description
}

/**
 * Render the description preview for the highlighted slash-menu candidate.
 * @param props - the menu store share plus the skill locale seat.
 * @returns the floating panel while a described candidate is highlighted; null otherwise.
 */
export function PreviewPanel({ menu, t }: PreviewPanelProps) {
  const state = useSyncExternalStore(
    fn => menu.subscribe(fn),
    () => menu.getSnapshot(),
  )
  const item = highlightedCandidate(state)
  const detail = item === null ? undefined : previewText(item)
  const ref = useRef<HTMLDivElement>(null)
  const [left, setLeft] = useState<number>(FALLBACK_LEFT)
  // The panel is bottom-anchored above the composer like the menu; clamp the
  // design cap to the space above it (same hook the slash MenuView uses).
  const maxHeight = useAnchoredMaxHeight(ref, MAX_HEIGHT, state)
  // Track the open menu's right edge so the panel hugs it however narrow the
  // menu is (its width fits its content between 260 and 537px). Measurement
  // and layout share one base: the nearest positioned ancestor — the overlay
  // anchor each entry renders into, not this entry's own static wrapper.
  useLayoutEffect(() => {
    const root = ref.current
    if (root === null || item === null) return
    const positioned = root.offsetParent
    if (!(positioned instanceof HTMLElement)) return
    const listbox = positioned.querySelector('[role="listbox"]')
    if (listbox === null) return
    const baseRect = positioned.getBoundingClientRect()
    const menuRect = listbox.getBoundingClientRect()
    setLeft(Math.round(menuRect.right - baseRect.left + 8))
  }, [state, item])
  if (item === null || detail === undefined) return null
  // Hide rather than squeeze or overlap when the composer card is narrow.
  const anchor = ref.current?.offsetParent
  const anchorWidth = anchor instanceof HTMLElement ? anchor.clientWidth : 0
  if (anchorWidth !== 0 && anchorWidth - left < MIN_SPACE) return null
  const style: CSSProperties = { left, maxHeight, maxWidth: `calc(100% - ${left}px)` }
  return (
    <div ref={ref} className={css.panel} style={style} role="note" aria-label={t('preview.aria')}>
      <div className={css.name}>{item.name}</div>
      <div className={css.description}>{detail}</div>
    </div>
  )
}
