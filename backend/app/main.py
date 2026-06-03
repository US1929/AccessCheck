import asyncio
import logging
import os
from dataclasses import dataclass

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .lmstudio import LMStudioClient
from .scanner import run_accessibility_scan
from .schemas import (
    ChatRequest,
    ChatResponse,
    HistoryResponse,
    ManualSessionRequest,
    ManualSessionResponse,
    ManualSessionOpenResponse,
    ManualSessionConfirmRequest,
    ManualSessionConfirmResponse,
    RemediationRequest,
    RemediationResponse,
    ScanRequest,
    ScanCancelResponse,
    ScanStartResponse,
    ScanStatusResponse,
    SimplifyRequest,
    SimplifyResponse,
)
from .storage import ScanStorage
from .scanner import (
    capture_manual_session,
    confirm_manual_login_browser,
    confirm_session_from_profile,
    has_open_manual_login_for_url,
    open_manual_login_browser,
)


@dataclass
class JobState:
    status: str
    progress: dict | None = None
    result: dict | None = None
    error: str | None = None


app = FastAPI(title="AccessCheck API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

storage = ScanStorage(os.getenv("ACCESSCHECK_DB_PATH", "./data/accesscheck.db"))
lm_client = LMStudioClient()
job_registry: dict[str, JobState] = {}
job_tasks: dict[str, asyncio.Task] = {}
logger = logging.getLogger("accesscheck")


@app.on_event("startup")
def on_startup() -> None:
    storage.initialize()


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/scan", response_model=ScanStartResponse)
async def start_scan(payload: ScanRequest) -> ScanStartResponse:
    from uuid import uuid4

    if has_open_manual_login_for_url(str(payload.url)):
        raise HTTPException(
            status_code=409,
            detail=(
                "Login manuale ancora aperto per questo sito. "
                "Completa accesso/OTP e premi 'conferma sessione' prima di avviare la scansione."
            ),
        )

    job_id = str(uuid4())
    crawl = payload.crawl
    max_pages = crawl.max_pages if crawl.enabled else 1
    job_registry[job_id] = JobState(
        status="queued",
        progress={
            "phase": "queued",
            "max_pages": max_pages,
            "scanned_pages": 0,
            "discovered_pages": 0,
            "queued_pages": 0,
            "current_url": str(payload.url),
            "pages": [],
        },
    )
    scan_options = payload.model_dump()
    scan_options["url"] = str(payload.url)
    if payload.login_url:
        scan_options["login_url"] = str(payload.login_url)
    task = asyncio.create_task(_run_scan_job(job_id, scan_options))
    job_tasks[job_id] = task
    return ScanStartResponse(job_id=job_id, status="queued")


@app.post("/api/scan/{job_id}/cancel", response_model=ScanCancelResponse)
def cancel_scan(job_id: str) -> ScanCancelResponse:
    job_state = job_registry.get(job_id)
    if not job_state:
        raise HTTPException(status_code=404, detail="Job non trovato")

    if job_state.status in {"completed", "failed", "canceled"}:
        raise HTTPException(status_code=409, detail=f"Job gia terminato con stato '{job_state.status}'")

    task = job_tasks.get(job_id)
    if task and not task.done():
        task.cancel()

    previous_progress = job_state.progress or {}
    job_registry[job_id] = JobState(
        status="canceled",
        progress={
            **previous_progress,
            "phase": "canceled",
        },
        error="Scansione annullata dall'utente.",
    )
    return ScanCancelResponse(job_id=job_id, status="canceled")


@app.get("/api/scan/{job_id}", response_model=ScanStatusResponse)
def get_scan_status(job_id: str) -> ScanStatusResponse:
    job_state = job_registry.get(job_id)
    if not job_state:
        raise HTTPException(status_code=404, detail="Job non trovato")

    return ScanStatusResponse(
        job_id=job_id,
        status=job_state.status,
        progress=job_state.progress,
        result=job_state.result,
        error=job_state.error,
    )


@app.get("/api/history/{domain}", response_model=HistoryResponse)
def get_history(domain: str) -> HistoryResponse:
    return HistoryResponse(domain=domain, history=storage.list_history(domain))


@app.post("/api/remediate", response_model=RemediationResponse)
async def remediate_issue(payload: RemediationRequest) -> RemediationResponse:
    try:
        return await lm_client.generate_remediation(payload)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=502,
            detail=f"Errore chiamata LM Studio: {str(exc)}",
        ) from exc


@app.post("/api/chat", response_model=ChatResponse)
async def chat_with_ai(payload: ChatRequest) -> ChatResponse:
    try:
        return await lm_client.generate_chat_response(payload)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=502,
            detail=f"Errore chiamata LM Studio: {str(exc)}",
        ) from exc


@app.post("/api/simplify", response_model=SimplifyResponse)
async def simplify_text(payload: SimplifyRequest) -> SimplifyResponse:
    try:
        return await lm_client.generate_simplification(payload)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=502,
            detail=f"Errore chiamata LM Studio: {str(exc)}",
        ) from exc


@app.post("/api/auth/manual-session", response_model=ManualSessionOpenResponse)
@app.post("/api/auth/manual-session/open", response_model=ManualSessionOpenResponse)
async def create_manual_session(payload: ManualSessionRequest) -> ManualSessionOpenResponse:
    try:
        result = await open_manual_login_browser(
            url=str(payload.url),
            login_url=(str(payload.login_url) if payload.login_url else None),
        )
        return ManualSessionOpenResponse(
            status="opened",
            session_id=result["session_id"],
            message="Browser login aperto. Completa login/OTP e poi premi conferma.",
            opened_url=result["opened_url"],
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=502,
            detail=f"Impossibile completare il login manuale assistito: {str(exc)}",
        ) from exc


@app.post("/api/auth/manual-session/confirm", response_model=ManualSessionConfirmResponse)
async def confirm_manual_session(payload: ManualSessionConfirmRequest) -> ManualSessionConfirmResponse:
    try:
        result = await confirm_manual_login_browser(payload.session_id)
        return ManualSessionConfirmResponse(
            status="saved",
            message="Sessione confermata e salvata. Browser manuale chiuso.",
            final_url=result["final_url"],
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=502,
            detail=f"Impossibile confermare la sessione manuale: {str(exc)}",
        ) from exc


async def _run_scan_job(job_id: str, scan_options: dict) -> None:
    max_pages = 1
    crawl_options = scan_options.get("crawl", {})
    if crawl_options.get("enabled"):
        max_pages = int(crawl_options.get("max_pages", 5))

    job_registry[job_id] = JobState(
        status="running",
        progress={
            "phase": "starting",
            "max_pages": max_pages,
            "scanned_pages": 0,
            "discovered_pages": 0,
            "queued_pages": 0,
            "current_url": scan_options.get("url"),
            "pages": [],
        },
    )

    try:
        async def on_progress(progress_payload: dict) -> None:
            state = job_registry.get(job_id)
            if not state:
                return
            state.progress = progress_payload

        result = await run_accessibility_scan(scan_options, progress_callback=on_progress, lm_client=lm_client)
        storage.save_scan(result)
        job_registry[job_id] = JobState(
            status="completed",
            progress={
                "phase": "completed",
                "max_pages": max_pages,
                "scanned_pages": result.crawled_pages,
                "discovered_pages": result.crawled_pages,
                "queued_pages": 0,
                "current_url": str(result.url),
                "pages": [
                    {
                        "url": str(page.url),
                        "title": page.page_title,
                        "status": "completed",
                        "depth": 0,
                        "issues": page.summary.total_issues,
                    }
                    for page in result.pages
                ],
            },
            result=result.model_dump(),
        )
    except asyncio.CancelledError:
        logger.info("Scan job %s canceled by user", job_id)
        previous_progress = job_registry.get(job_id).progress if job_registry.get(job_id) else None
        job_registry[job_id] = JobState(
            status="canceled",
            progress=(
                {
                    **(previous_progress or {}),
                    "phase": "canceled",
                }
                if previous_progress
                else {"phase": "canceled", "max_pages": max_pages, "scanned_pages": 0, "discovered_pages": 0, "queued_pages": 0, "pages": []}
            ),
            error="Scansione annullata dall'utente.",
        )
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("Scan job %s failed: %s", job_id, exc)
        previous_progress = job_registry.get(job_id).progress if job_registry.get(job_id) else None
        job_registry[job_id] = JobState(
            status="failed",
            progress=(
                {
                    **(previous_progress or {}),
                    "phase": "failed",
                }
                if previous_progress
                else None
            ),
            error=str(exc),
        )
    finally:
        job_tasks.pop(job_id, None)
