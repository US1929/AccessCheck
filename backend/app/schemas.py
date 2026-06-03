from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, HttpUrl


Severity = Literal["critical", "serious", "moderate", "minor"]
Principle = Literal["Perceivable", "Operable", "Understandable", "Robust"]


class BoundingBox(BaseModel):
    x: float
    y: float
    width: float
    height: float


class Issue(BaseModel):
    issue_id: str
    rule_id: str
    impact: Severity
    description: str
    help: str
    help_url: str
    selector: str
    html_snippet: str
    tags: list[str] = Field(default_factory=list)
    principle: Principle
    page_url: str
    page_title: str
    bounding_box: BoundingBox | None = None
    node_data: dict | None = None


class ReadabilityBlock(BaseModel):
    """Punteggio Gulpease per un singolo blocco testuale della pagina."""
    text_preview: str          # prime 80 char del testo (per UI)
    text_full: str             # testo completo (per AI simplification)
    word_count: int
    readability_score: float            # 0-100, soglia ≥ 60 per livello scolastico
    level: str                 # "easy" | "medium" | "hard"
    selector: str              # CSS selector del nodo DOM


class LinkQualityIssue(BaseModel):
    """Link con testo anchor non descrittivo (WCAG 2.4.4)."""
    href: str
    anchor_text: str
    selector: str


class ReadabilityResult(BaseModel):
    """Analisi di leggibilità Gulpease per una pagina."""
    page_url: str
    avg_readability: float
    readability_type: Literal["Gulpease", "Flesch"] = "Gulpease"
    overall_level: str                                  # "easy" | "medium" | "hard"
    blocks: list[ReadabilityBlock] = Field(default_factory=list)
    vague_links: list[LinkQualityIssue] = Field(default_factory=list)
    wcag_criterion: str = "3.1.5"
    wcag_level: str = "AAA"


class SimplifyRequest(BaseModel):
    text: str
    readability_score: float
    lang: str = "it"
    page_url: str = ""


class SimplifyResponse(BaseModel):
    original_text: str
    simplified_text: str
    readability_score_before: float
    readability_score_after: float


class ScanSummary(BaseModel):
    score: int
    total_issues: int
    by_severity: dict[Severity, int]
    by_principle: dict[Principle, int]


class PageScanResult(BaseModel):
    page_id: str
    url: HttpUrl
    page_title: str
    screenshot_base64: str
    summary: ScanSummary
    issues: list[Issue] = Field(default_factory=list)
    readability: ReadabilityResult | None = None


class ScanResult(BaseModel):
    scan_id: str
    url: HttpUrl
    domain: str
    page_title: str
    scanned_at: datetime
    screenshot_base64: str
    technologies: list[str] = Field(default_factory=list)
    summary: ScanSummary
    issues: list[Issue] = Field(default_factory=list)
    pages: list[PageScanResult] = Field(default_factory=list)
    crawled_pages: int = 1
    readability: list[ReadabilityResult] = Field(default_factory=list)


class ScanAuth(BaseModel):
    username: str
    password: str
    username_selector: str = "input[type='email'], input[name='username'], input[name='user'], input[type='text']"
    password_selector: str = "input[type='password'], input[name='password']"
    submit_selector: str = "button[type='submit'], input[type='submit']"


class ScanCookieOptions(BaseModel):
    auto_dismiss: bool = True
    dismiss_selectors: list[str] = Field(default_factory=list)
    dismiss_texts: list[str] = Field(
        default_factory=lambda: [
            "accetta",
            "accept",
            "accetto",
            "accept all",
            "consenti",
            "ok",
            "agree",
            "chiudi",
            "close",
            "continua senza accettare",
        ]
    )
    exclude_cookie_issues: bool = True


class CrawlOptions(BaseModel):
    enabled: bool = False
    max_pages: int = 5
    max_depth: int = 1
    same_domain_only: bool = True


class ScanRequest(BaseModel):
    url: HttpUrl
    login_url: HttpUrl | None = None
    username: str | None = None
    password: str | None = None
    auth: ScanAuth | None = None
    crawl: CrawlOptions = Field(default_factory=CrawlOptions)
    cookies: ScanCookieOptions = Field(default_factory=ScanCookieOptions)
    wait_after_actions_ms: int = 1000


class ManualSessionRequest(BaseModel):
    url: HttpUrl
    login_url: HttpUrl | None = None
    timeout_seconds: int = Field(default=180, ge=30, le=600)


class ManualSessionResponse(BaseModel):
    status: Literal["saved"]
    message: str
    final_url: str
    seconds_waited: int


class ManualSessionOpenResponse(BaseModel):
    status: Literal["opened"]
    session_id: str
    message: str
    opened_url: str


class ManualSessionConfirmRequest(BaseModel):
    session_id: str


class ManualSessionConfirmResponse(BaseModel):
    status: Literal["saved"]
    message: str
    final_url: str


class ScanStartResponse(BaseModel):
    job_id: str
    status: Literal["queued"]


class ScanProgressPage(BaseModel):
    url: str
    title: str = ""
    status: Literal["running", "completed", "skipped"]
    depth: int = 0
    issues: int | None = None


class ScanProgress(BaseModel):
    phase: Literal["queued", "starting", "login", "scanning", "finalizing", "completed", "failed", "canceled"]
    max_pages: int
    scanned_pages: int
    discovered_pages: int
    queued_pages: int
    current_url: str | None = None
    pages: list[ScanProgressPage] = Field(default_factory=list)


class ScanStatusResponse(BaseModel):
    job_id: str
    status: Literal["queued", "running", "completed", "failed", "canceled"]
    progress: ScanProgress | None = None
    result: ScanResult | None = None
    error: str | None = None


class ScanCancelResponse(BaseModel):
    job_id: str
    status: Literal["canceled"]


class HistoryPoint(BaseModel):
    scan_id: str
    scanned_at: datetime
    score: int
    critical: int
    serious: int
    moderate: int
    minor: int


class HistoryResponse(BaseModel):
    domain: str
    history: list[HistoryPoint] = Field(default_factory=list)


class RemediationRequest(BaseModel):
    rule_id: str
    wcag_tags: list[str] = Field(default_factory=list)
    html_snippet: str
    target_role: Literal["developer", "designer"] = "developer"
    node_data: dict | None = None
    lang: str = "it"


class RemediationResponse(BaseModel):
    explanation: str
    before_code: str
    after_code: str
    impact_note: str


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMessage]
    rule_id: str = ""
    wcag_tags: list[str] = Field(default_factory=list)
    html_snippet: str = ""
    target_role: Literal["developer", "designer"] = "developer"
    node_data: dict | None = None
    lang: str = "it"


class ChatResponse(BaseModel):
    reply: str
