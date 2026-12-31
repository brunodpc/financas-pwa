import type { Transaction } from '../types'

const norm = (s: string) =>
  stripInstallmentSuffix(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

type PurchaseFields = Pick<Transaction, 'card_id' | 'total_installments' | 'amount' | 'description'>

/** Mesma compra: cartão, descrição, nº de parcelas e valor (tolerância de centavos). */
export const samePurchase = (a: PurchaseFields, b: PurchaseFields) =>
  (a.card_id || '') === (b.card_id || '') &&
  a.total_installments === b.total_installments &&
  Math.abs(a.amount - b.amount) <= 0.1 &&
  norm(a.description) === norm(b.description)

/** Descarta parcelas já lançadas e liga as novas à compra existente. */
export function mergeInstallments(incoming: Transaction[], existing: Transaction[]) {
  const rows: Transaction[] = []
  let skipped = 0
  for (const tx of incoming) {
    const matches = (tx.total_installments ?? 0) > 1 ? existing.filter((t) => samePurchase(t, tx)) : []
    if (!matches.length) rows.push(tx)
    else if (matches.some((t) => t.installment === tx.installment)) skipped++
    else {
      const seriesId = matches.find((t) => t.series_id)?.series_id ?? `SER_${matches[0].id}`
      rows.push({ ...tx, series_id: seriesId })
    }
  }
  return { rows, skipped }
}

export function groupPurchases(transactions: Transaction[]) {
  const groups: Transaction[][] = []
  for (const tx of transactions) {
    if ((tx.total_installments ?? 0) <= 1) continue
    const group = groups.find((g) => samePurchase(g[0], tx))
    if (group) group.push(tx)
    else groups.push([tx])
  }
  return groups.map((g) => g.sort((a, b) => (a.installment ?? 0) - (b.installment ?? 0)))
}

/** Remove sufixos como " (3/10)", " - 3/10" ou " parcela 3/10" preservando maiúsculas/minúsculas. */
export function stripInstallmentSuffix(description: string): string {
  const stripped = description
    .replace(/\s*\(?\s*[-–]?\s*(?:parcela\s+)?\d+\s*\/\s*\d+\s*\)?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  return stripped || description.trim()
}

export function hasInstallmentSuffix(description: string): boolean {
  return /\d+\s*\/\s*\d+\s*\)?\s*$/.test(description.trim())
}

export function addMonths(year: number, month: number, offset: number): { month: number; year: number } {
  const absolute = year * 12 + (month - 1) + offset
  return { year: Math.floor(absolute / 12), month: (((absolute % 12) + 12) % 12) + 1 }
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Fatura de uma parcela N com base no cronograma já lançado de uma série (ex.: última fatura + diferença de parcelas). */
export function seriesBillingForInstallment(
  series: Transaction[],
  installmentNumber: number,
): { month: number; year: number } | null {
  const refs = series
    .filter((t) => (t.installment ?? 0) > 0 && t.month_payment >= 1 && t.month_payment <= 12 && t.year_payment > 0)
    .sort((a, b) => (a.installment ?? 0) - (b.installment ?? 0))
  if (!refs.length) return null
  const ref = refs[refs.length - 1]
  return addMonths(ref.year_payment, ref.month_payment, installmentNumber - (ref.installment ?? 1))
}

export interface OngoingSeries {
  key: string
  series: Transaction[]
  last: Transaction
  total: number
  current: number
  missing: number[]
  suggestedNext: number
  cleanDescription: string
}

/** Parcelamentos que ainda têm parcelas a lançar (em andamento), ordenados pela descrição. */
export function listOngoingSeries(transactions: Transaction[]): OngoingSeries[] {
  return groupPurchases(transactions)
    .map((group) => {
      const last = group[group.length - 1]
      const total = last.total_installments ?? 0
      const present = new Set(group.map((t) => t.installment).filter((n): n is number => n != null && n > 0))
      const missing: number[] = []
      for (let n = 1; n <= total; n++) if (!present.has(n)) missing.push(n)
      const current = Math.min(Math.max(...group.map((t) => t.installment ?? 0)), total)
      const sequential = current + 1
      const suggestedNext = missing.includes(sequential) ? sequential : (missing[0] ?? total)
      return {
        key: group[0].id,
        series: group,
        last,
        total,
        current,
        missing,
        suggestedNext,
        cleanDescription: stripInstallmentSuffix(last.description),
      }
    })
    .filter((item) => item.total > 1 && item.missing.length > 0)
    .sort((a, b) => a.cleanDescription.localeCompare(b.cleanDescription, 'pt-BR') || a.last.card_id.localeCompare(b.last.card_id))
}

export type ScheduleBase = Pick<
  Transaction,
  | 'date'
  | 'description'
  | 'amount'
  | 'payment_method_id'
  | 'category_id'
  | 'subcategory_id'
  | 'card_id'
  | 'account_id'
  | 'person_id'
  | 'status_id'
  | 'tag_id'
  | 'notes'
  | 'month_payment'
  | 'year_payment'
>

export interface BuildScheduleInput {
  base: ScheduleBase
  totalInstallments: number
  startInstallment?: number
  onlyStart?: boolean
  existing: Transaction[]
  attachedSeries?: Transaction[] | null
  futureStatusId?: string
  nowIso: string
  makeId: (prefix: string) => string
}

/**
 * Monta as parcelas a criar a partir da parcela inicial (ex.: 3 de 10).
 * - Anexada a uma série existente: segue o cronograma de faturas da série, reutiliza series_id e pula números já lançados.
 * - Nova compra: ancora a parcela inicial na fatura informada (data + fechamento do cartão) e avança 1 mês por parcela.
 * - Nunca duplica parcelas já existentes (mergeInstallments).
 */
export function buildInstallmentSchedule(input: BuildScheduleInput): { rows: Transaction[]; skipped: number } {
  const total = Math.max(1, Math.floor(input.totalInstallments || 1))
  const amount = Math.abs(input.base.amount)
  const now = input.nowIso

  if (total <= 1) {
    return {
      rows: [{
        ...input.base,
        id: input.makeId('TXN'),
        amount,
        description: input.base.description.trim(),
        installment: null,
        total_installments: null,
        total_amount: null,
        series_id: null,
        created_at: now,
        updated_at: now,
      }],
      skipped: 0,
    }
  }

  const start = Math.min(total, Math.max(1, Math.floor(input.startInstallment || 1)))
  const attached = input.attachedSeries && input.attachedSeries.length ? input.attachedSeries : null
  const attachedPresent = new Set<number>()
  if (attached) {
    for (const t of attached) if (t.installment != null && t.installment > 0) attachedPresent.add(t.installment)
  }

  const candidates: number[] = []
  if (input.onlyStart) candidates.push(start)
  else for (let n = start; n <= total; n++) candidates.push(n)

  const cleanDesc = stripInstallmentSuffix(input.base.description.trim())
  const useSuffix = attached ? hasInstallmentSuffix(attached[0].description) : true

  const existingMatch = attached
    ? null
    : input.existing.find((t) =>
        samePurchase(t, {
          card_id: input.base.card_id || '',
          total_installments: total,
          amount: input.base.amount,
          description: cleanDesc,
        }),
      )

  const seriesId = attached
    ? attached.find((t) => t.series_id)?.series_id ?? `SER_${attached[0].id}`
    : existingMatch?.series_id ?? input.makeId('SER')

  const dayRaw = Number(input.base.date.slice(8, 10)) || 1
  const baseYear = Number(input.base.date.slice(0, 4)) || input.base.year_payment
  const baseMonthZero = (Number(input.base.date.slice(5, 7)) || input.base.month_payment) - 1
  const futureStatusId = input.futureStatusId || input.base.status_id
  let skipped = 0
  const planned: Transaction[] = []

  for (const n of candidates) {
    if (attached && attachedPresent.has(n)) {
      skipped++
      continue
    }
    const offset = n - start
    const billing = attached
      ? seriesBillingForInstallment(attached, n) ?? addMonths(input.base.year_payment, input.base.month_payment, offset)
      : addMonths(input.base.year_payment, input.base.month_payment, offset)
    // a data avança a partir da compra; meses curtos usam o último dia
    const first = baseMonthZero + offset
    const dateYear = baseYear + Math.floor(first / 12)
    const dateMonth = (((first % 12) + 12) % 12) + 1
    const lastDay = daysInMonth(dateYear, dateMonth)
    const day = Math.min(dayRaw, lastDay)
    planned.push({
      ...input.base,
      id: input.makeId('TXN'),
      description: useSuffix ? `${cleanDesc} (${n}/${total})` : cleanDesc,
      amount,
      date: `${dateYear}-${String(dateMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      month_payment: billing.month,
      year_payment: billing.year,
      installment: n,
      total_installments: total,
      total_amount: amount * total,
      status_id: n === start ? input.base.status_id : futureStatusId,
      series_id: seriesId,
      created_at: now,
      updated_at: now,
    })
  }

  const merged = mergeInstallments(planned, input.existing)
  return { rows: merged.rows, skipped: skipped + merged.skipped }
}
