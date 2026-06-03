# AccessCheck — Documento di Architettura e Analisi di Prodotto

> Versione 1.0 — Maggio 2026  
> Documento di supporto per presentazione: architettura tecnica, scelte progettuali, punti di forza e gap verso la commercializzazione.

---

## 1. Cos'è AccessCheck

AccessCheck è uno **scanner di accessibilità web AI-powered** che combina rilevamento deterministico (Playwright + axe-core) con intelligenza artificiale locale (LM Studio) per produrre non solo l'elenco dei problemi WCAG ma anche il **codice corretto per risolverli**, spiegato in linguaggio umano.

L'obiettivo dichiarato: **portare la conformità WCAG 2.1/2.2 alla portata di sviluppatori e designer** senza richiedere expertise di accessibilità.

---

## 2. Perché axe-core

### 2.1 Il problema del rilevamento automatico

Rilevare violazioni di accessibilità è intrinsecamente difficile: molte regole WCAG dipendono dal contesto visivo, dal DOM live, dagli stili computati dal browser, e dai metadati ARIA — non dal sorgente HTML statico.

### 2.2 Perché abbiamo scelto axe-core

| Criterio | axe-core | Alternative (Pa11y, Lighthouse, Tenon) |
|---|---|---|
| **Esecuzione** | In-browser JS (DOM live + CSS computati) | Parsing statico o valutazione parziale |
| **Falsi positivi** | < 2% (dichiarato da Deque) | Molto più elevati |
| **Standard supportati** | WCAG 2.0 / 2.1 / 2.2 (A, AA, AAA) + Best Practice | Copertura variabile |
| **node_data** | Espone computed data (fgColor, bgColor, contrastRatio, fontSize…) | Non disponibile o non strutturato |
| **Manutenzione** | Attiva, open-source (Deque Systems) | Variabile |
| **Licenza** | MPL 2.0 → compatibile uso commerciale | Dipende |
| **Community** | Standard de facto per test automatici a11y | Frammentata |

**Motivazione chiave:** axe-core espone `node_data` — i valori computati esatti (es. `fgColor: "#6b7280"`, `bgColor: "#1a1a2e"`, `contrastRatio: 3.1`) — che **vengono passati direttamente al modello AI**. Questo elimina le allucinazioni sui colori e rende il fix generato dall'AI preciso e non generico.

### 2.3 Integrazione tecnica

```
Playwright apre la pagina nel browser reale (Chromium headless)
           │
           ▼
axe-core viene iniettato via page.evaluate() dal CDN
           │
           ▼
axe.run() analizza il DOM con tutti gli stili computati
           │
           ▼
violations[] → per ogni nodo: html_snippet + boundingBox + node_data
```

Axe-core viene eseguito **nel browser**, non a lato server: vede esattamente quello che vede l'utente, inclusi gli stili CSS dinamici, lo shadow DOM e i componenti renderizzati da framework JS.

---

## 3. Architettura del Sistema

### 3.1 Schema generale

```
┌─────────────────────────────────────────────────────────────┐
│                        FRONTEND                             │
│  React 19 + TypeScript + Tailwind CSS v4 + Framer Motion   │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐  │
│  │  Dashboard   │  │  AI View     │  │  Scan History    │  │
│  │  Issue table │  │  Fix + Chat  │  │  Timeline        │  │
│  │  Screenshot  │  │  Screenshot  │  │  per dominio     │  │
│  └──────────────┘  └──────────────┘  └──────────────────┘  │
└─────────────────────────────────┬───────────────────────────┘
                                  │ HTTP / JSON  (porta 5173 → 8000)
┌─────────────────────────────────▼───────────────────────────┐
│                         BACKEND                             │
│              Python 3.13 — FastAPI + Uvicorn                │
│  ┌──────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │  main.py │  │  scanner.py  │  │   lmstudio.py        │  │
│  │  API     │  │  Playwright  │  │   AI client          │  │
│  │  Routing │  │  + axe-core  │  │   WCAG knowledge     │  │
│  │  Jobs    │  │  BFS crawl   │  │   Remediation + Chat │  │
│  └──────────┘  └──────────────┘  └──────────────────────┘  │
│                      ┌──────────────┐                       │
│                      │  storage.py  │                       │
│                      │  SQLite      │                       │
│                      └──────────────┘                       │
└──────────────────────────────────────────────┬──────────────┘
                                               │ OpenAI-compat API
                                               ▼
                                    ┌─────────────────────┐
                                    │     LM Studio       │
                                    │  (localhost:1234)   │
                                    │  LLM locale         │
                                    │  es. Qwen2.5-Coder  │
                                    └─────────────────────┘
```

### 3.2 Stack tecnologico

| Layer | Tecnologia | Motivazione |
|---|---|---|
| **Backend API** | Python 3.13 + FastAPI | Async nativo, validazione Pydantic, auto-doc OpenAPI |
| **Scanner** | Playwright (Python) | Browser reale headless, supporto JS SPAs |
| **Rilevamento a11y** | axe-core (JS, injected) | Standard de facto, zero falsi positivi, node_data |
| **Task async** | asyncio.create_task | Semplice, zero infrastruttura per PoC |
| **Storage** | SQLite | Zero config, migrabile a PostgreSQL |
| **AI** | LM Studio (OpenAI-compat) | Privacy totale, offline, zero costi per token |
| **Frontend** | React 19 + Vite + TypeScript | Produttività, tipo-sicurezza, DX moderna |
| **Stile** | Tailwind CSS v4 | Design system agile, dark mode nativa |
| **Animazioni** | Framer Motion | UX premium senza sforzo |
| **Grafici** | Recharts | Leggero, componibile, SVG nativo |

### 3.3 Flusso dati completo

```
1. Utente inserisce URL  ──►  POST /api/scan  ──►  job_id
2. Polling GET /api/scan/{job_id}
3. Playwright naviga la pagina
   ├── Dismiss cookie banner (selettori configurabili)
   ├── Login opzionale (form automation)
   ├── window.scrollTo(0,0) + wait → screenshot scroll-safe
   ├── axe-core inject + run → violations[]
   │     └── node_data extraction (fgColor, bgColor, contrastRatio, …)
   └── BFS crawl → pagine figlie (_normalize_url dedup, max_pages, max_depth)
4. ScanResult → SQLite → frontend (status: completed)
5. Click "Risolvi con AI"
   └── POST /api/remediate
         ├── wcag_knowledge.json lookup (rule_id)
         ├── _build_wcag_context → WCAG principles + technique + fix
         ├── _build_node_context → valori computati esatti da axe-core
         └── LM Studio → {explanation, before_code, after_code}
6. Chat follow-up  →  POST /api/chat  →  LM Studio (con cronologia messaggi)
```

---

## 4. Punti di Forza e Aspetti Innovativi

### ✅ 4.1 AI con dati computati reali (no allucinazioni)

**Il problema classico:** chiedere a un LLM di correggere un problema di contrasto colore senza dirgli quali colori sono usati porta a fix inventati.

**La soluzione:** il pipeline `axe-core → node_data → LLM prompt` inietta i valori esatti computati dal browser (es. `fgColor: "#6b7280"`, `bgColor: "#1a1a2e"`, `contrastRatio: 3.1:1`, `expectedContrastRatio: 4.5:1`) direttamente nel prompt. Il modello sa **esattamente** quali colori modificare e di quanto.

```
--- DATI CALCOLATI AXE-CORE ---
Foreground color: #6b7280
Background color: #1a1a2e
Contrast ratio: 3.1:1
Expected minimum: 4.5:1
IMPORTANTE: usa esattamente questi colori nel fix. NON inventare colori.
```

### ✅ 4.2 AI locale — Privacy by design

Il modello AI gira su **LM Studio in locale**. Nessun frammento di HTML del sito del cliente viene inviato a OpenAI, Anthropic o qualsiasi cloud esterno. Per clienti enterprise, governo, sanità, finanza: questo è un requisito spesso non negoziabile.

### ✅ 4.3 Auto-detection del modello AI

Il client LM Studio rileva automaticamente quale modello è caricato: match esatto → match parziale → fallback al primo disponibile. L'utente può cambiare modello in LM Studio senza toccare la configurazione dell'applicazione.

### ✅ 4.4 Knowledge base WCAG strutturata (43 regole)

Ogni regola axe-core ha una scheda strutturata in `wcag_knowledge.json`:
- criterio WCAG, livello (A/AA/AAA), principio
- tecnica W3C ufficiale
- approccio corretto con esempi before/after
- anti-pattern espliciti (cosa NON fare)

Questo permette all'AI di dare risposte WCAG-accurate e non generiche, radicando il fix nelle specifiche ufficiali.

### ✅ 4.5 Screenshot overlay con auto-scroll

Il viewer dello screenshot mostra i rettangoli colorati su ogni elemento fallito, cliccabili per selezionare l'issue. Quando si seleziona un issue dalla lista, il viewport dello screenshot scrolla automaticamente all'elemento corrispondente. Questo riduce il tempo di triage da minuti a secondi.

### ✅ 4.6 Crawl multi-pagina con deduplicazione URL

BFS configurabile (max_pages, max_depth) con `_normalize_url()` che evita che la stessa pagina venga scansionata due volte per differenze banali (trailing slash, case del dominio). Gestione automatica dei link che attivano download (PDF, ZIP) senza crash del crawler.

### ✅ 4.7 Architettura "AI-agnostic" tramite OpenAI-compat API

Il backend usa l'API compatibile con OpenAI di LM Studio. Con una modifica minima alla configurazione (URL + modello) è possibile puntare a OpenAI GPT-4o, Anthropic Claude, Azure OpenAI, Groq o qualsiasi provider compatibile. Nessun lock-in sul modello.

### ✅ 4.8 Design system dark-mode premium

Dashboard a tre pannelli con Score Donut (punteggio WCAG 0-100), barre POUR (Perceivable / Operable / Understandable / Robust), timeline scansioni, filtri severity e vista AI con chat contestuale. UX da prodotto SaaS commerciale.

### ✅ 4.9 Chat WCAG contestuale multi-turn

Dopo aver generato un fix, l'utente può fare domande di follow-up ("perché questo contrasto non va bene?", "posso usare un colore semi-trasparente?"). Il modello risponde con il contesto dell'issue attiva, i valori computati e la knowledge base WCAG sempre in scope.

---

## 5. Gap verso la Commercializzazione

Questa sezione elenca cosa manca prima che AccessCheck possa essere venduto come prodotto SaaS o on-premise.

### 🔴 5.1 Autenticazione e multi-tenancy [CRITICO]

**Manca:** nessun sistema di login, nessuna separazione dei dati tra utenti.

**Serve:** OAuth2 / JWT, organizzazioni, RBAC (Admin / Manager / Viewer), isolamento scan per tenant. Senza questo, è impossibile vendere a più clienti sullo stesso server.

**Effort stimato:** medio-alto (2-4 settimane backend + frontend).

### 🔴 5.2 Infrastruttura production-grade [CRITICO]

**Manca attualmente:**
- Task queue distribuita (Celery + Redis) — le scan lunghe bloccano il processo in-process
- Database relazionale (PostgreSQL) — SQLite non scala con accessi concorrenti
- Container Docker + docker-compose
- Variabili d'ambiente sicure (secrets management)
- HTTPS / reverse proxy (Nginx)

**Serve per:** deploy in cloud (AWS, GCP, Azure), scaling orizzontale, resilienza ai crash.

**Effort stimato:** medio (1-2 settimane).

### 🔴 5.3 Gestione del modello AI in produzione [CRITICO]

**Manca:** LM Studio è uno strumento per sviluppatori, non un server AI in produzione.

**Serve:**
- Ollama (leggero, dockerizzabile) come alternativa a LM Studio per deploy
- Oppure integrazione opzionale con OpenAI/Anthropic come fallback cloud
- Rate limiting, queue per le richieste AI, timeout robusti
- Monitoraggio token usage e costi (se cloud)

**Effort stimato:** basso-medio (1 settimana).

### 🟡 5.4 Copertura WCAG incompleta [IMPORTANTE]

**Attuale:** 43 regole axe-core nella knowledge base.

**Manca:**
- Axe-core copre ~57% delle issue WCAG verificabili automaticamente (dati Deque). Il restante 43% richiede verifica manuale.
- Nessun test su input da tastiera (focus order, keyboard traps)
- Nessun test su lettori di schermo (NVDA, JAWS, VoiceOver)
- Nessuna verifica manuale assistita da AI

**Serve:** integrazione di checklist manuali AI-guidate per portare la copertura WCAG al 100% dichiarabile.

**Effort stimato:** alto (4-6 settimane).

### 🟡 5.5 Analisi cognitiva, leggibilità e NLP [IMPORTANTE]

Il 43% di issue WCAG non rilevabili automaticamente da axe-core riguarda quasi interamente i **criteri cognitivi** (principio Understandable). Questa è l'area in cui l'AI di AccessCheck può aggiungere il massimo valore differenziante, perché nessun competitor la copre oggi.

#### 5.5.1 Readability scoring (WCAG 3.1.5 — Reading Level, livello AAA)

Estrarre il testo dei blocchi DOM significativi (`p`, `article`, `section`, `li`) via `page.evaluate()` — Playwright è già aperto — e calcolare:

| Indice | Soglia consigliata | Note |
|---|---|---|
| **Gulpease Index** | ≥ 60 (scolastico) | L'unico calibrato sull'italiano; scala 0-100; usato da CAM 2022 e PA italiana |
| **Flesch Reading Ease** | ≥ 60 | Standard anglofono, molto diffuso, facile da comunicare |
| **ARI (Automated Readability Index)** | ≤ 12 anni scolastici | Basato su caratteri/parola — più preciso di Flesch su testi tecnici |

Nessuna dipendenza pesante: tutti e tre si calcolano in Python con aritmetica di base. La rilevanza normativa è diretta: WCAG 3.1.5 è uno dei pochi criteri AAA obbligatori per la Pubblica Amministrazione italiana (EAA 2025 + AGID) e per i siti sanitari.

**Pipeline di integrazione:**
```
scanner.py
  └── dopo axe.run()
        ├── estrai blocchi testuali dal DOM via page.evaluate()
        ├── filtra blocchi > 20 parole
        ├── calcola Gulpease + Flesch + ARI per blocco
        └── aggiungi ReadabilityResult[] a ScanResult

lmstudio.py
  └── se Gulpease < 40 (difficile) o < 60 (scolastico)
        → genera suggerimento di semplificazione via LLM
        → {original_text, simplified_text, score_before, score_after}

frontend
  └── tab "Leggibilità" con heat map sovrapposta allo screenshot
        (testo evidenziato rosso → giallo → verde per punteggio)
```

**Effort stimato:** ~1-2 giorni backend, ~2 giorni frontend per la heat map.

#### 5.5.2 Qualità del testo anchorage dei link (WCAG 2.4.4)

Axe-core cattura `link-name` (link senza testo), ma non valuta se il testo è significativo. Link come "clicca qui", "leggi di più", "qui", "scopri" sono tecnicamente validi per axe ma violano WCAG 2.4.4 (Link Purpose). Un dictionary-based pattern match lato backend è sufficiente — zero AI necessaria, zero nuove dipendenze.

**Effort stimato:** ~0.5 giorni. Impatto alto, copertura WCAG immediata.

#### 5.5.3 Qualità semantica dell'alt text via LLM (WCAG 1.1.1)

Axe-core verifica che `alt` esista, non che sia utile. Passare `alt` + contesto della pagina al LLM locale ("questo alt text descrive utilmente l'immagine nel contesto della pagina?") è un'analisi che **nessun competitor fa oggi**. Attivabile on-demand per le immagini già flaggate, si innesta nel flusso `/api/remediate` esistente senza modifiche architetturali.

**Effort stimato:** ~1 giorno (endpoint + prompt dedicato).

#### 5.5.4 Qualità descrittiva dei titoli (WCAG 2.4.6)

Axe cattura `heading-order` (salti h1→h3), ma non se il contenuto del titolo è descrittivo. "Sezione 1", "Untitled", "Clicca qui" sono tecnicamente corretti ma cognitivamente inaccessibili. Il LLM locale può valutare la descrittività di ogni heading nel contesto della pagina.

**Effort stimato:** ~1 giorno.

#### 5.5.5 Rilevamento frasi complesse — AI writing advisor (WCAG 3.1.5 + 3.1.3)

Oltre al readability score globale: identificare per blocco le frasi con > 25-30 parole, costruzioni passive, negazioni doppie, acronimi non espansi alla prima occorrenza. Il LLM restituisce suggerimenti frase per frase. Questo si avvicina a un **AI writing advisor integrato** — il differenziatore più forte verso il mercato PA e sanità.

**Effort stimato:** ~3-5 giorni inclusa UI.

**Effort totale sezione 5.5:** ~2-3 settimane per copertura completa. Il readability scoring base (§5.5.1 + §5.5.2) è fattibile in 2 giorni ed è la priorità assoluta.

### 🟡 5.6 Reporting e export [IMPORTANTE]

**Manca:**
- Export PDF del report di scan (con issue, fix, screenshot)
- Export CSV/XLSX per analisi interna
- Report WCAG-compliant (formato conforme agli standard di audit)
- Condivisione link pubblico del report (read-only)

**Effort stimato:** medio (1-2 settimane).

### 🟡 5.7 Integrazione CI/CD [IMPORTANTE]

**Manca:**
- CLI (`accesscheck scan --url https://...`)
- GitHub Actions / GitLab CI integration
- Delta analysis: confronto automatico tra scansioni successive ("questa release ha introdotto 3 nuove violazioni critiche")
- Webhook per notifiche (Slack, email) su regressioni a11y

**Effort stimato:** medio (2-3 settimane).

### 🟠 5.8 Scan management avanzato [UTILE]

**Manca:**
- Scansioni schedulate (cron) — monitoraggio continuativo
- Pausa / ripresa scan
- Scan di confronto tra ambienti (staging vs production)
- Cancellazione scan in corso

**Effort stimato:** medio (2 settimane).

### 🟠 5.9 UI/UX per non-tecnici [UTILE]

**Manca:**
- Onboarding guidato (wizard primo scan)
- Spiegazioni issue in linguaggio semplice (non solo terminologia WCAG)
- Vista "Legal" per conformità normativa (EAA 2025, Section 508)
- Localizzazione (IT/EN almeno)

**Effort stimato:** medio (2-3 settimane).

### 🟠 5.10 Testing e qualità del codice [UTILE]

**Manca:**
- Test unitari backend (pytest)
- Test end-to-end frontend (Playwright)
- CI pipeline (lint + test + build)
- Coverage minima definita

**Effort stimato:** medio (2-3 settimane).

---

## 6. Roadmap di Commercializzazione

```
FASE 1 — MVP SaaS (2-3 mesi)
├── Auth multi-tenant (JWT + organizzazioni)
├── Docker + PostgreSQL + Redis/Celery
├── Ollama come AI backend dockerizzabile
├── Export PDF base
└── HTTPS + deploy su VPS/cloud

FASE 2 — Completamento prodotto (2-3 mesi)
├── Readability scoring (Gulpease + Flesch) + heat map frontend
├── Link text quality (pattern matching WCAG 2.4.4)
├── Alt text quality via LLM on-demand
├── CI/CD integration (CLI + GitHub Action)
├── Delta analysis
├── Scan schedulate
├── Report WCAG-compliant
└── Test suite

FASE 3 — Enterprise (3-4 mesi)
├── SSO (SAML/OIDC)
├── Checklist manuali AI-guidate (copertura 100% WCAG)
├── AI writing advisor — frasi complesse, acronimi, passivi (§5.5.5)
├── Vista Legal (EAA 2025, Section 508)
├── API pubblica (per integrazioni terze)
└── SLA + supporto dedicato
```

---

## 7. Posizionamento Competitivo

| Prodotto | Tipo | AI Fix | Privacy | Prezzo |
|---|---|---|---|---|
| **AccessCheck** | Self-hosted / SaaS | ✅ AI locale (no cloud) | ✅ Dati mai fuori dal server | Da definire |
| Siteimprove | SaaS cloud | Parziale | ❌ Dati in cloud | €€€€ |
| Deque WorldSpace | Enterprise | No | ❌ Dati in cloud | €€€€ |
| Lighthouse (Google) | Tool CLI | No | ✅ | Gratuito |
| WAVE (WebAIM) | Tool online | No | ❌ | Freemium |
| Axe DevTools Pro | Plugin browser | No | ✅ | €€€ |

**Differenziatori unici di AccessCheck:**
1. **AI fix contestuale con dati computati reali** (nessun competitor lo fa con AI locale)
2. **Privacy by design** — il codice del cliente non lascia mai il server
3. **Multi-pagina automatico** — non solo single-page
4. **Open architecture** — cambia LLM senza cambiare applicazione
5. **Analisi cognitiva e leggibilità AI-powered** (Gulpease/Flesch + LLM) — copre criteri WCAG 3.1.x ignorati da tutti i competitor

---

## 8. Metriche chiave del PoC attuale

| Metrica | Valore |
|---|---|
| Regole WCAG in knowledge base | 43 |
| Standard coperti | WCAG 2.0, 2.1, 2.2 (A / AA / AAA) |
| Copertura automatica stimata | ~57% issue WCAG verificabili |
| Modello AI testato | Qwen2.5-Coder-14B via LM Studio |
| Pagine crawl per scan | Configurabile (default: 5 pagine, depth 2) |
| Storage | SQLite (migrabile a PostgreSQL) |
| Task concurrenti | asyncio in-process (migrabile a Celery) |
| Linee di codice backend | ~900 (scanner + AI + API + storage) |
| Linee di codice frontend | ~1.200 (dashboard + viewer + chart) |

---

*Documento generato a supporto della presentazione AccessCheck — versione PoC 1.1*
