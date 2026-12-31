import type { ConfigItem, DataSet, Transaction } from '../types'
import { isIncomeCategory as isIncomeCategoryFn } from '../lib/catalogMatch'

export interface DashboardFilters {
  month: number
  year: number
  cardId: string
  personId: string
}

export interface LineItem {
  key: string
  label: string
  value: number
  color?: string
  icon?: string
}

export interface CardTotal {
  id: string
  name: string
  value: number
  limit: number
  percent: number
}

export interface PersonTotal {
  id: string
  name: string
  value: number
}

export interface DashboardData {
  income: number
  fixed: number
  variable: number
  invested: number
  expenses: number
  balance: number
  count: number
  cards: CardTotal[]
  owedByPeople: PersonTotal[]
  settledByPeople: PersonTotal[]
  categories: LineItem[]
  monthly: Array<{ label: string; income: number; expense: number }>
  statuses: LineItem[]
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

const norm = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function computeDashboard(data: DataSet, filters: DashboardFilters): DashboardData {
  const statusName = (id: string) => data.statuses.find((status) => status.id === id)?.name ?? ''
  const categoryOf = (id: string) => data.categories.find((category) => category.id === id)
  const isIncome = (transaction: Transaction) => isIncomeCategoryFn(data, transaction.category_id)
  // Receita só conta quando a categoria é de receita E o status é "Recebido";
  // despesa conta em qualquer status efetivo (Pago, Devendo, Pendente...) — só é ignorada se "Cancelado".
  const effective = (transaction: Transaction) => {
    const status = norm(statusName(transaction.status_id))
    if (isIncome(transaction)) return status === 'recebido'
    return status !== 'cancelado' && status !== 'cancelada'
  }

  const scoped = data.transactions.filter(
    (transaction) =>
      transaction.month_payment === filters.month &&
      transaction.year_payment === filters.year &&
      (!filters.cardId || transaction.card_id === filters.cardId) &&
      (!filters.personId || transaction.person_id === filters.personId),
  )

  const effectiveScoped = scoped.filter(effective)
  const amount = (transaction: Transaction) => Math.abs(transaction.amount)

  const block = (name: ConfigItem['block']) => data.config.filter((item) => item.block === name && item.show)
  const matches = (items: ConfigItem[], transaction: Transaction) =>
    items.some(
      (item) =>
        transaction.category_id === item.category_id &&
        (item.type === 'Categoria' || !item.subcategory_id || transaction.subcategory_id === item.subcategory_id),
    )

  // Toda despesa efetiva entra em exatamente um bloco: Fixos, Investimento ou,
  // se não estiver em nenhum dos dois, Variável. Assim nada fica fora do total.
  const incomeRows = effectiveScoped.filter(isIncome)
  const expenseRows = effectiveScoped.filter((t) => !isIncome(t))
  const fixedRows = expenseRows.filter((t) => matches(block('Fixos'), t))
  const investedRows = expenseRows.filter((t) => !fixedRows.includes(t) && matches(block('Investimento'), t))
  const variableRows = expenseRows.filter((t) => !fixedRows.includes(t) && !investedRows.includes(t))

  const income = sum(incomeRows.map(amount))
  const fixed = sum(fixedRows.map(amount))
  const variable = sum(variableRows.map(amount))
  const invested = sum(investedRows.map(amount))
  const expenses = fixed + variable + invested

  const cards = data.cards
    .filter((card) => card.active && (!filters.cardId || card.id === filters.cardId))
    .map((card) => {
      const value = sum(effectiveScoped.filter((transaction) => transaction.card_id === card.id).map(amount))
      const limit = card.limit_amount || 1
      return {
        id: card.id,
        name: card.name,
        value,
        limit: card.limit_amount,
        percent: Math.min(100, Math.round((value / limit) * 100)),
      }
    })
    .sort((a, b) => b.value - a.value)

  const personTotals = (status: string): PersonTotal[] =>
    data.people
      .filter((person) => person.active && (!filters.personId || person.id === filters.personId))
      .map((person) => ({
        id: person.id,
        name: person.name,
        value: sum(scoped.filter((t) => t.person_id === person.id && statusName(t.status_id) === status).map(amount)),
      }))
      .filter((person) => person.value > 0)
      .sort((a, b) => b.value - a.value)

  const categories = Object.values(
    effectiveScoped.reduce<Record<string, LineItem>>((acc, transaction) => {
      if (isIncome(transaction)) return acc
      const category = categoryOf(transaction.category_id)
      const key = transaction.category_id || 'sem-categoria'
      if (!acc[key]) {
        acc[key] = { key, label: category?.name ?? 'Sem categoria', value: 0, color: category?.color, icon: category?.icon }
      }
      acc[key].value += amount(transaction)
      return acc
    }, {}),
  )
    .sort((a, b) => b.value - a.value)
    .slice(0, 8)

  const monthly = Array.from({ length: 6 }, (_, index) => {
    const offset = 5 - index
    let month = filters.month - offset
    let year = filters.year
    while (month <= 0) {
      month += 12
      year -= 1
    }
    const rows = data.transactions.filter(
      (transaction) =>
        transaction.month_payment === month &&
        transaction.year_payment === year &&
        (!filters.cardId || transaction.card_id === filters.cardId) &&
        (!filters.personId || transaction.person_id === filters.personId),
    )
    const incomeValue = sum(
      rows.filter((t) => isIncome(t) && norm(statusName(t.status_id)) === 'recebido').map((t) => Math.abs(t.amount)),
    )
    const expenseValue = sum(
      rows.filter((t) => !isIncome(t) && effective(t)).map(amount),
    )
    return { label: `${String(month).padStart(2, '0')}/${String(year).slice(2)}`, income: incomeValue, expense: expenseValue }
  })

  const statuses = data.statuses
    .map((status) => ({
      key: status.id,
      label: status.name,
      value: sum(scoped.filter((t) => t.status_id === status.id).map(amount)),
    }))
    .filter((item) => item.value > 0)

  return {
    income,
    fixed,
    variable,
    invested,
    expenses,
    balance: income - expenses,
    count: scoped.length,
    cards,
    owedByPeople: personTotals('Devendo'),
    settledByPeople: personTotals('Recebido'),
    categories,
    monthly,
    statuses,
  }
}
