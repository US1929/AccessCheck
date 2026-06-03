import base64
import asyncio
import hashlib
import logging
from collections import deque
from datetime import datetime, timezone
from inspect import isawaitable
from pathlib import Path
from typing import Any
from urllib.parse import urldefrag, urljoin, urlparse
from uuid import uuid4

from playwright.async_api import async_playwright

from .schemas import BoundingBox, Issue, LinkQualityIssue, PageScanResult, ReadabilityBlock, ReadabilityResult, ScanResult, ScanSummary

logger = logging.getLogger("accesscheck.scanner")

WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]

# Directory dove vengono salvate le sessioni autenticate
_SESSIONS_DIR = Path(__file__).parent.parent / "sessions"
_BROWSER_PROFILES_DIR = Path(__file__).parent.parent / "browser_profiles"
_MANUAL_LOGIN_HANDLES: dict[str, dict[str, Any]] = {}

# Script anti-bot da iniettare su ogni pagina
_ANTIBOT_INIT_SCRIPT = """
Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3] });
Object.defineProperty(navigator, 'languages', { get: () => ['it-IT', 'it', 'en'] });
"""

_CHROME_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)


class DownloadSkipped(Exception):
    """Raised when a URL triggers a file download instead of loading a page."""
    pass

RULE_PRINCIPLE_MAP = {
    "color-contrast": "Perceivable",
    "image-alt": "Perceivable",
    "meta-viewport": "Operable",
    "link-name": "Understandable",
    "label": "Understandable",
    "aria-allowed-attr": "Robust",
    "aria-required-attr": "Robust",
    "aria-required-children": "Robust",
    "aria-required-parent": "Robust",
}


def _normalize_tags(raw_tags: Any) -> list[str]:
    """Flattens possibly nested tag lists into a clean list of strings."""
    if not raw_tags:
        return []

    normalized: list[str] = []

    def _walk(value: Any) -> None:
        if isinstance(value, str):
            if value:
                normalized.append(value)
            return
        if isinstance(value, (list, tuple, set)):
            for item in value:
                _walk(item)
            return
        if value is not None:
            normalized.append(str(value))

    _walk(raw_tags)
    return normalized


def _normalize_selector(raw_target: Any) -> str:
    """Estrae un selector stringa da strutture target annidate di axe-core."""
    if raw_target is None:
        return ""
    if isinstance(raw_target, str):
        return raw_target
    if isinstance(raw_target, (list, tuple, set)):
        for item in raw_target:
            normalized = _normalize_selector(item)
            if normalized:
                return normalized
        return ""
    return str(raw_target)


def resolve_principle(rule_id: str, tags: list[str]) -> str:
    if rule_id in RULE_PRINCIPLE_MAP:
        return RULE_PRINCIPLE_MAP[rule_id]

    if any(tag.startswith("cat.color") for tag in tags):
        return "Perceivable"
    if any(tag.startswith("cat.keyboard") for tag in tags):
        return "Operable"
    if any(tag.startswith("cat.forms") for tag in tags):
        return "Understandable"
    return "Robust"


def score_from_severity(by_severity: dict[str, int]) -> int:
    penalty = (
        by_severity["critical"] * 10
        + by_severity["serious"] * 6
        + by_severity["moderate"] * 3
        + by_severity["minor"]
    )
    return max(0, 100 - penalty)


async def detect_technologies(page) -> list[str]:
    detected = await page.evaluate(
        """
        () => {
          const tech = new Set();
          const html = document.documentElement.innerHTML;

          if (window.React || document.querySelector('[data-reactroot], [data-reactid]')) tech.add('React');
          if (window.__VUE__ || html.includes('__vue__')) tech.add('Vue');
          if (window.angular || document.querySelector('[ng-version]')) tech.add('Angular');
          if (window.next || html.includes('__NEXT_DATA__')) tech.add('Next.js');
          if (window.__NUXT__ || html.includes('__NUXT__')) tech.add('Nuxt');

          const scripts = Array.from(document.scripts).map((script) => script.src.toLowerCase());
          if (scripts.some((src) => src.includes('gtm'))) tech.add('Google Tag Manager');
          if (scripts.some((src) => src.includes('shopify'))) tech.add('Shopify');
          if (scripts.some((src) => src.includes('wordpress'))) tech.add('WordPress');

          const generator = document.querySelector('meta[name="generator"]');
          if (generator && generator.content) tech.add(generator.content);

          return Array.from(tech);
        }
        """
    )
    return detected


async def get_bounding_box(page, selector: str):
    if not selector:
        return None

    box = await page.evaluate(
        """
        ({ selector }) => {
          try {
            const element = document.querySelector(selector);
            if (!element) return null;
            const rect = element.getBoundingClientRect();
            return {
              x: rect.x + window.scrollX,
              y: rect.y + window.scrollY,
              width: rect.width,
              height: rect.height,
            };
          } catch {
            return null;
          }
        }
        """,
        {"selector": selector},
    )
    return box


def compute_summary(issues: list[Issue]) -> ScanSummary:
    by_severity = {"critical": 0, "serious": 0, "moderate": 0, "minor": 0}
    by_principle = {
        "Perceivable": 0,
        "Operable": 0,
        "Understandable": 0,
        "Robust": 0,
    }

    for issue in issues:
        by_severity[issue.impact] += 1
        by_principle[issue.principle] += 1

    return ScanSummary(
        score=score_from_severity(by_severity),
        total_issues=len(issues),
        by_severity=by_severity,
        by_principle=by_principle,
    )


def _is_cookie_related(selector: str, html_snippet: str, tags: list[str]) -> bool:
    selector_text = selector if isinstance(selector, str) else _normalize_selector(selector)
    html_text = html_snippet if isinstance(html_snippet, str) else str(html_snippet)
    safe_tags = _normalize_tags(tags)
    combined = " ".join([selector_text, html_text, " ".join(safe_tags)]).lower()
    keywords = [
        "cookie",
        "consent",
        "onetrust",
        "didomi",
        "iubenda",
        "trustarc",
        "cookiebot",
    ]
    return any(keyword in combined for keyword in keywords)


async def dismiss_cookie_layers(
    page,
    dismiss_selectors: list[str],
    dismiss_texts: list[str],
) -> None:
    for selector in dismiss_selectors:
        try:
            await page.locator(selector).first.click(timeout=1500)
            await page.wait_for_timeout(300)
            return
        except Exception:
            continue

    for text in dismiss_texts:
        locator = page.locator("button", has_text=text)
        try:
            if await locator.count() > 0:
                await locator.first.click(timeout=1500)
                await page.wait_for_timeout(300)
                return
        except Exception:
            continue


async def navigate_with_fallback(page, target_url: str, timeout_ms: int = 30000) -> None:
    download_triggered = False

    async def _cancel_download(dl) -> None:
        nonlocal download_triggered
        download_triggered = True
        try:
            await dl.cancel()
        except Exception:
            pass

    page.on("download", _cancel_download)
    try:
        try:
            await page.goto(target_url, wait_until="networkidle", timeout=timeout_ms)
        except Exception as exc:
            if download_triggered or "Download is starting" in str(exc):
                raise DownloadSkipped(target_url) from exc
            await page.goto(target_url, wait_until="domcontentloaded", timeout=timeout_ms)
            await page.wait_for_timeout(1200)
        if download_triggered:
            raise DownloadSkipped(target_url)
    finally:
        page.remove_listener("download", _cancel_download)


async def _fill_first(page, selectors: list[str], value: str) -> bool:
    for selector in selectors:
        try:
            locator = page.locator(selector)
            if await locator.count() == 0:
                continue
            loc = locator.first
            # Try visible fill first, then force, then JS fallback
            try:
                await loc.fill(value, timeout=2000)
                return True
            except Exception:
                pass
            try:
                await loc.fill(value, force=True, timeout=2000)
                return True
            except Exception:
                pass
        except Exception:
            continue
    return False


async def _click_first(page, selectors: list[str]) -> bool:
    for selector in selectors:
        try:
            locator = page.locator(selector)
            if await locator.count() > 0:
                await locator.first.click(timeout=2000)
                return True
        except Exception:
            continue
    return False


async def perform_login(
    page,
    url: str,
    login_url: str | None,
    username: str | None,
    password: str | None,
    auth: dict | None,
) -> None:
    if not username or not password:
        await navigate_with_fallback(page, url)
        return

    await navigate_with_fallback(page, login_url or url)

    username_selectors = [
        "input[autocomplete='username']",
        "input[type='email']",
        "input[name*='user' i]",
        "input[id*='user' i]",
        "input[name*='email' i]",
        "input[id*='email' i]",
        "input[type='text']",
    ]
    password_selectors = [
        "input[type='password']",
        "input[name*='pass' i]",
        "input[id*='pass' i]",
    ]
    submit_selectors = [
        "button[type='submit']",
        "input[type='submit']",
        "button:has-text('Accedi')",
        "button:has-text('Login')",
        "button:has-text('Sign in')",
        "button:has-text('Entra')",
    ]

    if auth:
        username_selectors = [auth.get("username_selector", "")] + username_selectors
        password_selectors = [auth.get("password_selector", "")] + password_selectors
        submit_selectors = [auth.get("submit_selector", "")] + submit_selectors

    user_filled = await _fill_first(page, [s for s in username_selectors if s], username)
    pass_filled = await _fill_first(page, [s for s in password_selectors if s], password)

    if not user_filled or not pass_filled:
        raise RuntimeError(
            "Auto-login failed: could not detect username/password fields. "
            "Try providing the correct login_url or use a standard login page."
        )

    clicked = await _click_first(page, [s for s in submit_selectors if s])
    if not clicked:
        await page.keyboard.press("Enter")

    try:
        await page.wait_for_load_state("networkidle", timeout=30000)
    except Exception:
        await page.wait_for_load_state("domcontentloaded", timeout=30000)
        await page.wait_for_timeout(1200)

    if login_url:
        await navigate_with_fallback(page, url)


# ---------------------------------------------------------------------------
# Helpers per il rilevamento di blocchi post-login
# ---------------------------------------------------------------------------

_LOGIN_URL_KEYWORDS = frozenset({"login", "signin", "sign-in", "auth", "accedi", "account/login"})
_OTP_DOM_KEYWORDS = frozenset({"otp", "token", "codice", "verifica", "authenticator", "two-factor", "2fa"})
_CAPTCHA_DOM_KEYWORDS = frozenset({"recaptcha", "hcaptcha", "cf-turnstile", "captcha"})


def _url_looks_like_login(url: str) -> bool:
    lower = url.lower()
    return any(kw in lower for kw in _LOGIN_URL_KEYWORDS)


async def _page_has_keyword(page, keywords: frozenset[str]) -> bool:
    """Verifica se la pagina contiene almeno una delle parole chiave nel testo visibile o nel DOM."""
    try:
        text = await page.evaluate("() => (document.body.innerText || document.body.textContent || '').toLowerCase()")
        return any(kw in text for kw in keywords)
    except Exception:
        return False


async def _find_login_error_message(page) -> str:
    """Cerca un messaggio di errore nel DOM post-submit."""
    try:
        text = await page.evaluate(
            """
            () => {
              const selectors = [
                '[role="alert"]', '.error', '.alert-error', '.alert-danger',
                '[class*="error"]', '[class*="alert"]', '[id*="error"]'
              ];
              for (const sel of selectors) {
                const el = document.querySelector(sel);
                if (el) {
                  const t = (el.innerText || el.textContent || '').trim();
                  if (t.length > 0 && t.length < 300) return t;
                }
              }
              return '';
            }
            """
        )
        return text or ""
    except Exception:
        return ""


# ---------------------------------------------------------------------------
# Session management
# ---------------------------------------------------------------------------

def _session_scope_key(target_url: str) -> str:
    """Chiave sessione per dominio/origine (piu stabile del path completo)."""
    parsed = urlparse(target_url)
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


def _session_path(target_url: str) -> Path:
    """Percorso file sessione stabile per origine (scheme+host)."""
    key_hash = hashlib.sha256(_session_scope_key(target_url).encode()).hexdigest()[:16]
    return _SESSIONS_DIR / f"{key_hash}.json"


def _session_path_legacy_full_url(target_url: str) -> Path:
    """Compatibilita con sessioni salvate in versioni precedenti (hash URL completo)."""
    legacy_hash = hashlib.sha256(target_url.encode()).hexdigest()[:16]
    return _SESSIONS_DIR / f"{legacy_hash}.json"


def _profile_dir_for_url(target_url: str) -> Path:
    """Restituisce la directory del profilo browser persistente (per dominio)."""
    parsed = urlparse(target_url)
    profile_key = f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
    key_hash = hashlib.sha256(profile_key.encode()).hexdigest()[:16]
    return _BROWSER_PROFILES_DIR / key_hash


def has_open_manual_login_for_url(url: str) -> bool:
    target_profile = str(_profile_dir_for_url(url))
    for handle in _MANUAL_LOGIN_HANDLES.values():
        if handle.get("profile_dir") == target_profile:
            return True
    return False


async def _restore_session(browser, session_key_url: str, verify_url: str) -> tuple | None:
    """
    Tenta di ripristinare una sessione salvata.
    Restituisce (context, page) se la sessione è ancora valida, None altrimenti.
    """
    session_candidates = [_session_path(session_key_url), _session_path_legacy_full_url(session_key_url)]
    session_file = next((p for p in session_candidates if p.exists()), None)
    if session_file is None:
        return None

    try:
        context = await browser.new_context(
            storage_state=str(session_file),
            viewport={"width": 1600, "height": 1200},
            user_agent=_CHROME_USER_AGENT,
            locale="it-IT",
        )
        await context.add_init_script(_ANTIBOT_INIT_SCRIPT)
        page = await context.new_page()
        await navigate_with_fallback(page, verify_url)
        current = page.url

        if _url_looks_like_login(current):
            # Sessione scaduta
            logger.info("Session expired for %s — performing fresh login", verify_url)
            await context.close()
            session_file.unlink(missing_ok=True)
            return None

        logger.info("Sessione ripristinata per %s", verify_url)
        return context, page
    except Exception as exc:
        logger.warning("Impossibile ripristinare la sessione: %s", exc)
        return None


async def _save_session(context, target_url: str) -> None:
    """Salva lo stato della sessione su disco."""
    _SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
    session_file = _session_path(target_url)
    try:
        await context.storage_state(path=str(session_file))
        logger.info("Sessione salvata: %s", session_file)
    except Exception as exc:
        logger.warning("Impossibile salvare la sessione: %s", exc)


def _has_persistent_auth_state(storage_state: dict[str, Any]) -> bool:
    cookies = storage_state.get("cookies", []) or []
    if cookies:
        return True
    origins = storage_state.get("origins", []) or []
    for origin in origins:
        if origin.get("localStorage"):
            return True
    return False


async def _looks_authenticated_ui(page) -> bool:
    """Heuristica conservativa: segnala autenticazione solo con indicatori forti."""
    try:
        return await page.evaluate(
            """
            () => {
              const bodyText = (document.body?.innerText || '').toLowerCase();
              const authKeywords = [
                'logout',
                'sign out',
                'esci',
                'profilo',
                'my account',
                'area riservata',
                'benvenuto'
              ];
              return authKeywords.some(k => bodyText.includes(k));
            }
            """
        )
    except Exception:
        return False


async def capture_manual_session(url: str, login_url: str | None = None, timeout_seconds: int = 180) -> dict[str, Any]:
    """
    Apre un browser visibile, permette login manuale e salva la sessione su disco.
    La sessione potra poi essere riutilizzata da run_accessibility_scan.
    """
    target = login_url or url
    profile_dir = _profile_dir_for_url(url)
    profile_dir.mkdir(parents=True, exist_ok=True)
    session_keys = [url]
    if login_url and _normalize_url(login_url) != _normalize_url(url):
        session_keys.append(login_url)

    async with async_playwright() as playwright:
        context = await playwright.chromium.launch_persistent_context(
            user_data_dir=str(profile_dir),
            headless=False,
            args=["--disable-blink-features=AutomationControlled", "--no-sandbox"],
            viewport={"width": 1600, "height": 1200},
            user_agent=_CHROME_USER_AGENT,
            locale="it-IT",
        )
        await context.add_init_script(_ANTIBOT_INIT_SCRIPT)
        page = context.pages[0] if context.pages else await context.new_page()
        await navigate_with_fallback(page, target)

        logger.info("Assisted manual login started on: %s", target)
        started = asyncio.get_running_loop().time()

        min_wait_seconds = 20
        try:
            while int(asyncio.get_running_loop().time() - started) < timeout_seconds:
                await asyncio.sleep(1)

                # Alcuni flussi SSO/OTP chiudono la tab corrente e ne aprono un'altra.
                # In quel caso seguiamo sempre una pagina ancora aperta nel context.
                open_pages = [p for p in context.pages if not p.is_closed()]
                if not open_pages:
                    continue
                active_page = open_pages[-1]

                # Se compare CAPTCHA/OTP non blocchiamo: l'utente può completare manualmente.
                # Salviamo appena la sessione sembra autenticata.
                current_url = active_page.url
                if _url_looks_like_login(current_url):
                    continue

                # Durante OTP/2FA non considerare mai il login concluso automaticamente.
                if await _page_has_keyword(active_page, _OTP_DOM_KEYWORDS):
                    continue

                elapsed = int(asyncio.get_running_loop().time() - started)
                if elapsed < min_wait_seconds:
                    continue

                if not await _looks_authenticated_ui(active_page):
                    continue

                state = await context.storage_state()
                if _has_persistent_auth_state(state):
                    for key in session_keys:
                        await _save_session(context, key)
                    waited = int(asyncio.get_running_loop().time() - started)
                    return {
                        "final_url": current_url,
                        "seconds_waited": waited,
                    }

            raise RuntimeError(
                "Manual login timeout: session not detected within the maximum time. "
                "Complete the login and try again."
            )
        finally:
            await context.close()


async def confirm_session_from_profile(url: str, login_url: str | None = None) -> dict[str, Any]:
    """Forza il salvataggio sessione dal profilo persistente gia autenticato."""
    profile_dir = _profile_dir_for_url(url)
    if not profile_dir.exists():
        raise RuntimeError("Browser profile not found. Start the assisted manual login first.")

    session_keys = [url]
    if login_url and _normalize_url(login_url) != _normalize_url(url):
        session_keys.append(login_url)

    async with async_playwright() as playwright:
        context = await playwright.chromium.launch_persistent_context(
            user_data_dir=str(profile_dir),
            headless=True,
            args=["--disable-blink-features=AutomationControlled", "--no-sandbox"],
            viewport={"width": 1600, "height": 1200},
            user_agent=_CHROME_USER_AGENT,
            locale="it-IT",
        )
        await context.add_init_script(_ANTIBOT_INIT_SCRIPT)
        page = context.pages[0] if context.pages else await context.new_page()
        await navigate_with_fallback(page, url)

        if _url_looks_like_login(page.url):
            await context.close()
            raise RuntimeError(
                "Unauthenticated session: you are still on the login page. Complete login/OTP and try again."
            )

        state = await context.storage_state()
        if not _has_persistent_auth_state(state):
            await context.close()
            raise RuntimeError("No authentication cookie/localStorage detected in profile.")

        for key in session_keys:
            await _save_session(context, key)

        final_url = page.url
        await context.close()
        return {"final_url": final_url}


async def open_manual_login_browser(url: str, login_url: str | None = None) -> dict[str, Any]:
    """Apre browser manuale e ritorna subito un session_id senza chiudere il browser."""
    target = login_url or url
    profile_dir = _profile_dir_for_url(url)
    profile_dir.mkdir(parents=True, exist_ok=True)

    # Evita sessioni manuali concorrenti sullo stesso profilo/dominio.
    profile_key = str(profile_dir)
    for sid, handle in _MANUAL_LOGIN_HANDLES.items():
        if handle.get("profile_dir") == profile_key:
            context = handle["context"]
            open_pages = [p for p in context.pages if not p.is_closed()]
            opened_url = open_pages[-1].url if open_pages else target
            return {"session_id": sid, "opened_url": opened_url}

    playwright = await async_playwright().start()
    context = await playwright.chromium.launch_persistent_context(
        user_data_dir=str(profile_dir),
        headless=False,
        args=["--disable-blink-features=AutomationControlled", "--no-sandbox"],
        viewport={"width": 1600, "height": 1200},
        user_agent=_CHROME_USER_AGENT,
        locale="it-IT",
    )
    await context.add_init_script(_ANTIBOT_INIT_SCRIPT)
    page = context.pages[0] if context.pages else await context.new_page()
    await navigate_with_fallback(page, target)

    session_id = str(uuid4())
    _MANUAL_LOGIN_HANDLES[session_id] = {
        "playwright": playwright,
        "context": context,
        "url": url,
        "login_url": login_url,
        "profile_dir": profile_key,
    }
    logger.info("Manual login browser opened. session_id=%s url=%s", session_id, target)
    return {"session_id": session_id, "opened_url": page.url}


async def confirm_manual_login_browser(session_id: str) -> dict[str, Any]:
    """Salva sessione e chiude browser manuale esplicitamente su comando utente."""
    handle = _MANUAL_LOGIN_HANDLES.get(session_id)
    if not handle:
        raise RuntimeError("Sessione manuale non trovata o gia chiusa.")

    context = handle["context"]
    url = handle["url"]
    login_url = handle["login_url"]
    session_keys = [url]
    if login_url and _normalize_url(login_url) != _normalize_url(url):
        session_keys.append(login_url)

    open_pages = [p for p in context.pages if not p.is_closed()]
    if not open_pages:
        await _cleanup_manual_login_handle(session_id)
        raise RuntimeError("Manual browser closed before confirmation. Reopen manual login.")

    active_page = open_pages[-1]
    current_url = active_page.url
    if _url_looks_like_login(current_url) or await _page_has_keyword(active_page, _OTP_DOM_KEYWORDS):
        raise RuntimeError("Login not completed yet. Complete login/OTP and press confirm again.")

    state = await context.storage_state()
    if not _has_persistent_auth_state(state):
        raise RuntimeError("No authentication cookie/localStorage detected. Login not complete.")

    for key in session_keys:
        await _save_session(context, key)

    await _cleanup_manual_login_handle(session_id)
    return {"final_url": current_url}


async def _cleanup_manual_login_handle(session_id: str) -> None:
    handle = _MANUAL_LOGIN_HANDLES.pop(session_id, None)
    if not handle:
        return
    try:
        await handle["context"].close()
    except Exception:
        pass
    try:
        await handle["playwright"].stop()
    except Exception:
        pass


# ---------------------------------------------------------------------------
# AI-powered auto login
# ---------------------------------------------------------------------------

async def auto_login(
    page,
    url: str,
    login_url: str | None,
    username: str,
    password: str,
    lm_client,
) -> None:
    """
    Esegue il login automatico usando il LLM per analizzare il form.
    Rilevamento CAPTCHA, OTP e messaggi di errore inclusi.
    Solleva RuntimeError con messaggio descrittivo in caso di fallimento.
    """
    target = login_url or url
    await navigate_with_fallback(page, target)

    # ── Rilevamento CAPTCHA preventivo ──────────────────────────────────────
    if await _page_has_keyword(page, _CAPTCHA_DOM_KEYWORDS):
        raise RuntimeError(
            "Il sito usa CAPTCHA — accesso automatico non possibile. "
            "Run the scan manually after logging in the browser."
        )

    # ── Estrai HTML del form (max 4000 char) ────────────────────────────────
    form_html = await page.evaluate(
        """
        () => {
          const tags = ['form', 'input', 'button', 'select', 'label', '[role="dialog"]'];
          const parts = [];
          for (const tag of tags) {
            document.querySelectorAll(tag).forEach(el => {
              const clone = el.cloneNode(true);
              // Rimuove contenuto figlio di script e style
              clone.querySelectorAll && clone.querySelectorAll('script,style').forEach(s => s.remove());
              parts.push(clone.outerHTML || '');
            });
          }
          return parts.join('\\n').slice(0, 4000);
        }
        """
    )

    if not form_html.strip():
        raise RuntimeError("Unable to extract the login form DOM from the page.")

    # ── Chiamata LLM per identificare selettori ──────────────────────────────
    logger.info("Login form analysis with LLM for: %s", target)
    try:
        llm_result = await lm_client.analyze_login_form(form_html, page.url)
    except Exception as exc:
        raise RuntimeError(f"Errore LLM durante l'analisi del form: {exc}") from exc

    if "error" in llm_result:
        raise RuntimeError(
            f"Login form not found by LLM: {llm_result.get('reason', llm_result.get('error', ''))}"
        )

    username_sel = llm_result.get("username_selector", "")
    password_sel = llm_result.get("password_selector", "")
    submit_sel = llm_result.get("submit_selector", "")
    pre_steps = llm_result.get("pre_steps", []) or []
    notes = llm_result.get("notes", "")
    if notes:
        logger.info("Note LLM sul form: %s", notes)

    if not username_sel or not password_sel or not submit_sel:
        raise RuntimeError(
            "Il LLM non ha restituito tutti i selettori necessari. "
            f"Ricevuto: {llm_result}"
        )

    # ── Pre-steps (opzionali — es. cookie banner, overlay) ─────────────────
    for step_sel in pre_steps:
        try:
            await page.locator(step_sel).first.click(timeout=4000)
            await page.wait_for_timeout(500)
        except Exception:
            pass  # pre_steps non bloccanti

    # ── Compila il form ──────────────────────────────────────────────────────
    async def _fill(sel: str, value: str, field_name: str) -> None:
        loc = page.locator(sel).first
        last_exc: Exception | None = None

        # 1) Attendi che l'elemento sia visibile (caso normale)
        try:
            await loc.wait_for(state="visible", timeout=6000)
            await loc.scroll_into_view_if_needed(timeout=3000)
            await loc.fill(value, timeout=6000)
            return
        except Exception as exc:
            last_exc = exc

        # 2) Elemento presente ma nascosto (es. form multi-step) → force=True
        try:
            await loc.wait_for(state="attached", timeout=4000)
            await loc.fill(value, force=True, timeout=6000)
            return
        except Exception as exc:
            last_exc = exc

        # 3) Fallback JS: imposta value + dispatch input/change per framework SPA
        try:
            handle = await loc.element_handle(timeout=4000)
            if handle:
                await page.evaluate(
                    """([el, val]) => {
                        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
                            window.HTMLInputElement.prototype, 'value'
                        )?.set;
                        if (nativeInputValueSetter) nativeInputValueSetter.call(el, val);
                        else el.value = val;
                        el.dispatchEvent(new Event('input', { bubbles: true }));
                        el.dispatchEvent(new Event('change', { bubbles: true }));
                    }""",
                    [handle, value],
                )
                return
        except Exception as exc:
            last_exc = exc

        raise RuntimeError(
            f"Impossibile compilare il campo {field_name} con selettore '{sel}': {last_exc}"
        )

    await _fill(username_sel, username, "username")
    await _fill(password_sel, password, "password")

    # ── Submit ───────────────────────────────────────────────────────────────
    try:
        async with page.expect_navigation(wait_until="networkidle", timeout=15000):
            await page.locator(submit_sel).first.click(timeout=8000)
    except Exception:
        # Fallback: prova senza expect_navigation
        try:
            await page.locator(submit_sel).first.click(timeout=8000)
            await page.wait_for_load_state("networkidle", timeout=15000)
        except Exception:
            await page.wait_for_load_state("domcontentloaded", timeout=10000)
            await page.wait_for_timeout(2000)

    await page.wait_for_timeout(500)

    # ── Verifica post-login ──────────────────────────────────────────────────

    # CAPTCHA post-submit (es. Cloudflare challenge)
    if await _page_has_keyword(page, _CAPTCHA_DOM_KEYWORDS):
        raise RuntimeError(
            "The site presented a CAPTCHA after the login attempt — "
            "accesso automatico non possibile."
        )

    # OTP / 2FA
    if await _page_has_keyword(page, _OTP_DOM_KEYWORDS):
        raise RuntimeError(
            "Il sito richiede autenticazione a due fattori — non supportata automaticamente. "
            "Log in manually and then start the scan."
        )

    # URL ancora sulla pagina di login → fallimento
    if _url_looks_like_login(page.url):
        error_msg = await _find_login_error_message(page)
        detail = f" Messaggio sito: {error_msg}" if error_msg else ""
        raise RuntimeError(
            f"Login failed — the browser is still on the login page.{detail}"
        )

    logger.info("Login successfully completed, URL: %s", page.url)

    # Se la pagina di login era diversa dall'URL target, naviga sul target
    if login_url and _normalize_url(login_url) != _normalize_url(url):
        await navigate_with_fallback(page, url)


def _normalize_url(url: str) -> str:
    """Normalizza un URL per deduplicazione: rimuove fragment, trailing slash e forza lowercase su scheme/host."""
    url = urldefrag(url).url
    parsed = urlparse(url)
    # lowercase scheme e host
    normalized = parsed._replace(
        scheme=parsed.scheme.lower(),
        netloc=parsed.netloc.lower(),
        # rimuove trailing slash dal path (eccetto root "/")
        path=parsed.path.rstrip("/") or "/",
    )
    return normalized.geturl()


def _crawl_dedupe_key(url: str) -> str:
    """Key di deduplica crawl: ignora query e path params (es. ;jsessionid)."""
    clean = urldefrag(url).url
    parsed = urlparse(clean)
    path_no_params = (parsed.path.split(";")[0]).rstrip("/") or "/"
    normalized = parsed._replace(
        scheme=parsed.scheme.lower(),
        netloc=parsed.netloc.lower(),
        path=path_no_params,
        params="",
        query="",
        fragment="",
    )
    return normalized.geturl()


def _is_valid_crawl_link(candidate: str, base_domain: str, same_domain_only: bool) -> bool:
    parsed = urlparse(candidate)
    if parsed.scheme not in {"http", "https"}:
        return False

    if same_domain_only and parsed.netloc != base_domain:
        return False

    blocked_ext = (
        ".pdf",
        ".zip",
        ".jpg",
        ".jpeg",
        ".png",
        ".gif",
        ".svg",
        ".webp",
        ".mp4",
        ".mp3",
    )
    if parsed.path.lower().endswith(blocked_ext):
        return False

    return True


async def discover_links(page, current_url: str, base_domain: str, same_domain_only: bool) -> list[str]:
    raw_links = await page.evaluate(
        """
        () => Array.from(document.querySelectorAll('a[href]')).map(a => a.getAttribute('href'))
        """
    )

    discovered: list[str] = []
    seen: set[str] = set()
    for href in raw_links:
        if not href:
            continue

        absolute = urljoin(current_url, href)
        normalized_link = _normalize_url(absolute)
        if normalized_link in seen:
            continue

        if _is_valid_crawl_link(normalized_link, base_domain, same_domain_only):
            seen.add(normalized_link)
            discovered.append(normalized_link)

    return discovered


# ---------------------------------------------------------------------------
# Readability & link quality analysis
# ---------------------------------------------------------------------------

# Testi anchor vaghi che violano WCAG 2.4.4 (Link Purpose)
_VAGUE_LINK_PATTERNS: set[str] = {
    "clicca qui", "click here", "qui", "here", "leggi di più", "read more",
    "scopri", "discover", "vai", "go", "link", "continua", "continue",
    "maggiori informazioni", "more information", "more info", "info",
    "approfondisci", "dettagli", "details", "vedi", "see", "open",
    "apri", "download", "scarica", "altro", "more",
}


def _gulpease(text: str, words: list[str], sentences: int) -> float:
    """Gulpease Index — calibrato per l'italiano (0-100). Soglia ≥ 60 = scolastico."""
    if not words or sentences == 0:
        return 0.0
    num_words = len(words)
    num_chars = sum(len(w) for w in words)
    return round(89 - (num_chars / num_words) * 10 + (sentences / num_words) * 300, 1)

def _flesch_reading_ease(text: str, words: list[str], sentences: int) -> float:
    # Syllable approximation
    syllables = 0
    for word in words:
        w = word.lower()
        if len(w) <= 3:
            syllables += 1
            continue
        vowels = "aeiouy"
        count = 0
        prev_vowel = False
        for char in w:
            if char in vowels:
                if not prev_vowel:
                    count += 1
                prev_vowel = True
            else:
                prev_vowel = False
        if w.endswith('e') and not w.endswith('le'):
            count -= 1
        syllables += max(1, count)
    
    if len(words) == 0:
        return 0.0
    
    score = 206.835 - 1.015 * (len(words) / max(1, sentences)) - 84.6 * (syllables / len(words))
    return round(max(0.0, min(100.0, score)), 1)


def _level_from_score(score: float) -> str:
    if score >= 80:
        return "easy"
    if score >= 60:
        return "medium"
    return "hard"


def _analyze_text_block(text: str, selector: str, lang: str) -> ReadabilityBlock | None:
    """Calcola l'indice di leggibilità su un singolo blocco di testo."""
    import re
    clean = re.sub(r"\s+", " ", text.strip())
    words = [w for w in re.split(r"\W+", clean) if len(w) > 1]
    if len(words) < 20:
        return None  # blocco troppo corto, non significativo
    sentences = max(1, len(re.findall(r"[.!?…]+", clean)))
    
    if lang.startswith("it"):
        score = _gulpease(clean, words, sentences)
    else:
        score = _flesch_reading_ease(clean, words, sentences)
        
    return ReadabilityBlock(
        text_preview=clean[:80],
        text_full=clean,
        word_count=len(words),
        readability_score=score,
        level=_level_from_score(score),
        selector=selector,
    )


async def analyze_readability(page, page_url: str) -> ReadabilityResult:
    """Estrae blocchi testuali dal DOM e calcola indici di leggibilità."""
    lang = await page.evaluate("document.documentElement.lang") or "en"
    raw_blocks = await page.evaluate(
        """
        () => {
          const selectors = ['p', 'li', 'article', 'section', 'blockquote', 'td', 'figcaption'];
          const results = [];
          for (const sel of selectors) {
            document.querySelectorAll(sel).forEach((el, idx) => {
              const text = (el.innerText || el.textContent || '').trim();
              if (text.length > 80) {
                // Costruisce un selector semplice
                const tag = el.tagName.toLowerCase();
                const id = el.id ? '#' + el.id : '';
                const cls = el.className && typeof el.className === 'string'
                  ? '.' + el.className.trim().split(/\s+/)[0]
                  : '';
                results.push({ text, selector: tag + id + cls + ':nth-of-type(' + (idx + 1) + ')' });
              }
            });
          }
          return results;
        }
        """
    )

    # Analisi link vaghi (WCAG 2.4.4)
    raw_links = await page.evaluate(
        """
        () => Array.from(document.querySelectorAll('a[href]')).map(a => ({
          href: a.href || '',
          text: (a.innerText || a.textContent || '').trim().toLowerCase(),
          selector: a.tagName.toLowerCase() + (a.id ? '#' + a.id : '')
        }))
        """
    )

    vague_links: list[LinkQualityIssue] = []
    for lnk in raw_links:
        text = lnk.get("text", "").strip()
        if text in _VAGUE_LINK_PATTERNS:
            vague_links.append(LinkQualityIssue(
                href=lnk.get("href", ""),
                anchor_text=lnk.get("text", ""),
                selector=lnk.get("selector", "a"),
            ))

    blocks: list[ReadabilityBlock] = []
    for raw in raw_blocks:
        block = _analyze_text_block(raw.get("text", ""), raw.get("selector", ""), lang)
        if block:
            blocks.append(block)

    if blocks:
        avg_score = round(sum(b.readability_score for b in blocks) / len(blocks), 1)
    else:
        avg_score = 0.0

    r_type = "Gulpease" if lang.startswith("it") else "Flesch"

    return ReadabilityResult(
        page_url=page_url,
        avg_readability=avg_score,
        readability_type=r_type,
        overall_level=_level_from_score(avg_score),
        blocks=blocks,
        vague_links=vague_links,
    )


async def _prime_lazy_content(page) -> None:
        """Forza il caricamento di contenuti lazy (img/background) prima dello screenshot full-page."""
        try:
                await page.evaluate(
                        """
                        () => {
                            // Forza eager loading per immagini lazy note
                            document.querySelectorAll('img').forEach((img) => {
                                try {
                                    if (img.getAttribute('loading') === 'lazy') img.setAttribute('loading', 'eager');
                                    const ds = img.dataset || {};
                                    if (!img.getAttribute('src') && ds.src) img.setAttribute('src', ds.src);
                                    if (!img.getAttribute('srcset') && ds.srcset) img.setAttribute('srcset', ds.srcset);
                                    if (!img.getAttribute('sizes') && ds.sizes) img.setAttribute('sizes', ds.sizes);
                                    if (img.getAttribute('data-original') && !img.getAttribute('src')) img.setAttribute('src', img.getAttribute('data-original'));
                                } catch {
                                    // best-effort
                                }
                            });

                            // Alcuni siti usano background lazy via data-*
                            document.querySelectorAll('[data-bg], [data-background], [data-background-image]').forEach((el) => {
                                try {
                                    const bg = el.getAttribute('data-bg') || el.getAttribute('data-background') || el.getAttribute('data-background-image');
                                    if (bg && !el.style.backgroundImage) el.style.backgroundImage = `url(${bg})`;
                                } catch {
                                    // best-effort
                                }
                            });
                        }
                        """
                )

                metrics = await page.evaluate(
                        """
                        () => ({
                            totalHeight: Math.max(
                                document.body ? document.body.scrollHeight : 0,
                                document.documentElement ? document.documentElement.scrollHeight : 0
                            ),
                            viewportHeight: window.innerHeight || 900,
                        })
                        """
                )

                total_height = int(metrics.get("totalHeight") or 0)
                viewport_height = max(1, int(metrics.get("viewportHeight") or 900))
                step = max(450, int(viewport_height * 0.85))

                y = 0
                while y < total_height:
                        await page.evaluate("(pos) => window.scrollTo(0, pos)", y)
                        await page.wait_for_timeout(120)
                        y += step

                await page.evaluate("() => window.scrollTo(0, document.body ? document.body.scrollHeight : 0)")
                await page.wait_for_timeout(180)

                await page.evaluate(
                        """
                        async () => {
                            const imgs = Array.from(document.images || []);
                            await Promise.all(
                                imgs.map((img) => {
                                    if (!img) return Promise.resolve();
                                    if (img.complete) return Promise.resolve();
                                    if (img.decode) return img.decode().catch(() => undefined);
                                    return new Promise((resolve) => {
                                        img.addEventListener('load', () => resolve(undefined), { once: true });
                                        img.addEventListener('error', () => resolve(undefined), { once: true });
                                    });
                                })
                            );
                        }
                        """
                )
        except Exception:
                # Non bloccare la scansione se il preload lazy fallisce
                return


async def scan_current_page(
    page,
    page_url: str,
    wait_after_actions_ms: int,
    cookie_auto_dismiss: bool,
    cookie_dismiss_selectors: list[str],
    cookie_dismiss_texts: list[str],
    exclude_cookie_issues: bool,
) -> PageScanResult:
    await navigate_with_fallback(page, page_url)
    canonical_page_url = _normalize_url(page.url)

    if cookie_auto_dismiss:
        await dismiss_cookie_layers(page, cookie_dismiss_selectors, cookie_dismiss_texts)

    await page.wait_for_timeout(wait_after_actions_ms)

    has_axe = await page.evaluate("() => typeof window.axe !== 'undefined'")
    if not has_axe:
        try:
            await asyncio.wait_for(
                page.add_script_tag(
                    url="https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js"
                ),
                timeout=20,
            )
        except Exception as exc:
            raise RuntimeError(
                "Axe-core loading failed or timed out. Check external backend connectivity."
            ) from exc

    try:
        axe_result = await asyncio.wait_for(
            page.evaluate(
                """
                async (wcagTags) => {
                  return await window.axe.run(document, {
                    runOnly: {
                      type: 'tag',
                      values: wcagTags,
                    },
                    resultTypes: ['violations'],
                  });
                }
                """,
                WCAG_TAGS,
            ),
            timeout=45,
        )
    except Exception as exc:
        raise RuntimeError("Esecuzione axe-core in timeout sulla pagina corrente") from exc

    raw_title = (await page.title()).strip()
    heading_title = await page.evaluate(
        """
        () => {
            const selectors = ['main h1', 'h1', 'main h2', 'h2', '[role="main"] h1'];
            for (const sel of selectors) {
                const el = document.querySelector(sel);
                if (!el) continue;
                const text = (el.innerText || el.textContent || '').trim();
                if (text && text.length > 2) return text;
            }
            const og = document.querySelector('meta[property="og:title"]');
            const ogTitle = (og && og.getAttribute('content') || '').trim();
            return ogTitle;
        }
        """
    )
    heading_title = (heading_title or "").strip()

    # Su alcuni portali document.title e generico (es. solo brand).
    # Se abbiamo un heading significativo, preferiamolo.
    if heading_title and (not raw_title or raw_title.lower() == heading_title.lower() or len(raw_title) <= 8):
        page_title = heading_title
    else:
        page_title = raw_title or heading_title or canonical_page_url

    issues: list[Issue] = []

    for violation in axe_result["violations"]:
        for node in violation["nodes"]:
            impact = node.get("impact") or violation.get("impact") or "minor"
            if impact not in {"critical", "serious", "moderate", "minor"}:
                impact = "minor"

            selector = _normalize_selector(node.get("target"))
            bounding_box_raw = await get_bounding_box(page, selector) if selector else None
            rule_tags = _normalize_tags(violation.get("tags", []))
            principle = resolve_principle(violation["id"], rule_tags)

            if exclude_cookie_issues and _is_cookie_related(
                selector, node.get("html", ""), rule_tags
            ):
                continue

            # Estrai i computed data dai check axe-core (any/all/none)
            # Es: fgColor, bgColor, contrastRatio per color-contrast
            node_data: dict[str, Any] = {}
            for check in node.get("any", []) + node.get("all", []) + node.get("none", []):
                check_data = check.get("data")
                if isinstance(check_data, dict):
                    node_data.update(check_data)

            issues.append(
                Issue(
                    issue_id=str(uuid4()),
                    rule_id=violation["id"],
                    impact=impact,
                    description=violation.get("description", ""),
                    help=violation.get("help", ""),
                    help_url=violation.get("helpUrl", ""),
                    selector=selector,
                    html_snippet=node.get("html", ""),
                    tags=rule_tags,
                    principle=principle,
                    page_url=canonical_page_url,
                    page_title=page_title,
                    bounding_box=(BoundingBox(**bounding_box_raw) if bounding_box_raw else None),
                    node_data=node_data or None,
                )
            )

    # Riporta la pagina in cima prima dello screenshot, axe-core può aver scrollato
    await _prime_lazy_content(page)
    await page.evaluate("() => window.scrollTo(0, 0)")
    await page.wait_for_timeout(200)
    screenshot_bytes = await page.screenshot(full_page=True, type="png")
    screenshot_base64 = base64.b64encode(screenshot_bytes).decode("utf-8")

    readability = await analyze_readability(page, canonical_page_url)

    return PageScanResult(
        page_id=str(uuid4()),
        url=canonical_page_url,
        page_title=page_title,
        screenshot_base64=screenshot_base64,
        summary=compute_summary(issues),
        issues=issues,
        readability=readability,
    )


async def _emit_progress(progress_callback, payload: dict[str, Any]) -> None:
    if not progress_callback:
        return
    callback_result = progress_callback(payload)
    if isawaitable(callback_result):
        await callback_result


async def run_accessibility_scan(scan_options: dict, progress_callback=None, lm_client=None) -> ScanResult:
    url = scan_options["url"]
    login_url = scan_options.get("login_url")
    username = scan_options.get("username")
    password = scan_options.get("password")
    auth = scan_options.get("auth")
    wait_after_actions_ms = int(scan_options.get("wait_after_actions_ms", 1000))

    crawl_options = scan_options.get("crawl", {})
    crawl_enabled = bool(crawl_options.get("enabled", False))
    max_pages = max(1, min(int(crawl_options.get("max_pages", 5)), 25))
    max_depth = max(0, min(int(crawl_options.get("max_depth", 1)), 3))
    same_domain_only = bool(crawl_options.get("same_domain_only", True))
    target_pages = max_pages if crawl_enabled else 1

    cookie_options = scan_options.get("cookies", {})
    cookie_auto_dismiss = cookie_options.get("auto_dismiss", True)
    cookie_dismiss_selectors = cookie_options.get("dismiss_selectors", [])
    cookie_dismiss_texts = cookie_options.get("dismiss_texts", [])
    exclude_cookie_issues = cookie_options.get("exclude_cookie_issues", True)

    base_domain = urlparse(url).netloc
    progress_pages: list[dict[str, Any]] = []
    profile_dir = _profile_dir_for_url(url)
    profile_exists = profile_dir.exists()
    auth_scan_requested = bool(login_url or username or password or profile_exists)
    browser_headless = not auth_scan_requested

    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            headless=browser_headless,
            args=["--disable-blink-features=AutomationControlled", "--no-sandbox"],
        )

        # ── Prova ripristino sessione ────────────────────────────────────────
        session_keys = [url]
        if login_url and _normalize_url(login_url) != _normalize_url(url):
            session_keys.insert(0, login_url)
        context = None
        page = None

        # Se esiste un profilo persistente (es. da login manuale assistito),
        # usalo direttamente per mantenere la stessa browser identity.
        if profile_exists:
            context = await playwright.chromium.launch_persistent_context(
                user_data_dir=str(profile_dir),
                headless=browser_headless,
                args=["--disable-blink-features=AutomationControlled", "--no-sandbox"],
                viewport={"width": 1600, "height": 1200},
                user_agent=_CHROME_USER_AGENT,
                locale="it-IT",
            )
            await context.add_init_script(_ANTIBOT_INIT_SCRIPT)
            page = context.pages[0] if context.pages else await context.new_page()

            # Verifica immediata: se il profilo non e davvero autenticato, fallback a storage_state.
            try:
                await navigate_with_fallback(page, url)
            except Exception:
                pass
            if _url_looks_like_login(page.url):
                await context.close()
                context = None
                page = None

        if context is None:
            for session_key in session_keys:
                restored = await _restore_session(browser, session_key, url)
                if restored:
                    context, page = restored
                    break

        # ── Nessuna sessione valida → crea context fresco ───────────────────
        if context is None:
            context = await browser.new_context(
                viewport={"width": 1600, "height": 1200},
                user_agent=_CHROME_USER_AGENT,
                locale="it-IT",
            )
            await context.add_init_script(_ANTIBOT_INIT_SCRIPT)
            page = await context.new_page()

            await _emit_progress(
                progress_callback,
                {
                    "phase": "login",
                    "max_pages": target_pages,
                    "scanned_pages": 0,
                    "discovered_pages": 1,
                    "queued_pages": 1,
                    "current_url": login_url or url,
                    "pages": progress_pages,
                },
            )

            if username and password:
                if not lm_client:
                    raise RuntimeError(
                        "Auto-login requested but AI client not available. "
                        "Use assisted manual login from the Login button or start LM Studio."
                    )
                try:
                    await auto_login(page, url, login_url, username, password, lm_client)
                    for session_key in session_keys:
                        await _save_session(context, session_key)
                except Exception as exc:
                    raise RuntimeError(
                        f"Auto-login failed: {exc}. "
                        "Recommended alternative: use assisted manual login in the UI and then re-run the scan."
                    ) from exc
            else:
                # Nessun login richiesto — naviga direttamente
                await navigate_with_fallback(page, url)
                if _url_looks_like_login(page.url):
                    raise RuntimeError(
                        "The page is protected by login and no saved session exists. "
                        "Open the Login section and use assisted manual login, then re-run the scan."
                    )
        else:
            # Sessione ripristinata — aggiorna progress
            await _emit_progress(
                progress_callback,
                {
                    "phase": "login",
                    "max_pages": target_pages,
                    "scanned_pages": 0,
                    "discovered_pages": 1,
                    "queued_pages": 1,
                    "current_url": url,
                    "pages": progress_pages,
                },
            )

            # Anche con sessione/profile ripristinata, assicura che il target non rediriga a login.
            await navigate_with_fallback(page, url)
            if _url_looks_like_login(page.url):
                raise RuntimeError(
                    "Authenticated session not valid for target: the site still redirects to login. "
                    "Reopen manual login, complete OTP and press confirm session before re-running."
                )

        queue = deque([(url, 0)])
        visited: set[str] = set()
        visited_keys: set[str] = set()
        queued_keys: set[str] = {_crawl_dedupe_key(url)}
        scanned_pages: list[PageScanResult] = []

        while queue and len(scanned_pages) < target_pages:
            current_url, depth = queue.popleft()
            normalized = _normalize_url(current_url)
            current_key = _crawl_dedupe_key(current_url)
            queued_keys.discard(current_key)
            if normalized in visited or current_key in visited_keys:
                continue

            running_entry = {
                "url": normalized,
                "title": "",
                "status": "running",
                "depth": depth,
                "issues": None,
            }
            progress_pages = [entry for entry in progress_pages if entry["url"] != normalized]
            progress_pages.insert(0, running_entry)
            progress_pages = progress_pages[:15]

            await _emit_progress(
                progress_callback,
                {
                    "phase": "scanning",
                    "max_pages": target_pages,
                    "scanned_pages": len(scanned_pages),
                    "discovered_pages": min(target_pages, len(visited) + len(queue) + 1),
                    "queued_pages": len(queue),
                    "current_url": normalized,
                    "pages": progress_pages,
                },
            )

            visited.add(normalized)
            visited_keys.add(current_key)
            try:
                page_result = await scan_current_page(
                    page,
                    normalized,
                    wait_after_actions_ms,
                    cookie_auto_dismiss,
                    cookie_dismiss_selectors,
                    cookie_dismiss_texts,
                    exclude_cookie_issues,
                )
            except DownloadSkipped:
                # URL triggers a file download — skip silently and update progress
                progress_pages = [e for e in progress_pages if e["url"] != normalized]
                progress_pages.insert(0, {"url": normalized, "title": "[download skipped]", "status": "skipped", "depth": depth, "issues": 0})
                progress_pages = progress_pages[:15]
                continue
            scanned_pages.append(page_result)
            canonical_scanned_url = _normalize_url(str(page_result.url))
            canonical_key = _crawl_dedupe_key(str(page_result.url))
            visited.add(canonical_scanned_url)
            visited_keys.add(canonical_key)

            progress_pages = [entry for entry in progress_pages if entry["url"] != normalized]
            progress_pages.insert(
                0,
                {
                    "url": normalized,
                    "title": page_result.page_title,
                    "status": "completed",
                    "depth": depth,
                    "issues": page_result.summary.total_issues,
                },
            )
            progress_pages = progress_pages[:15]

            if crawl_enabled and depth < max_depth and len(scanned_pages) < target_pages:
                links = await discover_links(page, canonical_scanned_url, base_domain, same_domain_only)
                for link in links:
                    normalized_link = _normalize_url(link)
                    link_key = _crawl_dedupe_key(link)
                    if normalized_link not in visited and link_key not in visited_keys and link_key not in queued_keys:
                        queue.append((normalized_link, depth + 1))
                        queued_keys.add(link_key)

            await _emit_progress(
                progress_callback,
                {
                    "phase": "scanning",
                    "max_pages": target_pages,
                    "scanned_pages": len(scanned_pages),
                    "discovered_pages": min(target_pages, len(visited) + len(queue)),
                    "queued_pages": len(queue),
                    "current_url": queue[0][0] if queue else normalized,
                    "pages": progress_pages,
                },
            )

        await _emit_progress(
            progress_callback,
            {
                "phase": "finalizing",
                "max_pages": target_pages,
                "scanned_pages": len(scanned_pages),
                "discovered_pages": min(target_pages, len(visited) + len(queue)),
                "queued_pages": len(queue),
                "current_url": url,
                "pages": progress_pages,
            },
        )

        all_issues: list[Issue] = []
        for page_result in scanned_pages:
            all_issues.extend(page_result.issues)

        overall_summary = compute_summary(all_issues)
        first_page = scanned_pages[0]

        technologies = await detect_technologies(page)

        await context.close()
        await browser.close()
        scanned_at = datetime.now(timezone.utc)
        domain = base_domain

        return ScanResult(
            scan_id=str(uuid4()),
            url=url,
            domain=domain,
            page_title=first_page.page_title,
            scanned_at=scanned_at,
            screenshot_base64=first_page.screenshot_base64,
            technologies=technologies,
            summary=overall_summary,
            issues=all_issues,
            pages=scanned_pages,
            crawled_pages=len(scanned_pages),
            readability=[p.readability for p in scanned_pages if p.readability],
        )
