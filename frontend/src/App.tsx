import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Download, Eye, EyeOff, LayoutDashboard, Lock, Monitor, ScanSearch, SendHorizonal, ShieldCheck, Sparkles, Square, Target, XCircle } from 'lucide-react'
import { cancelScan, confirmManualSession, getDomainHistory, getScanStatus, remediateIssue, startScan, chatWithAI, startManualSession } from './api'

import { ScoreDonut } from './components/ScoreDonut'
import { ScreenshotViewer } from './components/ScreenshotViewer'
import { SeverityBars } from './components/SeverityBars'
import ReadabilityPanel from './components/ReadabilityPanel'
import type { ChatMessage, HistoryPoint, Issue, PersonaView, ScanResult, ScanStatusResponse, Severity } from './types'
import { translateDescription, translateHelp } from './translations'

const severityOptions: Array<{ id: 'all' | Severity; label: string }> = [
  { id: 'critical', label: 'Critici' },
  { id: 'serious', label: 'Gravi' },
  { id: 'moderate', label: 'Medi' },
  { id: 'minor', label: 'Minori' },
  { id: 'all', label: 'Tutti' },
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
        'Il contrasto colore non raggiunge la soglia WCAG richiesta. Rendi piu forte la differenza tra testo e sfondo e verifica gli stati hover/focus.',
      before: issue.html_snippet || '<elemento non disponibile>',
      after:
        persona === 'designer'
          ? '<!-- Esempio -->\n<button style="background:#005fcc;color:#ffffff">Azione</button>\n<!-- Target: contrasto minimo 4.5:1 -->'
          : '<button class="btn-primary">Azione</button>\n\n.btn-primary {\n  background: #005fcc;\n  color: #ffffff;\n}\n.btn-primary:focus {\n  outline: 3px solid #ffbf47;\n  outline-offset: 2px;\n}',
      impact: 'Migliora leggibilita, usabilita per ipovedenti e conformita WCAG 1.4.3.',
    }
  }

  if (issue.rule_id === 'target-size' || issue.rule_id === 'target-size-enhanced') {
    return {
      explanation:
        'L\'area cliccabile dell\'elemento è troppo piccola (< 44×44px). La correzione corretta è aumentare le dimensioni tramite CSS — mai annidare un <a> dentro un <button>.',
      before: issue.html_snippet || '<a href="#">Link</a>',
      after: `/* CSS */\na, button {\n  display: inline-block;\n  min-width: 44px;\n  min-height: 44px;\n  padding: 10px 16px;\n  line-height: 1.2;\n}\n\n/* oppure via padding diretto */\n${issue.html_snippet?.replace('>', ' style="display:inline-block;min-width:44px;min-height:44px;padding:10px 16px">') || '<a href="#" style="display:inline-block;min-width:44px;min-height:44px;padding:10px 16px">Link</a>'}`,
      impact: 'Migliora l\'usabilità per utenti con difficoltà motorie e touch (WCAG 2.5.5).',
    }
  }

  if (issue.rule_id === 'link-name') {
    return {
      explanation: 'Il link non ha testo accessibile. Aggiungi testo visibile o un aria-label.',
      before: issue.html_snippet || '<a href="#"><img src="icon.svg"></a>',
      after: '<a href="#" aria-label="Vai alla pagina prodotti"><img src="icon.svg" alt=""></a>',
      impact: 'Consente agli utenti screen reader di capire la destinazione del link.',
    }
  }

  if (issue.rule_id === 'image-alt') {
    return {
      explanation: 'Le immagini informative devono avere un testo alternativo significativo e contestuale.',
      before: issue.html_snippet || '<img src="hero.jpg">',
      after: '<img src="hero.jpg" alt="Panoramica del prodotto AccessCheck con dashboard accessibilita">',
      impact: 'Migliora l esperienza con screen reader e la conformita WCAG 1.1.1.',
    }
  }

  if (issue.rule_id === 'label') {
    return {
      explanation: 'Ogni campo form deve avere una label esplicita collegata via for/id o aria-label.',
      before: issue.html_snippet || '<input type="text" placeholder="Email">',
      after: '<label for="email">Email</label>\n<input id="email" type="email" autocomplete="email">',
      impact: 'Migliora compilazione, comprensione e accessibilita da tastiera/screen reader.',
    }
  }

  return {
    explanation:
      'Correzione suggerita in modalita locale. Verifica semantica HTML, focus visibile, nomi accessibili e coerenza con WCAG.',
    before: issue.html_snippet || '<no snippet>',
    after: '1) Usa elemento HTML semantico corretto\n2) Aggiungi attributi ARIA solo quando necessario\n3) Verifica focus e navigazione tastiera\n4) Riesegui la scansione',
    impact: 'Riduce il rischio di errori bloccanti e migliora la qualita complessiva della UI.',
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
        title="ARIA (Accessible Rich Internet Applications) è un insieme di attributi HTML che aiuta le tecnologie assistive a interpretare ruoli, stati e nomi accessibili dei componenti."
      >
        {text.slice(start, end)}
      </span>
      {text.slice(end)}
    </>
  )
}

function App() {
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

  const showcaseDomains = ['bancobpm.it', 'gov.it', 'poste.it', 'trenitalia.com', 'italia.it']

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
      queued: 'In coda',
      starting: 'Avvio scanner',
      login: 'Login automatico',
      scanning: 'Analisi pagine',
      finalizing: 'Finalizzazione report',
      completed: 'Completato',
      failed: 'Interrotto',
      canceled: 'Annullato',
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
          setError(status.error ?? 'Scansione fallita')
          setIsSubmitting(false)
          setJobId(null)
        }

        if (status.status === 'canceled') {
          clearInterval(timer)
          setInfoMessage(status.error ?? 'Scansione annullata')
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
      setError('Hai un browser login aperto: completa OTP e premi prima "conferma sessione".')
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
      'Apro un browser reale: inserisci USER/PASSWORD direttamente nel sito aperto e completa OTP. Poi premi il bottone di conferma per salvare/chiudere.',
    )
    setManualLoginBusy(true)

    try {
      const result = await startManualSession({
        url: normalizedUrl,
        login_url: normalizedLoginUrl || undefined,
        timeout_seconds: 240,
      })
      setManualSessionId(result.session_id)
      setInfoMessage(`Browser login aperto su ${result.opened_url}. Completa login/OTP e poi premi conferma sessione.`)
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
      setError('Nessuna sessione manuale aperta. Premi prima "Apri login manuale assistito".')
      setConfirmSessionBusy(false)
      return
    }
    try {
      const result = await confirmManualSession({
        session_id: manualSessionId,
      })
      setInfoMessage(`Sessione confermata su ${result.final_url}. Ora lancia la scansione.`)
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
      setInfoMessage('Richiesta di annullamento inviata. Arresto della scansione in corso...')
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
                placeholder="esempio.com oppure https://esempio.com"
                type="text"
                required
              />
            </div>
            <button className="action-btn shrink-0 whitespace-nowrap" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Scansione...' : 'Esegui scan'}
            </button>
            {isSubmitting && jobId && (
              <button
                type="button"
                onClick={handleCancelScan}
                disabled={cancelBusy}
                className="tab-btn shrink-0 gap-1 text-rose-300 hover:text-rose-200 disabled:opacity-60"
                title="Ferma scansione"
              >
                <Square size={12} />
                <span className="hidden sm:inline">Stop</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowLoginSection(v => !v)}
              className={`tab-btn shrink-0 gap-1 ${showLoginSection ? 'tab-btn--active' : ''}`}
              title="Sito con accesso riservato"
            >
              <Lock size={12} />
              <span className="hidden sm:inline">Login</span>
              {(username || password) && !showLoginSection && (
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 ml-0.5" />
              )}
            </button>
            <button
              type="button"
              title="Opzioni avanzate"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`tab-btn shrink-0 ${showAdvanced ? 'tab-btn--active' : ''}`}
            >
              {showAdvanced ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </form>

          {/* Tab navigation */}
          <nav className="flex shrink-0 items-center gap-0.5 rounded-xl border border-zinc-700/60 bg-zinc-900/80 p-1">
            <button className={`tab-btn${activeView === 'dashboard' ? ' tab-btn--active' : ''}`} type="button" onClick={() => setActiveView('dashboard')}>
              <LayoutDashboard size={13} /> Dashboard
            </button>
            <button className={`tab-btn${activeView === 'scans' ? ' tab-btn--active' : ''}`} type="button" onClick={() => setActiveView('scans')}>
              <ScanSearch size={13} /> Scans
            </button>
            <button className={`tab-btn${activeView === 'ai-remediation' ? ' tab-btn--active' : ''}`} type="button" onClick={() => setActiveView('ai-remediation')}>
              <Sparkles size={13} /> AI
            </button>
            <button className={`tab-btn${activeView === 'readability' ? ' tab-btn--active' : ''}`} type="button" onClick={() => setActiveView('readability')}>
              <BookOpen size={13} /> Leggibilità
            </button>
          </nav>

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
                <span className="text-xs font-semibold text-zinc-300">Login automatico AI</span>
                <span className="text-[10px] text-zinc-500 ml-1">
                  — il LLM analizza il form e compila le credenziali
                </span>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <label>
                  <span className="mb-1 block text-xs text-zinc-400">
                    Login URL
                    <span className="text-zinc-600 ml-1">(opzionale — se diverso dall'URL principale)</span>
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
                  <span className="mb-1 block text-xs text-zinc-400">Username / Codice identificativo</span>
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
                      aria-label={showPasswordPlain ? 'Nascondi password' : 'Mostra password'}
                    >
                      {showPasswordPlain ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </label>
              </div>
              <p className="mt-2 text-[10px] text-zinc-600">
                Le credenziali non vengono salvate — usate solo in memoria durante la scansione.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleManualLoginAssist}
                  disabled={manualLoginBusy || isSubmitting}
                  className="rounded-lg border border-cyan-700/70 bg-cyan-900/30 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-800/40 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {manualLoginBusy ? 'Apertura browser e attesa login...' : 'Apri login manuale assistito'}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmManualSession}
                  disabled={confirmSessionBusy || manualLoginBusy || isSubmitting || !manualSessionId}
                  className="rounded-lg border border-emerald-700/70 bg-emerald-900/30 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-800/40 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {confirmSessionBusy ? 'Conferma in corso...' : 'Ho completato login/OTP: conferma sessione'}
                </button>
                <span className="text-[10px] text-zinc-500">
                  Inserisci le credenziali nella pagina aperta (non nel popup). La finestra resta aperta abbastanza per completare login/OTP.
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
                Crawl multipagina
              </label>
              {crawlEnabled && (
                <>
                  <label>
                    <span className="mb-1 block text-xs text-zinc-400">Max pagine</span>
                    <input value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value) || 1)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none" min={1} max={25} type="number" />
                  </label>
                  <label>
                    <span className="mb-1 block text-xs text-zinc-400">Profondità</span>
                    <input value={maxDepth} onChange={(e) => setMaxDepth(Number(e.target.value) || 0)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 outline-none" min={0} max={3} type="number" />
                  </label>
                </>
              )}
              <label className="flex items-center gap-2 text-sm text-zinc-300 md:col-span-2">
                <input checked={excludeCookieIssues} onChange={(e) => setExcludeCookieIssues(e.target.checked)} type="checkbox" />
                Escludi issue layer cookie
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
              <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Scansione in corso</p>
              <p className="text-sm text-cyan-200">{phaseLabel}</p>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full rounded-full bg-cyan-400 transition-all duration-500" style={{ width: `${progressPercent}%` }} />
            </div>
            <div className="mt-3 grid gap-2 text-sm text-zinc-300 md:grid-cols-3">
              <p>Pagine analizzate: <span className="text-cyan-200">{scanProgress.scanned_pages}</span> / {scanProgress.max_pages}</p>
              <p>Scoperte: <span className="text-cyan-200">{scanProgress.discovered_pages}</span></p>
              <p>In coda: <span className="text-cyan-200">{scanProgress.queued_pages}</span></p>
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
                      {page.status === 'completed' ? `✓ ${page.issues ?? 0} issue` : 'in analisi...'}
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
                        <CheckCircle2 size={11} /> Conforme AA
                      </div>
                    ) : displaySummary.by_severity.critical === 0 ? (
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-900/40 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-600/40">
                        ⚠ Parzialmente conforme
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-900/40 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-rose-600/40">
                        <XCircle size={11} /> Non conforme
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
                  <button type="button" className="ghost-btn shrink-0 py-1.5 px-2.5 text-xs" onClick={() => handleExportJson(scanResult)} title="Esporta JSON">
                    <Download size={12} />
                  </button>
                )}
              </div>

              {/* Page selector — dropdown, visibile solo su siti multicrawl */}
              {scanResult && (
                <div className="card">
                  <p className="mb-1 text-[10px] uppercase tracking-[0.16em] text-zinc-500">Pagina da analizzare</p>
                  <p className="mb-2 text-xs text-zinc-400 leading-snug">
                    {scanResult.pages.length > 1
                      ? 'Seleziona una pagina per vedere le issue specifiche, lo screenshot con gli overlay e il dettaglio dei problemi di accessibilità.'
                      : 'Scansione su pagina singola — tutte le issue si riferiscono a questa pagina.'}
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
                        <option value="all">Tutte le pagine ({scanResult.summary.total_issues} issue)</option>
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
                    Issue ({displaySummary.total_issues})
                  </p>
                  {selectedPageId !== 'all' && (
                    <p className="text-[10px] text-cyan-400 truncate max-w-[160px]">
                      {selectedPage?.page_title?.split('|')[0].trim() ?? ''}
                    </p>
                  )}
                </div>

                {visibleIssues.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-zinc-500">Nessuna issue con i filtri correnti.</p>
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
                        issue.impact === 'critical' ? 'Critico'
                        : issue.impact === 'serious' ? 'Grave'
                        : issue.impact === 'moderate' ? 'Medio'
                        : 'Minore'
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
                                  {loadingIssueId === issue.issue_id ? '...' : '→ Risolvi'}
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
                            Documentazione →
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
                      <p className="mb-2 text-[10px] uppercase tracking-[0.16em] text-zinc-500">Elemento coinvolto</p>
                      <pre className="code-block text-xs">{selectedIssue.html_snippet || '<no snippet>'}</pre>
                    </div>

                    {/* Remediation before/after — contestuale */}
                    {activeIssueRemediation?.issueId === selectedIssue.issue_id ? (
                      <div>
                        <div className="mb-3 flex items-center gap-2">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-zinc-500">Remediation</p>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] ${remediationSource === 'ai' ? 'bg-emerald-900/40 text-emerald-300' : 'bg-amber-900/40 text-amber-300'}`}>
                            {remediationSource === 'ai' ? 'AI' : 'Fallback locale'}
                          </span>
                        </div>
                        <p className="mb-3 text-sm text-zinc-200">{activeIssueRemediation.explanation}</p>
                        <div className="grid gap-3 xl:grid-cols-2">
                          <div>
                            <p className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-rose-400">Prima</p>
                            <pre className="code-block text-xs">{activeIssueRemediation.before}</pre>
                          </div>
                          <div>
                            <p className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-emerald-400">Dopo</p>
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
                        {loadingIssueId === selectedIssue.issue_id ? 'Analisi AI...' : 'Genera remediation AI'}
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
            <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Galleria pagine analizzate</p>
            <p className="mt-2 text-sm text-zinc-300">
              Pagine nello scan corrente: <span className="text-cyan-200">{scanResult?.crawled_pages ?? 0}</span>
            </p>
            <div className="mt-4 grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
              {pageVisualStats.length === 0 && <p className="text-sm text-zinc-400">Nessuna pagina disponibile.</p>}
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
                      <span className="rounded-full bg-rose-900/40 px-2 py-1 text-rose-300">Critici/Gravi: {criticalOrSerious}</span>
                      <span className="rounded-full bg-amber-900/40 px-2 py-1 text-amber-300">Contrasto: {contrastIssues}</span>
                      <span className="rounded-full bg-cyan-900/40 px-2 py-1 text-cyan-300">Totale: {page.summary.total_issues}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            {history.length > 0 && (
              <div className="mt-6">
                <p className="mb-2 text-xs uppercase tracking-[0.16em] text-zinc-500">Storico dominio</p>
                {history.map((item) => (
                  <div key={item.scan_id} className="mb-2 flex items-center justify-between rounded-lg bg-zinc-950/50 px-3 py-2 text-xs text-zinc-300">
                    <span>{new Date(item.scanned_at).toLocaleString('it-IT')}</span>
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
              <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Leggibilità e qualità del contenuto</p>
              <p className="mt-1 text-xs text-zinc-500">
                WCAG 3.1.5 (Reading Level, AAA) · WCAG 2.4.4 (Link Purpose, AA)
              </p>
            </div>
            {!scanResult || !scanResult.readability || scanResult.readability.length === 0 ? (
              <p className="text-sm text-zinc-400">
                Esegui una scansione per vedere l'analisi di leggibilità.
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
                  <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Issue selezionata</p>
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
                    {loadingIssueId === selectedIssue.issue_id ? 'Analisi AI...' : 'Genera remediation AI'}
                  </button>
                </section>
              ) : (
                <section className="card">
                  <p className="text-sm text-zinc-400">Seleziona un errore dalla Dashboard per generare la remediation AI.</p>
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
                      <SendHorizonal size={14} />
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
              <div className="mx-auto max-w-3xl text-center">
                <h1 className="mt-1 text-3xl font-extrabold leading-tight text-zinc-100 md:text-5xl">
                  AccessCheck analizza l&apos;accessibilita
                  <br />
                  di qualsiasi sito <span className="text-cyan-300">in secondi</span>
                </h1>
                <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-zinc-400 md:text-xl">
                  Incolla un URL e AccessCheck esegue una scansione WCAG 2.1 AA completa, con screenshot annotato,
                  remediation AI e report esportabile.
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
                    <p className="text-xl font-semibold text-zinc-100">Screenshot annotato</p>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      Overlay visivo degli errori direttamente sulla pagina analizzata.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-zinc-700/65 bg-zinc-900/45 p-4">
                    <div className="mb-3 inline-flex rounded-lg border border-emerald-700/45 bg-emerald-950/45 p-2 text-emerald-300">
                      <Sparkles size={16} />
                    </div>
                    <p className="text-xl font-semibold text-zinc-100">AI Remediation</p>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      Fix pronti all&apos;uso generati dal modello locale, con prima/dopo contestuale.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-zinc-700/65 bg-zinc-900/45 p-4">
                    <div className="mb-3 inline-flex rounded-lg border border-orange-700/45 bg-orange-950/45 p-2 text-orange-300">
                      <Target size={16} />
                    </div>
                    <p className="text-xl font-semibold text-zinc-100">Principi POUR</p>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                      Score diviso per Perceivable, Operable, Understandable e Robust.
                    </p>
                  </div>
                </div>

                <div className="mt-8 grid grid-cols-3 gap-2.5 border-t border-zinc-700/65 pt-5 text-center">
                  <div>
                    <p className="text-2xl font-extrabold text-zinc-100">WCAG 2.1</p>
                    <p className="text-sm text-zinc-500">Standard supportato</p>
                  </div>
                  <div>
                    <p className="text-2xl font-extrabold text-zinc-100">AA + AAA</p>
                    <p className="text-sm text-zinc-500">Livelli di conformita</p>
                  </div>
                  <div>
                    <p className="text-2xl font-extrabold text-zinc-100">100%</p>
                    <p className="text-sm text-zinc-500">Locale &amp; privato</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowIntroLayer(false)}
                  className="action-btn mt-8 inline-flex px-6 py-3 text-sm md:text-base"
                >
                  <ShieldCheck size={16} /> Analizza sito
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
