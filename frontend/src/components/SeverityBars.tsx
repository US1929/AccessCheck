import { motion } from 'framer-motion'
import type { Severity } from '../types'

interface SeverityBarsProps {
  values: Record<Severity, number>
}

const severityConfig: Array<{ key: Severity; label: string; color: string }> = [
  { key: 'critical', label: 'Critical', color: '#ef4444' },
  { key: 'serious', label: 'Serious', color: '#f97316' },
  { key: 'moderate', label: 'Moderate', color: '#eab308' },
  { key: 'minor', label: 'Minor', color: '#22c55e' },
]

export function SeverityBars({ values }: SeverityBarsProps) {
  const maxValue = Math.max(1, ...Object.values(values))

  return (
    <section className="card">
      <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Severity Breakdown</p>
      <div className="mt-6 space-y-4">
        {severityConfig.map((item, index) => {
          const value = values[item.key]
          const width = (value / maxValue) * 100

          return (
            <div key={item.key}>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="text-zinc-100">{item.label}</span>
                <span className="font-medium text-zinc-300">{value}</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-800/80">
                <motion.div
                  className="h-2 rounded-full"
                  style={{ backgroundColor: item.color }}
                  initial={{ width: 0 }}
                  animate={{ width: `${width}%` }}
                  transition={{ delay: 0.18 + index * 0.08, duration: 0.55 }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
