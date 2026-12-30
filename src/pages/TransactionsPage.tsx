import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Download, FileText, Pencil, Plus, Trash2, Users, WandSparkles } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Button, Card, CardHead, ConfirmDialog, EmptyState, IconButton } from '../components/ui'
import { useToast } from '../components/Toast'
import { brl, formatDate, monthName } from '../lib/format'
import type { Transaction } from '../types'

function statusTone(name: string) {
  if (name === 'Pago' || name === 'Recebido') return 'success' as const
  if (name === 'Devendo' || name === 'Pendente') return 'warning' as const
  if (name === 'Cancelado') return 'danger' as const
  return 'default' as const
}

export function TransactionsPage() {
  const { data, filters, save, remove } = useData()
  const notify = useToast()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [month, setMonth] = useState(filters.month)
  const [year, setYear] = useState(filters.year)
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [card, setCard] = useState('')
  const [person, setPerson] = useState('')
  const [limit, setLimit] = useState(30)
  const [deleting, setDeleting] = useState<Transaction | null>(null)
  const [busy, setBusy] = useState(false)

  // Ler query params na primeira carga: ?pessoa=ID&mes=1&ano=2027&cartao=ID
  const [searchParams] = useSearchParams()
  useEffect(() => {
    const qPessoa = searchParams.get('pessoa')
    const qMes = searchParams.get('mes')
    const qAno = searchParams.get('ano')
    const qCartao = searchParams.get('cartao')
    if (qPessoa && data.people.some((p) => p.id === qPessoa)) setPerson(qPessoa)
    if (qMes) setMonth(Number(qMes))
    if (qAno) setYear(Number(qAno))
    if (qCartao && data.cards.some((c) => c.id === qCartao)) setCard(qCartao)
  }, [searchParams, data.people, data.cards])

  // Sincroniza com os filtros globais, mas cede quando a URL já traz mês/ano explícitos
  // (ex.: navegação vinda do dashboard clicando no nome da pessoa).
  useEffect(() => {
    if (searchParams.get('mes') || searchParams.get('ano')) return
    setMonth(filters.month)
    setYear(filters.year)
  }, [filters.month, filters.year, searchParams])

  const names = useMemo(
    () => ({
      category: new Map(data.categories.map((item) => [item.id, item.name])),
      payment: new Map(data.payment_methods.map((item) => [item.id, item.name])),
      card: new Map(data.cards.map((item) => [item.id, item.name])),
      account: new Map(data.accounts.map((item) => [item.id, item.name])),
      person: new Map(data.people.map((item) => [item.id, item.name])),
      status: new Map(data.statuses.map((item) => [item.id, item.name])),
    }),
    [data],
  )

  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR')
    return data.transactions
      .filter((transaction) => {
        if (month && transaction.month_payment !== month) return false
        if (year && transaction.year_payment !== year) return false
        if (status && transaction.status_id !== status) return false
        if (category && transaction.category_id !== category) return false
        if (card && transaction.card_id !== card) return false
        if (person && transaction.person_id !== person) return false
        if (term && !transaction.description.toLocaleLowerCase('pt-BR').includes(term)) return false
        return true
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  }, [data.transactions, search, month, year, status, category, card, person])

  const visible = rows.slice(0, limit)
  const total = rows.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0)

  const personSummary = useMemo(() => {
    if (!person) return null
    const personName = names.person.get(person) ?? ''
    const byCard = new Map<string, number>()
    const byMonth = new Map<string, number>()
    for (const transaction of rows) {
      if (transaction.amount >= 0) continue
      const amount = Math.abs(transaction.amount)
      const card = names.card.get(transaction.card_id) ?? (transaction.account_id ? names.account.get(transaction.account_id) ?? 'Conta' : 'Sem cartão')
      byCard.set(card, (byCard.get(card) ?? 0) + amount)
      const key = `${transaction.year_payment}-${String(transaction.month_payment).padStart(2, '0')}`
      byMonth.set(key, (byMonth.get(key) ?? 0) + amount)
    }
    return { personName, total: rows.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0), byCard, byMonth }
  }, [rows, person, names])

  // Lançamentos do filtro atual que podem ser reatribuídos à pessoa selecionada
  // (sem pessoa OU com outra pessoa).
  const reassignableCount = useMemo(() => {
    if (!person) return 0
    const term = search.trim().toLocaleLowerCase('pt-BR')
    return data.transactions.filter((t) => {
      if (month && t.month_payment !== month) return false
      if (year && t.year_payment !== year) return false
      if (status && t.status_id !== status) return false
      if (category && t.category_id !== category) return false
      if (card && t.card_id !== card) return false
      if (t.person_id === person) return false
      if (term && !t.description.toLocaleLowerCase('pt-BR').includes(term)) return false
      return true
    }).length
  }, [data.transactions, search, month, year, status, category, card, person])

  const clearFilters = () => {
    setSearch('')
    setStatus('')
    setCategory('')
    setCard('')
    setPerson('')
    setMonth(0)
    setYear(0)
  }

  const exportCsv = () => {
    const header = ['id', 'data', 'descricao', 'valor', 'categoria', 'subcategoria_id', 'forma_pagamento', 'cartao', 'conta', 'pessoa', 'status', 'parcela', 'total_parcelas', 'mes_pagamento', 'ano_pagamento', 'observacoes']
    const lines = rows.map((transaction) =>
      [
        transaction.id,
        transaction.date,
        transaction.description,
        String(transaction.amount).replace('.', ','),
        names.category.get(transaction.category_id) ?? '',
        transaction.subcategory_id,
        names.payment.get(transaction.payment_method_id) ?? '',
        names.card.get(transaction.card_id) ?? '',
        names.account.get(transaction.account_id) ?? '',
        names.person.get(transaction.person_id) ?? '',
        names.status.get(transaction.status_id) ?? '',
        transaction.installment ?? '',
        transaction.total_installments ?? '',
        transaction.month_payment,
        transaction.year_payment,
        transaction.notes,
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(';'),
    )
    const blob = new Blob([`\uFEFF${header.join(';')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    const personSlug = person ? (names.person.get(person) ?? person).replace(/[^a-zA-Z0-9]/g, '') : 'todos'
    anchor.download = `lancamentos-${personSlug}-${year || 'todos'}-${String(month || 'todos').padStart(2, '0')}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
    notify(`${rows.length} lançamentos exportados.`)
  }

  const exportPdf = () => {
    const personName = person ? names.person.get(person) ?? person : 'Todas as pessoas'
    const monthLabel = month ? monthName(month) : 'Todos'
    const yearLabel = year || 'Todos'
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Lançamentos - ${personName} - ${monthLabel}/${yearLabel}</title>
        <style>
          body { font-family: system-ui, sans-serif; margin: 24px; color: #111; }
          h1 { margin: 0 0 4px; font-size: 22px; }
          .meta { color: #666; margin-bottom: 16px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th, td { border: 1px solid #ddd; padding: 6px 8px; text-align: left; }
          th { background: #f5f5f5; }
          .num { text-align: right; }
          .total-row td { font-weight: bold; background: #fafafa; }
          @media print { body { margin: 0; } .no-print { display: none; } }
        </style>
      </head>
      <body>
        <h1>Lançamentos de ${personName}</h1>
        <div class="meta">${monthLabel}/${yearLabel} · ${rows.length} lançamentos · Total: ${brl(rows.reduce((s, t) => s + Math.abs(t.amount), 0))}</div>
        <table>
          <thead>
            <tr>
              <th>Data</th><th>Descrição</th><th>Categoria</th><th>Pagamento</th><th>Cartão/Conta</th><th>Pessoa</th><th>Status</th><th class="num">Valor</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((t) => `
              <tr>
                <td>${formatDate(t.date)}</td>
                <td>${t.description}${t.total_installments ? ` (${t.installment}/${t.total_installments})` : ''}</td>
                <td>${names.category.get(t.category_id) ?? '—'}</td>
                <td>${names.payment.get(t.payment_method_id) ?? '—'}</td>
                <td>${names.card.get(t.card_id) ?? names.account.get(t.account_id) ?? '—'}</td>
                <td>${names.person.get(t.person_id) ?? '—'}</td>
                <td>${names.status.get(t.status_id) ?? '—'}</td>
                <td class="num">${brl(t.amount)}</td>
              </tr>
            `).join('')}
            <tr class="total-row">
              <td colspan="7" style="text-align:right">Total</td>
              <td class="num">${brl(rows.reduce((s, t) => s + Math.abs(t.amount), 0))}</td>
            </tr>
          </tbody>
        </table>
        <script>
          window.onload = () => window.print();
        </script>
      </body>
      </html>
    `
    const win = window.open('', '_blank')
    if (win) {
      win.document.write(html)
      win.document.close()
    } else {
      notify('Bloqueador de pop-ups impediu o PDF. Permita pop-ups para este site.', true)
    }
  }

  const confirmDelete = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      await remove('transactions', deleting.id)
      notify('Lançamento excluído.')
      setDeleting(null)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao excluir.', true)
    } finally {
      setBusy(false)
    }
  }

  const assignPersonToFiltered = async () => {
    if (!person) return
    const term = search.trim().toLocaleLowerCase('pt-BR')
    const toUpdate = data.transactions.filter((t) => {
      if (month && t.month_payment !== month) return false
      if (year && t.year_payment !== year) return false
      if (status && t.status_id !== status) return false
      if (category && t.category_id !== category) return false
      if (card && t.card_id !== card) return false
      if (t.person_id === person) return false // já é desta pessoa
      if (term && !t.description.toLocaleLowerCase('pt-BR').includes(term)) return false
      return true
    })
    if (toUpdate.length === 0) return
    const personName = names.person.get(person) ?? ''
    const confirmed = window.confirm(
      `Tornar ${personName} responsável por ${toUpdate.length} lançamento(s) do filtro atual?\n\nLançamentos já atribuídos a outras pessoas serão reatribuídos.`,
    )
    if (!confirmed) return
    setBusy(true)
    try {
      const now = new Date().toISOString()
      for (const t of toUpdate) {
        await save('transactions', { ...t, person_id: person, updated_at: now })
      }
      notify(`${toUpdate.length} lançamentos atribuídos a ${personName}.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao atribuir pessoa.', true)
    } finally {
      setBusy(false)
    }
  }

  const changePerson = async (transaction: Transaction, personId: string) => {
    try {
      await save('transactions', { ...transaction, person_id: personId, updated_at: new Date().toISOString() })
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao atualizar pessoa.', true)
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Movimentação</div>
          <h1 className="page-title">Lançamentos</h1>
          <p className="page-subtitle">{rows.length} registros · volume de {brl(total)} no filtro atual</p>
        </div>
        <div className="page-actions">
          <Button variant="ghost" onClick={exportCsv} disabled={!rows.length}><Download size={16} /> Exportar CSV</Button>
          <Button variant="ghost" onClick={exportPdf} disabled={!rows.length}><FileText size={16} /> Exportar PDF</Button>
          <Button variant="ghost" onClick={() => navigate('/importar')}><WandSparkles size={16} /> Importar em massa</Button>
          <Button variant="primary" onClick={() => navigate('/lancamentos/novo')}><Plus size={17} /> Novo lançamento</Button>
        </div>
      </div>

      {personSummary && (
        <Card>
          <CardHead title={`Resumo de ${personSummary.personName}`} hint="Totais filtrados por pessoa, mês, ano e cartão" />
          <div className="card-body">
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 12 }}>
              <div><strong>Total gasto:</strong> {brl(personSummary.total)}</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Por cartão</div>
                {Array.from(personSummary.byCard.entries()).map(([card, amount]) => (
                  <div key={card} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{card}</span>
                    <strong>{brl(amount)}</strong>
                  </div>
                ))}
              </div>
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Por competência</div>
                {Array.from(personSummary.byMonth.entries()).sort().map(([key, amount]) => (
                  <div key={key} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{key}</span>
                    <strong>{brl(amount)}</strong>
                  </div>
                ))}
              </div>
            </div>
            <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button variant="ghost" onClick={exportCsv}><Download size={16} /> Exportar CSV de {personSummary.personName}</Button>
              <Button variant="ghost" onClick={exportPdf}><FileText size={16} /> Exportar PDF de {personSummary.personName}</Button>
              {reassignableCount > 0 && (
                <Button variant="primary" onClick={assignPersonToFiltered} disabled={busy}>
                  <Users size={16} /> Tornar {personSummary.personName} responsável por {reassignableCount} lançamento(s)
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      <Card>
        <CardHead title="Todos os lançamentos" hint="Use os filtros para encontrar um registro" />
        <div className="card-body">
          <div className="toolbar" style={{ marginTop: 12 }}>
            <input
              className="input search"
              placeholder="Buscar por descrição..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <select className="select" value={month} onChange={(event) => setMonth(Number(event.target.value))} aria-label="Mês">
              <option value={0}>Todos os meses</option>
              {Array.from({ length: 12 }, (_, index) => (
                <option key={index + 1} value={index + 1}>{monthName(index + 1)}</option>
              ))}
            </select>
            <select className="select" value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="Ano">
              <option value={0}>Todos os anos</option>
              {Array.from({ length: 5 }, (_, index) => 2026 + index).map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
            <select className="select" value={person} onChange={(event) => setPerson(event.target.value)} aria-label="Pessoa">
              <option value="">Todas as pessoas</option>
              {data.people.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <select className="select" value={card} onChange={(event) => setCard(event.target.value)} aria-label="Cartão">
              <option value="">Todos os cartões</option>
              {data.cards.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <select className="select" value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Status">
              <option value="">Todos os status</option>
              {data.statuses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <select className="select" value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Categoria">
              <option value="">Todas as categorias</option>
              {data.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <Button variant="ghost" size="sm" onClick={clearFilters}>Limpar</Button>
          </div>

          {!visible.length ? (
            <EmptyState
              title="Nenhum lançamento encontrado"
              message="Ajuste os filtros ou registre um novo lançamento."
              action={<Button variant="primary" onClick={() => navigate('/lancamentos/novo')}>Novo lançamento</Button>}
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Descrição</th>
                    <th>Categoria</th>
                    <th>Pagamento</th>
                    <th>Cartão / Conta</th>
                    <th>Pessoa</th>
                    <th>Status</th>
                    <th className="num">Valor</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((transaction) => {
                    const statusName = names.status.get(transaction.status_id) ?? '—'
                    return (
                      <tr key={transaction.id}>
                        <td>{formatDate(transaction.date)}</td>
                        <td>
                          <strong>{transaction.description}</strong>
                          {transaction.total_installments && (
                            <div className="list-sub">{transaction.installment}/{transaction.total_installments} parcelas</div>
                          )}
                        </td>
                        <td>{names.category.get(transaction.category_id) ?? '—'}</td>
                        <td>{names.payment.get(transaction.payment_method_id) ?? '—'}</td>
                        <td>{names.card.get(transaction.card_id) ?? names.account.get(transaction.account_id) ?? '—'}</td>
                        <td>
                          <select
                            className="select"
                            style={{ minWidth: 110, maxWidth: 150 }}
                            value={transaction.person_id ?? ''}
                            onChange={(event) => changePerson(transaction, event.target.value)}
                            aria-label={`Pessoa de ${transaction.description}`}
                          >
                            <option value="">Sem pessoa</option>
                            {data.people.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                          </select>
                        </td>
                        <td><span className={`badge ${statusTone(statusName)}`}>{statusName}</span></td>
                        <td className="num">{brl(transaction.amount)}</td>
                        <td>
                          <div className="table-actions">
                            <IconButton label="Editar" onClick={() => navigate(`/lancamentos/${transaction.id}/editar`)}><Pencil size={15} /></IconButton>
                            <IconButton label="Excluir" onClick={() => setDeleting(transaction)}><Trash2 size={15} /></IconButton>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {visible.length < rows.length && (
            <div style={{ textAlign: 'center', marginTop: 18 }}>
              <Button variant="ghost" onClick={() => setLimit((current) => current + 30)}>
                Carregar mais ({rows.length - visible.length} restantes)
              </Button>
            </div>
          )}
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Excluir lançamento?"
        message={`"${deleting?.description ?? ''}" será removido permanentemente. Lançamentos de uma mesma parcela são independentes.`}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
        busy={busy}
      />
    </>
  )
}
