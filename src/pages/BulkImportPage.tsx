import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, FileText, Sparkles, Trash2, WandSparkles } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Badge, Button, Card, CardHead, EmptyState, Field, IconButton } from '../components/ui'
import { useToast } from '../components/Toast'
import { brl, numberInput, parseNumber } from '../lib/format'
import { parseBulkText, type BulkImportResult } from '../lib/bulkImport'
import { parsePdfFile } from '../lib/pdfImport'
import type { Database, TableName, Transaction } from '../types'

type Kind = 'despesa' | 'receita'

const EXAMPLE = `data\tdescricao\tvalor\tcategoria\tforma_pagamento
12/11/2026\tEnergia elétrica\t-238,90\tMoradia\tPix
13/11/2026\tSupermercado\t-412,35\tMercado\tDébito
15/11/2026\tSalário\t5200,00\tReceitas\tPix`

export function BulkImportPage() {
  const { data, saveMany } = useData()
  const notify = useToast()
  const navigate = useNavigate()
  const pdfRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [kind, setKind] = useState<Kind>('despesa')
  const [result, setResult] = useState<BulkImportResult | null>(null)
  const [rows, setRows] = useState<Transaction[]>([])
  const [busy, setBusy] = useState(false)
  const [pdfName, setPdfName] = useState<string | null>(null)

  const total = useMemo(() => rows.reduce((sum, row) => sum + row.amount, 0), [rows])
  const categoryNames = useMemo(
    () => new Map(data.categories.map((item) => [item.id, item.name])),
    [data.categories],
  )

  const preview = (source = text) => {
    const parsed = parseBulkText(source, data, { kind })
    setResult(parsed)
    setRows(parsed.rows)
    if (!parsed.rows.length) notify('Nenhum lançamento reconhecido. Confira o formato do texto.', true)
  }

  const readPdf = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const parsed = await parsePdfFile(file, data, kind)
      setText(parsed.text)
      setPdfName(file.name)
      setResult(parsed.result)
      setRows(parsed.result.rows)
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

  const updateRow = (id: string, patch: Partial<Transaction>) => {
    setRows((previous) =>
      previous.map((row) => {
        if (row.id !== id) return row
        const next = { ...row, ...patch }
        if (patch.date) {
          next.month_payment = Number(patch.date.slice(5, 7)) || row.month_payment
          next.year_payment = Number(patch.date.slice(0, 4)) || row.year_payment
        }
        if (patch.category_id && patch.category_id !== row.category_id) next.subcategory_id = ''
        return next
      }),
    )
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
      await saveMany('transactions', rows)
      notify(`${rows.length} lançamentos importados com sucesso.`)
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
          <p className="page-subtitle">Cole o texto da IA ou leia um PDF. Nada é salvo sem sua confirmação.</p>
        </div>
        <div className="page-actions">
          <Button variant="ghost" onClick={() => { setText(EXAMPLE); preview(EXAMPLE) }}><Sparkles size={16} /> Ver exemplo</Button>
          <Button onClick={() => pdfRef.current?.click()} disabled={busy}><FileText size={16} /> Ler PDF da fatura</Button>
          <input
            ref={pdfRef}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(event) => void readPdf(event.target.files?.[0])}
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
            <span className="inline-note">O processamento do PDF acontece no seu navegador; nada é enviado para serviços externos.</span>
          </div>
        </div>
      </Card>

      <Card style={{ marginTop: 18 }}>
        <CardHead
          title="Prévia dos lançamentos"
          hint="Você pode ajustar data, descrição, valor e categoria antes de confirmar."
          action={rows.length ? <Badge tone="primary">Total {brl(total)}</Badge> : undefined}
        />
        {!rows.length ? (
          <EmptyState
            title="Nada para revisar ainda"
            message="Cole o texto acima e clique em Organizar e pré-visualizar."
          />
        ) : (
          <>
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
                  <th>Descrição</th>
                  <th>Valor</th>
                  <th>Categoria</th>
                  <th>Status</th>
                  <th>Ações</th>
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
                        style={{ minWidth: 150 }}
                        value={row.category_id}
                        onChange={(event) => updateRow(row.id, { category_id: event.target.value })}
                      >
                        {data.categories.filter((item) => item.active).map((item) => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                        {!categoryNames.has(row.category_id) && <option value={row.category_id}>Categoria padrão</option>}
                      </select>
                    </td>
                    <td>{data.statuses.find((item) => item.id === row.status_id)?.name ?? '—'}</td>
                    <td>
                      <IconButton label={`Descartar lançamento ${row.description}`} onClick={() => setRows((previous) => previous.filter((item) => item.id !== row.id))}>
                        <Trash2 size={14} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
        {!!rows.length && (
          <div className="card-body" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <Button variant="ghost" onClick={() => { setRows([]); setResult(null) }}>Descartar</Button>
            <Button variant="primary" onClick={() => void confirm()} disabled={busy}>
              <Check size={16} /> Confirmar {rows.length} lançamentos
            </Button>
          </div>
        )}
      </Card>
    </>
  )
}
