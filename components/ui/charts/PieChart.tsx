// components/ui/charts/PieChart.tsx
// ✅ Design system harmonisé - couleurs adaptées au thème
'use client'

import {
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts'
import { useAppStore } from '@/lib/store'

// Palette de couleurs premium harmonisée avec le design system
const PREMIUM_COLORS = {
  danger: 'var(--s-danger)',
  warning: 'var(--s-warn)',
  info: 'var(--s-info)',
  success: 'var(--s-ok)',
  purple: 'var(--s-accent)',
  cyan: 'var(--s-info)',
  pink: 'var(--s-accent)',
  indigo: 'var(--s-accent)',
  emerald: 'var(--s-ok)',
  amber: 'var(--s-accent)',
}

const DEFAULT_COLORS = [
  PREMIUM_COLORS.danger,
  PREMIUM_COLORS.warning,
  PREMIUM_COLORS.info,
  PREMIUM_COLORS.success,
  PREMIUM_COLORS.purple,
  PREMIUM_COLORS.cyan,
  PREMIUM_COLORS.pink,
  PREMIUM_COLORS.indigo,
  PREMIUM_COLORS.emerald,
  PREMIUM_COLORS.amber,
]

interface PieChartProps {
  data: Record<string, string | number>[]
  nameKey: string
  valueKey: string
  height?: number
  colors?: string[]
}

// Tooltip personnalisé pour PieChart
const CustomTooltip = ({ active, payload }: any) => {
  if (!active || !payload?.length) return null
  
  return (
    <div className="bg-popover backdrop-blur-sm rounded-lg border border-border shadow-lg p-3">
      <div className="flex items-center gap-2">
        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: payload[0]?.payload.fill || 'var(--s-accent)' }} />
        <span className="text-sm font-semibold text-foreground">{payload[0]?.name}</span>
      </div>
      <p className="text-xs text-muted-foreground mt-1">
        Valeur: <span className="font-semibold text-foreground">{payload[0]?.value}</span>
      </p>
      <p className="text-xs text-muted-foreground">
        Pourcentage: <span className="font-semibold text-foreground">
          {((payload[0]?.percent ?? 0) * 100).toFixed(1)}%
        </span>
      </p>
    </div>
  )
}

export function PieChart({ 
  data, 
  nameKey, 
  valueKey, 
  height = 300,
  colors = DEFAULT_COLORS 
}: PieChartProps) {
  const user = useAppStore(s => s.user)
  
  // Ajouter la couleur à chaque donnée pour le tooltip
  const enrichedData = data.map((item, index) => ({
    ...item,
    fill: colors[index % colors.length],
  }))

  return (
    <ResponsiveContainer width="100%" height={height}>
      <RechartsPieChart>
        <Pie
          data={enrichedData}
          dataKey={valueKey}
          nameKey={nameKey}
          cx="50%"
          cy="50%"
          outerRadius={80}
          innerRadius={40}
          label={({ name, percent }) => `${name} ${((percent ?? 0) * 100).toFixed(0)}%`}
          labelLine={{ stroke: 'hsl(var(--border))' }}
          stroke="hsl(var(--background))"
          strokeWidth={2}
        >
          {enrichedData.map((entry, index) => (
            <Cell 
              key={`cell-${index}`} 
              fill={colors[index % colors.length]}
              className="transition-opacity hover:opacity-80 cursor-pointer"
            />
          ))}
        </Pie>
        <Tooltip content={<CustomTooltip />} />
        <Legend 
          wrapperStyle={{ fontSize: 11, color: 'hsl(var(--foreground))' }}
          iconType="circle"
          formatter={(value) => <span className="text-foreground/75">{value}</span>}
        />
      </RechartsPieChart>
    </ResponsiveContainer>
  )
}