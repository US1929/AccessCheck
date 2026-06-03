import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Download, Eye, EyeOff, LayoutGrid, Lock, Monitor, ScanSearch, SendHorizontal, ShieldCheck, Sparkles, Square, Target, XCircle } from 'lucide-react'
import { cancelScan, confirmManualSession, getDomainHistory, getScanStatus, remediateIssue, startScan, chatWithAI, startManualSession } from './api'

import { ScoreDonut } from './components/ScoreDonut'
import { ScreenshotViewer } from './components/ScreenshotViewer'
import { SeverityBars } from './components/SeverityBars'
import ReadabilityPanel from './components/ReadabilityPanel'
import type { ChatMessage, HistoryPoint, Issue, PersonaView, ScanResult, ScanStatusResponse, Severity } from './types'
import { translateDescription, translateHelp } from './translations'
import { useLanguage } from './LanguageContext'

const severityOptions: Array<{ id: 'all' | Severity; label: string }> = [
  { id: 'critical', label: 'Critical' },
  { id: 'serious', label: 'Serious' },
  { id: 'moderate', label: 'Moderate' },
  { id: 'minor', label: 'Minor' },
  { id: 'all', label: 'All' },
]

type ActiveView = 'dashboard' | 'scans' | 'ai-remediation' | 'readability'

function handleExportJson(scanResult: ScanResult) {
  const blob = new Blob([JSON.stringify(scanResult, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `accesscheck-${scanResult.domain}-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}



function buildFallbackRemediation(issue: Issue, persona: PersonaView) {
  const isContrastIssue = issue.rule_id.includes('contrast') || issue.tags.includes('cat.color')

  if (isContrastIssue) {
    return {
      explanation:
        'Color contrast does not meet the required WCAG threshold. Increase the difference between text and background and verify hover/focus states.',
      before: issue.html_snippet || '<element not available>',
      after:
        persona === 'designer'
          ? '<!-- Example -->\n<button style="background:#005fcc;color:#ffffff">Azione</button>\n<!-- Target: min contrast 4.5:1 -->'
          : '<button class="btn-primary">Azione</button>\n\n.btn-primary {\n  background: #005fcc;\n  color: #ffffff;\n}\n.btn-primary:focus {\n  outline: 3px solid #ffbf47;\n  outline-offset: 2px;\n}',
      impact: 'Improves readability, usability for visually impaired users, and WCAG 1.4.3 compliance.',
    }
  }

  if (issue.rule_id === 'target-size' || issue.rule_id === 'target-size-enhanced') {
    return {
      explanation:
        'The clickable area is too small (< 44×44px). The correct fix is to increase dimensions via CSS — never nest an <a> inside a <button>.',
      before: issue.html_snippet || '<a href="#">Link</a>',
      after: `/* CSS */\na, button {\n  display: inline-block;\n  min-width: 44px;\n  min-height: 44px;\n  padding: 10px 16px;\n  line-height: 1.2;\n}\n\n/* or via direct padding */\n${issue.html_snippet?.replace('>', ' style="display:inline-block;min-width:44px;min-height:44px;padding:10px 16px">') || '<a href="#" style="display:inline-block;min-width:44px;min-height:44px;padding:10px 16px">Link</a>'}`,
      impact: 'Improves usability for users with motor difficulties and touch devices (WCAG 2.5.5).',
    }
  }

  if (issue.rule_id === 'link-name') {
    return {
      explanation: 'The link has no accessible text. Add visible text or an aria-label.',
      before: issue.html_snippet || '<a href="#"><img src="icon.svg"></a>',
      after: '<a href="#" aria-label="Vai alla pagina prodotti"><img src="icon.svg" alt=""></a>',
      impact: 'Allows screen reader users to understand the link destination.',
    }
  }

  if (issue.rule_id === 'image-alt') {
    return {
      explanation: 'Informative images must have meaningful and contextual alternative text.',
      before: issue.html_snippet || '<img src="hero.jpg">',
      after: '<img src="hero.jpg" alt="Panoramica del prodotto AccessCheck con dashboard accessibilita">',
      impact: 'Improves screen reader experience and WCAG 1.1.1 compliance.',
    }
  }

  if (issue.rule_id === 'label') {
    return {
      explanation: 'Every form field must have an explicit label linked via for/id or aria-label.',
      before: issue.html_snippet || '<input type="text" placeholder="Email">',
      after: '<label for="email">Email</label>\n<input id="email" type="email" autocomplete="email">',
      impact: 'Improves form filling, understanding, and keyboard/screen reader accessibility.',
    }
  }

  return {
    explanation:
      'Suggested fix in local mode. Verify HTML semantics, visible focus, accessible names, and WCAG consistency.',
    before: issue.html_snippet || '<no snippet>',
    after: '1) Use correct semantic HTML element\n2) Add ARIA attributes only when necessary\n3) Verify focus and keyboard navigation\n4) Re-run the scan',
    impact: 'Reduces the risk of blocking errors and improves overall UI quality.',
  }
}

function renderWithAriaTooltip(text: string) {
  const match = /\bARIA\b/.exec(text)
  if (!match) {
    return text
  }

  const start = match.index
  const end = start + match[0].length

  return (
    <>
      {text.slice(0, start)}
      <span
        className="aria-term-hint"
        title="ARIA (Accessible Rich Internet Applications) is a set of HTML attributes that helps assistive technologies interpret roles, states, and accessible names of components."
      >
        {text.slice(start, end)}
      </span>
      {text.slice(end)}
    </>
  )
}

function App() {
  const { t, language, setLanguage } = useLanguage()
  const [showIntroLayer, setShowIntroLayer] = useState(true)
  const [url, setUrl] = useState('')
  const [loginUrl, setLoginUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [crawlEnabled, setCrawlEnabled] = useState(false)
  const [maxPages, setMaxPages] = useState(5)
  const [maxDepth, setMaxDepth] = useState(1)
  const [cookieSelector, setCookieSelector] = useState('')
  const [excludeCookieIssues, setExcludeCookieIssues] = useState(true)
  const [activeView, setActiveView] = useState<ActiveView>('dashboard')
  const [persona, setPersona] = useState<PersonaView>('developer')
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all')
  const [selectedPageId, setSelectedPageId] = useState<string>('all')
  const [jobId, setJobId] = useState<string | null>(null)
  const [scanResult, setScanResult] = useState<ScanResult | null>(null)
  const [history, setHistory] = useState<HistoryPoint[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [scanProgress, setScanProgress] = useState<ScanStatusResponse['progress'] | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)
  const [remediationSource, setRemediationSource] = useState<'ai' | 'fallback' | null>(null)
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null)
  const [activeIssueRemediation, setActiveIssueRemediation] = useState<{
    issueId: string
    explanation: string
    before: string
    after: string
    impact: string
  } | null>(null)
  const [loadingIssueId, setLoadingIssueId] = useState<string | null>(null)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [showLoginSection, setShowLoginSection] = useState(false)
  const [showPasswordPlain, setShowPasswordPlain] = useState(false)
  const [manualLoginBusy, setManualLoginBusy] = useState(false)
  const [confirmSessionBusy, setConfirmSessionBusy] = useState(false)
  const [manualSessionId, setManualSessionId] = useState<string | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const chatEndRef = useRef<HTMLDivElement>(null)

  const showcaseDomains =
    language === 'en'
      ? ['usa.gov', 'gov.uk', 'bbc.com', 'nytimes.com', 'nationalgeographic.com']
      : ['bancobpm.it', 'gov.it', 'poste.it', 'trenitalia.com', 'italia.it']

  const selectedIssue = useMemo(
    () => scanResult?.issues.find((issue) => issue.issue_id === selectedIssueId) ?? null,
    [scanResult, selectedIssueId],
  )

  const selectedPage = useMemo(() => {
    if (!scanResult || selectedPageId === 'all') {
      return null
    }
    return scanResult.pages.find((page) => page.page_id === selectedPageId) ?? null
  }, [scanResult, selectedPageId])

  const activePreviewPage = useMemo(() => {
    if (!scanResult) {
      return null
    }

    if (selectedPage) {
      return selectedPage
    }

    if (!selectedIssue) {
      return scanResult.pages[0] ?? null
    }

    return scanResult.pages.find((page) => page.url === selectedIssue.page_url) ?? scanResult.pages[0] ?? null
  }, [scanResult, selectedPage, selectedIssue])

  const pageVisualStats = useMemo(() => {
    if (!scanResult) {
      return []
    }

    return scanResult.pages.map((page) => {
      const contrastIssues = page.issues.filter(
        (issue) => issue.rule_id.includes('contrast') || issue.tags.includes('cat.color'),
      ).length
      const criticalOrSerious = page.issues.filter(
        (issue) => issue.impact === 'critical' || issue.impact === 'serious',
      ).length
      return {
        page,
        contrastIssues,
        criticalOrSerious,
      }
    })
  }, [scanResult])

  const visibleIssues = useMemo(() => {
    const source =
      !scanResult
        ? []
        : selectedPageId === 'all'
          ? scanResult.issues
          : selectedPage?.issues ?? []

    return source.filter((issue) => {
      const bySeverity = severityFilter === 'all' || issue.impact === severityFilter

      let byPersona = true
      if (persona === 'designer') {
        byPersona = issue.principle === 'Perceivable'
      }

      return bySeverity && byPersona
    })
  }, [scanResult, selectedPage, selectedPageId, severityFilter, persona])

  // Ricalcola il summary SEMPRE dalle visibleIssues così grafici e tabella
  // mostrano sempre gli stessi dati, qualunque sia il filtro attivo.
  const displaySummary = useMemo(() => {
    const bySev = { critical: 0, serious: 0, moderate: 0, minor: 0 }
    const byPri = { Perceivable: 0, Operable: 0, Understandable: 0, Robust: 0 }
    for (const issue of visibleIssues) {
      bySev[issue.impact]++
      byPri[issue.principle]++
    }
    const score = selectedPage?.summary.score ?? scanResult?.summary.score ?? 0
    return {
      score,
      total_issues: visibleIssues.length,
      by_severity: bySev,
      by_principle: byPri,
    }
  }, [visibleIssues, selectedPage, scanResult])

  const progressPercent = useMemo(() => {
    if (!scanProgress) {
      return 0
    }
    if (scanProgress.max_pages <= 0) {
      return 0
    }
    return Math.min(100, Math.round((scanProgress.scanned_pages / scanProgress.max_pages) * 100))
  }, [scanProgress])

  const phaseLabel = useMemo(() => {
    if (!scanProgress) {
      return ''
    }

    const map: Record<NonNullable<ScanStatusResponse['progress']>['phase'], string> = {
      queued: 'Queued',
      starting: 'Starting scanner',
      login: 'Auto-login',
      scanning: 'Scanning pages',
      finalizing: 'Finalizing report',
      completed: 'Completed',
      failed: 'Failed',
      canceled: 'Canceled',
    }

    return map[scanProgress.phase]
  }, [scanProgress])

  useEffect(() => {
    if (!jobId) {
      return
    }

    const timer = setInterval(async () => {
      try {
        const status = await getScanStatus(jobId)
        setScanProgress(status.progress ?? null)

        if (status.status === 'completed' && status.result) {
          clearInterval(timer)
          setScanResult(status.result)
          setSelectedIssueId(status.result.issues[0]?.issue_id ?? null)
          setSelectedPageId('all')
          const historyResponse = await getDomainHistory(status.result.domain)
          setHistory(historyResponse.history)
          setJobId(null)
          setIsSubmitting(false)
        }

        if (status.status === 'failed') {
          clearInterval(timer)
          setError(status.error ?? 'Scan failed')
          setIsSubmitting(false)
          setJobId(null)
        }

        if (status.status === 'canceled') {
          clearInterval(timer)
          setInfoMessage(status.error ?? 'Scan canceled')
          setIsSubmitting(false)
          setCancelBusy(false)
          setJobId(null)
        }
      } catch (pollError) {
        clearInterval(timer)
        setError((pollError as Error).message)
        setIsSubmitting(false)
      }
    }, 1200)

    return () => clearInterval(timer)
  }, [jobId])

  useEffect(() => {
    if (!showIntroLayer) {
      return
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setShowIntroLayer(false)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showIntroLayer])

  function normalizeUrl(raw: string): string {
    const trimmed = raw.trim()
    if (!trimmed) return trimmed
    if (/^https?:\/\//i.test(trimmed)) return trimmed
    return `https://${trimmed}`
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (manualSessionId) {
      setError('You have an open browser login: complete OTP and click "confirm session" first.')
      setInfoMessage(null)
      return
    }
    const normalizedUrl = normalizeUrl(url)
    if (normalizedUrl !== url) setUrl(normalizedUrl)
    const normalizedLoginUrl = loginUrl ? normalizeUrl(loginUrl) : ''
    if (normalizedLoginUrl && normalizedLoginUrl !== loginUrl) setLoginUrl(normalizedLoginUrl)
    setError(null)
    setInfoMessage(null)
    setIsSubmitting(true)
    setCancelBusy(false)
    setActiveIssueRemediation(null)
    setScanProgress(null)

    try {
      const response = await startScan({
        url: normalizedUrl,
        login_url: normalizedLoginUrl || undefined,
        username: username || undefined,
        password: password || undefined,
        crawl: {
          enabled: crawlEnabled,
          max_pages: maxPages,
          max_depth: maxDepth,
          same_domain_only: true,
        },
        cookies: {
          auto_dismiss: true,
          dismiss_selectors: cookieSelector ? [cookieSelector] : [],
          dismiss_texts: ['accetta', 'accept', 'accept all', 'accetto', 'continua senza accettare', 'consenti', 'ok'],
          exclude_cookie_issues: excludeCookieIssues,
        },
        wait_after_actions_ms: 1200,
      })
      setJobId(response.job_id)
      setScanProgress({
        phase: 'queued',
        max_pages: crawlEnabled ? maxPages : 1,
        scanned_pages: 0,
        discovered_pages: 0,
        queued_pages: 0,
        current_url: url,
        pages: [],
      })
    } catch (submitError) {
      setError((submitError as Error).message)
      setIsSubmitting(false)
      setCancelBusy(false)
    }
  }

  async function handleRemediation(issue: Issue) {
    setLoadingIssueId(issue.issue_id)
    setError(null)
    setInfoMessage(null)
    setActiveView('ai-remediation')
    setChatMessages([])
    setChatInput('')
    try {
      const response = await remediateIssue({
        rule_id: issue.rule_id,
        wcag_tags: issue.tags,
        html_snippet: issue.html_snippet,
        target_role: persona === 'designer' ? 'designer' : 'developer',
        node_data: issue.node_data,
        lang: language,
      })

      setActiveIssueRemediation({
        issueId: issue.issue_id,
        explanation: response.explanation,
        before: response.before_code,
        after: response.after_code,
        impact: response.impact_note,
      })
      setRemediationSource('ai')
      setSelectedIssueId(issue.issue_id)
    } catch (remediationError) {
      const fallback = buildFallbackRemediation(issue, persona)
      setActiveIssueRemediation({
        issueId: issue.issue_id,
        explanation: fallback.explanation,
        before: fallback.before,
        after: fallback.after,
        impact: fallback.impact,
      })
      setRemediationSource('fallback')
      setSelectedIssueId(issue.issue_id)
      setInfoMessage(
        `LM Studio non disponibile o risposta non valida: ${(remediationError as Error).message}. Mostro guida locale immediata.`,
      )
    } finally {
      setLoadingIssueId(null)
    }
  }

  async function handleManualLoginAssist() {
    const normalizedUrl = normalizeUrl(url)
    if (normalizedUrl !== url) setUrl(normalizedUrl)
    const normalizedLoginUrl = loginUrl ? normalizeUrl(loginUrl) : ''
    if (normalizedLoginUrl && normalizedLoginUrl !== loginUrl) setLoginUrl(normalizedLoginUrl)

    setError(null)
    setInfoMessage(
      'Opening a real browser: insert USER/PASSWORD directly in the opened site and complete OTP. Then press the confirm button to save/close.',
    )
    setManualLoginBusy(true)

    try {
      const result = await startManualSession({
        url: normalizedUrl,
        login_url: normalizedLoginUrl || undefined,
        timeout_seconds: 240,
      })
      setManualSessionId(result.session_id)
      setInfoMessage(`Browser login opened on ${result.opened_url}. Complete login/OTP and then press confirm session.`)
    } catch (manualError) {
      setError((manualError as Error).message)
    } finally {
      setManualLoginBusy(false)
    }
  }

  async function handleConfirmManualSession() {
    const normalizedUrl = normalizeUrl(url)
    if (normalizedUrl !== url) setUrl(normalizedUrl)
    const normalizedLoginUrl = loginUrl ? normalizeUrl(loginUrl) : ''
    if (normalizedLoginUrl && normalizedLoginUrl !== loginUrl) setLoginUrl(normalizedLoginUrl)

    setConfirmSessionBusy(true)
    setError(null)
    if (!manualSessionId) {
      setError('No manual session open. Press "Open assisted manual login" first.')
      setConfirmSessionBusy(false)
      return
    }
    try {
      const result = await confirmManualSession({
        session_id: manualSessionId,
      })
      setInfoMessage(`Session confirmed on ${result.final_url}. Now start the scan.`)
      setUrl(result.final_url)
      setManualSessionId(null)
    } catch (confirmError) {
      setError((confirmError as Error).message)
    } finally {
      setConfirmSessionBusy(false)
    }
  }

  async function handleChatSend() {
    if (!chatInput.trim() || chatLoading || !selectedIssue) return
    const userMsg: ChatMessage = { role: 'user', content: chatInput.trim() }
    const updatedMessages = [...chatMessages, userMsg]
    setChatMessages(updatedMessages)
    setChatInput('')
    setChatLoading(true)
    try {
      const result = await chatWithAI({
        messages: updatedMessages,
        rule_id: selectedIssue.rule_id,
        wcag_tags: selectedIssue.tags,
        html_snippet: selectedIssue.html_snippet,
        target_role: persona === 'designer' ? 'designer' : 'developer',
        node_data: selectedIssue.node_data,
        lang: language,
      })
      setChatMessages((prev) => [...prev, { role: 'assistant', content: result.reply }])
    } catch (e) {
      setChatMessages((prev) => [...prev, { role: 'assistant', content: `Errore: ${(e as Error).message}` }])
    } finally {
      setChatLoading(false)
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50)
    }
  }

  async function handleCancelScan() {
    if (!jobId || cancelBusy) return
    setCancelBusy(true)
    setError(null)
    try {
      await cancelScan(jobId)
      setInfoMessage('Cancellation request sent. Stopping scan...')
    } catch (cancelError) {
      setError((cancelError as Error).message)
      setCancelBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-grid text-zinc-100">
      {/* ════════════════════ TOPBAR ════════════════════ */}
      <header className="topbar sticky top-0 z-30">
        <div className="mx-auto flex max-w-[1700px] flex-wrap items-center gap-3 px-4 py-2 md:px-6">
          {/* Logo */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/15 p-1.5 text-cyan-300">
              <ShieldCheck size={17} />
            </div>
            <div className="leading-tight">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-100">AccessCheck</p>
              <p className="text-[10px] text-zinc-500">AI Scanner</p>
            </div>
          </div>

          {/* URL form inline */}
          <form onSubmit={handleSubmit} className="flex flex-1 items-center gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-zinc-500">
                <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <circle cx="6.5" cy="6.5" r="5" />
                  <path d="M10.5 10.5L14 14" strokeLinecap="round" />
                </svg>
              </span>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onBlur={() => { const n = normalizeUrl(url); if (n !== url) setUrl(n) }}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900/80 py-2 pl-8 pr-3 text-sm text-zinc-100 outline-none transition focus:border-cyan-400"
                placeholder={t('app.url_placeholder')}
                type="text"
                required
              />
            </div>
            <button className="action-btn shrink-0 whitespace-nowrap" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Scanning...' : t('app.run_scan')}
            </button>
            {isSubmitting && jobId && (
              <button
                type="button"
                onClick={handleCancelScan}
                disabled={cancelBusy}
                className="tab-btn shrink-0 gap-1 text-rose-300 hover:text-rose-200 disabled:opacity-60"
                title={t('app.stop_scan')}
              >
                <Square size={12} />
                <span className="hidden sm:inline">Stop</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowLoginSection(v => !v)}
              className={`tab-btn shrink-0 gap-1 ${showLoginSection ? 'tab-btn--active' : ''}`}
              title={t('app.restricted_site')}
            >
              <Lock size={12} />
              <span className="hidden sm:inline">Login</span>
              {(username || password) && !showLoginSection && (
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 ml-0.5" />
              )}
            </button>
            <button
              type="button"
              title={t('app.advanced_options')}
              onClick={() => setShowAdvanced((v) => !v)}
              className={`tab-btn shrink-0 ${showAdvanced ? 'tab-btn--active' : ''}`}
            >
              {showAdvanced ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </form>

          {/* Tab navigation */}
          <nav className="flex shrink-0 items-center gap-0.5 rounded-xl border border-zinc-700/60 bg-zinc-900/80 p-1">
            <button className={`tab-btn${activeView === 'dashboard' ? ' tab-btn--active' : ''}`} type="button" onClick={() => setActiveView('dashboard')}>
              <LayoutGrid size={13} /> {t('app.title')}
            </button>
            <button className={`tab-btn${activeView === 'scans' ? ' tab-btn--active' : ''}`} type="button" onClick={() => setActiveView('scans')}>
              <ScanSearch size={13} /> Scans
            </button>
            <button className={`tab-btn${activeView === 'ai-remediation' ? ' tab-btn--active' : ''}`} type="button" onClick={() => setActiveView('ai-remediation')}>
              <Sparkles size={13} /> AI
            </button>
            <button className={`tab-btn${activeView === 'readability' ? ' tab-btn--active' : ''}`} type="button" onClick={() => setActiveView('readability')}>
              <BookOpen size={13} /> {t('nav.readability')}
            </button>
          </nav>

          
          {/* Language Switcher */}
          <div className="flex shrink-0 items-center gap-1 rounded-xl border border-cyan-700/50 bg-zinc-900/90 p-1" aria-label="Selettore lingua">
            <span className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">{t('app.language')}</span>
            <button
              type="button"
              onClick={() => setLanguage('it')}
              className={`tab-btn px-2.5 ${language === 'it' ? ' tab-btn--active' : ''}`}
              title="Passa a Italiano"
            >
              Italiano
            </button>
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`tab-btn px-2.5 ${language === 'en' ? ' tab-btn--active' : ''}`}
              title="Switch to English"
            >
              English
            </button>
          </div>

          {/* Vista Ruolo */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-zinc-700/60 bg-zinc-900/80 p-1">
            {(
              [
                { id: 'developer', label: 'Developer' },
                { id: 'designer', label: 'Designer' },
              ] as Array<{ id: PersonaView; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPersona(opt.id)}
                className={`tab-btn${persona === opt.id ? ' tab-btn--active' : ''}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Sezione login AI (collassabile) ── */}
        {showLoginSection && (
          <div className="border-t border-zinc-800 bg-zinc-950/90 px-4 py-3 md:px-6">
            <div className="mx-auto max-w-[1700px]">
              <div className="flex items-center gap-2 mb-3">
                <Lock size={13} className="text-cyan-400" />
                <span className="text-xs font-semibold text-zinc-300">{t('app.ai_auto_login')}</span>
                <span className="text-[10px] text-zinc-500 ml-1">
                  — the LLM analyzes the form and fills the credentials
                </span>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <label>
                  <span className="mb-1 block text-xs text-zinc-400">
                    Login URL
                    <span className="text-zinc-600 ml-1">(optional — if different from main URL)</span>
                  </span>
                  <input
                    value={loginUrl}
                    onChange={(e) => setLoginUrl(e.target.value)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400 transition"
                    placeholder="https://dominio/login"
                    type="url"
                    autoComplete="off"
                  />
                </label>
                <label>
                  <span className="mb-1 block text-xs text-zinc-400">Username / Identifier</span>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400 transition"
                    placeholder="utente@dominio.it"
                    type="text"
                    autoComplete="username"
                  />
                </label>
                <label>
                  <span className="mb-1 block text-xs text-zinc-400">Password</span>
                  <div className="relative">
                    <input
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 pr-9 text-sm text-zinc-100 outline-none focus:border-cyan-400 transition"
                      type={showPasswordPlain ? 'text' : 'password'}
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasswordPlain(v => !v)}
                      className="absolute inset-y-0 right-2 flex items-center text-zinc-500 hover:text-zinc-300 transition"
                      aria-label={showPasswordPlain ? 'Hide password' : 'Show password'}
                    >
                      {showPasswordPlain ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </label>
              </div>
              <p className="mt-2 text-[10px] text-zinc-600">
                Credentials are not saved — used only in memory during scanning.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleManualLoginAssist}
                  disabled={manualLoginBusy || isSubmitting}
                  className="rounded-lg border border-cyan-700/70 bg-cyan-900/30 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-800/40 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {manualLoginBusy ? 'Opening browser and waiting for login...' : 'Open assisted manual login'}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmManualSession}
                  disabled={confirmSessionBusy || manualLoginBusy || isSubmitting || !manualSessionId}
                  className="rounded-lg border border-emerald-700/70 bg-emerald-900/30 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-800/40 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {confirmSessionBusy ? 'Confirming...' : 'I completed login/OTP: confirm session'}
                </button>
                <span className="text-[10px] text-zinc-500">
                  Enter credentials in the opened page (not in the popup). The window remains open long enough to complete login/OTP.
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ── Opzioni avanzate ── */}
        {showAdvanced && (
          <div className="border-t border-zinc-800 bg-zinc-950/90 px-4 py-3 md:px-6">
            <div className="mx-auto max-w-[1700px] grid gap-3 md:grid-cols-3 lg:grid-cols-4">
              <label>
                <span className="mb-1 block text-xs text-zinc-400">Cookie dismiss selector</span>
                <input value={cookieSelector} onChange={(e) => setCookieSelector(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none" placeholder="#accept, .cookie-accept" type="text" />
              </label>
              <label className="flex items-center gap-2 text-sm text-zinc-300 md:col-span-2">
                <input checked={crawlEnabled} onChange={(e) => setCrawlEnabled(e.target.checked)} type="checkbox" />
                Multi-page crawl
              </label>
              {crawlEnabled && (
                <>
                  <label>
                    <span className="mb-1 block text-xs text-zinc-400">Max pages</span>
                    <input value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value) || 1)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none" min={1} max={25} type="number" />
                  </label>
                  <label>
                    <span className="mb-1 block text-xs text-zinc-400">Depth</span>
                    <input value={maxDepth} onChange={(e) => setMaxDepth(Number(e.target.value) || 0)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none" min={0} max={3} type="number" />
                  </label>
                </>
              )}
              <label className="flex items-center gap-2 text-sm text-zinc-300 md:col-span-2">
                <input checked={excludeCookieIssues} onChange={(e) => setExcludeCookieIssues(e.target.checked)} type="checkbox" />
                Exclude cookie layer issues
              </label>
            </div>
          </div>
        )}
      </header>

      {/* ════════════════════ MAIN LAYOUT ════════════════════ */}
      <div className="mx-auto max-w-[1700px] px-4 pb-8 pt-4 md:px-6">

        {/* Progress / errors (always visible) */}
        {isSubmitting && scanProgress && (
          <section className="card mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Scan in progress</p>
              <p className="text-sm text-cyan-200">{phaseLabel}</p>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full rounded-full bg-cyan-400 transition-all duration-500" style={{ width: `${progressPercent}%` }} />
            </div>
            <div className="mt-3 grid gap-2 text-sm text-zinc-300 md:grid-cols-3">
              <p>Pages scanned: <span className="text-cyan-200">{scanProgress.scanned_pages}</span> / {scanProgress.max_pages}</p>
              <p>Discovered: <span className="text-cyan-200">{scanProgress.discovered_pages}</span></p>
              <p>Queued: <span className="text-cyan-200">{scanProgress.queued_pages}</span></p>
            </div>
            {scanProgress.current_url && (
              <p className="mt-2 truncate rounded-lg border border-zinc-700 bg-zinc-900/70 px-3 py-2 text-xs text-zinc-300">
                {scanProgress.current_url}
              </p>
            )}
            {scanProgress.pages.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {scanProgress.pages.slice(0, 4).map((page) => (
                  <div key={`${page.url}-${page.status}`} className="flex items-center justify-between rounded-lg border border-zinc-700 bg-zinc-900/70 px-3 py-1.5 text-xs">
                    <span className="truncate pr-3 text-zinc-300">{page.title || page.url}</span>
                    <span className={page.status === 'completed' ? 'text-emerald-300' : 'text-amber-300'}>
                      {page.status === 'completed' ? `✓ ${page.issues ?? 0} issue` : 'scanning...'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        {error && <p className="mb-4 rounded-xl border border-rose-800/60 bg-rose-950/30 px-4 py-3 text-sm text-rose-300">{error}</p>}
        {infoMessage && <p className="mb-4 rounded-xl border border-cyan-800/60 bg-cyan-950/30 px-4 py-3 text-sm text-cyan-200">{infoMessage}</p>}

        {/* ── DASHBOARD ── */}
        {activeView === 'dashboard' && (
          <div className="grid gap-4 xl:grid-cols-[360px_1fr]">

            {/* ══ LEFT PANEL ══ */}
            <aside className="space-y-3">

              {/* Score row compatto */}
              <div className="card flex items-center gap-3">
                <ScoreDonut score={displaySummary.score} compact />

                <div className="flex-1 min-w-0">
                  {/* WCAG badge */}
                  {scanResult && (
                    displaySummary.by_severity.critical === 0 && displaySummary.by_severity.serious === 0 ? (
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-900/40 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-600/40">
                        <CheckCircle2 size={11} /> {t('status.aa_compliant')}
                      </div>
                    ) : displaySummary.by_severity.critical === 0 ? (
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-900/40 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-600/40">
                        ⚠ {t('status.partially_compliant')}
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-900/40 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-rose-600/40">
                        <XCircle size={11} /> {t('status.non_compliant')}
                      </div>
                    )
                  )}

                  {/* POUR pills */}
                  <div className="mt-2 flex gap-1.5">
                    {(
                      [
                        { key: 'Perceivable', letter: 'P', color: 'bg-sky-900/50 text-sky-300' },
                        { key: 'Operable', letter: 'O', color: 'bg-violet-900/50 text-violet-300' },
                        { key: 'Understandable', letter: 'U', color: 'bg-emerald-900/50 text-emerald-300' },
                        { key: 'Robust', letter: 'R', color: 'bg-orange-900/50 text-orange-300' },
                      ] as Array<{ key: keyof typeof displaySummary.by_principle; letter: string; color: string }>
                    ).map(({ key, letter, color }) => (
                      <div key={key} className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${color}`}>
                        <span>{letter}</span>
                        <span className="opacity-80">{displaySummary.by_principle[key]}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {scanResult && (
                  <button type="button" className="ghost-btn shrink-0 py-1.5 px-2.5 text-xs" onClick={() => handleExportJson(scanResult)} title={t('app.export_json')}>
                    <Download size={12} />
                  </button>
                )}
              </div>

              {/* Page selector — dropdown, visibile solo su siti multicrawl */}
              {scanResult && (
                <div className="card">
                  <p className="mb-1 text-[10px] uppercase tracking-[0.16em] text-zinc-500">{t('dashboard.page_to_analyze')}</p>
                  <p className="mb-2 text-xs text-zinc-400 leading-snug">
                    {scanResult.pages.length > 1
                      ? t('dashboard.page_to_analyze_help')
                      : t('dashboard.single_page_help')}
                  </p>
                  {scanResult.pages.length > 1 && (
                    <div className="relative">
                      {/* Pallino colorato sovrapposto alla sinistra della select */}
                      <span
                        className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-2 w-2 rounded-full ${
                          selectedPageId === 'all'
                            ? 'bg-zinc-500'
                            : (() => {
                                const p = scanResult.pages.find((pg) => pg.page_id === selectedPageId)
                                if (!p) return 'bg-zinc-500'
                                return p.summary.by_severity.critical > 0
                                  ? 'bg-rose-400'
                                  : p.summary.by_severity.serious > 0
                                  ? 'bg-orange-400'
                                  : 'bg-emerald-400'
                              })()
                        }`}
                      />
                      <select
                        value={selectedPageId}
                        onChange={(e) => { setSelectedPageId(e.target.value); setSelectedIssueId(null) }}
                        className="w-full appearance-none rounded-xl border border-zinc-700 bg-zinc-900/80 py-2 pl-7 pr-8 text-sm text-zinc-100 outline-none transition focus:border-cyan-400"
                      >
                        <option value="all">{t('app.all_pages')} ({scanResult.summary.total_issues} issue)</option>
                        {scanResult.pages.map((page) => {
                          const path = new URL(page.url).pathname || '/'
                          const titleBase = (page.page_title || '').split('|')[0].trim()
                          const sameTitleCount = scanResult.pages.filter((p) => (p.page_title || '').split('|')[0].trim() === titleBase).length
                          const label = titleBase
                            ? (sameTitleCount > 1 ? `${titleBase} — ${path}` : titleBase)
                            : path
                          const sev =
                            page.summary.by_severity.critical > 0 ? '🔴'
                            : page.summary.by_severity.serious > 0 ? '🟠'
                            : '🟢'
                          return (
                            <option key={page.page_id} value={page.page_id}>
                              {sev} {label} ({page.summary.total_issues} issue)
                            </option>
                          )
                        })}
                      </select>
                      {/* Chevron decorativo */}
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500">
                        <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Severity bars */}
              {scanResult && (
                <div className="card">
                  <p className="mb-2 text-[10px] uppercase tracking-[0.16em] text-zinc-500">Severity Breakdown</p>
                  <SeverityBars values={displaySummary.by_severity} />
                </div>
              )}

              {/* Severity filter */}
              {scanResult && (
                <div className="flex flex-wrap gap-1.5">
                  {severityOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setSeverityFilter(option.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${severityFilter === option.id ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50' : 'bg-zinc-900/70 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'}`}
                    >
                      {option.label}
                      {option.id !== 'all' && (
                        <span className="ml-1.5 text-zinc-500">
                          {displaySummary.by_severity[option.id as Severity] ?? 0}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {/* Issue card list */}
              <div className="card overflow-hidden !p-0">
                <div className="flex items-center justify-between px-3 py-2.5 border-b border-zinc-800/60">
                  <p className="text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                    {t('issues.title')} ({displaySummary.total_issues})
                  </p>
                  {selectedPageId !== 'all' && (
                    <p className="text-[10px] text-cyan-400 truncate max-w-[160px]">
                      {selectedPage?.page_title?.split('|')[0].trim() ?? ''}
                    </p>
                  )}
                </div>

                {visibleIssues.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-zinc-500">{t('issues.none_filtered')}</p>
                ) : (
                  <div className="max-h-[calc(100vh-340px)] overflow-y-auto scrollbar-none">
                    {visibleIssues.map((issue) => {
                      const isSelected = issue.issue_id === selectedIssueId
                      const stripColor =
                        issue.impact === 'critical' ? '#ef4444'
                        : issue.impact === 'serious' ? '#f97316'
                        : issue.impact === 'moderate' ? '#eab308'
                        : '#22c55e'
                      const badgeCls =
                        issue.impact === 'critical' ? 'bg-rose-900/50 text-rose-300'
                        : issue.impact === 'serious' ? 'bg-orange-900/50 text-orange-300'
                        : issue.impact === 'moderate' ? 'bg-amber-900/50 text-amber-300'
                        : 'bg-emerald-900/50 text-emerald-300'
                      const impactLabel =
                        issue.impact === 'critical' ? t('app.critical')
                        : issue.impact === 'serious' ? t('app.serious')
                        : issue.impact === 'moderate' ? t('app.moderate')
                        : t('app.minor')
                      return (
                        <div
                          key={issue.issue_id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedIssueId(isSelected ? null : issue.issue_id)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedIssueId(isSelected ? null : issue.issue_id) } }}
                          className={`issue-card w-full text-left cursor-pointer${isSelected ? ' selected' : ''}`}
                        >
                          <span className="issue-card__strip ml-2" style={{ backgroundColor: stripColor }} />
                          <div className="issue-card__body">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-[12px] font-semibold text-zinc-100 leading-snug">
                                {renderWithAriaTooltip(translateHelp(issue.rule_id, issue.help))}
                              </p>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${badgeCls}`}>{impactLabel}</span>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); handleRemediation(issue) }}
                                  disabled={loadingIssueId === issue.issue_id}
                                  className="rounded-md border border-zinc-600/60 bg-zinc-800/80 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-cyan-400/50 hover:text-cyan-300 transition"
                                >
                                  {loadingIssueId === issue.issue_id ? '...' : `→ ${t('remediation.solve')}`}
                                </button>
                              </div>
                            </div>
                            <p className="mt-0.5 font-mono text-[10px] text-zinc-500 truncate">{issue.selector || issue.rule_id}</p>
                            <div className="mt-1 flex items-center gap-1.5">
                              <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                issue.principle === 'Perceivable' ? 'bg-sky-900/40 text-sky-400'
                                : issue.principle === 'Operable' ? 'bg-violet-900/40 text-violet-400'
                                : issue.principle === 'Understandable' ? 'bg-emerald-900/40 text-emerald-400'
                                : 'bg-orange-900/40 text-orange-400'
                              }`}>
                                {issue.principle[0]}
                              </span>
                              {issue.page_title && selectedPageId === 'all' && (
                                <span className="text-[10px] text-zinc-600 truncate max-w-[140px]">{issue.page_title.split('|')[0].trim()}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

            </aside>

            {/* ══ RIGHT PANEL ══ */}
            <div className="space-y-4 min-w-0">

              {/* Screenshot con browser chrome */}
              <ScreenshotViewer
                screenshotBase64={activePreviewPage?.screenshot_base64 ?? scanResult?.screenshot_base64 ?? ''}
                issues={activePreviewPage ? visibleIssues.filter((i) => i.page_url === activePreviewPage.url) : []}
                selectedIssueId={selectedIssueId}
                onSelectIssue={setSelectedIssueId}
                pageUrl={activePreviewPage?.url ?? scanResult?.domain ?? ''}
              />

              {/* Detail panel — appare sotto lo screenshot quando issue selezionata */}
              <AnimatePresence>
                {selectedIssue && (
                  <motion.div
                    key={selectedIssue.issue_id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="card space-y-4"
                  >
                    {/* Intestazione issue */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs text-cyan-300">{selectedIssue.rule_id}</span>
                          <span className="text-xs text-zinc-500">·</span>
                          <span className="text-xs text-zinc-400">WCAG {selectedIssue.tags.find((t) => t.startsWith('wcag')) ?? ''}</span>
                          <a
                            href={selectedIssue.help_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-cyan-400 underline hover:text-cyan-300"
                          >
                            {t('app.documentation')} →
                          </a>
                        </div>
                        <p className="mt-1.5 text-base font-semibold text-zinc-100">
                          {renderWithAriaTooltip(translateHelp(selectedIssue.rule_id, selectedIssue.help))}
                        </p>
                        <p className="mt-1 text-sm text-zinc-400 leading-relaxed">
                          {renderWithAriaTooltip(translateDescription(selectedIssue.rule_id, selectedIssue.description))}
                        </p>
                      </div>
                      <div className="text-right text-xs text-zinc-500 space-y-1">
                        <p className="text-zinc-300">{selectedIssue.page_title?.split('|')[0].trim() ?? selectedIssue.page_url}</p>
                        <p className="font-mono break-all">{selectedIssue.selector || 'n/a'}</p>
                      </div>
                    </div>

                    {/* HTML snippet */}
                    <div>
                      <p className="mb-2 text-[10px] uppercase tracking-[0.16em] text-zinc-500">{t('issues.involved_element')}</p>
                      <pre className="code-block text-xs">{selectedIssue.html_snippet || '<no snippet>'}</pre>
                    </div>

                    {/* Remediation before/after — contestuale */}
                    {activeIssueRemediation?.issueId === selectedIssue.issue_id ? (
                      <div>
                        <div className="mb-3 flex items-center gap-2">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-zinc-500">{t('remediation.title')}</p>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] ${remediationSource === 'ai' ? 'bg-emerald-900/40 text-emerald-300' : 'bg-amber-900/40 text-amber-300'}`}>
                            {remediationSource === 'ai' ? 'AI' : t('remediation.local_fallback')}
                          </span>
                        </div>
                        <p className="mb-3 text-sm text-zinc-200">{activeIssueRemediation.explanation}</p>
                        <div className="grid gap-3 xl:grid-cols-2">
                          <div>
                            <p className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-rose-400">{t('remediation.before')}</p>
                            <pre className="code-block text-xs">{activeIssueRemediation.before}</pre>
                          </div>
                          <div>
                            <p className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-emerald-400">{t('remediation.after')}</p>
                            <pre className="code-block text-xs">{activeIssueRemediation.after}</pre>
                          </div>
                        </div>
                        <p className="mt-2 text-sm text-cyan-200">{activeIssueRemediation.impact}</p>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="action-btn w-full justify-center"
                        onClick={() => handleRemediation(selectedIssue)}
                        disabled={loadingIssueId === selectedIssue.issue_id}
                      >
                        <Sparkles size={14} />
                        {loadingIssueId === selectedIssue.issue_id ? t('app.loading_ai') : t('remediation.generate_ai')}
                      </button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>


            </div>
          </div>
        )}


        {/* ── SCANS ── */}
        {activeView === 'scans' && (
          <section className="card">
            <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">{t('scans.gallery_title')}</p>
            <p className="mt-2 text-sm text-zinc-300">
              {t('scans.pages_in_scan')}: <span className="text-cyan-200">{scanResult?.crawled_pages ?? 0}</span>
            </p>
            <div className="mt-4 grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
              {pageVisualStats.length === 0 && <p className="text-sm text-zinc-400">{t('scans.no_pages')}</p>}
              {pageVisualStats.map(({ page, contrastIssues, criticalOrSerious }) => (
                <button
                  key={page.page_id}
                  type="button"
                  onClick={() => { setSelectedPageId(page.page_id); setActiveView('dashboard') }}
                  className="overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900/70 text-left transition hover:border-cyan-400/60 hover:bg-zinc-800"
                >
                  <div className="relative h-36 w-full overflow-hidden border-b border-zinc-700 bg-zinc-950">
                    <img src={`data:image/png;base64,${page.screenshot_base64}`} alt={page.page_title || page.url} className="h-full w-full object-cover opacity-85" />
                    <div className="absolute bottom-2 left-2 rounded-md bg-black/60 px-2 py-1 text-[11px] text-zinc-100">Score {page.summary.score}</div>
                  </div>
                  <div className="p-3">
                    <p className="truncate text-sm font-medium text-zinc-100">{page.page_title || page.url}</p>
                    <p className="mt-1 truncate text-xs text-zinc-400">{page.url}</p>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full bg-rose-900/40 px-2 py-1 text-rose-300">{t('scans.critical_serious')}: {criticalOrSerious}</span>
                      <span className="rounded-full bg-amber-900/40 px-2 py-1 text-amber-300">{t('scans.contrast')}: {contrastIssues}</span>
                      <span className="rounded-full bg-cyan-900/40 px-2 py-1 text-cyan-300">{t('scans.total')}: {page.summary.total_issues}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            {history.length > 0 && (
              <div className="mt-6">
                <p className="mb-2 text-xs uppercase tracking-[0.16em] text-zinc-500">{t('history.domain')}</p>
                {history.map((item) => (
                  <div key={item.scan_id} className="mb-2 flex items-center justify-between rounded-lg bg-zinc-950/50 px-3 py-2 text-xs text-zinc-300">
                    <span>{new Date(item.scanned_at).toLocaleString(language === 'en' ? 'en-US' : 'it-IT')}</span>
                    <span>Score {item.score}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ── READABILITY ── */}
        {activeView === 'readability' && (
          <section className="card">
            <div className="mb-4">
              <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">{t('readability.section_title')}</p>
              <p className="mt-1 text-xs text-zinc-500">
                WCAG 3.1.5 (Reading Level, AAA) · WCAG 2.4.4 (Link Purpose, AA)
              </p>
            </div>
            {!scanResult || !scanResult.readability || scanResult.readability.length === 0 ? (
              <p className="text-sm text-zinc-400">
                Run a scan to see the readability analysis.
              </p>
            ) : (
              <ReadabilityPanel readability={scanResult.readability} />
            )}
          </section>
        )}

        {/* ── AI REMEDIATION ── */}
        {activeView === 'ai-remediation' && (          <div className="grid gap-4 xl:grid-cols-[360px_1fr]">

            {/* ══ LEFT — Issue + AI result ══ */}
            <aside className="space-y-3">
              {selectedIssue ? (
                <section className="card">
                  <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">{t('issues.selected')}</p>
                  <p className="mt-2 text-sm font-semibold text-zinc-100">{renderWithAriaTooltip(translateHelp(selectedIssue.rule_id, selectedIssue.help))}</p>
                  <p className="mt-1 font-mono text-xs text-zinc-500">{selectedIssue.rule_id}</p>
                  <pre className="code-block mt-3 text-xs">{selectedIssue.html_snippet || '<no snippet>'}</pre>
                  <button
                    type="button"
                    className="action-btn mt-4"
                    onClick={() => handleRemediation(selectedIssue)}
                    disabled={loadingIssueId === selectedIssue.issue_id}
                  >
                    <Sparkles size={14} />
                    {loadingIssueId === selectedIssue.issue_id ? t('app.loading_ai') : t('remediation.generate_ai')}
                  </button>
                </section>
              ) : (
                <section className="card">
                  <p className="text-sm text-zinc-400">Select an issue from the {t('app.title')} to generate the AI remediation.</p>
                </section>
              )}

              <AnimatePresence>
                {activeIssueRemediation && selectedIssue?.issue_id === activeIssueRemediation.issueId && (
                  <motion.section
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="card"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Risultato AI</p>
                      <span className={`rounded-full px-2 py-1 text-xs ${remediationSource === 'ai' ? 'bg-emerald-900/40 text-emerald-300' : 'bg-amber-900/40 text-amber-300'}`}>
                        {remediationSource === 'ai' ? 'AI' : 'Fallback locale'}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-zinc-200">{activeIssueRemediation.explanation}</p>
                    <div className="mt-4 space-y-3">
                      <div>
                        <p className="mb-2 text-[10px] uppercase tracking-[0.16em] text-rose-400">Prima</p>
                        <pre className="code-block text-xs">{activeIssueRemediation.before}</pre>
                      </div>
                      <div>
                        <p className="mb-2 text-[10px] uppercase tracking-[0.16em] text-emerald-400">Dopo</p>
                        <pre className="code-block text-xs">{activeIssueRemediation.after}</pre>
                      </div>
                    </div>
                    <p className="mt-3 text-sm text-cyan-200">{activeIssueRemediation.impact}</p>
                  </motion.section>
                )}
              </AnimatePresence>

              {/* ══ CHAT ══ */}
              {selectedIssue && activeIssueRemediation?.issueId === selectedIssue.issue_id && (
                <section className="card flex flex-col gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Chatta con l'AI</p>
                    <p className="mt-1 text-xs text-zinc-500">Hai dubbi sulla soluzione proposta? Chiedimi qui — rispondo in base alle regole WCAG ufficiali.</p>
                  </div>

                  {chatMessages.length > 0 && (
                    <div className="flex max-h-72 flex-col gap-2 overflow-y-auto pr-1 scrollbar-none">
                      <AnimatePresence initial={false}>
                        {chatMessages.map((msg, idx) => (
                          <motion.div
                            key={idx}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                                msg.role === 'user'
                                  ? 'bg-cyan-600/30 text-cyan-100'
                                  : 'bg-zinc-700/60 text-zinc-200'
                              }`}
                            >
                              {msg.content}
                            </div>
                          </motion.div>
                        ))}
                      </AnimatePresence>
                      {chatLoading && (
                        <div className="flex justify-start">
                          <div className="rounded-xl bg-zinc-700/60 px-3 py-2 text-xs text-zinc-400 italic">L'AI sta scrivendo…</div>
                        </div>
                      )}
                      <div ref={chatEndRef} />
                    </div>
                  )}

                  <form
                    className="flex gap-2"
                    onSubmit={(e) => { e.preventDefault(); void handleChatSend() }}
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Scrivi il tuo dubbio…"
                      disabled={chatLoading}
                      className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-cyan-500 disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={chatLoading || !chatInput.trim()}
                      className="action-btn shrink-0 px-3"
                      aria-label="Invia messaggio"
                    >
                      <SendHorizontal size={14} />
                    </button>
                  </form>
                </section>
              )}
            </aside>

            {/* ══ RIGHT — Screenshot ══ */}
            <div className="space-y-4 min-w-0">
              <ScreenshotViewer
                screenshotBase64={activePreviewPage?.screenshot_base64 ?? scanResult?.screenshot_base64 ?? ''}
                issues={activePreviewPage ? visibleIssues.filter((i) => i.page_url === activePreviewPage.url) : []}
                selectedIssueId={selectedIssueId}
                onSelectIssue={setSelectedIssueId}
                pageUrl={activePreviewPage?.url ?? scanResult?.domain ?? ''}
              />
            </div>

          </div>
        )}

      </div>

      <AnimatePresence>
        {showIntroLayer && (
          <motion.div
            className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-[#05070f]/95 px-4 py-8 backdrop-blur-sm md:items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label="Introduzione AccessCheck"
          >
            <motion.div
              initial={{ y: 16, opacity: 0.92, scale: 0.985 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 10, opacity: 0.92 }}
              transition={{ duration: 0.24, ease: 'easeOut' }}
              className="w-full max-w-4xl rounded-[30px] border border-cyan-900/35 bg-gradient-to-b from-[#0a1222]/95 via-[#0a1324]/95 to-[#070c17]/96 p-6 shadow-[0_36px_140px_rgba(2,10,28,0.7)] md:p-10"
            >
              <div className="mb-4 flex justify-end">
                <div className="flex items-center gap-1 rounded-xl border border-cyan-700/45 bg-zinc-900/80 p-1" aria-label="Selettore lingua splash">
                  <span className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
                    {language === 'it' ? 'Lingua' : 'Language'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLanguage('it')}
                    className={`tab-btn px-2.5 ${language === 'it' ? ' tab-btn--active' : ''}`}
                    title="Passa a Italiano"
                  >
                    Italiano
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={`tab-btn px-2.5 ${language === 'en' ? ' tab-btn--active' : ''}`}
                    title="Switch to English"
                  >
                    English
                  </button>
                </div>
              </div>

              <div className="mx-auto max-w-3xl text-center">
                <h1 className="mt-1 text-3xl font-extrabold leading-tight text-zinc-100 md:text-5xl">
                  {t('intro.title.line1')}
                  <br />
                  {t('intro.title.line2')} <span className="text-cyan-300">{t('intro.title.highlight')}</span>
                </h1>
                <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-zinc-400 md:text-xl">
                  {t('intro.subtitle')}
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  {showcaseDomains.map((domain) => (
                    <span
                      key={domain}
                      className="rounded-full border border-cyan-800/35 bg-cyan-900/10 px-4 py-1.5 text-sm font-semibold tracking-wide text-cyan-200"
                    >
                      {domain}
                    </span>
                  ))}
                </div>

                <div className="mt-8 grid gap-3 text-left md:grid-cols-3">
                  <div className="rounded-2xl border border-zinc-700/65 bg-zinc-900/45 p-4">
                    <div className="mb-3 inline-flex rounded-lg border border-cyan-700/45 bg-cyan-950/45 p-2 text-cyan-300">
                      <Monitor size={16} />
                    </div>
                    <p className="text-xl font-semibold text-zinc-100">{t('intro.feature.screenshot.title')}</p>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      {t('intro.feature.screenshot.desc')}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-zinc-700/65 bg-zinc-900/45 p-4">
                    <div className="mb-3 inline-flex rounded-lg border border-emerald-700/45 bg-emerald-950/45 p-2 text-emerald-300">
                      <Sparkles size={16} />
                    </div>
                    <p className="text-xl font-semibold text-zinc-100">{t('intro.feature.ai.title')}</p>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      {t('intro.feature.ai.desc')}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-zinc-700/65 bg-zinc-900/45 p-4">
                    <div className="mb-3 inline-flex rounded-lg border border-orange-700/45 bg-orange-950/45 p-2 text-orange-300">
                      <Target size={16} />
                    </div>
                    <p className="text-xl font-semibold text-zinc-100">{t('intro.feature.pour.title')}</p>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      {t('intro.feature.pour.desc')}
                    </p>
                  </div>
                </div>

                <div className="mt-8 grid grid-cols-3 gap-2.5 border-t border-zinc-700/65 pt-5 text-center">
                  <div>
                    <p className="text-2xl font-extrabold text-zinc-100">WCAG 2.1</p>
                    <p className="text-sm text-zinc-500">{t('intro.stats.standard')}</p>
                  </div>
                  <div>
                    <p className="text-2xl font-extrabold text-zinc-100">AA + AAA</p>
                    <p className="text-sm text-zinc-500">{t('intro.stats.compliance')}</p>
                  </div>
                  <div>
                    <p className="text-2xl font-extrabold text-zinc-100">100%</p>
                    <p className="text-sm text-zinc-500">{t('intro.stats.privacy')}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowIntroLayer(false)}
                  className="action-btn mt-8 inline-flex px-6 py-3 text-sm md:text-base"
                >
                  <ShieldCheck size={16} /> {t('intro.cta')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default App
