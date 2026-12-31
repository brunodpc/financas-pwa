import { mergeInstallments } from '../lib/installments'
import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, FileText, Sparkles, Trash2, WandSparkles, MoreHorizontal, AlertTriangle } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Badge, Button, Card, CardHead, EmptyState, Field, IconButton, Modal } from '../components/ui'
import { useToast } from '../components/Toast'
import { brl, numberInput, parseNumber } from '../lib/format'
import { parseBulkText, calculateBillingMonth, type BulkImportResult } from '../lib/bulkImport'
import { parsePdfFile } from '../lib/pdfImport'
import { parseXlsxFile } from '../lib/xlsx'
import type { Database, TableName, Transaction } from '../types'

type Kind = 'despesa' | 'receita'

const EXAMPLE = `data\tdescricao\tvalor\tcategoria\tforma_pagamento
12/11/2026\tEnergia elétrica\t-238,90\tMoradia\tPix
13/11/2026\tSupermercado\t-412,35\tMercado\tDébito
15/11/2026\tSalário\t5200,00\tReceitas\tPix`

type EditableRow = Transaction & { _editing?: boolean; _statusOpen?: boolean }

export function BulkImportPage() {
  const { data, saveMany } = useData()
  const notify = useToast()
  const navigate = useNavigate()
  const pdfRef = useRef<HTMLInputElement>(null)
  const xlsxRef = useRef<HTMLInputElement>(null)
  const csvRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [kind, setKind] = useState<Kind>('despesa')
  const [result, setResult] = useState<BulkImportResult | null>(null)
  const [rows, setRows] = useState<EditableRow[]>([])
  const [busy, setBusy] = useState(false)
  const [pdfName, setPdfName] = useState<string | null>(null)
  const [defaultCardId, setDefaultCardId] = useState('')
  const [defaultPersonId, setDefaultPersonId] = useState('')
  const [recalculateBillingMonth, setRecalculateBillingMonth] = useState(true)
  const [statusModalRow, setStatusModalRow] = useState<EditableRow | null>(null)

  const total = useMemo(() => rows.reduce((sum, row) => sum + row.amount, 0), [rows])
  const billingSummary = useMemo(() => {
    const groups = new Map<string, { month: number; year: number; count: number; total: number }>()
    for (const row of rows) {
      const key = `${String(row.year_payment).padStart(4, '0')}-${String(row.month_payment).padStart(2, '0')}`
      const item = groups.get(key) ?? { month: row.month_payment, year: row.year_payment, count: 0, total: 0 }
      item.count += 1
      item.total += row.amount
      groups.set(key, item)
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, value]) => value)
  }, [rows])
  const statusNames = useMemo(
    () => new Map(data.statuses.map((item) => [item.id, item.name])),
    [data.statuses],
  )

  const activeCategories = data.categories.filter((c) => c.active)
  const activePayments = data.payment_methods
  const activeCards = data.cards
  const activeAccounts = data.accounts
  const activePeople = data.people
  const activeStatuses = data.statuses

  const preview = (
    source = text,
    overrides?: { defaultCardId?: string; defaultPersonId?: string; recalculateBillingMonth?: boolean },
  ) => {
    const parsed = parseBulkText(source, data, {
      kind,
      defaultCardId: overrides?.defaultCardId ?? defaultCardId,
      defaultPersonId: overrides?.defaultPersonId ?? defaultPersonId,
      recalculateBillingMonth: overrides?.recalculateBillingMonth ?? recalculateBillingMonth,
    })
    setResult(parsed)
    // Normalize empty FK strings to empty string for UI selects (updateRow converts '' -> null on save)
    const normalized = parsed.rows.map((r) => ({
      ...r,
      payment_method_id: r.payment_method_id || '',
      category_id: r.category_id || '',
      subcategory_id: r.subcategory_id || '',
      card_id: r.card_id || '',
      account_id: r.account_id || '',
      person_id: r.person_id || '',
      status_id: r.status_id || '',
      tag_id: r.tag_id || '',
      notes: r.notes ?? '',
    }))
    setRows(normalized)
    if (!parsed.rows.length) notify('Nenhum lançamento reconhecido. Confira o formato do texto.', true)
  }

  const readPdf = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const parsed = await parsePdfFile(file, data, kind, { defaultCardId, defaultPersonId, recalculateBillingMonth })
      setText(parsed.text)
      setPdfName(file.name)
      setResult(parsed.result)
      const normalized = parsed.result.rows.map((r) => ({
        ...r,
        payment_method_id: r.payment_method_id || '',
        category_id: r.category_id || '',
        subcategory_id: r.subcategory_id || '',
        card_id: r.card_id || '',
        account_id: r.account_id || '',
        person_id: r.person_id || '',
        status_id: r.status_id || '',
        tag_id: r.tag_id || '',
        notes: r.notes ?? '',
      }))
      setRows(normalized)
      notify(
        parsed.result.rows.length
          ? `${parsed.result.rows.length} linhas extraídas do PDF. Revise antes de salvar.`
          : 'Texto extraído, mas nenhuma linha foi reconhecida. Ajuste o texto acima.',
        !parsed.result.rows.length,
      )
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível ler o PDF.', true)
    } finally {
      setBusy(false)
      if (pdfRef.current) pdfRef.current.value = ''
    }
  }

  const readXlsx = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const txt = await parseXlsxFile(file)
      setText(txt)
      setPdfName(file.name)
      preview(txt)
      notify('Planilha lida. Revise os lançamentos antes de salvar.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível ler a planilha.', true)
    } finally {
      setBusy(false)
      if (xlsxRef.current) xlsxRef.current.value = ''
    }
  }

  const readCsv = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const text = await file.text()
      // Normalize CSV headers so 'title' maps to 'description' (Nubank: date,title,amount)
      const normalized = text.replace(/^date,title,amount/i, 'date,description,amount').replace(/^title,/i, 'description,')
      setText(normalized)
      setPdfName(file.name)
      preview(normalized)
      const lineCount = (normalized.match(/\n/g) || '').length
      notify(`${lineCount} linhas lidas do CSV. Revise antes de salvar.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível ler o CSV.', true)
    } finally {
      setBusy(false)
      if (csvRef.current) csvRef.current.value = ''
    }
  }

  const downloadTemplate = () => {
    void import('../lib/xlsx').then((m) => m.downloadTemplateXlsx())
  }

  const updateRow = (id: string, patch: Partial<EditableRow>) => {
    setRows((previous) =>
      previous.map((row) => {
        if (row.id !== id) return row
        const next = { ...row, ...patch }
        if (recalculateBillingMonth && (patch.date !== undefined || patch.card_id !== undefined)) {
          const card = data.cards.find((item) => item.id === (next.card_id || defaultCardId))
          const billing = card?.closing_day
            ? calculateBillingMonth(next.date, card.closing_day)
            : { month: Number(next.date.slice(5, 7)), year: Number(next.date.slice(0, 4)) }
          next.month_payment = billing.month || row.month_payment
          next.year_payment = billing.year || row.year_payment
        } else if (patch.date !== undefined) {
          next.month_payment = Number(next.date.slice(5, 7)) || row.month_payment
          next.year_payment = Number(next.date.slice(0, 4)) || row.year_payment
        }
        if (patch.category_id && patch.category_id !== row.category_id) next.subcategory_id = ''
        // sanitize FK: empty string -> null
        for (const key of Object.keys(next)) {
          if (key.endsWith('_id') && (next as Record<string, unknown>)[key] === '') {
            ;(next as Record<string, unknown>)[key] = null
          }
        }
        return next
      }),
    )
  }

  const openStatusModal = (row: EditableRow) => setStatusModalRow(row)
  const closeStatusModal = () => setStatusModalRow(null)
  const confirmStatusChange = (row: EditableRow, newStatusId: string | null) => {
    updateRow(row.id, { status_id: (newStatusId ?? '') as EditableRow['status_id'] })
    closeStatusModal()
  }

  const confirm = async () => {
    if (!rows.length) return
    setBusy(true)
    try {
      if (result?.catalogs) {
        const catalogGroups: Array<[TableName, Database[TableName][]]> = [
          ['categories', result.catalogs.categories],
          ['subcategories', result.catalogs.subcategories],
          ['accounts', result.catalogs.accounts],
          ['cards', result.catalogs.cards],
          ['people', result.catalogs.people],
          ['payment_methods', result.catalogs.payment_methods],
          ['statuses', result.catalogs.statuses],
        ]
        for (const [table, createdRows] of catalogGroups) {
          if (createdRows.length) await saveMany(table, createdRows)
        }
      }
      // final sanitization before send
      const cleanRows = rows.map((r) => {
        const clean: Record<string, unknown> = { ...r }
        for (const key of Object.keys(clean)) {
          if (key.endsWith('_id') && clean[key] === '') clean[key] = null
        }
        delete clean._editing
        delete clean._statusOpen
        return clean as unknown as Transaction
      })
      const merged = mergeInstallments(cleanRows, data.transactions)
      if (merged.rows.length) await saveMany('transactions', merged.rows)
      notify(`${merged.rows.length} lançamentos importados. ${merged.skipped} parcelas repetidas ignoradas.`)
      setText('')
      setRows([])
      setResult(null)
      setPdfName(null)
      navigate('/lancamentos')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao salvar a importação.', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Automação</div>
          <h1 className="page-title">Inserção em massa</h1>
          <p className="page-subtitle">Cole o texto da IA, leia um PDF ou importe .xlsx. Nada é salvo sem sua confirmação.</p>
        </div>
        <div className="page-actions">
          <Button variant="ghost" onClick={() => { setText(EXAMPLE); preview(EXAMPLE) }}><Sparkles size={16} /> Ver exemplo</Button>
          <Button onClick={() => pdfRef.current?.click()} disabled={busy}><FileText size={16} /> Ler PDF da fatura</Button>
          <Button variant="ghost" onClick={downloadTemplate}><FileText size={16} /> Baixar modelo .xlsx</Button>
          <Button variant="ghost" onClick={() => csvRef.current?.click()}><FileText size={16} /> Importar CSV</Button>
          <input
            ref={pdfRef}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(event) => void readPdf(event.target.files?.[0])}
          />
          <input
            ref={xlsxRef}
            type="file"
            accept="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.xlsx"
            hidden
            onChange={(event) => void readXlsx(event.target.files?.[0])}
          />
          <input
            ref={csvRef}
            type="file"
            accept=".csv"
            hidden
            onChange={(event) => void readCsv(event.target.files?.[0])}
          />
        </div>
      </div>

      <Card>
        <CardHead
          title="Texto de origem"
          hint="Aceita tabela copiada do Sheets (tabulação, vírgula ou ponto e vírgula), JSON ou linhas soltas como '12/11 energia 238,90'."
          action={pdfName ? <Badge tone="primary">{pdfName}</Badge> : undefined}
        />
        <div className="card-body">
          <div className="form-grid">
            <Field label="Tipo de lançamento" hint="Valor negativo também vira despesa automaticamente.">
              <div className="segmented">
                <button className={kind === 'despesa' ? 'active' : ''} onClick={() => setKind('despesa')}>Despesa</button>
                <button className={kind === 'receita' ? 'active' : ''} onClick={() => setKind('receita')}>Receita</button>
              </div>
            </Field>
            <Field label="Origem detectada">
              <div className="input" style={{ display: 'flex', alignItems: 'center' }}>
                {result ? (result.source === 'json' ? 'JSON' : result.source === 'texto' ? 'Texto livre / PDF' : 'Tabela copiada') : '—'}
              </div>
            </Field>
            <Field label="Cartão padrão (fatura)">
              <select value={defaultCardId} onChange={(e) => { const value = e.target.value; setDefaultCardId(value); if (text) preview(text, { defaultCardId: value }) }}>
                <option value="">Detectar por nome da planilha / CSV</option>
                {data.cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (fech. dia {c.closing_day})
                  </option>
                ))}
              </select>
              <span className="hint">Compras depois do dia de fechamento vão para a fatura do mês seguinte.</span>
            </Field>
            <Field label="Pessoa padrão (fatura)" hint="Selecione o nome padrão para CSV sem pessoa">
              <select value={defaultPersonId} onChange={(e) => { const value = e.target.value; setDefaultPersonId(value); if (text) preview(text, { defaultPersonId: value }) }}>
                <option value="">Nenhum</option>
                {data.people.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Mês de fatura" hint="Recalcula o mês de pagamento pelo dia de fechamento do cartão (ex: fech. dia 3 → compras de 4 a 31 caem no mês seguinte)">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14 }}>
                <input
                  type="checkbox"
                  checked={recalculateBillingMonth}
                  onChange={(e) => { const checked = e.target.checked; setRecalculateBillingMonth(checked); if (text) preview(text, { recalculateBillingMonth: checked }) }}
                />
                <span>Usar dia de fechamento do cartão</span>
              </label>
            </Field>
            <Field label="Cole o conteúdo" full hint="Campos reconhecidos: data, descrição, valor, categoria, subcategoria, forma de pagamento, cartão, conta, pessoa, status, parcela e observações.">
              <textarea
                className="textarea"
                rows={9}
                value={text}
                placeholder={EXAMPLE}
                onChange={(event) => { setText(event.target.value); setResult(null); setRows([]); setPdfName(null) }}
              />
            </Field>
          </div>
          <div className="toolbar" style={{ marginTop: 14, marginBottom: 0 }}>
            <Button variant="primary" onClick={() => preview()} disabled={!text.trim()}><WandSparkles size={16} /> Organizar e pré-visualizar</Button>
            {result && <Badge tone={result.rows.length ? 'success' : 'warning'}>{result.rows.length} válidas · {result.skipped} ignoradas</Badge>}
            <span className="inline-note">O processamento do PDF e .xlsx acontece no seu navegador; nada é enviado para serviços externos.</span>
          </div>
        </div>
      </Card>

      <Card style={{ marginTop: 18 }}>
        <CardHead
          title="Prévia dos lançamentos"
          hint="Edite qualquer campo clicando. Status abre modal para escolha. Parcelas: preencha Parcela Atual e Total Parcelas para compras parceladas."
          action={rows.length ? <Badge tone="primary">Total {brl(total)}</Badge> : undefined}
        />
        {!rows.length ? (
          <EmptyState
            title="Nada para revisar ainda"
            message="Cole o texto acima e clique em Organizar e pré-visualizar, ou use Ler PDF / .xlsx."
          />
        ) : (
          <>
            <div className="card-body" style={{ paddingBottom: 0 }}>
              <div className="toolbar" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 13 }}>Vai cair na fatura:</strong>
                {billingSummary.map((item) => (
                  <Badge key={`${item.year}-${item.month}`} tone="primary">
                    {String(item.month).padStart(2, '0')}/{item.year} · {item.count} lançamentos · {brl(item.total)}
                  </Badge>
                ))}
              </div>
            </div>
            {result?.catalogs && (
              <div className="card-body" style={{ paddingTop: 0 }}>
                <div className="toolbar" style={{ marginBottom: 16 }}>
                  <Badge tone="primary">Catálogos que serão cadastrados no seu usuário</Badge>
                  {result.catalogs.categories.length > 0 && <Badge tone="success">+ {result.catalogs.categories.length} categorias</Badge>}
                  {result.catalogs.subcategories.length > 0 && <Badge tone="success">+ {result.catalogs.subcategories.length} subcategorias</Badge>}
                  {result.catalogs.people.length > 0 && <Badge tone="success">+ {result.catalogs.people.length} pessoas</Badge>}
                  {result.catalogs.cards.length > 0 && <Badge tone="success">+ {result.catalogs.cards.length} cartões</Badge>}
                  {result.catalogs.payment_methods.length > 0 && <Badge tone="success">+ {result.catalogs.payment_methods.length} formas de pagamento</Badge>}
                  {result.catalogs.accounts.length > 0 && <Badge tone="success">+ {result.catalogs.accounts.length} contas</Badge>}
                  {result.catalogs.statuses.length > 0 && <Badge tone="success">+ {result.catalogs.statuses.length} status</Badge>}
                </div>
              </div>
            )}
            <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Fatura</th>
                  <th>Descrição</th>
                  <th>Valor</th>
                  <th>Forma Pagto</th>
                  <th>Categoria</th>
                  <th>Subcategoria</th>
                  <th>Conta</th>
                  <th>Cartão</th>
                  <th>Pessoa</th>
                  <th>Status</th>
                  <th>Parcela</th>
                  <th>Total Parc</th>
                  <th>Vlr Total</th>
                  <th>Tag</th>
                  <th>Obs</th>
                  <th style={{ width: 48 }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <input
                        className="input"
                        type="date"
                        style={{ minWidth: 140 }}
                        value={row.date}
                        onChange={(event) => updateRow(row.id, { date: event.target.value })}
                      />
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <Badge tone="primary">{String(row.month_payment).padStart(2, '0')}/{row.year_payment}</Badge>
                    </td>
                    <td>
                      <input
                        className="input"
                        style={{ minWidth: 220 }}
                        value={row.description}
                        onChange={(event) => updateRow(row.id, { description: event.target.value })}
                      />
                    </td>
                    <td className="num">
                      <input
                        className="input"
                        style={{ minWidth: 110, textAlign: 'right' }}
                        value={numberInput(row.amount)}
                        onChange={(event) => updateRow(row.id, { amount: Math.abs(parseNumber(event.target.value)) })}
                      />
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ minWidth: 140 }}
                        value={row.payment_method_id || ''}
                        onChange={(event) => updateRow(row.id, { payment_method_id: event.target.value })}
                      >
                        <option value="">—</option>
                        {activePayments.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ minWidth: 150 }}
                        value={row.category_id || ''}
                        onChange={(event) => updateRow(row.id, { category_id: event.target.value })}
                      >
                        <option value="">—</option>
                        {activeCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ minWidth: 150 }}
                        value={row.subcategory_id || ''}
                        onChange={(event) => updateRow(row.id, { subcategory_id: event.target.value })}
                        disabled={!row.category_id}
                      >
                        <option value="">—</option>
                        {data.subcategories
                          .filter((s) => s.category_id === row.category_id)
                          .map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ minWidth: 130 }}
                        value={row.account_id || ''}
                        onChange={(event) => updateRow(row.id, { account_id: event.target.value })}
                      >
                        <option value="">—</option>
                        {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ minWidth: 130 }}
                        value={row.card_id || ''}
                        onChange={(event) => updateRow(row.id, { card_id: event.target.value })}
                      >
                        <option value="">—</option>
                        {activeCards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ minWidth: 130 }}
                        value={row.person_id || ''}
                        onChange={(event) => updateRow(row.id, { person_id: event.target.value })}
                      >
                        <option value="">—</option>
                        {activePeople.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ flex: 1 }}>{statusNames.get(row.status_id) ?? '—'}</span>
                        <IconButton
                          label="Alterar status"
                          onClick={() => openStatusModal(row)}
                        >
                          <MoreHorizontal size={14} />
                        </IconButton>
                      </div>
                    </td>
                    <td className="num">
                      <input
                        className="input"
                        type="number"
                        min="1"
                        style={{ width: 70, textAlign: 'center' }}
                        value={row.installment ?? ''}
                        onChange={(event) => updateRow(row.id, { installment: event.target.value ? Number(event.target.value) : null })}
                        placeholder="1"
                      />
                    </td>
                    <td className="num">
                      <input
                        className="input"
                        type="number"
                        min="1"
                        style={{ width: 70, textAlign: 'center' }}
                        value={row.total_installments ?? ''}
                        onChange={(event) => updateRow(row.id, { total_installments: event.target.value ? Number(event.target.value) : null })}
                        placeholder="1"
                      />
                    </td>
                    <td className="num">
                      <input
                        className="input"
                        style={{ minWidth: 100, textAlign: 'right' }}
                        value={row.total_amount != null ? numberInput(row.total_amount) : ''}
                        onChange={(event) => updateRow(row.id, { total_amount: event.target.value ? parseNumber(event.target.value) : null })}
                        placeholder="auto"
                      />
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ minWidth: 100 }}
                        value={row.tag_id || ''}
                        onChange={(event) => updateRow(row.id, { tag_id: event.target.value })}
                      >
                        <option value="">—</option>
                        {data.tags.map((t) => <option key={t.id} value={t.id}>{t.group_name} · {t.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <input
                        className="input"
                        style={{ minWidth: 140 }}
                        value={row.notes ?? ''}
                        onChange={(event) => updateRow(row.id, { notes: event.target.value })}
                        placeholder="—"
                      />
                    </td>
                    <td>
                      <IconButton
                        label={`Descartar lançamento ${row.description}`}
                        onClick={() => setRows((previous) => previous.filter((item) => item.id !== row.id))}
                        className="danger"
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>

            <Modal open={!!statusModalRow} onClose={closeStatusModal} title="Alterar status do lançamento">
              {statusModalRow && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--text-muted)' }}>
                    {statusModalRow.description} · {brl(statusModalRow.amount)} · {statusModalRow.date}
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
                    {activeStatuses.map((st) => (
                      <Button
                        key={st.id}
                        variant={statusModalRow.status_id === st.id ? 'primary' : 'ghost'}
                        onClick={() => confirmStatusChange(statusModalRow, st.id)}
                      >
                        {st.name}
                      </Button>
                    ))}
                    <Button variant="ghost" onClick={() => confirmStatusChange(statusModalRow, null)}>
                      Limpar
                    </Button>
                  </div>
                </div>
              )}
            </Modal>

            {result?.meta?.warnings && result.meta.warnings.length > 0 && (
              <div className="card-body" style={{ marginTop: 12, padding: 12, background: 'var(--warn-bg)', borderRadius: 8, border: '1px solid var(--warn-border)' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--warn-color)' }} />
                  <div>
                    <strong>Avisos:</strong>
                    <ul style={{ margin: '8px 0 0 18px', fontSize: 13, color: 'var(--warn-color)' }}>
                      {result.meta.warnings.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            <div className="card-body" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Button variant="ghost" onClick={() => { setRows([]); setResult(null) }}>Descartar</Button>
              <Button variant="primary" onClick={() => void confirm()} disabled={busy}>
                <Check size={16} /> Confirmar {rows.length} lançamentos
              </Button>
            </div>
          </>
        )}
      </Card>
    </>
  )
}