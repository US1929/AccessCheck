import { motion } from 'framer-motion'
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts'

interface ScoreDonutProps {
  score: number
  compact?: boolean
}

const getScoreTone = (score: number) => {
  if (score >= 90) return '#38bdf8'
  if (score >= 75) return '#fbbf24'
  return '#fb7185'
}

export function ScoreDonut({ score, compact = false }: ScoreDonutProps) {
  const clampedScore = Math.max(0, Math.min(100, score))
  const data = [
    { name: 'Score', value: clampedScore },
    { name: 'Remaining', value: 100 - clampedScore },
  ]
  const tone = getScoreTone(clampedScore)

  if (compact) {
    return (
      <div className="relative h-[72px] w-[72px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} innerRadius={26} outerRadius={34} dataKey="value" stroke="none" startAngle={90} endAngle={-270}>
              <Cell fill={tone} />
              <Cell fill="#262b35" />
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <p className="text-xl font-semibold text-zinc-50">{clampedScore}</p>
        </div>
      </div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="card min-h-[230px]"
    >
      <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Accessibility Score</p>
      <div className="relative mt-4 h-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              innerRadius={60}
              outerRadius={82}
              dataKey="value"
              stroke="none"
              startAngle={90}
              endAngle={-270}
            >
              <Cell fill={tone} />
              <Cell fill="#262b35" />
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <p className="text-4xl font-semibold text-zinc-50">{clampedScore}</p>
          <p className="mt-1 text-xs uppercase tracking-[0.16em] text-zinc-400">WCAG AA</p>
        </div>
      </div>
    </motion.div>
  )
}
