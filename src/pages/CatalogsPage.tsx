import { useMemo, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Badge, Button, Card, CardHead, ConfirmDialog, EmptyState, Field, IconButton, Modal } from '../components/ui'
import { useToast } from '../components/Toast'
import { newId } from '../lib/format'
import type { DataSet, TableName } from '../types'

type Value = string | number | boolean
type Row = Record<string, Value>
type FormValues = Record<string, string | boolean>

interface Option {
  value: string
  label: string
}

interface FieldDef {
  key: string
  label: string
  type?: 'text' | 'number' | 'color' | 'checkbox' | 'select'
  options?: (data: DataSet) => Option[]
  full?: boolean
}

interface CatalogDef {
  table: TableName
  label: string
  hint: string
  fields: FieldDef[]
  defaults: () => Row
}

const categoryOptions = (data: DataSet) => data.categories.map((item) => ({ value: item.id, label: item.name }))
const accountOptions = (data: DataSet) => data.accounts.map((item) => ({ value: item.id, label: item.name }))
const cardOptions = (data: DataSet) => data.cards.map((item) => ({ value: item.id, label: item.name }))
const subcategoryOptions = (data: DataSet) => data.subcategories.map((item) => ({ value: item.id, label: `${item.category_id} · ${item.name}` }))
const catalogs: CatalogDef[] = [
  {
    table: 'categories',
    label: 'Categorias',
    hint: 'Usadas nos lançamentos e nas regras do resumo.',
    fields: [
      { key: 'name', label: 'Nome' },
      { key: 'color', label: 'Cor', type: 'color' },
      { key: 'icon', label: 'Ícone' },
      { key: 'active', label: 'Ativa', type: 'checkbox' },
    ],
    defaults: () => ({ name: '', color: '#6366f1', icon: '📌', active: true }),
  },
  {
    table: 'subcategories',
    label: 'Subcategorias',
    hint: 'Composição das categorias, usada nos gastos fixos e variáveis.',
    fields: [
      { key: 'category_id', label: 'Categoria', type: 'select', options: categoryOptions },
      { key: 'name', label: 'Nome' },
      { key: 'active', label: 'Ativa', type: 'checkbox' },
    ],
    defaults: () => ({ category_id: 'CAT001', name: '', active: true }),
  },
  {
    table: 'cards',
    label: 'Cartões',
    hint: 'Limite, fechamento e vencimento de cada cartão.',
    fields: [
      { key: 'name', label: 'Nome' },
      { key: 'account_id', label: 'Conta', type: 'select', options: accountOptions },
      { key: 'limit_amount', label: 'Limite (R$)', type: 'number' },
      { key: 'closing_day', label: 'Fechamento (dia)', type: 'number' },
      { key: 'due_day', label: 'Vencimento (dia)', type: 'number' },
      { key: 'active', label: 'Ativo', type: 'checkbox' },
    ],
    defaults: () => ({ name: '', account_id: 'ACC001', limit_amount: 1000, closing_day: 5, due_day: 12, active: true }),
  },
  {
    table: 'accounts',
    label: 'Contas',
    hint: 'Carteira, contas bancárias e contas de cartão.',
    fields: [
      { key: 'name', label: 'Nome' },
      { key: 'type', label: 'Tipo' },
      { key: 'initial_balance', label: 'Saldo inicial (R$)', type: 'number' },
    ],
    defaults: () => ({ name: '', type: 'PIX', initial_balance: 0 }),
  },
  {
    table: 'people',
    label: 'Pessoas',
    hint: 'Quem usa ou divide cada gasto. Nomes fictícios no modo demo.',
    fields: [
      { key: 'name', label: 'Nome' },
      { key: 'relationship', label: 'Vínculo' },
      { key: 'active', label: 'Ativa', type: 'checkbox' },
    ],
    defaults: () => ({ name: '', relationship: 'Rateio', active: true }),
  },
  {
    table: 'payment_methods',
    label: 'Formas de pagamento',
    hint: 'Pix, cartões, dinheiro, transferências etc.',
    fields: [{ key: 'name', label: 'Nome' }],
    defaults: () => ({ name: '' }),
  },
  {
    table: 'statuses',
    label: 'Status',
    hint: 'Situações possíveis de um lançamento.',
    fields: [{ key: 'name', label: 'Nome' }],
    defaults: () => ({ name: '' }),
  },
  {
    table: 'tags',
    label: 'Tags e regras',
    hint: 'Expressões regulares usadas para sugerir categoria ao digitar a descrição.',
    fields: [
      { key: 'name', label: 'Tag' },
      { key: 'group_name', label: 'Grupo / categoria' },
      { key: 'pattern', label: 'Regex', full: true },
    ],
    defaults: () => ({ name: '', group_name: '', pattern: '' }),
  },
  {
    table: 'config',
    label: 'Config do resumo',
    hint: 'Define quais categorias compõem receitas, fixos, variáveis e investimentos.',
    fields: [
      { key: 'block', label: 'Bloco', type: 'select', options: () => ['Receitas', 'Fixos', 'Variavel', 'Investimento'].map((value) => ({ value, label: value })) },
      { key: 'res_id', label: 'ID resumo' },
      { key: 'show', label: 'Exibir', type: 'checkbox' },
      { key: 'category_id', label: 'Categoria', type: 'select', options: categoryOptions },
      { key: 'subcategory_id', label: 'Subcategoria', type: 'select', options: (data) => [{ value: '', label: 'Categoria inteira' }, ...subcategoryOptions(data)] },
      { key: 'name', label: 'Nome exibido' },
      { key: 'type', label: 'Tipo', type: 'select', options: () => [{ value: 'Categoria', label: 'Categoria' }, { value: 'Subcategoria', label: 'Subcategoria' }] },
      { key: 'card_id', label: 'Cartão', type: 'select', options: (data) => [{ value: '', label: 'Nenhum' }, ...cardOptions(data)] },
    ],
    defaults: () => ({ block: 'Fixos', res_id: '', show: true, category_id: 'CAT001', subcategory_id: '', name: '', type: 'Categoria', color: '', icon: '', card_id: '' }),
  },
  {
    table: 'savings',
    label: 'Cofrinhos',
    hint: 'Metas apresentadas no resumo.',
    fields: [
      { key: 'name', label: 'Nome' },
      { key: 'target', label: 'Meta (R$)', type: 'number' },
      { key: 'current', label: 'Atual (R$)', type: 'number' },
      { key: 'color', label: 'Cor', type: 'color' },
      { key: 'icon', label: 'Ícone' },
    ],
    defaults: () => ({ name: '', target: 1000, current: 0, color: '#34d399', icon: '🎯' }),
  },
]

function toFormValues(row: Row | undefined, def: CatalogDef): FormValues {
  const source = row ?? def.defaults()
  return Object.fromEntries(
    def.fields.map((field) => {
      const value = source[field.key] ?? ''
      return [field.key, field.type === 'checkbox' ? Boolean(value) : String(value)]
    }),
  )
}

function toRow(values: FormValues, def: CatalogDef): Row {
  const result: Row = {}
  for (const field of def.fields) {
    const value = values[field.key]
    if (field.type === 'checkbox') result[field.key] = Boolean(value)
    else if (field.type === 'number') result[field.key] = Number(value) || 0
    else result[field.key] = String(value ?? '')
  }
  return result
}

export function CatalogsPage() {
  const { data, save, remove } = useData()
  const notify = useToast()
  const [active, setActive] = useState<TableName>('categories')
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [values, setValues] = useState<FormValues>({})
  const [deleting, setDeleting] = useState<Row | null>(null)
  const [busy, setBusy] = useState(false)

  const def = catalogs.find((item) => item.table === active) ?? catalogs[0]
  const rows = useMemo(() => (data[active] as unknown as Row[]).sort((a, b) => String(a.id).localeCompare(String(b.id))), [data, active])

  const openForm = (row?: Row) => {
    setEditing(row ?? 'new')
    setValues(toFormValues(row, def))
  }

  const saveRow = async () => {
    setBusy(true)
    try {
      const base = editing === 'new' ? {} : (editing as Row)
      const row: Row = {
        ...base,
        ...toRow(values, def),
        id: String(base.id ?? newId(def.table.slice(0, 3).toUpperCase())),
      }
      await save(def.table, row as never)
      notify(editing === 'new' ? 'Registro criado.' : 'Registro atualizado.')
      setEditing(null)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao salvar.', true)
    } finally {
      setBusy(false)
    }
  }

  const deleteRow = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      await remove(def.table, String(deleting.id))
      notify('Registro excluído.')
      setDeleting(null)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao excluir.', true)
    } finally {
      setBusy(false)
    }
  }

  const display = (row: Row, field: FieldDef) => {
    const value = row[field.key]
    if (field.type === 'checkbox') return <Badge tone={value ? 'success' : 'default'}>{value ? 'Sim' : 'Não'}</Badge>
    if (field.type === 'color') return <span className="row" style={{ gap: 7 }}><i className="dot" style={{ background: String(value) }} />{String(value)}</span>
    if (field.type === 'select') return field.options?.(data).find((option) => option.value === String(value))?.label ?? String(value)
    return String(value ?? '—')
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Estrutura de dados</div>
          <h1 className="page-title">Catálogos</h1>
          <p className="page-subtitle">Cadastros e regras que alimentam os lançamentos e o resumo.</p>
        </div>
        <div className="page-actions">
          <Button variant="primary" onClick={() => openForm()}><Plus size={17} /> Novo registro</Button>
        </div>
      </div>

      <div className="tabs">
        {catalogs.map((item) => (
          <button key={item.table} className={item.table === active ? 'active' : ''} onClick={() => setActive(item.table)}>
            {item.label}
            <span style={{ opacity: 0.6, marginLeft: 6 }}>{data[item.table].length}</span>
          </button>
        ))}
      </div>

      <Card>
        <CardHead title={def.label} hint={def.hint} />
        <div className="card-body">
          {!rows.length ? (
            <EmptyState title="Nenhum registro" message="Cadastre o primeiro item deste catálogo." action={<Button variant="primary" onClick={() => openForm()}>Novo registro</Button>} />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    {def.fields.map((field) => <th key={field.key}>{field.label}</th>)}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={String(row.id)}>
                      <td style={{ color: 'var(--muted)', fontSize: 12 }}>{String(row.id)}</td>
                      {def.fields.map((field) => <td key={field.key}>{display(row, field)}</td>)}
                      <td>
                        <div className="table-actions">
                          <IconButton label="Editar" onClick={() => openForm(row)}><Pencil size={15} /></IconButton>
                          <IconButton label="Excluir" onClick={() => setDeleting(row)}><Trash2 size={15} /></IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? `Novo · ${def.label}` : `Editar · ${def.label}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancelar</Button>
            <Button variant="primary" onClick={() => void saveRow()} disabled={busy}>{busy ? 'Salvando...' : 'Salvar'}</Button>
          </>
        }
      >
        <div className="form-grid">
          {def.fields.map((field) => (
            <Field key={field.key} label={field.label} full={field.full}>
              {field.type === 'checkbox' ? (
                <select
                  className="select"
                  value={values[field.key] ? 'true' : 'false'}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value === 'true' }))}
                >
                  <option value="true">Sim</option>
                  <option value="false">Não</option>
                </select>
              ) : field.type === 'select' ? (
                <select
                  className="select"
                  value={String(values[field.key] ?? '')}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                >
                  {(field.options?.(data) ?? []).map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              ) : (
                <input
                  className="input"
                  type={field.type === 'color' ? 'color' : field.type === 'number' ? 'number' : 'text'}
                  value={String(values[field.key] ?? '')}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                />
              )}
            </Field>
          ))}
        </div>
        <p className="inline-note" style={{ marginTop: 18 }}>
          O identificador é gerado automaticamente e não pode ser alterado.
        </p>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Excluir registro?"
        message={`O registro "${String(deleting?.name ?? deleting?.id ?? '')}" será removido. Lançamentos que o utilizam podem perder a referência.`}
        onConfirm={() => void deleteRow()}
        onCancel={() => setDeleting(null)}
        busy={busy}
      />
    </>
  )
}
