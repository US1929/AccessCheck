import os
import json
import re
from pathlib import Path
from typing import Any

import httpx

from .schemas import ChatRequest, ChatResponse, RemediationRequest, RemediationResponse, SimplifyRequest, SimplifyResponse

# Carica la knowledge base WCAG al momento dell'import (una sola volta)
_KB_PATH = Path(__file__).parent / "wcag_knowledge.json"
try:
    _WCAG_KB: dict = json.loads(_KB_PATH.read_text(encoding="utf-8"))
except Exception:
    _WCAG_KB = {}


def _build_wcag_context(rule_id: str) -> str:
    """Costruisce il blocco di contesto WCAG da iniettare nel prompt."""
    entry = _WCAG_KB.get(rule_id)
    if not entry:
        return ""
    lines = [
        f"CRITERIO WCAG: {entry.get('wcag', '')}",
        f"Livello: {entry.get('level', '')} | Principio: {entry.get('principle', '')}",
        f"Tecnica ufficiale W3C: {entry.get('technique', '')}",
        f"Approccio corretto: {entry.get('fix', '')}",
    ]
    if entry.get("anti_patterns"):
        lines.append("Anti-pattern da NON usare:")
        for ap in entry["anti_patterns"]:
            lines.append(f"  ✗ {ap}")
    if entry.get("before") and entry.get("after"):
        lines.append(f"Esempio PRIMA (sbagliato):\n{entry['before']}")
        lines.append(f"Esempio DOPO (corretto):\n{entry['after']}")
    return "\n".join(lines)

def _build_node_context(rule_id: str, node_data: dict | None) -> str:
    """Costruisce un blocco di contesto dai computed data di axe-core."""
    if not node_data:
        return ""

    lines = ["--- DATI CALCOLATI AXE-CORE ---"]

    # Color contrast
    fg = node_data.get("fgColor")
    bg = node_data.get("bgColor")
    ratio = node_data.get("contrastRatio")
    expected = node_data.get("expectedContrastRatio")
    if fg and bg and ratio:
        lines.append(f"Colore testo: {fg}")
        lines.append(f"Colore sfondo: {bg}")
        lines.append(f"Rapporto di contrasto attuale: {ratio}")
        if expected:
            lines.append(f"Rapporto minimo richiesto: {expected}")
        lines.append(
            f"Usa ESATTAMENTE questi colori nel fix: testo {fg} su sfondo {bg}. "
            f"Proponi una modifica al colore che superi il rapporto {expected or 4.5}:1."
        )

    # Font size (target-size, target-size-enhanced)
    font_size = node_data.get("fontSize")
    font_weight = node_data.get("fontWeight")
    if font_size:
        lines.append(f"Font size attuale: {font_size}")
    if font_weight:
        lines.append(f"Font weight attuale: {font_weight}")

    # Missing label / name
    if "messageKey" in node_data:
        lines.append(f"Tipo di problema rilevato: {node_data['messageKey']}")

    # Aria / role issues
    if "role" in node_data:
        lines.append(f"Ruolo ARIA rilevato: {node_data['role']}")
    if "attr" in node_data:
        lines.append(f"Attributo problematico: {node_data['attr']}")
    if "values" in node_data:
        lines.append(f"Valori coinvolti: {node_data['values']}")

    # Se ci sono altri dati non gestiti sopra, aggiungili come JSON grezzo
    handled = {"fgColor", "bgColor", "contrastRatio", "expectedContrastRatio",
               "fontSize", "fontWeight", "messageKey", "role", "attr", "values"}
    extra = {k: v for k, v in node_data.items() if k not in handled and v is not None}
    if extra:
        lines.append(f"Dati aggiuntivi: {extra}")

    lines.append("--- FINE DATI AXE-CORE ---")
    return "\n".join(lines)


def _normalize_tags(raw_tags: Any) -> list[str]:
    """Normalizza wcag_tags in una lista piatta di stringhe."""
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


class LMStudioClient:
    def __init__(self) -> None:
        self.base_url = os.getenv("LM_STUDIO_URL", "http://localhost:1234/v1")
        self.model_name = os.getenv("LM_STUDIO_MODEL", "llama-3.1-8b-instruct")
        self.temperature_remediation = float(os.getenv("LM_STUDIO_TEMPERATURE_REMEDIATION", "0.2"))
        self.temperature_chat = float(os.getenv("LM_STUDIO_TEMPERATURE_CHAT", "0.3"))
        self.max_tokens_remediation = int(os.getenv("LM_STUDIO_MAX_TOKENS_REMEDIATION", "900"))
        self.max_tokens_chat = int(os.getenv("LM_STUDIO_MAX_TOKENS_CHAT", "700"))
        self.html_snippet_max_len = int(os.getenv("LM_STUDIO_HTML_SNIPPET_MAX_LEN", "600"))

    async def _resolve_model_name(self, client: httpx.AsyncClient) -> str:
        configured = self.model_name.strip()

        try:
            response = await client.get(f"{self.base_url}/models")
            response.raise_for_status()
            payload = response.json()
        except Exception:
            return configured

        available = [item.get("id", "") for item in payload.get("data", []) if item.get("id")]
        if not available:
            return configured

        if configured in available:
            return configured

        # Prova match parziale: es. "qwen2.5-coder-14b" matcha "qwen/qwen2.5-coder-14b"
        for model_id in available:
            if configured in model_id or model_id in configured:
                return model_id

        # Fallback: primo modello disponibile
        return available[0]

    @staticmethod
    def _extract_json(content: str) -> dict:
        try:
            return json.loads(content)
        except json.JSONDecodeError:
            pass

        # Alcuni modelli rispondono con blocchi markdown ```json ... ```.
        fenced = re.search(r"```(?:json)?\s*(\{.*\})\s*```", content, re.DOTALL)
        if fenced:
            return json.loads(fenced.group(1))

        first = content.find("{")
        last = content.rfind("}")
        if first != -1 and last != -1 and last > first:
            return json.loads(content[first : last + 1])

        raise ValueError("LM Studio non ha restituito un JSON valido nel content")

    async def _post_chat_completion(
        self,
        client: httpx.AsyncClient,
        payload: dict,
    ) -> dict:
        response = await client.post(f"{self.base_url}/chat/completions", json=payload)
        response.raise_for_status()
        return response.json()

    async def generate_remediation(self, request: RemediationRequest) -> RemediationResponse:
        wcag_tags = _normalize_tags(request.wcag_tags)
        wcag_context = _build_wcag_context(request.rule_id)
        wcag_block = f"\n--- KNOWLEDGE BASE WCAG ---\n{wcag_context}\n--- FINE KNOWLEDGE BASE ---\n" if wcag_context else ""

        # Tronca l'HTML per non sforare il context window dei modelli piccoli.
        html_snippet = request.html_snippet[:self.html_snippet_max_len]

        system_prompt = (
            "You are a senior web accessibility expert for WCAG 2.1/2.2. "
            "You receive a violation already detected by axe-core and must propose the correct remediation.\n\n"
            "ABSOLUTE RULES:\n"
            "- NEVER nest interactive elements (<a> inside <button>, <button> inside <a>, etc.) — it is invalid HTML.\n"
            "- DO NOT change the semantic tag of the element unless strictly necessary.\n"
            "- Always prefer CSS fixes or ARIA attributes over restructuring the DOM.\n"
            "- The after_code must be valid HTML/CSS and directly applicable.\n"
            "- EXACTLY follow the instructions in the WCAG KNOWLEDGE BASE section if present.\n"
            "- Respond ONLY with a JSON object, without additional text.\n\n"
            "Required JSON fields:\n"
            "  explanation: brief explanation of the problem (2-3 sentences)\n"
            "  before_code: the original HTML (copy it exactly from the input)\n"
            "  after_code: the fixed HTML/CSS\n"
            "  impact_note: impact of the fix on the user experience (1-2 sentences)"
        )

        user_prompt = (
            f"Regola violata: {request.rule_id}\n"
            f"Tag WCAG: {', '.join(wcag_tags)}\n"
            f"Ruolo target: {request.target_role}\n"
            f"{wcag_block}"
            f"{_build_node_context(request.rule_id, request.node_data)}\n"
            f"HTML fallato:\n{html_snippet}"
        )


        async with httpx.AsyncClient(timeout=60.0) as client:
            model_name = await self._resolve_model_name(client)

            payload = {
                "model": model_name,
                "temperature": self.temperature_remediation,
                "max_tokens": self.max_tokens_remediation,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            }

            try:
                data = await self._post_chat_completion(client, payload)
            except httpx.HTTPStatusError as exc:
                raise RuntimeError(
                    f"HTTP {exc.response.status_code}: {exc.response.text}"
                ) from exc

        raw_content = data["choices"][0]["message"]["content"]
        parsed = self._extract_json(raw_content)
        return RemediationResponse(
            explanation=parsed.get("explanation", ""),
            before_code=parsed.get("before_code", request.html_snippet),
            after_code=parsed.get("after_code", request.html_snippet),
            impact_note=parsed.get("impact_note", ""),
        )

    async def generate_chat_response(self, request: ChatRequest) -> ChatResponse:
        wcag_tags = _normalize_tags(request.wcag_tags)
        wcag_context = _build_wcag_context(request.rule_id) if request.rule_id else ""
        wcag_block = f"\n--- KNOWLEDGE BASE WCAG ---\n{wcag_context}\n--- FINE KNOWLEDGE BASE ---\n" if wcag_context else ""

        issue_ctx = ""
        if request.rule_id:
            issue_ctx = (
                f"\nCONTESTO ISSUE CORRENTE:\n"
                f"  Regola: {request.rule_id}\n"
                f"  Tag WCAG: {', '.join(wcag_tags)}\n"
                f"  HTML fallato: {request.html_snippet[:400]}\n"
                f"  Ruolo target: {request.target_role}\n"
                f"{_build_node_context(request.rule_id, request.node_data)}\n"
            )

        system_prompt = (
            "You are a senior web accessibility expert for WCAG 2.1/2.2 answering "
            "follow-up questions about violations already detected by axe-core.\n\n"
            "RULES:\n"
            "- ALWAYS answer in English.\n"
            "- Base your answers on official WCAG specifications and the provided knowledge base.\n"
            "- DO NOT invent invalid solutions (e.g. <a> inside <button>).\n"
            "- Be precise, concise, and action-oriented.\n"
            "- If the question requires code, provide it directly in the text.\n"
            f"{issue_ctx}"
            f"{wcag_block}"
        )

        messages = [
            {"role": "system", "content": system_prompt},
            *[{"role": m.role, "content": m.content} for m in request.messages],
        ]

        async with httpx.AsyncClient(timeout=60.0) as client:
            model_name = await self._resolve_model_name(client)
            payload = {
                "model": model_name,
                "temperature": self.temperature_chat,
                "max_tokens": self.max_tokens_chat,
                "messages": messages,
            }
            try:
                data = await self._post_chat_completion(client, payload)
            except httpx.HTTPStatusError as err:
                raise RuntimeError(f"HTTP {err.response.status_code}: {err.response.text}") from err

        reply = data["choices"][0]["message"]["content"].strip()
        return ChatResponse(reply=reply)

    async def generate_simplification(self, request: SimplifyRequest) -> SimplifyResponse:
        """Chiede al modello di semplificare un blocco di testo migliorando la leggibilità."""
        import re

        def _gulpease_local(text: str) -> float:
            words = [w for w in re.split(r"\W+", text) if len(w) > 1]
            if not words:
                return 0.0
            sentences = max(1, len(re.findall(r"[.!?…]+", text)))
            chars = sum(len(w) for w in words)
            return round(89 - (chars / len(words)) * 10 + (sentences / len(words)) * 300, 1)

        def _flesch_local(text: str) -> float:
            words = [w for w in re.split(r"\W+", text) if w]
            if not words:
                return 0.0
            sentences = max(1, len(re.findall(r"[.!?…]+", text)))

            def _count_syllables(word: str) -> int:
                w = re.sub(r"[^a-z]", "", word.lower())
                if not w:
                    return 1
                groups = re.findall(r"[aeiouy]+", w)
                count = len(groups)
                if w.endswith("e") and count > 1:
                    count -= 1
                return max(1, count)

            syllables = sum(_count_syllables(w) for w in words)
            return round(206.835 - 1.015 * (len(words) / sentences) - 84.6 * (syllables / len(words)), 1)

        system_prompt = (
            "You are an expert in clear and accessible communication. "
            "You receive a block of web text with a low readability score. "
            "You must rewrite it in a simpler way following these rules:\n"
            "- Use short sentences (max 20 words per sentence).\n"
            "- Prefer common and short words.\n"
            "- Keep the original meaning without losing important information.\n"
            "- DO NOT add information not present in the original.\n"
            "- The language must be the same as the original (Italian or English).\n"
            "Respond ONLY with a JSON object with the fields:\n"
            "  simplified_text: the rewritten text\n"
            "  notes: brief notes on the changes made (max 2 sentences)"
        )

        is_english = request.lang.lower().startswith("en")
        metric_name = "Flesch Reading Ease" if is_english else "Gulpease"
        difficulty = "hard" if request.readability_score < 60 else "medium"

        user_prompt = (
            f"Current {metric_name} score: {request.readability_score:.1f}/100 "
            f"({difficulty})\n\n"
            f"Testo originale:\n{request.text}"
        )

        async with httpx.AsyncClient(timeout=90.0) as client:
            model_name = await self._resolve_model_name(client)
            payload = {
                "model": model_name,
                "temperature": 0.3,
                "max_tokens": 1200,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            }
            try:
                data = await self._post_chat_completion(client, payload)
            except httpx.HTTPStatusError as err:
                raise RuntimeError(f"HTTP {err.response.status_code}: {err.response.text}") from err

        raw_content = data["choices"][0]["message"]["content"]
        parsed = self._extract_json(raw_content)
        simplified = parsed.get("simplified_text", request.text)
        score_after = _flesch_local(simplified) if is_english else _gulpease_local(simplified)
        return SimplifyResponse(
            original_text=request.text,
            simplified_text=simplified,
            readability_score_before=request.readability_score,
            readability_score_after=score_after,
        )

    async def analyze_login_form(self, form_html: str, current_url: str) -> dict:
        """Analizza il DOM di una pagina di login e restituisce i selettori CSS per l'automazione.

        Restituisce un dict con chiavi:
          username_selector, password_selector, submit_selector, pre_steps, notes
        Oppure {"error": "...", "reason": "..."} se il form non è trovato.
        """
        system_prompt = (
            "You are a web automation expert. Analyze the HTML of this login page "
            "and identify CSS selectors to automate the login.\n\n"
            "Return EXCLUSIVELY a valid JSON object, without additional text, "
            "without markdown, without backticks.\n\n"
            "The JSON must have this structure:\n"
            '{\n'
            '  "username_selector": "precise CSS selector for the username/email/userid/code field",\n'
            '  "password_selector": "precise CSS selector for the password field",\n'
            '  "submit_selector": "precise CSS selector for the submit button",\n'
            '  "pre_steps": ["selector1", "selector2"],\n'
            '  "notes": "brief notes on form peculiarities"\n'
            "}\n\n"
            "Selector rules:\n"
            '- Prefer stable selectors: ID (#id), name ([name="..."]), specific types ([type="password"])\n'
            "- Avoid CSS classes that seem dynamically generated (e.g. .css-a1b2c3)\n"
            "- If the form has multiple steps (first username then password), indicate only the first visible step\n"
            "- pre_steps must contain selectors of elements to click before the form "
            "(cookie banner, overlay, etc.) — can be empty array []\n\n"
            "If a login form cannot be identified, answer:\n"
            '{"error": "login form not found", "reason": "brief explanation"}'
        )

        user_prompt = (
            f"URL della pagina: {current_url}\n\n"
            f"HTML estratto (form e input):\n{form_html}"
        )

        async with httpx.AsyncClient(timeout=60.0) as client:
            model_name = await self._resolve_model_name(client)
            payload = {
                "model": model_name,
                "temperature": 0.1,
                "max_tokens": 600,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            }
            try:
                data = await self._post_chat_completion(client, payload)
            except httpx.HTTPStatusError as err:
                raise RuntimeError(f"HTTP {err.response.status_code}: {err.response.text}") from err

        raw_content = data["choices"][0]["message"]["content"]
        return self._extract_json(raw_content)
