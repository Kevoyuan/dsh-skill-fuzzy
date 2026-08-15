/**
 * Fuzzy skill reference plugin, browser half — a drop-in replacement for
 * @deepseek-ai/dsh-client-ui-skill (whose '/' source prefix-matches with
 * startsWith, so "/markdown" cannot find "baoyu-markdown-to-html").
 *
 * The catalog pipeline, pick behavior, and the dedicated skill tool row are
 * reproduced verbatim from the upstream browser half; the candidates filter
 * swaps startsWith for the fuzzy ranker in ./fuzzy.ts. On top of that, this
 * half registers one extra conversation.input.overlay entry — a preview panel
 * that mirrors the slash menu store and shows the highlighted candidate's
 * full description next to the menu (the menu row truncates it to one line).
 *
 * Everything else documented by the upstream header still applies: candidates
 * come from the skill.list RPC addressed by the per-call session projection's
 * sessionId; a pick lands the literal `/name ` text and determinism lives
 * host-side — the pre-step boundary (dsh-tool-skill) recognizes a leading
 * `/name` naming a user-invocable skill and injects the rendered body for
 * every entry point, including disable-model-invocation skills the
 * model-side catalog never lists. Catalog fetches are cached per session;
 * a preset switch drops that one key; connection/reset clears everything.
 */
// Type-only: the carrier types, the forwarded Host-event face and the ctx.remote merge.
import type { ConnectionHandle, SessionId, SkillEntry } from '@deepseek-ai/dsh-api-remotes/client'
import type { ClientContext, ISessions, SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type {
  InputTriggerCandidate, InputTriggerServiceContract, InputTriggerSource, MenuState,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { SkillRow } from './SkillRow.tsx'
import { PreviewPanel } from './PreviewPanel.tsx'
import { rankBy } from './fuzzy.ts'
import { en, NS, zh, type SkillKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The dedicated skill tool row's and the preview panel's copy. */
    skill: SkillKey
  }
}

/**
 * Skill candidate: description rides the non-standard `detail` field instead
 * of `description`, so the menu rows render names only (the preview panel
 * owns description display). The menu store passes candidates through
 * untouched; the upstream MenuView ignores unknown fields.
 */
export interface SkillCandidate extends InputTriggerCandidate {
  /** Full description text, shown by this plugin's preview panel. */
  readonly detail?: string
}

/** One session's catalog fetch: the shared promise plus its own abort handle. */
interface CatalogFetch {
  readonly promise: Promise<readonly SkillEntry[]>
  readonly abort: AbortController
  /** Settled catalog for synchronous lexicon reads (unset while in flight or on failure). */
  settled?: readonly SkillEntry[]
}

/** Required services: reference source faces plus the tool-row, overlay, and locale registries. */
export const inject = ['inputTriggers', 'connection', 'sessions', 'slots', 'locale', 'remote']

/**
 * Client plugin body: register the '/' source, dictionaries, keyed tool row,
 * and the description preview overlay entry.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-skill-fuzzy: dictionaries')
  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register(
    { name: 'tool.call.toolview', key: 'skill', locale: NS },
    SkillRow,
  ))

  const skills = (ctx.get('connection') as ConnectionHandle).api.skills
  const sessions = ctx.get('sessions') as ISessions
  // Session-keyed catalog cache; single-flight per key. Plugin-closure state:
  // the fiber effect below is its teardown boundary.
  const fetches = new Map<SessionId, CatalogFetch>()
  // Per-session lexicon invalidation listeners (subscribeLexicon consumers).
  const lexiconListeners = new Map<SessionId, Set<() => void>>()

  const notifyLexicon = (sessionId: SessionId): void => {
    for (const listener of [...(lexiconListeners.get(sessionId) ?? [])]) {
      try {
        listener()
      } catch (error) {
        // Contain listener failures: settlement notifies from an ignored
        // promise chain (a throw would surface as an unhandled rejection)
        // and one faulty consumer must not starve the others.
        console.error('[ui-skill-fuzzy] lexicon listener failed:', error)
      }
    }
  }

  const fetchCatalog = (sessionId: SessionId): Promise<readonly SkillEntry[]> => {
    if (sessions.subagentAddress(sessionId) !== undefined) return Promise.resolve([])
    const existing = fetches.get(sessionId)
    if (existing !== undefined) return existing.promise
    const abort = new AbortController()
    const promise = (async () => {
      const { result } = await skills.list({ sessionId }, abort.signal)
      if (!result.ok) throw new Error(`skill.list failed: ${result.error.code}: ${result.error.message}`)
      return result.value.skills
    })()
    const entry: CatalogFetch = { promise, abort }
    fetches.set(sessionId, entry)
    promise.then(
      // Settled snapshot backs the synchronous lexicon reads.
      (skills) => {
        entry.settled = skills
        notifyLexicon(sessionId)
      },
      // A failed fetch must not poison the key: the next consumer retries.
      () => {
        if (fetches.get(sessionId) === entry) fetches.delete(sessionId)
      },
    )
    return promise
  }

  const invalidate = (key: SessionId): void => {
    const entry = fetches.get(key)
    if (entry === undefined) return
    fetches.delete(key)
    entry.abort.abort()
    notifyLexicon(key)
  }

  const clearAll = (): void => {
    for (const key of [...fetches.keys()]) invalidate(key)
  }

  // The bound translate resolves against the registered dictionaries with the
  // locale service's own fallback ladder; candidate-time reads stay plain text.
  const t = ctx.locale.bind(NS)

  const source: InputTriggerSource = {
    trigger: '/',
    name: 'skill',
    order: 2,
    async candidates(session, { query, signal }) {
      const skills = await fetchCatalog(session.sessionId)
      // Superseded keystroke: the shared fetch stays warm, this caller yields.
      if (signal.aborted) return []
      return rankBy(skills, query, skill => skill.name)
        .map((skill): SkillCandidate => ({
          name: skill.name,
          // No `description`: the menu row shows the name only. The full text
          // (with the user-only marker prefixed for non-model-invocable
          // skills) rides `detail` for the preview panel.
          detail: skill.modelInvocable ? skill.description : `${t('menu.userOnly')} · ${skill.description}`,
        }))
    },
    warm(session) {
      // Fire-and-forget scope-birth prewarm; the shared fetch reports
      // through candidates.
      fetchCatalog(session.sessionId).catch(() => {})
    },
    lexicon(session) {
      return fetches.get(session.sessionId)?.settled?.map(skill => skill.name)
    },
    subscribeLexicon(session, listener) {
      const key = session.sessionId
      const listeners = lexiconListeners.get(key) ?? new Set()
      listeners.add(listener)
      lexiconListeners.set(key, listeners)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) lexiconListeners.delete(key)
      }
    },
    onPick({ candidate }) {
      // Plain-text-reference decision (upstream web-input-machine note): the
      // pick lands plain text and the prompt ships the same literal.
      // Determinism lives host-side — the host's pre-step boundary
      // (dsh-tool-skill) recognizes the leading /name and injects the
      // rendered body for every entry point. A name shared with a host
      // command still resolves to the command: adjudication claims the
      // line client-side before it ever becomes a prompt.
      return { text: `/${candidate.name} ` }
    },
  }
  const inputTriggers = ctx.get('inputTriggers') as InputTriggerServiceContract
  // A preset decides which skill providers an agent reads, so a switched
  // session's cached catalog belongs to the composition it no longer runs.
  ctx.remote.$on('agent-preset/selected', invalidate)
  ctx.on('connection/reset', clearAll)
  ctx.effect(() => {
    const unregister = inputTriggers.registerSource(source)
    return () => {
      unregister()
      clearAll()
    }
  }, 'ui-skill-fuzzy: source')

  // Description preview: one more list entry in the composer overlay anchor,
  // reading the same menu store the slash MenuView renders from.
  ctx.inject(['slots', 'inputTriggers', 'sessions'], (scope: ClientContext) => {
    const scopedTriggers = scope.inputTriggers
    const scopedSessions = scope.sessions
    scope.slots.inject('conversation.input.overlay', () => scope.slots.register(
      {
        name: 'conversation.input.overlay',
        id: 'skill-preview',
        order: 2,
        locale: NS,
        inject: (sessionId): { menu: SnapshotStore<MenuState> } => {
          const actx = scopedSessions.scope(sessionId)
          if (actx === undefined) {
            throw new Error(`ui-skill-fuzzy: session "${String(sessionId)}" resolved no scope`)
          }
          return { menu: scopedTriggers.sessionOf(actx).menu }
        },
      },
      PreviewPanel,
    ))
  })
}
