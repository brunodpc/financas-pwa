import type { Transaction } from '../types'

const norm = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\s*(-\s*)?(parcela\s*)?\d+\s*\/\s*\d+\s*$/, '').replace(/\s+/g, ' ').trim()

/** Mesma compra: cartão, descrição, nº de parcelas e valor (tolerância de centavos). */
export const samePurchase = (a: Transaction, b: Transaction) =>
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
