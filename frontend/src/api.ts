import type {
  ChatMessage,
  ChatResponse,
  HistoryResponse,
  ManualSessionConfirmResponse,
  ManualSessionResponse,
  RemediationResponse,
  SimplifyResponse,
  StartScanPayload,
  ScanCancelResponse,
  ScanStartResponse,
  ScanStatusResponse,
} from './types'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'

export async function startScan(payload: StartScanPayload): Promise<ScanStartResponse> {
  const response = await fetch(`${API_BASE_URL}/api/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Impossibile avviare la scansione')
  }

  return response.json()
}

export async function getScanStatus(jobId: string): Promise<ScanStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/api/scan/${jobId}`)

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Errore durante il polling della scansione')
  }

  return response.json()
}

export async function cancelScan(jobId: string): Promise<ScanCancelResponse> {
  const response = await fetch(`${API_BASE_URL}/api/scan/${jobId}/cancel`, {
    method: 'POST',
  })

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Impossibile annullare la scansione')
  }

  return response.json()
}

export async function getDomainHistory(domain: string): Promise<HistoryResponse> {
  const response = await fetch(`${API_BASE_URL}/api/history/${domain}`)

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Impossibile recuperare lo storico')
  }

  return response.json()
}

export async function remediateIssue(payload: {
  rule_id: string
  wcag_tags: string[]
  html_snippet: string
  target_role: 'developer' | 'designer'
  node_data?: Record<string, unknown> | null
  lang?: string
}): Promise<RemediationResponse> {
  const response = await fetch(`${API_BASE_URL}/api/remediate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Impossibile generare remediation AI')
  }

  return response.json()
}

export async function chatWithAI(payload: {
  messages: ChatMessage[]
  rule_id?: string
  wcag_tags?: string[]
  html_snippet?: string
  target_role?: 'developer' | 'designer'
  node_data?: Record<string, unknown> | null
  lang?: string
}): Promise<ChatResponse> {
  const response = await fetch(`${API_BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Impossibile ottenere risposta dalla AI')
  }

  return response.json()
}

export async function simplifyText(payload: {
  text: string
  readability_score: number
  page_url?: string
  lang?: string
}): Promise<SimplifyResponse> {
  const response = await fetch(`${API_BASE_URL}/api/simplify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Impossibile generare semplificazione AI')
  }

  return response.json()
}

export async function startManualSession(payload: {
  url: string
  login_url?: string
  timeout_seconds?: number
}): Promise<ManualSessionResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/manual-session/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Impossibile avviare login manuale assistito')
  }

  return response.json()
}

export async function confirmManualSession(payload: {
  session_id: string
}): Promise<ManualSessionConfirmResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/manual-session/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || 'Impossibile confermare sessione manuale')
  }

  return response.json()
}
