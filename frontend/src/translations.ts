/** Complete EN translation map for axe-core rules used in the project. */
export const AXE_RULE_EN: Record<string, { help: string; description: string }> = {
  accesskeys: {
    help: 'accesskeys are not recommended',
    description:
      'The accesskey attribute can conflict with keyboard shortcuts and assistive technologies. Avoid its use except in exceptional cases.',
  },
  'aria-allowed-attr': {
    help: 'ARIA attribute not allowed for this role',
    description: 'Some ARIA attributes are not compatible with the role of the element they are applied to.',
  },
  'aria-hidden-body': {
    help: 'aria-hidden applied to main content',
    description:
      'Do not set aria-hidden="true" on the body or main containers, otherwise the content becomes invisible to screen readers.',
  },
  'aria-hidden-focus': {
    help: 'aria-hidden element receives focus',
    description: 'Elements with aria-hidden="true" must not be reachable via keyboard.',
  },
  'aria-label-misuse': {
    help: 'Improper use of aria-label',
    description:
      'aria-label must be used judiciously and should not replace meaningful visible content when not necessary.',
  },
  'aria-required-attr': {
    help: 'Required ARIA attributes missing',
    description: 'Elements with ARIA roles must include all attributes required by the WAI-ARIA specification.',
  },
  'aria-required-children': {
    help: 'ARIA role missing required children',
    description:
      'Some ARIA roles require specific child elements. Verify that the internal structure respects the WAI-ARIA specification.',
  },
  'aria-required-parent': {
    help: 'ARIA role used outside required container',
    description:
      'Some ARIA roles must be contained in specific parent roles. Verify the semantic hierarchy and place the element in the correct container.',
  },
  'aria-roles': {
    help: 'ARIA role invalid or non-existent',
    description: 'The values of role must be valid ARIA roles like button, dialog, navigation, etc.',
  },
  'audio-caption': {
    help: 'Audio without text transcript',
    description: 'Audio content must have an accessible text transcript.',
  },
  'autocomplete-valid': {
    help: 'Invalid autocomplete attribute',
    description: 'The autocomplete attribute must use standard values like name, email, tel, street-address.',
  },
  'button-name': {
    help: 'Button without accessible name',
    description:
      'Buttons must have visible text, aria-label, or aria-labelledby so that screen readers can describe them.',
  },
  bypass: {
    help: 'No way to bypass repeated blocks',
    description: 'The page must offer a mechanism (skip-link or heading) to skip repetitive navigation blocks.',
  },
  'color-contrast': {
    help: 'Insufficient color contrast',
    description:
      'The text does not meet the minimum WCAG contrast threshold: 4.5:1 for normal text, 3:1 for large text.',
  },
  'color-contrast-enhanced': {
    help: 'Insufficient color contrast (AAA level)',
    description: 'The contrast does not meet the WCAG AAA requirements: 7:1 for normal text, 4.5:1 for large text.',
  },
  'definition-list': {
    help: 'Invalid definition list',
    description: 'The dt and dd elements must be used in the context of a dl element with proper structure.',
  },
  'document-title': {
    help: 'Page title missing or empty',
    description: 'Every page must have a meaningful title that uniquely identifies it.',
  },
  'duplicate-id': {
    help: 'Duplicate ID in the page',
    description: 'Every id attribute must be unique throughout the HTML document.',
  },
  'duplicate-id-active': {
    help: 'Duplicate ID on active element',
    description: 'Interactive elements must not share the same id.',
  },
  'empty-heading': {
    help: 'Empty heading',
    description: 'Headings must not be empty: remove superfluous headings or insert meaningful text.',
  },
  'focus-order-semantics': {
    help: 'Non-semantic focus order',
    description: 'The keyboard navigation order must match the logical and visual order of the content.',
  },
  'focusable-disabled': {
    help: 'Disabled element is focusable',
    description: 'A disabled control should not receive keyboard focus.',
  },
  'form-field-multiple-labels': {
    help: 'Form field with multiple labels',
    description: 'A form field should not have conflicting multiple labels.',
  },
  'frame-title': {
    help: 'Frame or iFrame without title',
    description: 'The frame and iframe elements must have a descriptive title attribute.',
  },
  'heading-order': {
    help: 'Incorrect heading hierarchy',
    description: 'Headings (h1-h6) must follow a logical hierarchical order without unjustified jumps.',
  },
  'html-has-lang': {
    help: 'Page language not declared',
    description: 'The html element must have a lang attribute (e.g., lang="en").',
  },
  'html-lang': {
    help: 'Page language not declared',
    description: 'The html element must have a lang attribute (e.g., lang="en").',
  },
  'html-lang-valid': {
    help: 'Invalid language code',
    description: 'The lang value must be a valid BCP 47 code (e.g., en, it, fr).',
  },
  'identical-links-same-purpose': {
    help: 'Identical links with inconsistent purposes',
    description:
      'Links with the same text should lead to the same destination or have different labels to avoid ambiguity.',
  },
  'image-alt': {
    help: 'Images without alternative text',
    description: 'Informative images must have a meaningful alt attribute.',
  },
  'input-button-name': {
    help: 'Button input without accessible name',
    description: 'Input elements of type button/submit/reset must have a descriptive value or aria-label.',
  },
  'input-image-alt': {
    help: 'Image input without alt',
    description: 'Input type="image" elements must have a descriptive alt attribute.',
  },
  keyboard: {
    help: 'Functionality not reachable by keyboard',
    description: 'All interactive functionality must be usable with the keyboard alone.',
  },
  label: {
    help: 'Form field without associated label',
    description: 'Every input/select/textarea field must have an associated label or an equivalent accessible name.',
  },
  'landmark-no-duplicate-main': {
    help: 'Duplicate main landmark',
    description: 'The page must not have duplicate main landmarks.',
  },
  'landmark-one-main': {
    help: 'Missing main landmark',
    description: 'The page must have exactly one main element (or role="main").',
  },
  'link-name': {
    help: 'Link without descriptive text',
    description: 'The link text must describe the destination in a comprehensible way.',
  },
  list: {
    help: 'Invalid HTML list structure',
    description: 'The li elements must be direct children of ul or ol.',
  },
  listitem: {
    help: 'List item out of context',
    description: 'The li/dt/dd elements must be used in the correct semantic context.',
  },
  'meta-refresh': {
    help: 'Automatic page refresh',
    description: 'Automatic meta refresh can disorient users with cognitive disabilities or screen readers.',
  },
  'meta-viewport': {
    help: 'Inaccessible mobile viewport',
    description: 'Avoid viewport settings that prevent zooming or resizing of content.',
  },
  'object-alt': {
    help: 'Object element without textual alternative',
    description: 'Object elements must have accessible alternative content.',
  },
  'page-has-heading-one': {
    help: 'Missing main heading h1',
    description: 'The page should have a clear and descriptive main heading h1.',
  },
  'presentational-role-conflict': {
    help: 'Conflict with presentational role',
    description: 'A presentational role must not conflict with native semantics or interactive content.',
  },
  region: {
    help: 'Content outside HTML landmark',
    description: 'Meaningful content should be enclosed in semantic landmarks like main/nav/header/footer.',
  },
  'role-img-alt': {
    help: 'role="img" element without accessible name',
    description: 'Elements with role="img" must have an accessible name (aria-label/aria-labelledby).',
  },
  'scope-attr-valid': {
    help: 'Invalid scope attribute',
    description: 'The scope attribute on th must have valid values consistent with the tabular structure.',
  },
  'scrollable-region-focusable': {
    help: 'Scrollable area not focusable',
    description: 'Scrollable regions must be able to receive focus and be reachable by keyboard.',
  },
  'select-name': {
    help: 'Select without label',
    description: 'Select elements must have an associated label or an equivalent accessible name.',
  },
  'svg-img-alt': {
    help: 'Informative SVG without accessible name',
    description: 'Informative SVG images must have accessible title/description or equivalent ARIA attributes.',
  },
  tabindex: {
    help: 'Incorrect use of tabindex',
    description: 'Avoid positive tabindex: they alter the natural order of keyboard navigation.',
  },
  'target-size': {
    help: 'Clickable area too small',
    description: 'Interactive targets should be at least 24x24 px (ideally 44x44 px).',
  },
  'target-size-enhanced': {
    help: 'Clickable area too small (enhanced criterion)',
    description: 'For better touch and motor usability, increase the size of controls to 44x44 px or higher.',
  },
  'td-headers-attr': {
    help: 'Invalid headers in table cells',
    description: 'The headers attribute of cells must reference existing heading ids.',
  },
  'th-has-data-cells': {
    help: 'Table header without associated data cells',
    description: 'Header th elements must have at least one associated data cell.',
  },
  'valid-lang': {
    help: 'Invalid language code',
    description: 'The lang value must be a valid BCP 47 code.',
  },
  'video-caption': {
    help: 'Video without subtitles',
    description: 'Videos must have synchronized subtitles for deaf users.',
  },
  'skip-link': {
    help: 'Missing skip to content link',
    description: 'The page should offer a mechanism to skip repeated navigation.',
  },
  'duplicate-id-aria': {
    help: 'ID referenced by ARIA is not unique',
    description: 'IDs used by aria-labelledby/aria-describedby must be unique.',
  },
  'aria-valid-attr': {
    help: 'ARIA attribute with invalid value',
    description: 'aria-* attributes must adhere to values defined by the specification.',
  },
  'aria-input-field-name': {
    help: 'ARIA input fields must have an accessible name',
    description: 'Ensure every ARIA input field has an accessible name (e.g., via aria-label, aria-labelledby, or associated text).',
  },
}

const HELP_FALLBACK_EN: Record<string, string> = {
  'Certain ARIA roles must be contained by particular parents':
    'Certain ARIA roles must be contained by particular parents',
  'ARIA input fields must have an accessible name':
    'ARIA input fields must have an accessible name',
}

const DESCRIPTION_FALLBACK_EN: Record<string, string> = {
  'Ensure elements with an ARIA role that require parent roles are contained by them':
    'Ensure elements with an ARIA role that require parent roles are contained by them.',
  'Ensure every ARIA input field has an accessible name':
    'Ensure every ARIA input field has an accessible name.',
}

/** Returns the English translation of the help, or the original text as fallback. */
export function translateHelp(ruleId: string, fallback: string): string {
  if (AXE_RULE_EN[ruleId]?.help) return AXE_RULE_EN[ruleId].help
  return HELP_FALLBACK_EN[fallback] ?? fallback
}

/** Returns the detailed English description, or the original text as fallback. */
export function translateDescription(ruleId: string, fallback: string): string {
  if (AXE_RULE_EN[ruleId]?.description) return AXE_RULE_EN[ruleId].description
  return DESCRIPTION_FALLBACK_EN[fallback] ?? fallback
}
