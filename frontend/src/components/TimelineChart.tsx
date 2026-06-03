import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { HistoryPoint } from '../types'

interface TimelineChartProps {
  points: HistoryPoint[]
}

export function TimelineChart({ points }: TimelineChartProps) {
  return (
    <section className="card min-h-[250px]">
      <p className="text-xs uppercase tracking-[0.16em] text-zinc-400">Timeline Fix</p>
      <div className="mt-4 h-[190px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points}>
            <XAxis
              dataKey="scanned_at"
              tickFormatter={(value: string) => new Date(value).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })}
              tick={{ fill: '#a1a1aa', fontSize: 12 }}
              axisLine={{ stroke: '#3f3f46' }}
              tickLine={false}
            />
            <YAxis tick={{ fill: '#a1a1aa', fontSize: 12 }} axisLine={false} tickLine={false} domain={[0, 100]} />
            <Tooltip
              contentStyle={{ background: '#0f1117', border: '1px solid #2f3541', borderRadius: 12 }}
              labelStyle={{ color: '#d4d4d8' }}
            />
            <Line
              type="monotone"
              dataKey="score"
              stroke="#38bdf8"
              strokeWidth={3}
              dot={{ r: 4, fill: '#38bdf8' }}
              activeDot={{ r: 6 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
