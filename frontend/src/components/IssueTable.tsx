import { AlertTriangle, Sparkles } from 'lucide-react'
import type { Issue } from '../types'
import { translateHelp } from '../translations'

interface IssueTableProps {
  issues: Issue[]
  selectedIssueId: string | null
  onSelectIssue: (issueId: string) => void
  onRemediate: (issue: Issue) => void
  loadingIssueId: string | null
}

function impactLabel(value: Issue['impact']) {
  if (value === 'critical') return 'Critical'
  if (value === 'serious') return 'Serious'
  if (value === 'moderate') return 'Moderateum'
  return 'Minor'
}

const impactBadgeStyle: Record<Issue['impact'], string> = {
  critical: 'bg-rose-900/40 text-rose-300 ring-rose-700/40',
  serious: 'bg-orange-900/40 text-orange-300 ring-orange-700/40',
  moderate: 'bg-amber-900/40 text-amber-300 ring-amber-700/40',
  minor: 'bg-emerald-900/40 text-emerald-300 ring-emerald-700/40',
}

const principleConfig: Record<
  Issue['principle'],
  { letter: string; color: string; textColor: string; label: string }
> = {
  Perceivable: { letter: 'P', color: 'rgba(56,189,248,0.15)', textColor: '#7dd3fc', label: 'Perceivable' },
  Operable: { letter: 'O', color: 'rgba(167,139,250,0.15)', textColor: '#c4b5fd', label: 'Operable' },
  Understandable: { letter: 'U', color: 'rgba(52,211,153,0.15)', textColor: '#6ee7b7', label: 'Understandable' },
  Robust: { letter: 'R', color: 'rgba(251,146,60,0.15)', textColor: '#fdba74', label: 'Robust' },
}

function PrincipleBadge({ principle }: { principle: Issue['principle'] }) {
  const cfg = principleConfig[principle] ?? {
    letter: '?',
    color: 'rgba(255,255,255,0.08)',
    textColor: '#d4d4d8',
    label: principle,
  }
  return (
    <span
      title={cfg.label}
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
      style={{ backgroundColor: cfg.color, color: cfg.textColor }}
    >
      {cfg.letter}
      <span className="font-normal text-[10px] opacity-80">{cfg.label}</span>
    </span>
  )
}

export function IssueTable({
  issues,
  selectedIssueId,
  onSelectIssue,
  onRemediate,
  loadingIssueId,
}: IssueTableProps) {
  const visibleIssues = issues

  if (visibleIssues.length === 0) {
    return (
      <section className="card">
        <p className="text-sm text-zinc-400">Nessuna issue rilevante per la vista selezionata.</p>
      </section>
    )
  }

  return (
    <section className="card overflow-hidden">
      <div className="mb-4 flex items-center gap-2 text-zinc-200">
        <AlertTriangle size={18} />
        <p className="text-sm font-medium">Issue List ({visibleIssues.length})</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left">
          <thead>
            <tr className="border-b border-zinc-700/70 text-xs uppercase tracking-[0.15em] text-zinc-500">
              <th className="pb-3">Rule / Descrizione</th>
              <th className="pb-3">Pagina</th>
              <th className="pb-3">Impact</th>
              <th className="pb-3">Principio</th>
              <th className="pb-3">Selettore</th>
              <th className="pb-3 text-right">Azione</th>
            </tr>
          </thead>
          <tbody>
            {visibleIssues.map((issue) => {
              const isSelected = issue.issue_id === selectedIssueId
              const isLoading = loadingIssueId === issue.issue_id

              return (
                <tr
                  key={issue.issue_id}
                  className={`border-b border-zinc-800/80 text-sm transition-colors ${isSelected ? 'bg-zinc-800/50' : 'hover:bg-zinc-800/30'}`}
                >
                  <td className="py-3 pr-3">
                    <button
                      type="button"
                      className="font-semibold text-zinc-100 hover:text-cyan-300 text-left"
                      onClick={() => onSelectIssue(issue.issue_id)}
                    >
                      {translateHelp(issue.rule_id, issue.help)}
                    </button>
                    <p className="mt-0.5 text-[10px] font-mono text-zinc-500">{issue.rule_id}</p>
                  </td>
                  <td className="py-3 pr-3 max-w-[180px]">
                    <p className="truncate text-zinc-200 text-xs font-medium" title={issue.page_url}>
                      {issue.page_title
                        ? issue.page_title.split('|')[0].trim()
                        : new URL(issue.page_url).pathname || '/'}
                    </p>
                    <p className="mt-0.5 truncate text-[10px] text-zinc-500 font-mono" title={issue.page_url}>
                      {(() => {
                        try {
                          return new URL(issue.page_url).hostname
                        } catch {
                          return issue.page_url
                        }
                      })()}
                    </p>
                  </td>
                  <td className="py-3 pr-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${impactBadgeStyle[issue.impact]}`}
                    >
                      {impactLabel(issue.impact)}
                    </span>
                  </td>
                  <td className="py-3 pr-3">
                    <PrincipleBadge principle={issue.principle} />
                  </td>
                  <td className="py-3 pr-3 text-zinc-400 text-xs font-mono max-w-[160px] truncate" title={issue.selector}>
                    {issue.selector || 'n/a'}
                  </td>
                  <td className="py-3 pl-2 text-right">
                    <button
                      type="button"
                      className="inline-flex items-center gap-2 rounded-lg border border-cyan-700/60 bg-cyan-900/30 px-3 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-800/40"
                      onClick={() => onRemediate(issue)}
                      disabled={isLoading}
                      title="Genera una guida pratica di correzione"
                    >
                      <Sparkles size={13} />
                      {isLoading ? 'Analisi...' : 'Risolvi'}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
