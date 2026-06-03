/** Mappa completa traduzioni IT per regole axe-core usate dal progetto. */
export const AXE_RULE_IT: Record<string, { help: string; description: string }> = {
  accesskeys: {
    help: 'Uso di accesskey sconsigliato',
    description:
      'Gli attributi accesskey possono entrare in conflitto con scorciatoie di tastiera e tecnologie assistive. Evita il loro uso salvo casi eccezionali.',
  },
  'aria-allowed-attr': {
    help: 'Attributo ARIA non consentito per questo ruolo',
    description: 'Alcuni attributi ARIA non sono compatibili con il ruolo dell\'elemento su cui sono applicati.',
  },
  'aria-hidden-body': {
    help: 'aria-hidden applicato al contenuto principale',
    description:
      'Non impostare aria-hidden="true" sul body o su contenitori principali, altrimenti il contenuto diventa invisibile agli screen reader.',
  },
  'aria-hidden-focus': {
    help: 'Elemento aria-hidden riceve il focus',
    description: 'Gli elementi con aria-hidden="true" non devono essere raggiungibili via tastiera.',
  },
  'aria-label-misuse': {
    help: 'Uso improprio di aria-label',
    description:
      'aria-label deve essere usato con criterio e non deve sostituire contenuto visibile significativo quando non necessario.',
  },
  'aria-required-attr': {
    help: 'Attributi ARIA obbligatori mancanti',
    description: 'Gli elementi con ruoli ARIA devono includere tutti gli attributi richiesti dalla specifica WAI-ARIA.',
  },
  'aria-required-children': {
    help: 'Ruolo ARIA senza figli obbligatori',
    description:
      'Alcuni ruoli ARIA richiedono specifici elementi figli. Verifica che la struttura interna rispetti la specifica WAI-ARIA.',
  },
  'aria-required-parent': {
    help: 'Ruolo ARIA usato fuori dal contenitore richiesto',
    description:
      'Alcuni ruoli ARIA devono essere contenuti in specifici ruoli padre. Verifica la gerarchia semantica e inserisci l\'elemento nel contenitore corretto.',
  },
  'aria-roles': {
    help: 'Ruolo ARIA non valido o inesistente',
    description: 'I valori di role devono essere ruoli ARIA validi come button, dialog, navigation, ecc.',
  },
  'audio-caption': {
    help: 'Audio senza trascrizione testuale',
    description: 'I contenuti audio devono avere una trascrizione testuale accessibile.',
  },
  'autocomplete-valid': {
    help: 'Attributo autocomplete non valido',
    description: 'L\'attributo autocomplete deve usare valori standard come name, email, tel, street-address.',
  },
  'button-name': {
    help: 'Pulsante senza nome accessibile',
    description:
      'I pulsanti devono avere testo visibile, aria-label o aria-labelledby affinche gli screen reader li descrivano.',
  },
  bypass: {
    help: 'Nessun modo per saltare blocchi ripetuti',
    description: 'La pagina deve offrire un meccanismo (skip-link o heading) per saltare blocchi di navigazione ripetitivi.',
  },
  'color-contrast': {
    help: 'Contrasto colore insufficiente',
    description:
      'Il testo non rispetta la soglia minima di contrasto WCAG: 4.5:1 per testo normale, 3:1 per testo grande.',
  },
  'color-contrast-enhanced': {
    help: 'Contrasto colore insufficiente (livello AAA)',
    description: 'Il contrasto non raggiunge i requisiti WCAG AAA: 7:1 per testo normale, 4.5:1 per testo grande.',
  },
  'definition-list': {
    help: 'Lista di definizione non valida',
    description: 'Gli elementi dt e dd devono essere usati nel contesto di un elemento dl con struttura corretta.',
  },
  'document-title': {
    help: 'Titolo pagina mancante o vuoto',
    description: 'Ogni pagina deve avere un title significativo che la identifichi in modo univoco.',
  },
  'duplicate-id': {
    help: 'ID duplicato nella pagina',
    description: 'Ogni attributo id deve essere univoco nell\'intero documento HTML.',
  },
  'duplicate-id-active': {
    help: 'ID duplicato su elemento attivo',
    description: 'Gli elementi interattivi non devono condividere lo stesso id.',
  },
  'empty-heading': {
    help: 'Intestazione vuota',
    description: 'I titoli non devono essere vuoti: rimuovi heading superflui o inserisci testo significativo.',
  },
  'focus-order-semantics': {
    help: 'Ordine del focus non semantico',
    description: 'L\'ordine di navigazione da tastiera deve corrispondere all\'ordine logico e visivo del contenuto.',
  },
  'focusable-disabled': {
    help: 'Elemento disabilitato ma focalizzabile',
    description: 'Un controllo disabilitato non dovrebbe ricevere focus da tastiera.',
  },
  'form-field-multiple-labels': {
    help: 'Campo modulo con piu etichette',
    description: 'Un campo form non dovrebbe avere etichette multiple in conflitto.',
  },
  'frame-title': {
    help: 'Frame o iFrame senza titolo',
    description: 'Gli elementi frame e iframe devono avere un attributo title descrittivo.',
  },
  'heading-order': {
    help: 'Gerarchia intestazioni non corretta',
    description: 'I titoli (h1-h6) devono seguire un ordine gerarchico logico senza salti immotivati.',
  },
  'html-has-lang': {
    help: 'Lingua della pagina non dichiarata',
    description: 'L\'elemento html deve avere un attributo lang (es. lang="it").',
  },
  'html-lang': {
    help: 'Lingua della pagina non dichiarata',
    description: 'L\'elemento html deve avere un attributo lang (es. lang="it").',
  },
  'html-lang-valid': {
    help: 'Codice lingua non valido',
    description: 'Il valore di lang deve essere un codice BCP 47 valido (es. it, en, fr).',
  },
  'identical-links-same-purpose': {
    help: 'Link identici con scopi incoerenti',
    description:
      'Link con lo stesso testo dovrebbero portare alla stessa destinazione o avere etichette diverse per evitare ambiguita.',
  },
  'image-alt': {
    help: 'Immagini senza testo alternativo',
    description: 'Le immagini informative devono avere un attributo alt significativo.',
  },
  'input-button-name': {
    help: 'Input pulsante senza nome accessibile',
    description: 'Gli input di tipo button/submit/reset devono avere value o aria-label descrittivo.',
  },
  'input-image-alt': {
    help: 'Input immagine senza alt',
    description: 'Gli input type="image" devono avere un alt descrittivo.',
  },
  keyboard: {
    help: 'Funzionalita non raggiungibile da tastiera',
    description: 'Tutte le funzionalita interattive devono essere utilizzabili con la sola tastiera.',
  },
  label: {
    help: 'Campo modulo senza etichetta associata',
    description: 'Ogni campo input/select/textarea deve avere una label associata o un nome accessibile equivalente.',
  },
  'landmark-no-duplicate-main': {
    help: 'Landmark main duplicato',
    description: 'La pagina non deve avere landmark main duplicati.',
  },
  'landmark-one-main': {
    help: 'Manca il landmark principale main',
    description: 'La pagina deve avere esattamente un main (o role="main").',
  },
  'link-name': {
    help: 'Link senza testo descrittivo',
    description: 'Il testo del link deve descrivere la destinazione in modo comprensibile.',
  },
  list: {
    help: 'Struttura lista HTML non valida',
    description: 'Gli elementi li devono essere figli diretti di ul o ol.',
  },
  listitem: {
    help: 'Elemento lista fuori contesto',
    description: 'Gli elementi li/dt/dd devono essere usati nel contesto semantico corretto.',
  },
  'meta-refresh': {
    help: 'Refresh automatico della pagina',
    description: 'Il meta refresh automatico puo disorientare utenti con disabilita cognitive o screen reader.',
  },
  'meta-viewport': {
    help: 'Viewport mobile non accessibile',
    description: 'Evita impostazioni viewport che impediscono zoom o ridimensionamento del contenuto.',
  },
  'object-alt': {
    help: 'Elemento object senza alternativa testuale',
    description: 'Gli elementi object devono avere contenuto alternativo accessibile.',
  },
  'page-has-heading-one': {
    help: 'Manca il titolo principale h1',
    description: 'La pagina dovrebbe avere un heading principale h1 chiaro e descrittivo.',
  },
  'presentational-role-conflict': {
    help: 'Conflitto con ruolo presentazionale',
    description: 'Un ruolo presentazionale non deve entrare in conflitto con semantica nativa o contenuti interattivi.',
  },
  region: {
    help: 'Contenuto fuori da landmark HTML',
    description: 'Il contenuto significativo dovrebbe essere racchiuso in landmark semantici come main/nav/header/footer.',
  },
  'role-img-alt': {
    help: 'Elemento role="img" senza nome accessibile',
    description: 'Gli elementi con role="img" devono avere un nome accessibile (aria-label/aria-labelledby).',
  },
  'scope-attr-valid': {
    help: 'Attributo scope non valido',
    description: 'L\'attributo scope su th deve avere valori validi e coerenti con la struttura tabellare.',
  },
  'scrollable-region-focusable': {
    help: 'Area scorrevole non focalizzabile',
    description: 'Le regioni con scroll devono poter ricevere focus e essere navigabili da tastiera.',
  },
  'select-name': {
    help: 'Select senza etichetta',
    description: 'Gli elementi select devono avere una label associata o un nome accessibile equivalente.',
  },
  'svg-img-alt': {
    help: 'SVG informativa senza nome accessibile',
    description: 'Le immagini SVG informative devono avere titolo/descrizione accessibile o attributi ARIA equivalenti.',
  },
  tabindex: {
    help: 'Uso scorretto di tabindex',
    description: 'Evita tabindex positivi: alterano l\'ordine naturale di navigazione da tastiera.',
  },
  'target-size': {
    help: 'Area cliccabile troppo piccola',
    description: 'I target interattivi dovrebbero essere almeno 24x24 px (meglio 44x44 px).',
  },
  'target-size-enhanced': {
    help: 'Area cliccabile troppo piccola (criterio avanzato)',
    description: 'Per migliore usabilita touch e motoria, aumenta la dimensione dei controlli verso 44x44 px o superiore.',
  },
  'td-headers-attr': {
    help: 'headers nelle celle tabella non validi',
    description: 'L\'attributo headers delle celle deve riferire id esistenti di intestazioni.',
  },
  'th-has-data-cells': {
    help: 'Intestazione tabella senza celle dati associate',
    description: 'Le intestazioni th devono avere almeno una cella dati associata.',
  },
  'valid-lang': {
    help: 'Codice lingua non valido',
    description: 'Il valore di lang deve essere un codice BCP 47 valido.',
  },
  'video-caption': {
    help: 'Video senza sottotitoli',
    description: 'I video devono avere sottotitoli sincronizzati per utenti non udenti.',
  },
  'skip-link': {
    help: 'Manca il link salta al contenuto',
    description: 'La pagina dovrebbe offrire un meccanismo per saltare la navigazione ripetuta.',
  },
  'duplicate-id-aria': {
    help: 'ID referenziato da ARIA non univoco',
    description: 'Gli ID usati da aria-labelledby/aria-describedby devono essere univoci.',
  },
  'aria-valid-attr': {
    help: 'Attributo ARIA con valore non valido',
    description: 'Gli attributi aria-* devono rispettare valori previsti dalla specifica.',
  },
  'aria-input-field-name': {
    help: 'I campi input ARIA devono avere un nome accessibile',
    description: 'Assicurati che ogni campo input ARIA abbia un nome accessibile (ad esempio tramite aria-label, aria-labelledby o testo associato).',
  },
}

const HELP_FALLBACK_IT: Record<string, string> = {
  'Certain ARIA roles must be contained by particular parents':
    'Alcuni ruoli ARIA devono essere contenuti in specifici elementi padre.',
  'ARIA input fields must have an accessible name':
    'I campi input ARIA devono avere un nome accessibile',
}

const DESCRIPTION_FALLBACK_IT: Record<string, string> = {
  'Ensure elements with an ARIA role that require parent roles are contained by them':
    'Assicurati che gli elementi con un ruolo ARIA che richiede un ruolo padre siano contenuti nei relativi elementi padre.',
  'Ensure every ARIA input field has an accessible name':
    'Assicurati che ogni campo input ARIA abbia un nome accessibile.',
}

/** Restituisce la traduzione italiana dell'help, o il testo originale come fallback. */
export function translateHelp(ruleId: string, fallback: string): string {
  if (AXE_RULE_IT[ruleId]?.help) return AXE_RULE_IT[ruleId].help
  return HELP_FALLBACK_IT[fallback] ?? fallback
}

/** Restituisce la descrizione italiana dettagliata, o il testo originale come fallback. */
export function translateDescription(ruleId: string, fallback: string): string {
  if (AXE_RULE_IT[ruleId]?.description) return AXE_RULE_IT[ruleId].description
  return DESCRIPTION_FALLBACK_IT[fallback] ?? fallback
}
