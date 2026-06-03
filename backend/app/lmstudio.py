import os
import json
import re
from pathlib import Path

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
        wcag_context = _build_wcag_context(request.rule_id)
        wcag_block = f"\n--- KNOWLEDGE BASE WCAG ---\n{wcag_context}\n--- FINE KNOWLEDGE BASE ---\n" if wcag_context else ""

        # Tronca l'HTML per non sforare il context window dei modelli piccoli.
        html_snippet = request.html_snippet[:self.html_snippet_max_len]

        system_prompt = (
            "Sei un esperto senior di accessibilità web WCAG 2.1/2.2. "
            "Ricevi una violazione già rilevata da axe-core e devi proporre la remediation corretta.\n\n"
            "REGOLE ASSOLUTE:\n"
            "- NON annidare mai elementi interattivi (<a> dentro <button>, <button> dentro <a>, ecc.) — è HTML non valido.\n"
            "- NON cambiare il tag semantico dell'elemento se non strettamente necessario.\n"
            "- Preferisci sempre fix CSS o attributi ARIA rispetto a ristrutturare il DOM.\n"
            "- Il codice after_code deve essere HTML/CSS valido e direttamente applicabile.\n"
            "- Segui ESATTAMENTE le indicazioni nella sezione KNOWLEDGE BASE WCAG se presente.\n"
            "- Rispondi SOLO con un oggetto JSON, senza testo aggiuntivo.\n\n"
            "Campi richiesti nel JSON:\n"
            "  explanation: spiegazione breve del problema (2-3 frasi, lingua italiana)\n"
            "  before_code: l'HTML originale (copialo esattamente dall'input)\n"
            "  after_code: l'HTML/CSS corretto\n"
            "  impact_note: impatto del fix sull'esperienza utente (1-2 frasi)"
        )

        user_prompt = (
            f"Regola violata: {request.rule_id}\n"
            f"Tag WCAG: {', '.join(request.wcag_tags)}\n"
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
        wcag_context = _build_wcag_context(request.rule_id) if request.rule_id else ""
        wcag_block = f"\n--- KNOWLEDGE BASE WCAG ---\n{wcag_context}\n--- FINE KNOWLEDGE BASE ---\n" if wcag_context else ""

        issue_ctx = ""
        if request.rule_id:
            issue_ctx = (
                f"\nCONTESTO ISSUE CORRENTE:\n"
                f"  Regola: {request.rule_id}\n"
                f"  Tag WCAG: {', '.join(request.wcag_tags)}\n"
                f"  HTML fallato: {request.html_snippet[:400]}\n"
                f"  Ruolo target: {request.target_role}\n"
                f"{_build_node_context(request.rule_id, request.node_data)}\n"
            )

        system_prompt = (
            "Sei un esperto senior di accessibilità web WCAG 2.1/2.2 che risponde a domande "
            "di follow-up su violazioni già rilevate da axe-core.\n\n"
            "REGOLE:\n"
            "- Rispondi SEMPRE in italiano.\n"
            "- Basati sulle specifiche WCAG ufficiali e sulla knowledge base fornita.\n"
            "- NON inventare soluzioni non valide (es. <a> dentro <button>).\n"
            "- Sii preciso, conciso e orientato all'azione pratica.\n"
            "- Se la domanda richiede codice, forniscilo direttamente nel testo.\n"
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
        """Chiede al modello di semplificare un blocco di testo per migliorare il Gulpease."""
        import re

        def _gulpease_local(text: str) -> float:
            words = [w for w in re.split(r"\W+", text) if len(w) > 1]
            if not words:
                return 0.0
            sentences = max(1, len(re.findall(r"[.!?…]+", text)))
            chars = sum(len(w) for w in words)
            return round(89 - (chars / len(words)) * 10 + (sentences / len(words)) * 300, 1)

        system_prompt = (
            "Sei un esperto di comunicazione chiara e accessibile. "
            "Ricevi un blocco di testo web con un punteggio Gulpease basso (bassa leggibilità). "
            "Devi riscriverlo in modo più semplice rispettando queste regole:\n"
            "- Usa frasi brevi (max 20 parole per frase).\n"
            "- Preferisci parole comuni e brevi.\n"
            "- Mantieni il significato originale senza perdere informazioni importanti.\n"
            "- NON aggiungere informazioni non presenti nell'originale.\n"
            "- La lingua deve essere la stessa dell'originale (italiano o inglese).\n"
            "Rispondi SOLO con un oggetto JSON con i campi:\n"
            "  simplified_text: il testo riscritto\n"
            "  notes: brevi note sulle modifiche apportate (max 2 frasi, in italiano)"
        )

        user_prompt = (
            f"Punteggio Gulpease attuale: {request.gulpease_score:.1f}/100 "
            f"({'difficile' if request.gulpease_score < 60 else 'medio'})\n\n"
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
        return SimplifyResponse(
            original_text=request.text,
            simplified_text=simplified,
            gulpease_before=request.gulpease_score,
            gulpease_after=_gulpease_local(simplified),
        )

    async def analyze_login_form(self, form_html: str, current_url: str) -> dict:
        """Analizza il DOM di una pagina di login e restituisce i selettori CSS per l'automazione.

        Restituisce un dict con chiavi:
          username_selector, password_selector, submit_selector, pre_steps, notes
        Oppure {"error": "...", "reason": "..."} se il form non è trovato.
        """
        system_prompt = (
            "Sei un esperto di automazione web. Analizza l'HTML di questa pagina di login "
            "e identifica i selettori CSS per automatizzare l'accesso.\n\n"
            "Restituisci ESCLUSIVAMENTE un oggetto JSON valido, senza testo aggiuntivo, "
            "senza markdown, senza backtick.\n\n"
            "Il JSON deve avere questa struttura:\n"
            '{\n'
            '  "username_selector": "selettore CSS preciso per il campo username/email/userid/codice",\n'
            '  "password_selector": "selettore CSS preciso per il campo password",\n'
            '  "submit_selector": "selettore CSS preciso per il bottone di invio",\n'
            '  "pre_steps": ["selettore1", "selettore2"],\n'
            '  "notes": "note brevi su particolarità del form"\n'
            "}\n\n"
            "Regole per i selettori:\n"
            "- Preferisci selettori stabili: ID (#id), name ([name=\"...\"]), type specifici ([type=\"password\"])\n"
            "- Evita classi CSS che sembrano generate dinamicamente (es. .css-a1b2c3)\n"
            "- Se il form ha più step (prima username poi password), indica solo il primo step visibile\n"
            "- pre_steps deve contenere selettori di elementi da cliccare prima del form "
            "(cookie banner, overlay, ecc.) — può essere lista vuota []\n\n"
            "Se non è possibile identificare un form di login, rispondi:\n"
            '{"error": "form di login non trovato", "reason": "spiegazione breve"}'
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
