export type Severity = 'critical' | 'serious' | 'moderate' | 'minor'

export type PersonaView = 'developer' | 'designer'

export interface BoundingBox {
  x: number
  y: number
  width: number
  height: number
}

export interface Issue {
  issue_id: string
  rule_id: string
  impact: Severity
  description: string
  help: string
  help_url: string
  selector: string
  html_snippet: string
  tags: string[]
  principle: 'Perceivable' | 'Operable' | 'Understandable' | 'Robust'
  page_url: string
  page_title: string
  bounding_box: BoundingBox | null
  node_data?: Record<string, unknown> | null
}

export interface ScanSummary {
  score: number
  total_issues: number
  by_severity: Record<Severity, number>
  by_principle: Record<'Perceivable' | 'Operable' | 'Understandable' | 'Robust', number>
}

export interface ScanResult {
  scan_id: string
  url: string
  domain: string
  page_title: string
  scanned_at: string
  screenshot_base64: string
  technologies: string[]
  summary: ScanSummary
  issues: Issue[]
  pages: Array<{
    page_id: string
    url: string
    page_title: string
    screenshot_base64: string
    summary: ScanSummary
    issues: Issue[]
    readability?: ReadabilityResult | null
  }>
  crawled_pages: number
  readability: ReadabilityResult[]
}

export interface ReadabilityBlock {
  text_preview: string
  text_full: string
  word_count: number
  readability_score: number
  level: 'easy' | 'medium' | 'hard'
  selector: string
}

export interface LinkQualityIssue {
  href: string
  anchor_text: string
  selector: string
}

export interface ReadabilityResult {
  page_url: string
  avg_readability: number
  readability_type: 'Gulpease' | 'Flesch'
  overall_level: 'easy' | 'medium' | 'hard'
  blocks: ReadabilityBlock[]
  vague_links: LinkQualityIssue[]
  wcag_criterion: string
  wcag_level: string
}

export interface SimplifyResponse {
  original_text: string
  simplified_text: string
  readability_score_before: number
  readability_score_after: number
}

export interface ScanStatusResponse {
  job_id: string
  status: 'queued' | 'running' | 'completed' | 'failed' | 'canceled'
  progress?: {
    phase: 'queued' | 'starting' | 'login' | 'scanning' | 'finalizing' | 'completed' | 'failed' | 'canceled'
    max_pages: number
    scanned_pages: number
    discovered_pages: number
    queued_pages: number
    current_url?: string | null
    pages: Array<{
      url: string
      title: string
      status: 'running' | 'completed' | 'skipped'
      depth: number
      issues?: number | null
    }>
  }
  result?: ScanResult
  error?: string
}

export interface ScanStartResponse {
  job_id: string
  status: 'queued'
}

export interface ScanCancelResponse {
  job_id: string
  status: 'canceled'
}

export interface ManualSessionResponse {
  status: 'opened'
  session_id: string
  message: string
  opened_url: string
}

export interface ManualSessionConfirmResponse {
  status: 'saved'
  message: string
  final_url: string
}

export interface StartScanPayload {
  url: string
  login_url?: string
  username?: string
  password?: string
  crawl?: {
    enabled: boolean
    max_pages: number
    max_depth: number
    same_domain_only: boolean
  }
  cookies?: {
    auto_dismiss: boolean
    dismiss_selectors: string[]
    dismiss_texts: string[]
    exclude_cookie_issues: boolean
  }
  wait_after_actions_ms?: number
}

export interface HistoryPoint {
  scan_id: string
  scanned_at: string
  score: number
  critical: number
  serious: number
  moderate: number
  minor: number
}

export interface HistoryResponse {
  domain: string
  history: HistoryPoint[]
}

export interface RemediationResponse {
  explanation: string
  before_code: string
  after_code: string
  impact_note: string
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatResponse {
  reply: string
}
