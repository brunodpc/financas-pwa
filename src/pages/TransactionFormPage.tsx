import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Save, Sparkles } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Badge, Button, Card, CardHead, EmptyState, Field } from '../components/ui'
import { useToast } from '../components/Toast'
import { brl, dateToInput, monthName, newId, numberInput, parseNumber } from '../lib/format'
import { calculateBillingMonth } from '../lib/bulkImport'
import type { Transaction } from '../types'

type AppData = ReturnType<typeof useData>['data']
type Kind = 'despesa' | 'receita'

const normalize = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')

const findValid = (items: Array<{ id: string }>, id?: string | null) =>
  id && items.some((item) => item.id === id) ? id : ''

/** IDs padrão que realmente existem nos catálogos do usuário (evita PAY001/CAT001 inexistentes no Supabase). */
function defaultIds(data: AppData, kind: Kind) {
  const activeCats = data.categories.filter((c) => c.active)
  return {
    payment_method_id:
      findValid(data.payment_methods, 'PAY001') ||
      data.payment_methods.find((p) => /^pix$/i.test(p.name))?.id ||
      data.payment_methods[0]?.id ||
      '',
    category_id:
      kind === 'receita'
        ? findValid(activeCats, 'CAT011') ||
          activeCats.find((c) => /receita|sal[aá]rio|renda/i.test(c.name))?.id ||
          activeCats[0]?.id ||
          ''
        : findValid(activeCats, 'CAT001') || activeCats[0]?.id || '',
    account_id: findValid(data.accounts, 'ACC002') || data.accounts[0]?.id || '',
    person_id: findValid(data.people, 'PES001') || data.people[0]?.id || '',
    status_id:
      kind === 'receita'
        ? findValid(data.statuses, 'ST003') ||
          data.statuses.find((s) => /^recebido$/i.test(s.name))?.id ||
          data.statuses[0]?.id ||
          ''
        : findValid(data.statuses, 'ST001') ||
          data.statuses.find((s) => /^pago$/i.test(s.name))?.id ||
          data.statuses[0]?.id ||
          '',
  }
}

/** Mês/ano de pagamento pela regra de fechamento do cartão; sem cartão, mês/ano da data. */
function billingFromCard(data: AppData, date: string, cardId: string) {
  const card = data.cards.find((item) => item.id === cardId)
  const billing = card?.closing_day
    ? calculateBillingMonth(date, card.closing_day)
    : { month: Number(date.slice(5, 7)), year: Number(date.slice(0, 4)) }
  return billing.month && billing.year
    ? { month_payment: billing.month, year_payment: billing.year }
    : {}
}

function makeInitial(existing: Transaction | undefined, data: AppData, kind: Kind): Transaction {
  const today = dateToInput(new Date())
  const datePart = existing?.date ?? today
  const defaults = defaultIds(data, kind)
  const initialBilling = existing
    ? { month_payment: existing.month_payment, year_payment: existing.year_payment }
    : billingFromCard(data, datePart, '')
  return {
    id: existing?.id ?? newId('TXN'),
    date: datePart,
    description: existing?.description ?? '',
    amount: existing?.amount ?? 0,
    payment_method_id: existing
      ? findValid(data.payment_methods, existing.payment_method_id)
      : defaults.payment_method_id,
    category_id: existing
      ? findValid(data.categories, existing.category_id)
      : defaults.category_id,
    subcategory_id: existing?.subcategory_id ?? '',
    card_id: existing?.card_id ?? '',
    account_id: existing
      ? findValid(data.accounts, existing.account_id)
      : defaults.account_id,
    person_id: existing
      ? findValid(data.people, existing.person_id)
      : defaults.person_id,
    status_id: existing
      ? findValid(data.statuses, existing.status_id)
      : defaults.status_id,
    installment: existing?.installment ?? null,
    total_installments: existing?.total_installments ?? null,
    total_amount: existing?.total_amount ?? null,
    month_payment: initialBilling.month_payment ?? Number(datePart.slice(5, 7)),
    year_payment: initialBilling.year_payment ?? Number(datePart.slice(0, 4)),
    tag_id: existing?.tag_id ?? '',
    notes: existing?.notes ?? '',
    series_id: existing?.series_id ?? null,
    created_at: existing?.created_at ?? new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
}

export function TransactionFormPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const notify = useToast()
  const { data, save, saveMany } = useData()
  const existing = id ? data.transactions.find((transaction) => transaction.id === id) : undefined
  const [kind, setKind] = useState<Kind>(() =>
    existing && (existing.category_id === 'CAT011' || data.categories.find((c) => c.id === existing.category_id)?.name === 'Receitas')
      ? 'receita'
      : 'despesa',
  )
  const [form, setForm] = useState<Transaction>(() => makeInitial(existing, data, kind))
  const [amountText, setAmountText] = useState(() => numberInput(existing?.amount ?? 0))
  const [busy, setBusy] = useState(false)
  const categoryTouched = useRef(Boolean(existing))

  const subcategories = useMemo(
    () => data.subcategories.filter((item) => item.category_id === form.category_id && item.active),
    [data.subcategories, form.category_id],
  )

  const paymentName = data.payment_methods.find((item) => item.id === form.payment_method_id)?.name ?? ''
  const usesCard = /cart[aã]o|cr[eé]dito/i.test(paymentName) || Boolean(form.card_id)
  const selectedCard = data.cards.find((item) => item.id === form.card_id)
  const totalInstallments = Number(form.total_installments ?? 1)
  const computedTotal = form.amount * (totalInstallments > 1 ? totalInstallments : 1)

  // Enquanto os catálogos carregam de forma assíncrona, completa defaults inválidos sem sobrescrever escolhas válidas.
  useEffect(() => {
    if (existing) return
    const defaults = defaultIds(data, kind)
    setForm((current) => {
      const next = { ...current }
      if (!data.payment_methods.some((p) => p.id === current.payment_method_id)) {
        next.payment_method_id = defaults.payment_method_id
      }
      if (!data.categories.some((c) => c.id === current.category_id && c.active)) {
        next.category_id = defaults.category_id
      }
      if (
        current.subcategory_id &&
        !data.subcategories.some((s) => s.id === current.subcategory_id && s.category_id === next.category_id)
      ) {
        next.subcategory_id = ''
      }
      if (!data.accounts.some((a) => a.id === current.account_id)) next.account_id = defaults.account_id
      if (!data.people.some((p) => p.id === current.person_id)) next.person_id = defaults.person_id
      if (!data.statuses.some((s) => s.id === current.status_id)) next.status_id = defaults.status_id
      if (next.card_id) {
        const card = data.cards.find((c) => c.id === next.card_id)
        if (card?.closing_day) {
          const billing = calculateBillingMonth(current.date, card.closing_day)
          next.month_payment = billing.month
          next.year_payment = billing.year
        }
      }
      return next
    })
  }, [data, kind, existing])

  const findTag = (description: string) => {
    const normalized = normalize(description)
    if (!normalized) return null
    return (
      data.tags.find((tag) => {
        try {
          return new RegExp(normalize(tag.pattern), 'i').test(normalized)
        } catch {
          return false
        }
      }) ?? null
    )
  }

  const matchedTag = useMemo(() => findTag(form.description), [data.tags, form.description])

  if (id && !existing) {
    return (
      <EmptyState
        title="Lançamento não encontrado"
        message="O registro pode ter sido excluído ou não está mais disponível."
        action={<Button onClick={() => navigate('/lancamentos')}>Voltar</Button>}
      />
    )
  }

  const patch = (values: Partial<Transaction>) => setForm((current) => ({ ...current, ...values }))

  const changeKind = (next: Kind) => {
    setKind(next)
    categoryTouched.current = true
    const defaults = defaultIds(data, next)
    patch({
      category_id: defaults.category_id,
      subcategory_id: '',
      status_id: defaults.status_id,
    })
  }

  const changeDescription = (value: string) => {
    const tag = findTag(value)
    patch({
      description: value,
      tag_id: tag && tag.id !== form.tag_id ? tag.id : form.tag_id,
      category_id:
        !categoryTouched.current && tag?.group_name
          ? (data.categories.find((item) => normalize(item.name) === normalize(tag.group_name))?.id ?? form.category_id)
          : form.category_id,
      subcategory_id: !categoryTouched.current && tag?.group_name ? '' : form.subcategory_id,
    })
  }

  // Mês/ano de pagamento conforme o fechamento do cartão; sem cartão, o mês da compra.
  const billingFor = (date: string, cardId: string) => billingFromCard(data, date, cardId)

  const changeDate = (value: string) => {
    patch({ date: value, ...billingFor(value, form.card_id) })
  }

  const submit = async () => {
    if (!form.description.trim()) {
      notify('Informe uma descrição.', true)
      return
    }
    if (form.amount <= 0) {
      notify('Informe um valor maior que zero.', true)
      return
    }
    if (!form.category_id) {
      notify('Selecione uma categoria.', true)
      return
    }
    setBusy(true)
    try {
      const timestamp = new Date().toISOString()
      const base: Transaction = {
        ...form,
        description: form.description.trim(),
        amount: Math.abs(form.amount),
        month_payment: Number(form.month_payment),
        year_payment: Number(form.year_payment),
        installment: totalInstallments > 1 ? 1 : null,
        total_installments: totalInstallments > 1 ? totalInstallments : null,
        total_amount: totalInstallments > 1 ? computedTotal : null,
        created_at: existing?.created_at ?? timestamp,
        updated_at: timestamp,
      }

      if (!existing && totalInstallments > 1) {
        const seriesId = newId('SER')
        const day = Number(base.date.slice(8, 10)) || 1
        const installments = Array.from({ length: totalInstallments }, (_, index) => {
          const absoluteMonth = base.month_payment + index
          const year = base.year_payment + Math.floor((absoluteMonth - 1) / 12)
          const month = ((absoluteMonth - 1) % 12) + 1
          const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          return {
            ...base,
            id: newId('TXN'),
            description: `${base.description} (${index + 1}/${totalInstallments})`,
            date,
            month_payment: month,
            year_payment: year,
            installment: index + 1,
            status_id: index === 0 ? base.status_id : 'ST005',
            series_id: seriesId,
          }
        })
        await saveMany('transactions', installments)
        notify(`${totalInstallments} parcelas criadas com sucesso.`)
      } else {
        await save('transactions', base)
        notify(existing ? 'Lançamento atualizado.' : 'Lançamento registrado.')
      }
      navigate('/lancamentos')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao salvar.', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{existing ? 'Editar' : 'Novo registro'}</div>
          <h1 className="page-title">{existing ? 'Editar lançamento' : 'Registrar lançamento'}</h1>
          <p className="page-subtitle">
            Preencha os campos abaixo. O valor pode ser digitado com vírgula (ex.: 123,45).
          </p>
        </div>
        <div className="page-actions">
          <Button variant="ghost" onClick={() => navigate(-1)}><ArrowLeft size={16} /> Voltar</Button>
          {existing?.series_id && <Badge tone="primary">Parcela da série</Badge>}
        </div>
      </div>

      <Card>
        <CardHead title="Dados do lançamento" hint="Campos com * são obrigatórios" />
        <div className="card-body">
          <div className="row" style={{ margin: '12px 0 20px' }}>
            <div className="segmented">
              <button className={kind === 'despesa' ? 'active' : ''} onClick={() => changeKind('despesa')} type="button">Despesa</button>
              <button className={kind === 'receita' ? 'active' : ''} onClick={() => changeKind('receita')} type="button">Receita</button>
            </div>
            {matchedTag && (
              <Badge tone="primary"><Sparkles size={12} /> Tag sugerida: {matchedTag.name}</Badge>
            )}
          </div>

          <div className="form-grid">
            <Field label="Data *">
              <input className="input" type="date" value={form.date} onChange={(event) => changeDate(event.target.value)} />
            </Field>
            <Field label="Valor *">
              <input
                className="input"
                inputMode="decimal"
                placeholder="0,00"
                value={amountText}
                onChange={(event) => {
                  const text = event.target.value
                  setAmountText(text)
                  patch({ amount: parseNumber(text) })
                }}
                onBlur={() => setAmountText(numberInput(form.amount))}
              />
            </Field>
            <Field label="Descrição *" full hint="Ao digitar, tags são detectadas automaticamente pelas regras cadastradas.">
              <input className="input" value={form.description} placeholder="Ex.: Mercado Natural" onChange={(event) => changeDescription(event.target.value)} />
            </Field>
            <Field label="Categoria *">
              <select
                className="select"
                value={form.category_id}
                onChange={(event) => {
                  categoryTouched.current = true
                  patch({ category_id: event.target.value, subcategory_id: '' })
                }}
              >
                {data.categories.filter((item) => item.active).map((item) => (
                  <option key={item.id} value={item.id}>{item.icon} {item.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Subcategoria">
              <select className="select" value={form.subcategory_id} onChange={(event) => patch({ subcategory_id: event.target.value })}>
                <option value="">Nenhuma</option>
                {subcategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Forma de pagamento">
              <select
                className="select"
                value={form.payment_method_id}
                onChange={(event) => {
                  const method = data.payment_methods.find((item) => item.id === event.target.value)
                  const cardId = method && /cart[aã]o|cr[eé]dito/i.test(method.name) ? form.card_id : ''
                  patch({
                    payment_method_id: event.target.value,
                    card_id: cardId,
                    ...billingFor(form.date, cardId),
                  })
                }}
              >
                {data.payment_methods.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Conta">
              <select className="select" value={form.account_id} onChange={(event) => patch({ account_id: event.target.value })}>
                {data.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            {usesCard && (
              <Field label="Cartão">
                <select
                  className="select"
                  value={form.card_id}
                  onChange={(event) => {
                    const card = data.cards.find((item) => item.id === event.target.value)
                    patch({
                      card_id: event.target.value,
                      account_id: card?.account_id ?? form.account_id,
                      ...billingFor(form.date, event.target.value),
                    })
                  }}
                >
                  <option value="">Selecione</option>
                  {data.cards.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Pessoa">
              <select className="select" value={form.person_id} onChange={(event) => patch({ person_id: event.target.value })}>
                {data.people.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Status">
              <select className="select" value={form.status_id} onChange={(event) => patch({ status_id: event.target.value })}>
                {data.statuses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field
              label="Fatura (mês/ano de pagamento)"
              hint={
                selectedCard?.closing_day
                  ? `Automático: ${selectedCard.name} fecha dia ${selectedCard.closing_day}. Compras antes do fechamento caem no mês da compra; no dia ou depois, no mês seguinte.`
                  : 'Automático: escolha a forma de pagamento Crédito e o cartão para calcular pelo dia de fechamento. Sem cartão, usa o mês/ano da data.'
              }
              full
            >
              <div
                className="input"
                data-testid="billing-display"
                aria-live="polite"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  background: 'var(--surface-2)',
                  fontWeight: 700,
                  cursor: 'default',
                }}
              >
                <span>
                  {String(form.month_payment).padStart(2, '0')}/{form.year_payment}
                  {' · '}
                  {monthName(form.month_payment)} de {form.year_payment}
                </span>
                <Badge tone="primary">Automático pelo fechamento</Badge>
              </div>
            </Field>
            <Field label="Parcelas" hint="Deixe 1 para lançamento único.">
              <select
                className="select"
                value={totalInstallments}
                onChange={(event) => patch({ total_installments: Number(event.target.value) })}
              >
                {Array.from({ length: 24 }, (_, index) => index + 1).map((item) => (
                  <option key={item} value={item}>{item}x</option>
                ))}
              </select>
            </Field>
            <Field label="Tag">
              <select className="select" value={form.tag_id} onChange={(event) => patch({ tag_id: event.target.value })}>
                <option value="">Sem tag</option>
                {data.tags.map((item) => <option key={item.id} value={item.id}>{item.group_name} · {item.name}</option>)}
              </select>
            </Field>
            <Field label="Observações" full>
              <textarea className="textarea" value={form.notes} onChange={(event) => patch({ notes: event.target.value })} placeholder="Detalhes opcionais" />
            </Field>
          </div>

          {totalInstallments > 1 && !existing && (
            <div className="card" style={{ marginTop: 18, background: 'var(--surface-2)', boxShadow: 'none' }}>
              <div className="card-body" style={{ padding: 16 }}>
                <strong style={{ fontSize: 13 }}>Parcelamento</strong>
                <p className="inline-note" style={{ margin: '6px 0 0' }}>
                  {totalInstallments} lançamentos serão criados, um por mês a partir de {String(form.month_payment).padStart(2, '0')}/{form.year_payment}, com valor de {brl(form.amount)} cada.
                  Total: {brl(computedTotal)}. Os demais ficam com status "Devendo".
                </p>
              </div>
            </div>
          )}

          {existing && existing.total_installments && (
            <p className="inline-note" style={{ marginTop: 18 }}>
              Este registro faz parte de uma série de {existing.total_installments} parcelas. A edição altera apenas esta parcela.
            </p>
          )}

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 22 }}>
            <Button variant="ghost" onClick={() => navigate(-1)} disabled={busy}>Cancelar</Button>
            <Button variant="primary" onClick={() => void submit()} disabled={busy}>
              <Save size={16} /> {busy ? 'Salvando...' : existing ? 'Salvar alterações' : 'Registrar'}
            </Button>
          </div>
        </div>
      </Card>
    </>
  )
}
