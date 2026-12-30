import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Button, Card, CardHead, EmptyState, Field } from '../components/ui'
import { useToast } from '../components/Toast'
import { brl, monthName, newId } from '../lib/format'
import { calculateBillingMonth } from '../lib/bulkImport'
import type { Transaction } from '../types'

export function ParcelamentosPage() {
  const { data, save, remove } = useData()
  const notify = useToast()
  const [selectedCardId, setSelectedCardId] = useState<string>(data.cards[0]?.id ?? '')
  const [personFilter, setPersonFilter] = useState<string>('')

  const selectedCard = data.cards.find((c) => c.id === selectedCardId)

  const cardInstallments = useMemo(
    () =>
      data.transactions
        .filter((t) => t.card_id === selectedCardId && (t.total_installments ?? 0) > 1)
        .sort((a, b) => (a.series_id ?? a.id).localeCompare(b.series_id ?? b.id) || (a.installment ?? 0) - (b.installment ?? 0)),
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

  const isDuplicate = (cardId: string, desc: string, inst: number, total: number, excludeId?: string) =>
    data.transactions.some(
      (t) =>
        t.id !== excludeId &&
        t.card_id === cardId &&
        t.description === desc &&
        t.installment === inst &&
        t.total_installments === total,
    )

  const launchNext = async (series: Transaction[]) => {
    const sorted = [...series].sort((a, b) => (a.installment ?? 0) - (b.installment ?? 0))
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
    // compute next month based on card closing day from last installment date
    const baseDate = last.date
    const [y, m] = baseDate.split('-').map(Number)
    let nextMonth = m + 1
    let nextYear = y
    if (nextMonth > 12) {
      nextMonth = 1
      nextYear += 1
    }
    const day = baseDate.slice(8, 10)
    const nextDate = `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-${day}`
    const billing = selectedCard ? calculateBillingMonth(nextDate, selectedCard.closing_day) : { month: nextMonth, year: nextYear }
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
    notify(`Parcela ${nextInst}/${total} lançada.`)
  }

  const updatePerson = async (tx: Transaction, personId: string) => {
    await save('transactions', { ...tx, person_id: personId, updated_at: new Date().toISOString() })
  }

  const removeTx = async (id: string) => {
    await remove('transactions', id)
  }

  return (
    <div className="page">
      <Card>
        <CardHead title="Parcelamentos por cartão" hint="Gerencie parcelas, detecte duplicatas e lance próximas automaticamente." />
        <div className="form-grid" style={{ padding: 16 }}>
          <Field label="Cartão">
            <select value={selectedCardId} onChange={(e) => setSelectedCardId(e.target.value)}>
              {data.cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Pessoa (ao lançar)">
            <select value={personFilter} onChange={(e) => setPersonFilter(e.target.value)}>
              <option value="">Manter da série</option>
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
        <EmptyState title="Nenhuma parcela" message="Importe transações parceladas ou crie manualmente." />
      )}

      {grouped.map(([key, series]) => {
        const first = series[0]
        const total = first.total_installments ?? 0
        return (
          <Card key={key}>
            <CardHead
              title={first.description}
              hint={`${series.length}/${total} parcelas · ${first.amount ? brl(first.amount) : ''} por parcela`}
              action={
                <Button size="sm" onClick={() => launchNext(series)}>
                  <Plus size={14} /> Lançar próxima
                </Button>
              }
            />
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Data</th>
                  <th>Competência</th>
                  <th>Valor</th>
                  <th>Pessoa</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {series.map((t) => (
                  <tr key={t.id}>
                    <td>{t.installment}/{t.total_installments}</td>
                    <td>{t.date}</td>
                    <td>{monthName(t.month_payment)}/{t.year_payment}</td>
                    <td>{brl(t.amount)}</td>
                    <td>
                      <select value={t.person_id} onChange={(e) => updatePerson(t, e.target.value)}>
                        <option value="">—</option>
                        {data.people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Button variant="danger" size="sm" onClick={() => removeTx(t.id)}>
                        <Trash2 size={14} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )
      })}
    </div>
  )
}
