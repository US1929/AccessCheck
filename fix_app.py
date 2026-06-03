import re

path = "frontend/src/App.tsx"
with open(path, "r") as f:
    content = f.read()

# Add useLanguage import
content = content.replace("import { translateDescription, translateHelp } from './translations'", "import { translateDescription, translateHelp } from './translations'\nimport { useLanguage } from './LanguageContext'")

# Inject useLanguage inside App()
content = content.replace("function App() {\n  const [showIntroLayer, setShowIntroLayer] = useState(true)", "function App() {\n  const { t, language, setLanguage } = useLanguage()\n  const [showIntroLayer, setShowIntroLayer] = useState(true)")

# Language Switcher
switcher_html = """
          {/* Language Switcher */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-zinc-700/60 bg-zinc-900/80 p-1">
            <button type="button" onClick={() => setLanguage('it')} className={`tab-btn${language === 'it' ? ' tab-btn--active' : ''}`}>IT</button>
            <button type="button" onClick={() => setLanguage('en')} className={`tab-btn${language === 'en' ? ' tab-btn--active' : ''}`}>EN</button>
          </div>
"""
# Insert before Vista Ruolo
content = content.replace("{/* Vista Ruolo */}", switcher_html + "\n          {/* Vista Ruolo */}")

# Replace text
content = content.replace("Run scan", "{t('app.run_scan')}")
content = content.replace("Stop scan", "{t('app.stop_scan')}")
content = content.replace("Manual Login", "{t('app.manual_login')}")
content = content.replace("AI Auto-login", "{t('app.ai_auto_login')}")
content = content.replace("Dashboard", "{t('app.title')}")
content = content.replace("Scans", "Scans") # kept as Scans

content = content.replace("Target URL (e.g. https://example.com)", "{t('app.url_placeholder')}")

# Update api calls
content = content.replace("node_data: issue.node_data,", "node_data: issue.node_data,\n        lang: language,")
content = content.replace("node_data: selectedIssue.node_data,", "node_data: selectedIssue.node_data,\n        lang: language,")

with open(path, "w") as f:
    f.write(content)
