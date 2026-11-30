import type { LineItem } from '../lib/metrics'
import { brl } from '../lib/format'

export function DonutChart({ data, centerLabel, centerValue }: { data: LineItem[]; centerLabel: string; centerValue: string }) {
  const total = data.reduce((sum, item) => sum + item.value, 0)
  const radius = 62
  const circumference = 2 * Math.PI * radius
  let offset = 0

  const segments = data.map((item) => {
    const portion = total > 0 ? item.value / total : 0
    const length = portion * circumference
    const segment = (
      <circle
        key={item.key}
        cx="80"
        cy="80"
        r={radius}
        fill="none"
        stroke={item.color ?? '#64748b'}
        strokeWidth="20"
        strokeDasharray={`${length} ${circumference - length}`}
        strokeDashoffset={-offset}
        transform="rotate(-90 80 80)"
      />
    )
    offset += length
    return segment
  })

  return (
    <div className="donut-wrap">
      <div style={{ position: 'relative', width: 160, height: 160, flex: '0 0 auto' }}>
        <svg viewBox="0 0 160 160" width="160" height="160" aria-hidden="true">
          <circle cx="80" cy="80" r={radius} fill="none" stroke="var(--surface-3)" strokeWidth="20" />
          {segments}
        </svg>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>{centerLabel}</span>
          <span className="donut-center">{centerValue}</span>
        </div>
      </div>
      <div className="stack" style={{ gap: 8, minWidth: 180 }}>
        {data.slice(0, 6).map((item) => (
          <div key={item.key} className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
            <span className="row" style={{ gap: 7, minWidth: 0 }}>
              <i className="dot" style={{ background: item.color ?? '#64748b' }} />
              <span style={{ fontSize: 12 }}>{item.label}</span>
            </span>
            <span style={{ fontSize: 12, fontWeight: 700 }}>{brl(item.value)}</span>
          </div>
        ))}
        {!data.length && <span className="inline-note">Sem dados para este período.</span>}
      </div>
    </div>
  )
}

export function MonthlyBars({ data }: { data: Array<{ label: string; income: number; expense: number }> }) {
  const max = Math.max(1, ...data.flatMap((item) => [item.income, item.expense]))
  return (
    <div>
      <div className="chart-bars">
        {data.map((item) => (
          <div className="chart-bar-group" key={item.label}>
            <div className="chart-bar-pair">
              <div
                className="chart-bar"
                style={{ height: `${(item.income / max) * 100}%`, background: 'var(--success)' }}
                title={`Receitas ${item.label}: ${brl(item.income)}`}
              />
              <div
                className="chart-bar"
                style={{ height: `${(item.expense / max) * 100}%`, background: 'var(--primary)' }}
                title={`Despesas ${item.label}: ${brl(item.expense)}`}
              />
            </div>
            <span className="chart-label">{item.label}</span>
          </div>
        ))}
      </div>
      <div className="legend" style={{ marginTop: 14 }}>
        <span><i className="dot" style={{ background: 'var(--success)' }} /> Receitas</span>
        <span><i className="dot" style={{ background: 'var(--primary)' }} /> Despesas</span>
      </div>
    </div>
  )
}
