import { motion } from 'framer-motion'

interface PourChartProps {
  values: Record<'Perceivable' | 'Operable' | 'Understandable' | 'Robust', number>
  total: number
}

const POUR_CONFIG = [
  {
    key: 'Perceivable' as const,
    letter: 'P',
    label: 'Perceivable',
    description: 'Contrasto, alt text, media',
    color: '#38bdf8',
    bg: 'rgba(56,189,248,0.1)',
    border: 'rgba(56,189,248,0.25)',
  },
  {
    key: 'Operable' as const,
    letter: 'O',
    label: 'Operable',
    description: 'Tastiera, focus, navigazione',
    color: '#a78bfa',
    bg: 'rgba(167,139,250,0.1)',
    border: 'rgba(167,139,250,0.25)',
  },
  {
    key: 'Understandable' as const,
    letter: 'U',
    label: 'Understandable',
    description: 'Label, form, lingua',
    color: '#34d399',
    bg: 'rgba(52,211,153,0.1)',
    border: 'rgba(52,211,153,0.25)',
  },
  {
    key: 'Robust' as const,
    letter: 'R',
    label: 'Robust',
    description: 'ARIA, markup, parsing',
    color: '#fb923c',
    bg: 'rgba(251,146,60,0.1)',
    border: 'rgba(251,146,60,0.25)',
  },
]

export function PourChart({ values, total }: PourChartProps) {
  return (
    <section className="card">
      <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Principi WCAG — POUR</p>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {POUR_CONFIG.map((item, i) => {
          const count = values[item.key] ?? 0
          const pct = total > 0 ? Math.round((count / total) * 100) : 0

          return (
            <motion.div
              key={item.key}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08, duration: 0.45 }}
              className="rounded-xl border p-3"
              style={{ borderColor: item.border, backgroundColor: item.bg }}
            >
              <div className="flex items-center gap-2">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold"
                  style={{ backgroundColor: `${item.color}20`, color: item.color }}
                >
                  {item.letter}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-200">{item.label}</p>
                  <p className="truncate text-[10px] text-zinc-500">{item.description}</p>
                </div>
              </div>

              <div className="mt-3 flex items-end justify-between">
                <p className="text-2xl font-bold" style={{ color: item.color }}>
                  {count}
                </p>
                <p className="text-[11px] text-zinc-400">{pct}%</p>
              </div>

              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800/80">
                <motion.div
                  className="h-full rounded-full"
                  style={{ backgroundColor: item.color }}
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ delay: 0.3 + i * 0.08, duration: 0.55 }}
                />
              </div>
            </motion.div>
          )
        })}
      </div>
    </section>
  )
}
