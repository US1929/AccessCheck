import { useState } from 'react'
import { Sparkles, Loader2, ChevronDown, ChevronUp, AlertTriangle, Link } from 'lucide-react'
import type { ReadabilityBlock, ReadabilityResult, SimplifyResponse } from '../types'
import { simplifyText } from '../api'

interface Props {
  readability: ReadabilityResult[]
}

// ─── colours ──────────────────────────────────────────────────────────────────
const LEVEL_COLOR: Record<string, string> = {
  easy: 'text-emerald-400',
  medium: 'text-amber-400',
  hard: 'text-rose-400',
}
const LEVEL_BG: Record<string, string> = {
  easy: 'bg-emerald-900/20 border-emerald-700/30',
  medium: 'bg-amber-900/20 border-amber-700/30',
  hard: 'bg-rose-900/20 border-rose-700/30',
}
const LEVEL_LABEL: Record<string, string> = {
  easy: 'Easy',
  medium: 'Moderateum',
  hard: 'Difficult',
}

// ─── Gulpease bar ─────────────────────────────────────────────────────────────
function GulpeaseBar({ value, size = 'normal' }: { value: number; size?: 'normal' | 'large' }) {
  const pct = Math.min(100, Math.max(0, value))
  const color = pct >= 80 ? '#34d399' : pct >= 60 ? '#fbbf24' : '#f87171'
  const height = size === 'large' ? 'h-3' : 'h-2'
  return (
    <div className="flex items-center gap-2">
      <div className={`flex-1 ${height} bg-zinc-700 rounded-full overflow-hidden`}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      <span className="text-xs tabular-nums w-8 text-right font-semibold" style={{ color }}>
        {value}
      </span>
    </div>
  )
}

// ─── Single block card with AI simplification ─────────────────────────────────
function BlockCard({
  block,
  pageUrl,
}: {
  block: ReadabilityBlock
  pageUrl: string
}) {
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<SimplifyResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const canSimplify = block.level !== 'easy'

  async function handleSimplify() {
    if (loading || result) return
    setLoading(true)
    setError(null)
    try {
      const res = await simplifyText({
        text: block.text_full,
        gulpease_score: block.gulpease,
        page_url: pageUrl,
      })
      setResult(res)
      setExpanded(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Errore sconosciuto')
    } finally {
      setLoading(false)
    }
  }

  const delta = result ? result.gulpease_after - result.gulpease_before : 0

  return (
    <div className={`rounded-xl border p-4 flex flex-col gap-3 ${LEVEL_BG[block.level]}`}>
      {/* header row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`text-xs font-bold px-2 py-0.5 rounded-full border flex-shrink-0 ${LEVEL_BG[block.level]} ${LEVEL_COLOR[block.level]}`}
          >
            {LEVEL_LABEL[block.level]}
          </span>
          <span className="text-xs text-zinc-500 flex-shrink-0">{block.word_count} parole</span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {canSimplify && !result && (
            <button
              onClick={handleSimplify}
              disabled={loading}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-cyan-600/60 bg-cyan-900/30 text-cyan-300 hover:bg-cyan-800/40 disabled:opacity-50 transition-colors"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {loading ? 'Elaborazione…' : 'Simplify with AI'}
            </button>
          )}
          {result && (
            <span className="text-xs text-emerald-400 flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              Semplificato
            </span>
          )}
          <button
            onClick={() => setExpanded(v => !v)}
            className="text-zinc-500 hover:text-zinc-300 transition-colors"
            aria-label={expanded ? 'Comprimi testo' : 'Espandi testo'}
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Gulpease bar */}
      <div>
        <div className="text-xs text-zinc-500 mb-1">Gulpease</div>
        <GulpeaseBar value={block.gulpease} />
      </div>

      {/* Preview (always visible) */}
      <p className="text-xs text-zinc-400 leading-relaxed">
        {block.text_preview}
        {block.text_full.length > block.text_preview.length && !expanded && (
          <span className="text-zinc-600"> …</span>
        )}
      </p>

      {/* Expanded content */}
      {expanded && (
        <div className="flex flex-col gap-3 border-t border-zinc-700/50 pt-3">
          {/* Full original text */}
          {!result && (
            <div>
              <div className="text-xs font-semibold text-zinc-400 mb-1">Testo completo</div>
              <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
                {block.text_full}
              </p>
            </div>
          )}

          {/* Side by side comparison when simplified */}
          {result && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Original */}
              <div className="rounded-lg bg-zinc-900/60 border border-zinc-700/50 p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-zinc-400">Originale</span>
                  <span className={`text-xs font-bold ${block.level === 'hard' ? 'text-rose-400' : 'text-amber-400'}`}>
                    G: {result.gulpease_before}
                  </span>
                </div>
                <GulpeaseBar value={result.gulpease_before} />
                <p className="mt-2 text-xs text-zinc-400 leading-relaxed whitespace-pre-wrap">
                  {result.original_text}
                </p>
              </div>

              {/* Simplified */}
              <div className="rounded-lg bg-emerald-950/40 border border-emerald-700/30 p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-emerald-400">Versione semplificata</span>
                  <span className="text-xs font-bold text-emerald-400">
                    G: {result.gulpease_after}
                    {delta > 0 && (
                      <span className="ml-1 text-emerald-300 text-[11px]">+{delta.toFixed(1)}</span>
                    )}
                  </span>
                </div>
                <GulpeaseBar value={result.gulpease_after} />
                <p className="mt-2 text-xs text-emerald-100 leading-relaxed whitespace-pre-wrap">
                  {result.simplified_text}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 text-xs text-rose-400 bg-rose-900/20 border border-rose-700/30 rounded-lg px-3 py-2">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
          {error}
        </div>
      )}
    </div>
  )
}

// ─── Main panel ───────────────────────────────────────────────────────────────
export default function ReadabilityPanel({ readability }: Props) {
  const [selectedPage, setSelectedPage] = useState(0)
  const [showAll, setShowAll] = useState(false)

  if (!readability || readability.length === 0) {
    return (
      <div className="flex items-center justify-center h-40 text-zinc-500 text-sm">
        Nessun dato di leggibilità disponibile per questa scansione.
      </div>
    )
  }

  const page = readability[selectedPage]

  // Show hard first, then medium, then easy — filter by default to hard+medium
  const sortedBlocks = [...page.blocks].sort((a, b) => {
    const order = { hard: 0, medium: 1, easy: 2 }
    return order[a.level] - order[b.level]
  })
  const filteredBlocks = showAll ? sortedBlocks : sortedBlocks.filter(b => b.level !== 'easy')

  return (
    <div className="flex flex-col gap-5">
      {/* Page tabs */}
      {readability.length > 1 && (
        <div className="flex gap-2 flex-wrap">
          {readability.map((r, i) => {
            const path = r.page_url.replace(/^https?:\/\/[^/]+/, '') || '/'
            return (
              <button
                key={i}
                onClick={() => { setSelectedPage(i); setShowAll(false) }}
                className={`text-xs px-3 py-1 rounded-full border transition-colors ${
                  i === selectedPage
                    ? 'bg-cyan-900/50 border-cyan-500 text-cyan-300'
                    : 'bg-zinc-800 border-zinc-600 text-zinc-400 hover:border-zinc-400'
                }`}
              >
                {path}
              </button>
            )
          })}
        </div>
      )}

      {/* Page summary card */}
      <div className={`rounded-xl border p-5 ${LEVEL_BG[page.overall_level]}`}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-xs text-zinc-500 mb-0.5">
              {page.page_url.replace(/^https?:\/\/[^/]+/, '') || '/'}
            </p>
            <h3 className="text-sm font-semibold text-zinc-200">Leggibilità media — Gulpease</h3>
          </div>
          <div className="text-right">
            <span className={`text-2xl font-bold ${LEVEL_COLOR[page.overall_level]}`}>
              {page.avg_gulpease}
            </span>
            <p className={`text-xs font-semibold ${LEVEL_COLOR[page.overall_level]}`}>
              {LEVEL_LABEL[page.overall_level]}
            </p>
          </div>
        </div>
        <GulpeaseBar value={page.avg_gulpease} size="large" />
        <div className="flex gap-4 mt-4 text-xs text-zinc-500">
          <span>
            <span className="text-emerald-400 font-semibold">
              {page.blocks.filter(b => b.level === 'easy').length}
            </span>{' '}
            facili
          </span>
          <span>
            <span className="text-amber-400 font-semibold">
              {page.blocks.filter(b => b.level === 'medium').length}
            </span>{' '}
            medi
          </span>
          <span>
            <span className="text-rose-400 font-semibold">
              {page.blocks.filter(b => b.level === 'hard').length}
            </span>{' '}
            difficili
          </span>
          <span className="ml-auto text-zinc-600">WCAG {page.wcag_criterion} ({page.wcag_level})</span>
        </div>
      </div>

      {/* Vague links */}
      {page.vague_links.length > 0 && (
        <div className="rounded-xl border border-amber-700/40 bg-amber-900/20 p-4">
          <div className="flex items-center gap-2 mb-3">
            <Link className="w-4 h-4 text-amber-400" />
            <span className="text-sm font-semibold text-amber-300">Link non descrittivi</span>
            <span className="text-xs bg-amber-900/60 text-amber-300 px-2 py-0.5 rounded-full ml-auto">
              WCAG 2.4.4 — {page.vague_links.length} trovati
            </span>
          </div>
          <div className="flex flex-col gap-2">
            {page.vague_links.map((lnk, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <span className="mt-1 w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-zinc-200 font-mono bg-zinc-800 px-1.5 py-0.5 rounded inline-block">
                    "{lnk.anchor_text}"
                  </span>
                  <span className="text-zinc-500 truncate">{lnk.href}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Text blocks */}
      {page.blocks.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-zinc-300">
              Blocchi testuali
              {!showAll && filteredBlocks.length < sortedBlocks.length && (
                <span className="text-xs font-normal text-zinc-500 ml-2">
                  (solo medio/difficili — {filteredBlocks.length}/{sortedBlocks.length})
                </span>
              )}
            </h4>
            {sortedBlocks.some(b => b.level === 'easy') && (
              <button
                onClick={() => setShowAll(v => !v)}
                className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
              >
                {showAll ? 'Nascondi facili' : 'Mostra tutti'}
              </button>
            )}
          </div>

          {filteredBlocks.length === 0 && (
            <div className="flex items-center justify-center h-20 text-emerald-400 text-sm">
              Tutti i blocchi hanno punteggio Gulpease ≥ 80 (facili).
            </div>
          )}

          {filteredBlocks.map((block, i) => (
            <BlockCard
              key={`${selectedPage}-${i}`}
              block={block}
              pageUrl={page.page_url}
            />
          ))}
        </div>
      )}
    </div>
  )
}
