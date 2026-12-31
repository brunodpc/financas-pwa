import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Save, Sparkles } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Badge, Button, Card, CardHead, EmptyState, Field } from '../components/ui'
import { useToast } from '../components/Toast'
import { brl, dateToInput, formatDate, monthName, newId, numberInput, parseNumber } from '../lib/format'
import { calculateBillingMonth } from '../lib/bulkImport'
import {
  buildInstallmentSchedule,
  listOngoingSeries,
  seriesBillingForInstallment,
} from '../lib/installments'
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
  const [attachedKey, setAttachedKey] = useState('')
  const [startInstallment, setStartInstallment] = useState(1)
  const [onlyStart, setOnlyStart] = useState(false)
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

  const ongoingSeries = useMemo(() => listOngoingSeries(data.transactions), [data.transactions])
  const attachedOption = useMemo(
    () => ongoingSeries.find((item) => item.key === attachedKey) ?? null,
    [ongoingSeries, attachedKey],
  )

  const futureStatusId =
    data.statuses.find((s) => /^devendo$/i.test(s.name))?.id ||
    data.statuses.find((s) => /pendente/i.test(s.name))?.id ||
    findValid(data.statuses, 'ST005') ||
    defaultIds(data, 'despesa').status_id ||
    form.status_id

  const schedulePreview = useMemo(() => {
    if (existing || totalInstallments <= 1) return { rows: [] as Transaction[], skipped: 0 }
    return buildInstallmentSchedule({
      base: { ...form },
      totalInstallments,
      startInstallment,
      onlyStart,
      existing: data.transactions,
      attachedSeries: attachedOption?.series ?? null,
      futureStatusId,
      nowIso: '',
      makeId: (prefix) => `${prefix}_preview`,
    })
  }, [existing, totalInstallments, form, startInstallment, onlyStart, data.transactions, attachedOption, futureStatusId])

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

  const changeTotalInstallments = (nextTotal: number) => {
    if (attachedOption && nextTotal !== attachedOption.total) {
      setAttachedKey('')
    }
    if (startInstallment > nextTotal) setStartInstallment(1)
    patch({ total_installments: nextTotal })
  }

  const selectAttachedSeries = (key: string) => {
    if (!key) {
      setAttachedKey('')
      setStartInstallment(1)
      setOnlyStart(false)
      return
    }
    const option = ongoingSeries.find((item) => item.key === key)
    if (!option) return
    const ref = option.last
    const card = data.cards.find((item) => item.id === ref.card_id)
    const methodName = data.payment_methods.find((item) => item.id === ref.payment_method_id)?.name ?? ''
    const paymentMethodId =
      ref.card_id && !/cart[aã]o|cr[eé]dito/i.test(methodName)
        ? (data.payment_methods.find((item) => /cart[aã]o|cr[eé]dito/i.test(item.name))?.id ?? ref.payment_method_id)
        : ref.payment_method_id
    const categoryId = findValid(data.categories, ref.category_id) || defaultIds(data, 'despesa').category_id
    const subcategoryId = data.subcategories.some(
      (item) => item.id === ref.subcategory_id && item.category_id === categoryId,
    )
      ? ref.subcategory_id
      : ''
    const amount = Math.abs(ref.amount)
    categoryTouched.current = true
    setAttachedKey(key)
    setStartInstallment(option.suggestedNext)
    setOnlyStart(true)
    patch({
      description: option.cleanDescription,
      amount,
      payment_method_id: paymentMethodId,
      category_id: categoryId,
      subcategory_id: subcategoryId,
      card_id: ref.card_id || '',
      account_id: ref.account_id || card?.account_id || form.account_id,
      person_id: findValid(data.people, ref.person_id) || form.person_id,
      tag_id: ref.tag_id || form.tag_id,
      total_installments: option.total,
      total_amount: amount * option.total,
      ...billingFor(form.date, ref.card_id || ''),
    })
    setAmountText(numberInput(amount))
    setKind(data.categories.find((item) => item.id === categoryId)?.name === 'Receitas' ? 'receita' : 'despesa')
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
        installment: existing ? existing.installment : totalInstallments > 1 ? startInstallment : null,
        total_installments: existing ? existing.total_installments : totalInstallments > 1 ? totalInstallments : null,
        total_amount: existing
          ? existing.total_amount
          : totalInstallments > 1
            ? Math.abs(form.amount) * totalInstallments
            : null,
        created_at: existing?.created_at ?? timestamp,
        updated_at: timestamp,
      }

      if (!existing && totalInstallments > 1) {
        const { rows, skipped } = buildInstallmentSchedule({
          base,
          totalInstallments,
          startInstallment,
          onlyStart,
          existing: data.transactions,
          attachedSeries: attachedOption?.series ?? null,
          futureStatusId,
          nowIso: timestamp,
          makeId: newId,
        })
        if (!rows.length) {
          notify('A parcela selecionada já está lançada. Escolha outra parcela.', true)
          return
        }
        await saveMany('transactions', rows)
        const skippedNote = skipped > 0 ? ` (${skipped} já existente(s) ignorada(s)).` : ''
        notify(
          rows.length === 1
            ? `Parcela ${rows[0].installment}/${totalInstallments} registrada com sucesso.${skippedNote}`
            : `${rows.length} parcelas criadas com sucesso.${skippedNote}`,
        )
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

  const startOptions = attachedOption
    ? (attachedOption.missing.includes(startInstallment)
        ? attachedOption.missing
        : [...attachedOption.missing, startInstallment].sort((a, b) => a - b))
    : Array.from({ length: totalInstallments }, (_, index) => index + 1)

  const firstPlanned = schedulePreview.rows[0]
  const lastPlanned = schedulePreview.rows[schedulePreview.rows.length - 1]
  const fallbackSeriesBilling = attachedOption
    ? seriesBillingForInstallment(attachedOption.series, startInstallment)
    : null
  const displayMonth = firstPlanned
    ? firstPlanned.month_payment
    : (fallbackSeriesBilling?.month ?? form.month_payment)
  const displayYear = firstPlanned
    ? firstPlanned.year_payment
    : (fallbackSeriesBilling?.year ?? form.year_payment)
  const statusLabel = (statusId: string) =>
    data.statuses.find((s) => s.id === statusId)?.name ?? 'definido'
  const formatFatura = (month: number, year: number) => `${String(month).padStart(2, '0')}/${year}`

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
                !existing && totalInstallments > 1
                  ? attachedOption
                    ? `Informativo: fatura da parcela ${firstPlanned?.installment ?? startInstallment}/${totalInstallments} seguindo o cronograma do parcelamento anexado.`
                    : `Informativo: fatura da parcela ${startInstallment}/${totalInstallments} pela data e pelo fechamento${selectedCard ? ` de ${selectedCard.name} (dia ${selectedCard.closing_day})` : ' (sem cartão: mês da data)'}.`
                  : selectedCard?.closing_day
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
                  {String(displayMonth).padStart(2, '0')}/{displayYear}
                  {' · '}
                  {monthName(displayMonth)} de {displayYear}
                  {!existing && totalInstallments > 1 && (firstPlanned || startInstallment > 1) && (
                    <span style={{ fontWeight: 400, opacity: 0.8 }}>
                      {` (parcela ${firstPlanned?.installment ?? startInstallment}/${totalInstallments})`}
                    </span>
                  )}
                </span>
                <Badge tone="primary">Informativo · automático</Badge>
              </div>
            </Field>
            <Field label="Parcelas" hint="Deixe 1 para lançamento único.">
              <select
                className="select"
                value={totalInstallments}
                onChange={(event) => changeTotalInstallments(Number(event.target.value))}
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
            <div className="card" data-testid="installment-panel" style={{ marginTop: 18, background: 'var(--surface-2)', boxShadow: 'none' }}>
              <div className="card-body" style={{ padding: 16 }}>
                <strong style={{ fontSize: 13 }}>Parcelamento (novo ou em andamento)</strong>
                <div className="form-grid" style={{ marginTop: 12 }}>
                  <Field
                    label="Anexar a um parcelamento em andamento"
                    hint="Selecione uma compra que já tem parcelas lançadas para puxar os dados e anexar a próxima. Deixe em Nova compra para um parcelamento que ainda não está aqui."
                    full
                  >
                    <select
                      className="select"
                      data-testid="attach-series-select"
                      value={attachedKey}
                      onChange={(event) => selectAttachedSeries(event.target.value)}
                    >
                      <option value="">Nova compra parcelada (não anexar)</option>
                      {ongoingSeries.map((option) => {
                        const cardName = data.cards.find((c) => c.id === option.last.card_id)?.name ?? ''
                        const launched = option.total - option.missing.length
                        return (
                          <option key={option.key} value={option.key}>
                            {option.cleanDescription}
                            {cardName ? ` · ${cardName}` : ''}
                            {` · ${brl(Math.abs(option.last.amount))} · fatura ${formatFatura(option.last.month_payment, option.last.year_payment)} (${launched}/${option.total} lançadas · sugerida ${option.suggestedNext}/${option.total})`}
                          </option>
                        )
                      })}
                    </select>
                  </Field>
                  <Field
                    label="Estou na parcela"
                    hint="De qual parcela começar a lançar (ex.: 3 para a 3ª de 10)."
                  >
                    <select
                      className="select"
                      data-testid="start-installment-select"
                      value={startInstallment}
                      onChange={(event) => setStartInstallment(Number(event.target.value))}
                    >
                      {startOptions.map((item) => (
                        <option key={item} value={item}>
                          {item}/{totalInstallments}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="O que lançar" hint="Só a parcela escolhida ou todas as restantes até o fim.">
                    <select
                      className="select"
                      data-testid="installment-scope-select"
                      value={onlyStart ? 'one' : 'remaining'}
                      onChange={(event) => setOnlyStart(event.target.value === 'one')}
                    >
                      <option value="one">Somente a parcela {startInstallment}/{totalInstallments}</option>
                      <option value="remaining">
                        Da {startInstallment}/{totalInstallments} até a {totalInstallments}/{totalInstallments} (todas as restantes)
                      </option>
                    </select>
                  </Field>
                </div>

                <p className="inline-note" data-testid="installment-summary" style={{ margin: '12px 0 0' }} aria-live="polite">
                  {schedulePreview.rows.length === 0 ? (
                    <>
                      <strong>Nada novo a lançar:</strong> a parcela {startInstallment}/{totalInstallments} escolhida já está lançada. Escolha outra parcela acima.
                    </>
                  ) : schedulePreview.rows.length === 1 && firstPlanned ? (
                    <>
                      Será criada <strong>1 parcela: {firstPlanned.installment}/{totalInstallments}</strong> (data {formatDate(firstPlanned.date)}) na fatura{' '}
                      {formatFatura(firstPlanned.month_payment, firstPlanned.year_payment)} ({monthName(firstPlanned.month_payment)}), no valor de{' '}
                      {brl(firstPlanned.amount)}, com status "{statusLabel(firstPlanned.status_id)}".
                    </>
                  ) : firstPlanned && lastPlanned ? (
                    <>
                      Serão criadas <strong>{schedulePreview.rows.length} parcelas</strong>: da {firstPlanned.installment}/{totalInstallments} (data {formatDate(firstPlanned.date)}, fatura{' '}
                      {formatFatura(firstPlanned.month_payment, firstPlanned.year_payment)}) até a {lastPlanned.installment}/{totalInstallments} (data {formatDate(lastPlanned.date)}, fatura{' '}
                      {formatFatura(lastPlanned.month_payment, lastPlanned.year_payment)}), com valor de {brl(firstPlanned.amount)} cada.
                      Compra total em {totalInstallments}x: {brl(firstPlanned.total_amount ?? firstPlanned.amount * totalInstallments)}. A primeira fica com status "
                      {statusLabel(firstPlanned.status_id)}" e as demais com status "{statusLabel(futureStatusId)}".
                    </>
                  ) : null}
                  {firstPlanned && !attachedOption && firstPlanned.installment && firstPlanned.installment > 1 && (
                    <> As parcelas anteriores (1 a {firstPlanned.installment - 1}) não serão criadas.</>
                  )}
                  {schedulePreview.skipped > 0 && firstPlanned && (
                    <> {schedulePreview.skipped} parcela(s) já existente(s) serão ignoradas automaticamente.</>
                  )}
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
