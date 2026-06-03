import { useEffect, useMemo, useRef, useState } from 'react'
import type { Issue } from '../types'
import { useLanguage } from '../LanguageContext'

interface ScreenshotViewerProps {
  screenshotBase64: string
  issues: Issue[]
  selectedIssueId: string | null
  onSelectIssue: (issueId: string) => void
  pageUrl?: string
}

const impactColorMap: Record<Issue['impact'], string> = {
  critical: '#ef4444',
  serious: '#f97316',
  moderate: '#eab308',
  minor: '#22c55e',
}

function isContrastIssue(issue: Issue) {
  return issue.rule_id.includes('contrast') || issue.tags.includes('cat.color')
}

export function ScreenshotViewer({
  screenshotBase64,
  issues,
  selectedIssueId,
  onSelectIssue,
  pageUrl,
}: ScreenshotViewerProps) {
  const { t } = useLanguage()
  const imgRef = useRef<HTMLImageElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  const impactShortLabel: Record<Issue['impact'], string> = {
    critical: t('app.critical').toUpperCase(),
    serious: t('app.serious').toUpperCase(),
    moderate: t('app.moderate').toUpperCase(),
    minor: t('app.minor').toUpperCase(),
  }

  const issuesWithBoxes = useMemo(() => issues.filter((item) => item.bounding_box), [issues])

  function computeScale() {
    const img = imgRef.current
    if (!img || img.naturalWidth === 0) return
    setScale(img.clientWidth / img.naturalWidth)
  }

  useEffect(() => {
    window.addEventListener('resize', computeScale)
    return () => window.removeEventListener('resize', computeScale)
  }, [])

  // Scrolla lo screenshot verso l'issue selezionata
  useEffect(() => {
    if (!selectedIssueId || !stageRef.current) return
    const selectedIssue = issues.find((i) => i.issue_id === selectedIssueId)
    if (!selectedIssue?.bounding_box) return

    const stage = stageRef.current
    const boxTop = selectedIssue.bounding_box.y * scale
    const boxHeight = selectedIssue.bounding_box.height * scale
    const stageHeight = stage.clientHeight

    // Centra l'issue verticalmente nel viewport dello stage
    const targetScroll = boxTop - stageHeight / 2 + boxHeight / 2
    stage.scrollTo({ top: Math.max(0, targetScroll), behavior: 'smooth' })
  }, [selectedIssueId, scale, issues])

  if (!screenshotBase64) {
    return (
      <div className="browser-chrome flex min-h-[260px] items-center justify-center">
        <p className="text-center text-sm text-zinc-500">
          {t('screenshot.run_scan')}
        </p>
      </div>
    )
  }

  const displayUrl = pageUrl ?? ''

  return (
    <div className="browser-chrome">
      {/* ── Chrome bar ── */}
      <div className="browser-chrome__bar">
        {/* Traffic lights */}
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-rose-500/80" />
          <span className="h-3 w-3 rounded-full bg-amber-400/80" />
          <span className="h-3 w-3 rounded-full bg-emerald-500/80" />
        </div>
        {/* URL pill */}
        <div className="mx-3 flex flex-1 items-center gap-2 rounded-md bg-zinc-950/60 px-3 py-1 text-[11px] text-zinc-400">
          <svg className="h-3 w-3 shrink-0 opacity-50" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm-.75 1.06v1.69c-.9.08-1.73.4-2.43.9L3.56 3.44A5.97 5.97 0 0 1 7.25 2.06zm1.5 0a5.97 5.97 0 0 1 3.69 1.38L11.18 4.65a4.5 4.5 0 0 0-2.43-.9V2.06zM3.44 3.56 4.65 4.82a4.5 4.5 0 0 0-.9 2.43H2.06a5.97 5.97 0 0 1 1.38-3.69zm9.12 0a5.97 5.97 0 0 1 1.38 3.69h-1.69a4.5 4.5 0 0 0-.9-2.43l1.21-1.26zM2.06 8.75h1.69c.08.9.4 1.73.9 2.43L3.44 12.44A5.97 5.97 0 0 1 2.06 8.75zm11.88 0a5.97 5.97 0 0 1-1.38 3.69l-1.21-1.26c.5-.7.82-1.53.9-2.43h1.69zM4.65 11.35l1.17 1.18a4.5 4.5 0 0 0 1.43.41v1.69a5.97 5.97 0 0 1-3.69-1.38l1.09-1.9zm6.7 0 1.09 1.9a5.97 5.97 0 0 1-3.69 1.38v-1.69a4.5 4.5 0 0 0 1.43-.41l1.17-1.18z"/>
          </svg>
          <span className="truncate">{displayUrl || t('screenshot.no_page_loaded')}</span>
        </div>
        {/* Legend */}
        <div className="hidden items-center gap-2 text-[10px] sm:flex">
          <span className="flex items-center gap-1 text-rose-400"><span className="h-2 w-2 rounded-full bg-rose-500/70" />{t('app.critical')}</span>
          <span className="flex items-center gap-1 text-orange-400"><span className="h-2 w-2 rounded-full bg-orange-500/70" />{t('app.serious')}</span>
          <span className="flex items-center gap-1 text-amber-400"><span className="h-2 w-2 rounded-full bg-amber-500/70" />{t('app.moderate')}</span>
          <span className="flex items-center gap-1 text-emerald-400"><span className="h-2 w-2 rounded-full bg-emerald-500/70" />{t('app.minor')}</span>
        </div>
        <span className="ml-2 text-[10px] text-zinc-500">{issuesWithBoxes.length} {t('screenshot.mapped_issues')}</span>
      </div>

      {/* ── Screenshot stage ── */}
      <div className="screenshot-stage-outer" ref={stageRef}>
        <div className="screenshot-stage-inner">
          <img
            ref={imgRef}
            src={`data:image/png;base64,${screenshotBase64}`}
            alt="Screenshot pagina analizzata con overlay errori di accessibilità"
            onLoad={computeScale}
          />
          <div className="overlay-layer">
            {issuesWithBoxes.map((issue) => {
              const box = issue.bounding_box
              if (!box) return null

              const contrastIssue = isContrastIssue(issue)
              const borderColor = contrastIssue ? '#f59e0b' : impactColorMap[issue.impact]
              const isSelected = issue.issue_id === selectedIssueId
              const shortLabel = contrastIssue ? t('screenshot.contrast').toUpperCase() : impactShortLabel[issue.impact]

              return (
                <button
                  key={issue.issue_id}
                  type="button"
                  className={`overlay-box${isSelected ? ' overlay-box--selected' : ''}`}
                  title={`${issue.rule_id} — ${issue.help}`}
                  onClick={() => onSelectIssue(issue.issue_id)}
                  style={{
                    left: `${box.x * scale}px`,
                    top: `${box.y * scale}px`,
                    width: `${Math.max(box.width * scale, 14)}px`,
                    height: `${Math.max(box.height * scale, 10)}px`,
                    borderColor,
                  }}
                >
                  <span
                    className="overlay-label"
                    style={{ backgroundColor: borderColor }}
                  >
                    {shortLabel} — {issue.rule_id}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
