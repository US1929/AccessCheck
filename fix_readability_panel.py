import re

path = "frontend/src/components/ReadabilityPanel.tsx"
with open(path, "r") as f:
    content = f.read()

# Replace gulpease references
content = content.replace("gulpease: number", "readability_score: number")
content = content.replace("avg_gulpease", "avg_readability")
content = content.replace("block.gulpease", "block.readability_score")
content = content.replace("result.gulpease_after", "result.readability_score_after")
content = content.replace("result.gulpease_before", "result.readability_score_before")
content = content.replace("gulpease_score: block.gulpease,", "readability_score: block.readability_score, lang: 'it',")

# We also need to add useLanguage
if "import { useLanguage }" not in content:
    content = content.replace("import React,", "import React, { useState } from 'react'\nimport { useLanguage } from '../LanguageContext'")

content = content.replace("export default function ReadabilityPanel({", "export default function ReadabilityPanel({\n  pageVisualStats,\n  selectedPageId,\n  onSelectPage,\n}: ReadabilityPanelProps) {\n  const { t } = useLanguage();\n  // DUMMY REPLACE\n")
# Wait, I shouldn't just replace the declaration blindly.
content = re.sub(
    r"export default function ReadabilityPanel\(\{.*?\}: ReadabilityPanelProps\) \{",
    r"export default function ReadabilityPanel({ pageVisualStats, selectedPageId, onSelectPage }: ReadabilityPanelProps) {\n  const { t, language } = useLanguage();",
    content,
    flags=re.DOTALL
)

# Text replacements
content = content.replace("Leggibilità del contenuto", "{t('readability.title')}")
content = content.replace("Leggibilità media — Gulpease", "{t('readability.avg')} — {page.readability_type || 'Gulpease'}")
content = content.replace("Blocchi di testo", "{t('readability.blocks')}")
content = content.replace("parole", "{t('readability.words')}")
content = content.replace("Tutti i blocchi hanno punteggio Gulpease ≥ 80 (facili).", "{t('readability.all_easy')}")
content = content.replace("G: {result.readability_score_before}", "{page.readability_type === 'Flesch' ? 'F' : 'G'}: {result.readability_score_before}")
content = content.replace("G: {result.readability_score_after}", "{page.readability_type === 'Flesch' ? 'F' : 'G'}: {result.readability_score_after}")
content = content.replace(">Gulpease<", ">{page.readability_type || 'Gulpease'}<")

# Now inject `lang: language` into simplifyText call
content = content.replace("readability_score: block.readability_score, lang: 'it',", "readability_score: block.readability_score,\n          lang: language,")


with open(path, "w") as f:
    f.write(content)
