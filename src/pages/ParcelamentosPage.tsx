import { useMemo, useState } from 'react'
import { Check, Download, Plus, Trash2 } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Badge, Button, Card, CardHead, EmptyState, Field } from '../components/ui'
import { useToast } from '../components/Toast'
import { brl, monthName, newId } from '../lib/format'
import { groupPurchases } from '../lib/installments'
import type { Transaction } from '../types'

export function ParcelamentosPage() {
  const { data, save, remove } = useData()
  const notify = useToast()
  const [cardId, setCardId] = useState('')
  const [personId, setPersonId] = useState('')

  const purchases = useMemo(
    () =>
      groupPurchases(data.transactions)
        .filter((g) => !cardId || g[0].card_id === cardId)
        .filter((g) => !personId || g.some((t) => t.person_id === personId))
        .map((g) => {
          const last = g[g.length - 1]
          const total = last.total_installments ?? 0
          // o contador é a maior parcela lançada: as anteriores já passaram
          const current = Math.min(last.installment ?? g.length, total)
          return { last, total, current, series: g, left: (total - current) * Math.abs(last.amount) }
        })
        .sort((a, b) => Number(a.current >= a.total) - Number(b.current >= b.total) || b.left - a.left),
    [data.transactions, cardId, personId],
  )

  const launchNext = async (last: Transaction, series: Transaction[]) => {
    const month = (last.month_payment % 12) + 1
    const year = last.year_payment + (last.month_payment === 12 ? 1 : 0)
    const now = new Date().toISOString()
    await save('transactions', {
      ...last,
      id: newId('TXN'),
      date: `${year}-${String(month).padStart(2, '0')}-${String(Math.min(Number(last.date.slice(8, 10)), 28)).padStart(2, '0')}`,
      installment: (last.installment ?? 0) + 1,
      month_payment: month,
      year_payment: year,
      series_id: last.series_id ?? `SER_${series[0].id}`,
      created_at: now,
      updated_at: now,
    })
    notify('Próxima parcela lançada.')
  }

  const setPerson = async (series: Transaction[], id: string) => {
    for (const t of series) await save('transactions', { ...t, person_id: id, updated_at: new Date().toISOString() })
    notify('Pessoa atualizada.')
  }

  const removeSeries = async (series: Transaction[]) => {
    for (const t of series) await remove('transactions', t.id)
    notify('Compra removida.')
  }

  const exportCsv = () => {
    const money = (n: number) => n.toFixed(2).replace('.', ',')
    const rows = [
      ['Pessoa', 'Cartão', 'Descrição', 'Parcela', 'Total de parcelas', 'Valor', 'Falta pagar', 'Última fatura'],
      ...purchases.map(({ last, total, current, left }) => [
        data.people.find((p) => p.id === last.person_id)?.name ?? '',
        data.cards.find((c) => c.id === last.card_id)?.name ?? '',
        last.description,
        current,
        total,
        money(Math.abs(last.amount)),
        money(left),
        `${String(last.month_payment).padStart(2, '0')}/${last.year_payment}`,
      ]),
    ]
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
    const person = data.people.find((p) => p.id === personId)?.name ?? 'todas'
    link.download = `parcelas-${person.replace(/\s+/g, '-').toLowerCase()}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  const perMonth = purchases.filter((p) => p.current < p.total).reduce((s, p) => s + Math.abs(p.last.amount), 0)
  const remaining = purchases.reduce((s, p) => s + p.left, 0)

  return (
    <div className="page">
      <Card>
        <CardHead title="Parcelamentos" hint={`${purchases.length} compras · ${brl(perMonth)} por mês · faltam ${brl(remaining)}`} />
        <div className="form-grid" style={{ padding: 16 }}>
          <Field label="Pessoa">
            <select className="select" value={personId} onChange={(e) => setPersonId(e.target.value)}>
              <option value="">Todas as pessoas</option>
              {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Cartão">
            <select className="select" value={cardId} onChange={(e) => setCardId(e.target.value)}>
              <option value="">Todos os cartões</option>
              {data.cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
      </Card>

      {purchases.length > 0 && (
        <div>
          <Button size="sm" onClick={exportCsv}><Download size={14} /> Exportar CSV</Button>
        </div>
      )}

      {!purchases.length && <EmptyState title="Nenhuma compra parcelada" message="Ajuste os filtros ou importe uma fatura." />}

      {purchases.length > 0 && (
        <Card>
          {purchases.map(({ last, total, current, series, left }) => (
            <div key={series[0].id} style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <div style={{ flex: '1 1 220px' }}>
                  <strong>{last.description}</strong>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>
                    {current}/{total} de {brl(Math.abs(last.amount))} · faltam {brl(left)} · última fatura {monthName(last.month_payment)}/{last.year_payment}
                  </div>
                </div>
                <select className="select" style={{ width: 'auto' }} aria-label="Pessoa da compra" value={last.person_id || ''} onChange={(e) => setPerson(series, e.target.value)}>
                  <option value="">Sem pessoa</option>
                  {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                {current < total ? (
                  <Button size="sm" onClick={() => launchNext(last, series)}><Plus size={14} /> {current + 1}/{total}</Button>
                ) : (
                  <Badge tone="success"><Check size={13} /> Concluído</Badge>
                )}
                <Button size="sm" variant="ghost" aria-label="Excluir compra" onClick={() => { if (window.confirm('Excluir todas as parcelas desta compra?')) void removeSeries(series) }}><Trash2 size={14} /></Button>
              </div>
              <div className="progress" style={{ marginTop: 8 }}><span style={{ width: `${total ? (current / total) * 100 : 0}%` }} /></div>
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}
