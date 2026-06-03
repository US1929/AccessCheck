# AccessCheck — AI-Powered Accessibility Scanner

**Versione implementata:** 1.1
**Obiettivo:** Scanner di accessibilità web (WCAG 2.1/2.2) con detection deterministica via axe-core, remediation AI via LM Studio locale, e una dashboard React dark-mode con analisi multi-pagina e chat contestuale WCAG.

---

## 1. Tech Stack Effettivo

| Layer | Tecnologia |
|---|---|
| Backend | Python 3.13, FastAPI, Uvicorn |
| Scanner | Playwright (Python), axe-core (injected JS) |
| Task queue | `asyncio.create_task` in-process (niente Celery/Redis) |
| Storage | SQLite via classe `ScanStorage` |
| AI | LM Studio locale `http://localhost:1234/v1`, auto-detect del modello |
| Frontend | React 18 + Vite + TypeScript + Tailwind CSS v4 |
| UI libs | Framer Motion, Recharts, lucide-react |
| Package manager | Poetry (backend), npm (frontend) |

---

## 2. Struttura del Progetto

```
AccessCheck/
├── start.sh                    # Avvia backend + frontend (killa i precedenti)
├── stop.sh                     # Ferma backend + frontend
├── backend/
│   ├── pyproject.toml          # dipendenze Poetry
│   ├── .env                    # variabili d'ambiente (non in git)
│   ├── .env.example            # template variabili d'ambiente
│   ├── app/
│   │   ├── main.py             # FastAPI app, endpoints, job registry
│   │   ├── scanner.py          # Playwright + axe-core + BFS crawl
│   │   ├── lmstudio.py         # Client LM Studio, remediation AI, chat AI
│   │   ├── schemas.py          # Pydantic models
│   │   ├── storage.py          # SQLite persistence
│   │   └── wcag_knowledge.json # Knowledge base WCAG (43 regole axe-core)
│   └── data/
│       └── accesscheck.db      # SQLite (creato a runtime)
└── frontend/
    ├── src/
    │   ├── App.tsx             # Dashboard principale (tutto lo stato)
    │   ├── api.ts              # Fetch verso il backend
    │   ├── types.ts            # TypeScript interfaces
    │   ├── translations.ts     # Traduzioni IT delle regole axe-core
    │   ├── index.css           # Custom CSS classes (Tailwind v4)
    │   └── components/
    │       ├── ScreenshotViewer.tsx  # Browser chrome + overlay issue
    │       ├── ScoreDonut.tsx        # Donut chart punteggio
    │       └── SeverityBars.tsx      # Barre severity WCAG
    └── package.json
```

---

## 3. Architettura Backend

### 3.1 Avvio
```bash
# Dalla root del progetto
./start.sh   # avvia backend (porta 8000) e frontend (porta 5173)
./stop.sh    # ferma entrambi

# Oppure manualmente
cd backend && poetry run uvicorn app.main:app --reload --port 8000
```

### 3.2 Endpoints API

| Metodo | Path | Descrizione |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/api/scan` | Avvia scansione asincrona, ritorna `job_id` |
| GET | `/api/scan/{job_id}` | Polling stato job (queued/running/completed/failed) |
| GET | `/api/history/{domain}` | Storico scansioni per dominio |
| POST | `/api/remediate` | Genera fix AI per un singolo issue |
| POST | `/api/chat` | Chat multi-turn contestuale WCAG |

### 3.3 Scanner (`scanner.py`)

- Playwright headless (Chromium) con `network_idle` wait
- Iniezione di `axe-core` via JS `page.evaluate()`
- Estrazione violazioni con `boundingBox` per ogni nodo fallito
- **Estrazione `node_data`**: per ogni nodo axe-core vengono estratti i computed data dai check `any`/`all`/`none` (es. `fgColor`, `bgColor`, `contrastRatio` per color-contrast) e salvati nel campo `node_data` dell'`Issue`
- Screenshot full-page base64
- BFS crawl multi-pagina con limiti `max_pages` / `max_depth` / `same_domain_only`
- **Deduplicazione URL**: funzione `_normalize_url()` che normalizza scheme/host in lowercase e rimuove trailing slash, evitando che la stessa pagina venga scansionata più volte con URL leggermente diverse
- Gestione cookie banner tramite selettori e testi configurabili
- Login opzionale tramite form automation
- **`DownloadSkipped` exception**: i link che attivano un download (es. PDF dinamici senza estensione) vengono intercettati via `page.on("download", ...)`, il download viene cancellato e la pagina skippata senza crash del crawl

### 3.4 AI Remediation (`lmstudio.py`)

- Auto-detection del modello attivo su LM Studio (`GET /v1/models`) con match esatto, poi match parziale (es. `qwen2.5-coder-14b` → `qwen/qwen2.5-coder-14b`), poi fallback al primo disponibile
- Fallback retry senza `response_format` su errore HTTP 400
- **`wcag_knowledge.json`** caricato a import-time in `_WCAG_KB: dict`
- `_build_wcag_context(rule_id)` costruisce un blocco strutturato con:
  - Criterio WCAG, livello (A/AA/AAA), principio
  - Tecnica W3C
  - Approccio corretto al fix
  - Anti-pattern con prefisso ✗
  - Esempi before/after
- **`_build_node_context(rule_id, node_data)`** inietta nel prompt i computed data di axe-core:
  - Per `color-contrast`: `fgColor`, `bgColor`, `contrastRatio`, `expectedContrastRatio` con istruzione esplicita di usare quei colori nel fix
  - Per altri tipi: `fontSize`, `fontWeight`, `messageKey`, `role`, `attr`, `values` + extra JSON grezzo
- I blocchi vengono iniettati tra marcatori `--- KNOWLEDGE BASE WCAG ---` e `--- DATI CALCOLATI AXE-CORE ---` nel prompt utente
- System prompt esplicita: *"Segui ESATTAMENTE le indicazioni nella sezione KNOWLEDGE BASE WCAG"*
- **Parametri configurabili via `.env`**: `temperature` e `max_tokens` per remediation e chat, lunghezza massima HTML snippet
- **`generate_chat_response()`**: risponde a domande di follow-up mantenendo la cronologia messaggi, con lo stesso contesto WCAG + issue corrente + `node_data` iniettato nel system prompt

### 3.5 Storage (`storage.py`)

SQLite con tabella `scans`. Metodi: `save_scan`, `get_scan`, `list_history`.

### 3.6 Schemas Pydantic principali (`schemas.py`)

| Model | Campi principali |
|---|---|
| `ScanRequest` | `url`, `crawl: CrawlOptions`, `cookies: ScanCookieOptions`, `auth: ScanAuth` |
| `ScanResult` | `scan_id`, `pages[]`, `issues[]`, `summary`, `screenshot_base64` |
| `Issue` | `issue_id`, `rule_id`, `severity`, `html_snippet`, `tags`, `bounding_box`, `page_url`, `node_data` |
| `RemediationRequest` | `rule_id`, `wcag_tags`, `html_snippet`, `target_role`, `node_data` |
| `RemediationResponse` | `explanation`, `before_code`, `after_code`, `impact_note` |
| `ChatMessage` | `role: 'user'\|'assistant'`, `content` |
| `ChatRequest` | `messages[]`, `rule_id`, `wcag_tags`, `html_snippet`, `target_role`, `node_data` |
| `ChatResponse` | `reply` |

---

## 4. Architettura Frontend

### 4.1 Avvio
```bash
cd frontend
npm run dev   # porta 5173
```

### 4.2 Viste (`activeView`)

| Vista | Descrizione |
|---|---|
| `dashboard` | Vista principale con lista issue filtrabili |
| `ai-remediation` | Vista AI con issue selezionata, fix, screenshot e chat |
| `scans` | Storico scansioni per dominio |

### 4.3 Dashboard (vista `dashboard`)

**Layout left panel:**
1. Riga score (donut + metriche POUR)
2. **Page selector dropdown** — native `<select>` con dot colorato (rose/orange/emerald per severità massima), titolo pagina e conteggio issue `(N issue)`. Posizionato prima delle barre severity con testo esplicativo.
3. Barre severity (Critici / Gravi / Medi / Minori) per la pagina selezionata
4. Filtri severity (pill buttons)
5. Lista issue cards con pulsante "Risolvi con AI"

**Right panel:** `ScreenshotViewer` — browser chrome con traffict lights, URL pill, overlay SVG rettangoli issue con scale automatico; click su overlay seleziona l'issue.

**Persona filter (Developer / Designer):** cambia il testo dei fix generati dall'AI. La vista "Legal" è stata rimossa.

### 4.4 AI View (vista `ai-remediation`)

Layout `grid xl:grid-cols-[360px_1fr]`:

**Left (360px):**
- Card issue selezionata (rule_id, HTML snippet, pulsante "Genera remediation AI")
- Card risultato AI: spiegazione, before/after code blocks (resizable verticalmente, word-wrap)
- Badge fonte: "AI" (verde) o "Fallback locale" (giallo)
- **Chat WCAG** (visibile solo dopo aver generato una remediation):
  - Intro: "Hai dubbi sulla soluzione proposta? Chiedimi qui — rispondo in base alle regole WCAG ufficiali."
  - Bubble messaggi: user destra/cyan, assistant sinistra/zinc
  - Auto-scroll all'ultimo messaggio
  - Input + pulsante invio; disabilitato durante il caricamento
  - La chat si azzera automaticamente quando si cambia issue
  - Invia al backend: cronologia messaggi + `rule_id` + `html_snippet` + `wcag_tags`

**Right (1fr):** `ScreenshotViewer` con la pagina dell'issue selezionata.

### 4.5 Scans View (vista `scans`)

Lista storico scansioni per dominio con punteggi e breakdown severity.

### 4.6 Modulo di scansione (form topbar)

- URL target
- Sezione avanzata (collassabile):
  - Login URL / username / password
  - Crawl: abilita, max pagine, max profondità
  - Cookie banner: dismissal automatico, selettori custom, esclusione issue cookie
  - Wait after actions (ms)

---

## 5. WCAG Knowledge Base (`wcag_knowledge.json`)

File JSON statico con **43 regole axe-core** documentate. Struttura di ogni voce:

```json
{
  "image-alt": {
    "wcag": "1.1.1",
    "level": "A",
    "principle": "Perceivable",
    "technique": "H37",
    "fix": "Aggiungi alt descrittivo all'immagine",
    "anti_patterns": ["✗ alt vuoto su immagine informativa", "✗ alt='immagine'"],
    "before": "<img src='logo.png'>",
    "after": "<img src='logo.png' alt='Logo AccessCheck'>"
  }
}
```

**Regole coperte:** `image-alt`, `input-image-alt`, `color-contrast`, `color-contrast-enhanced`, `html-has-lang`, `html-lang-valid`, `label`, `link-name`, `button-name`, `frame-title`, `duplicate-id`, `duplicate-id-active`, `aria-*` (8 varianti), `tabindex`, `keyboard`, `bypass`, `document-title`, `heading-order`, `page-has-heading-one`, `empty-heading`, `listitem`, `list`, `definition-list`, `td-headers-attr`, `th-has-data-cells`, `scope-attr-valid`, `valid-lang`, `meta-viewport`, `meta-refresh`, `object-alt`, `input-button-name`, `select-name`, `target-size`, `target-size-enhanced`, `autocomplete-valid`, `landmark-one-main`, `region`, `scrollable-region-focusable`, `accesskeys`, `identical-links-same-purpose`, `svg-img-alt`, `role-img-alt`, `presentational-role-conflict`, `form-field-multiple-labels`, `audio-caption`, `video-caption`, `focus-order-semantics`, `focusable-disabled`, `landmark-no-duplicate-main`, `aria-label-misuse`.

---

## 6. Configurazione (`.env`)

```env
# LM Studio
LM_STUDIO_URL=http://localhost:1234/v1
LM_STUDIO_MODEL=qwen/qwen2.5-coder-14b

# Storage
ACCESSCHECK_DB_PATH=./data/accesscheck.db

# Parametri tuning AI
LM_STUDIO_TEMPERATURE_REMEDIATION=0.2   # creatività bassa → fix deterministici
LM_STUDIO_TEMPERATURE_CHAT=0.3          # leggermente più discorsivo
LM_STUDIO_MAX_TOKENS_REMEDIATION=900    # sufficiente per JSON + codice
LM_STUDIO_MAX_TOKENS_CHAT=700           # risposte chat più concise
LM_STUDIO_HTML_SNIPPET_MAX_LEN=600      # tronca HTML per non sforare context window
```

---

## 7. Flusso Dati Completo

```
Utente inserisce URL
        │
        ▼
POST /api/scan  →  job_id
        │
        ▼ (polling GET /api/scan/{job_id})
Playwright apre URL
        │
        ├─ Cookie banner dismiss
        ├─ Login opzionale
        ├─ axe-core inject + run  →  violations JSON
        │       │
        │       └─ estrazione node_data (fgColor, bgColor, contrastRatio, ...)
        ├─ Screenshot full-page base64
        └─ BFS crawl → pagine figlie (fino a max_pages, dedup via _normalize_url())
               │
               └─ Per ogni pagina: stessa pipeline axe-core
                       │
                       ▼ (DownloadSkipped se URL è un file)
ScanResult  →  SQLite storage  →  frontend (status: completed)
        │
        ▼
Dashboard mostra issues per pagina
        │
        ├─ Click "Risolvi con AI"
        │       │
        │       ▼
        │  POST /api/remediate
        │       │
        │       ▼
        │  wcag_knowledge.json lookup (rule_id)
        │       │
        │       ▼
        │  LM Studio: system prompt + WCAG context + node_data axe-core + issue HTML
        │       │
        │       ▼
        │  RemediationResponse {explanation, before_code, after_code, impact_note}
        │
        └─ Chat follow-up
                │
                ▼
           POST /api/chat
                │
                ▼
           LM Studio: system prompt WCAG + issue context + node_data + cronologia messaggi
                │
                ▼
           ChatResponse {reply}
```

---

## 8. Funzionalità Non Ancora Implementate (Roadmap)

| Feature | Note |
|---|---|
| Celery + Redis | Sostituito da `asyncio.create_task` in-process |
| PostgreSQL | Sostituito da SQLite |
| shadcn/ui | Sostituito da CSS custom (Tailwind v4) |
| User Journey Testing (multi-step script) | Non implementato |
| Delta Analysis CI/CD (diff tra scansioni) | Solo storico semplice, no diff automatico |
| Export PDF | Non implementato (presente solo export JSON) |
