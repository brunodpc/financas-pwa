import { useMemo, useState } from 'react'
import { Check, Plus, Trash2, User, Users } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Badge, Button, Card, CardHead, EmptyState, Field, IconButton } from '../components/ui'
import { useToast } from '../components/Toast'
import { brl, monthName, newId } from '../lib/format'
import { calculateBillingMonth } from '../lib/bulkImport'
import type { Transaction } from '../types'

const chipStyle = (done: boolean): React.CSSProperties => ({
  minWidth: 52,
  textAlign: 'center',
  padding: '3px 6px',
  borderRadius: 6,
  fontSize: 12,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 3,
  border: done ? '1px solid var(--success, #16a34a)' : '1px dashed var(--border, #cbd5e1)',
  background: done ? 'color-mix(in srgb, var(--success, #16a34a) 12%, transparent)' : 'transparent',
  opacity: done ? 1 : 0.6,
})

export function ParcelamentosPage() {
  const { data, save, remove } = useData()
  const notify = useToast()
  const [selectedCardId, setSelectedCardId] = useState<string>(data.cards[0]?.id ?? '')
  const [personFilter, setPersonFilter] = useState<string>('')

  const selectedCard = data.cards.find((c) => c.id === selectedCardId)

  const personNames = useMemo(
    () => new Map(data.people.map((p) => [p.id, p.name])),
    [data.people],
  )

  const cardInstallments = useMemo(
    () =>
      data.transactions
        .filter((t) => t.card_id === selectedCardId && (t.total_installments ?? 0) > 1)
        .sort(
          (a, b) =>
            (a.series_id ?? a.id).localeCompare(b.series_id ?? b.id) ||
            (a.installment ?? 0) - (b.installment ?? 0),
        ),
    [data.transactions, selectedCardId],
  )

  const grouped = useMemo(() => {
    const map = new Map<string, Transaction[]>()
    for (const t of cardInstallments) {
      const key = t.series_id ?? `${t.description}|${t.total_installments}`
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(t)
    }
    return Array.from(map.entries())
  }, [cardInstallments])

  const isDuplicate = (cardId: string, desc: string, inst: number, total: number) =>
    data.transactions.some(
      (t) =>
        t.card_id === cardId &&
        t.description === desc &&
        t.installment === inst &&
        t.total_installments === total,
    )

  const launchNext = async (series: Transaction[], personId?: string) => {
    const pool = personId ? series.filter((t) => (t.person_id || '') === personId) : series
    if (!pool.length) return
    const sorted = [...pool].sort((a, b) => (a.installment ?? 0) - (b.installment ?? 0))
    const last = sorted[sorted.length - 1]
    const total = last.total_installments ?? 0
    const nextInst = (last.installment ?? 0) + 1
    if (nextInst > total) {
      notify('Todas as parcelas já foram lançadas.', true)
      return
    }
    if (isDuplicate(selectedCardId, last.description, nextInst, total)) {
      notify('Parcela duplicada detectada e descartada.', true)
      return
    }
    // Próxima competência = competência da última parcela + 1 mês (respeita fechamento do cartão)
    const nextMonthRaw = last.month_payment + 1
    const nextMonth = nextMonthRaw > 12 ? 1 : nextMonthRaw
    const nextYear = nextMonthRaw > 12 ? last.year_payment + 1 : last.year_payment
    const baseDate = last.date
    const day = baseDate.slice(8, 10)
    const nextDate = `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-${day}`
    const billing = selectedCard
      ? calculateBillingMonth(nextDate, selectedCard.closing_day)
      : { month: nextMonth, year: nextYear }
    const now = new Date().toISOString()
    const seriesId = last.series_id ?? `SER_${last.id}`
    const tx: Transaction = {
      id: newId('TXN'),
      date: nextDate,
      description: last.description,
      amount: last.amount,
      payment_method_id: last.payment_method_id,
      category_id: last.category_id,
      subcategory_id: last.subcategory_id,
      card_id: selectedCardId,
      account_id: last.account_id,
      person_id: personFilter || last.person_id,
      status_id: last.status_id,
      installment: nextInst,
      total_installments: total,
      total_amount: last.total_amount,
      month_payment: billing.month,
      year_payment: billing.year,
      tag_id: last.tag_id,
      notes: last.notes,
      series_id: seriesId,
      created_at: now,
      updated_at: now,
    }
    await save('transactions', tx)
    notify(`Parcela ${nextInst}/${total} lançada (${monthName(billing.month)}/${billing.year}).`)
  }

  const setGroupPerson = async (txs: Transaction[], personId: string) => {
    const now = new Date().toISOString()
    for (const t of txs) {
      if ((t.person_id || '') === personId) continue
      await save('transactions', { ...t, person_id: personId, updated_at: now })
    }
    notify(personId ? `Parcelas vinculadas a ${personNames.get(personId)}.` : 'Pessoa removida das parcelas.')
  }

  const removeTx = async (id: string) => {
    await remove('transactions', id)
  }

  const removeSeries = async (series: Transaction[]) => {
    for (const t of series) await remove('transactions', t.id)
    notify(`${series.length} parcelas removidas.`)
  }

  return (
    <div className="page">
      <Card>
        <CardHead
          title="Parcelamentos"
          hint="Escolha o cartão para ver as compras parceladas. Cada compra mostra o progresso, o total e quem está pagando."
        />
        <div className="form-grid" style={{ padding: 16 }}>
          <Field label="Cartão">
            <select value={selectedCardId} onChange={(e) => setSelectedCardId(e.target.value)}>
              {data.cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · fecha dia {c.closing_day} · vence dia {c.due_day}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Pessoa ao lançar próxima" hint="Se escolher, a nova parcela fica para essa pessoa.">
            <select value={personFilter} onChange={(e) => setPersonFilter(e.target.value)}>
              <option value="">Manter pessoa da série</option>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Card>

      {grouped.length === 0 && (
        <EmptyState
          title="Nenhuma compra parcelada neste cartão"
          message="Importe a fatura (CSV/PDF) ou cadastre a compra parcelada manualmente."
        />
      )}

      {grouped.map(([key, series]) => {
        const sorted = [...series].sort((a, b) => (a.installment ?? 0) - (b.installment ?? 0))
        const first = sorted[0]
        const total = first.total_installments ?? 0
        const paid = sorted.length
        const perInstallment = first.amount ?? 0
        const totalAmount = first.total_amount ?? perInstallment * total
        const done = paid >= total
        const pct = total ? Math.min(Math.round((paid / total) * 100), 100) : 0
        const remaining = Math.max(total - paid, 0)

        // parcelas agrupadas por pessoa
        const peopleInSeries = new Map<string, Transaction[]>()
        for (const t of sorted) {
          const k = t.person_id || ''
          if (!peopleInSeries.has(k)) peopleInSeries.set(k, [])
          peopleInSeries.get(k)!.push(t)
        }

        return (
          <Card key={key}>
            <CardHead
              title={first.description}
              hint={`Compra de ${brl(totalAmount)} em ${total}x de ${brl(perInstallment)}`}
              action={
                !done ? (
                  <Button size="sm" onClick={() => launchNext(sorted)}>
                    <Plus size={14} /> Lançar {paid + 1}/{total}
                  </Button>
                ) : (
                  <Badge tone="success">
                    <Check size={13} /> Concluído
                  </Badge>
                )
              }
            />

            {/* Progresso */}
            <div style={{ padding: '0 16px' }}>
              <div
                style={{
                  height: 8,
                  background: 'var(--surface-3, #e2e8f0)',
                  borderRadius: 4,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${pct}%`,
                    background: done ? 'var(--success, #16a34a)' : 'var(--primary, #2563eb)',
                    borderRadius: 4,
                    transition: 'width .2s',
                  }}
                />
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginTop: 4,
                  fontSize: 13,
                  opacity: 0.85,
                }}
              >
                <span>
                  {paid} de {total} lançadas ({pct}%)
                  {remaining > 0 && <> · faltam {remaining} ({brl(perInstallment * remaining)})</>}
                </span>
                <span>Pago até agora: {brl(perInstallment * paid)}</span>
              </div>
            </div>

            {/* Por pessoa */}
            <div style={{ padding: 16 }}>
              <div className="eyebrow" style={{ marginBottom: 8 }}>
                <Users size={13} style={{ verticalAlign: '-2px' }} /> Por pessoa nesta compra
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {Array.from(peopleInSeries.entries()).map(([pid, txs]) => {
                  const personPaid = txs.reduce((s, t) => s + Math.abs(t.amount), 0)
                  const personRemaining = Math.max(total - txs.length, 0)
                  return (
                    <div
                      key={pid || 'sem-pessoa'}
                      style={{
                        border: '1px solid var(--border, #e2e8f0)',
                        borderRadius: 10,
                        padding: 12,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <User size={15} />
                        <strong>{pid ? personNames.get(pid) ?? pid : 'Sem pessoa'}</strong>
                        <span style={{ fontSize: 13, opacity: 0.75 }}>
                          {txs.length}/{total} · {brl(personPaid)} lançado
                          {personRemaining > 0 && ` · faltam ${personRemaining} (${brl(perInstallment * personRemaining)})`}
                        </span>
                        {!done && (
                          <Button size="sm" variant="ghost" onClick={() => launchNext(sorted, pid)}>
                            <Plus size={13} /> Lançar próxima
                          </Button>
                        )}
                      </div>

                      {/* Chips das parcelas */}
                      <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {Array.from({ length: total }, (_, i) => i + 1).map((n) => {
                          const tx = txs.find((t) => t.installment === n)
                          if (!tx) {
                            return (
                              <span key={n} style={chipStyle(false)} title={`Parcela ${n} não lançada`}>
                                {n}
                              </span>
                            )
                          }
                          return (
                            <span
                              key={n}
                              style={chipStyle(true)}
                              title={`${tx.date} · ${brl(tx.amount)} · fatura ${monthName(tx.month_payment)}/${tx.year_payment}`}
                            >
                              {n} · {monthName(tx.month_payment).slice(0, 3)}
                              <IconButton
                                label="Excluir parcela"
                                onClick={() => removeTx(tx.id)}
                              >
                                <Trash2 size={11} />
                              </IconButton>
                            </span>
                          )
                        })}
                      </div>

                      {/* Trocar pessoa deste bloco */}
                      <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
                        <span style={{ fontSize: 13, opacity: 0.7 }}>Pessoa deste bloco:</span>
                        <select
                          value={pid}
                          onChange={(e) => setGroupPerson(txs, e.target.value)}
                          style={{ fontSize: 13 }}
                        >
                          <option value="">—</option>
                          {data.people.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Ações da série */}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <Button variant="danger" size="sm" onClick={() => removeSeries(sorted)}>
                  <Trash2 size={14} /> Excluir todas as parcelas
                </Button>
              </div>
            </div>
          </Card>
        )
      })}
    </div>
  )
}
