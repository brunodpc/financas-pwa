import { newId } from './format'
import type { Account, Card, Category, DataSet, PaymentMethod, Person, Status, Subcategory, Transaction } from '../types'

type Field =
  | 'id'
  | 'date'
  | 'description'
  | 'amount'
  | 'category'
  | 'subcategory'
  | 'payment'
  | 'card'
  | 'account'
  | 'person'
  | 'status'
  | 'installment'
  | 'totalInstallments'
  | 'monthPayment'
  | 'yearPayment'
  | 'notes'

const ALIASES: Record<Field, string[]> = {
  id: ['id', 'codigo', 'code'],
  date: ['data', 'date', 'data_lancamento', 'data_compra'],
  description: ['descricao', 'description', 'historico', 'historico_descricao', 'item', 'nome'],
  amount: ['valor', 'amount', 'value', 'preco', 'total'],
  category: ['categoria', 'category', 'categoria_id'],
  subcategory: ['subcategoria', 'subcategory', 'subcategoria_id'],
  payment: ['forma_pagamento', 'pagamento', 'payment', 'payment_method', 'forma'],
  card: ['cartao', 'card', 'cartao_id'],
  account: ['conta', 'account', 'conta_id'],
  person: ['pessoa', 'person', 'pessoa_id'],
  status: ['status', 'situacao', 'status_id'],
  installment: ['parcela', 'installment'],
  totalInstallments: ['total_parcelas', 'total_installments', 'parcelas'],
  monthPayment: ['mes_pagamento', 'month_payment', 'mes'],
  yearPayment: ['ano_pagamento', 'year_payment', 'ano'],
  notes: ['observacoes', 'notes', 'obs', 'detalhes'],
}

export interface BulkImportCatalogs {
  categories: Category[]
  subcategories: Subcategory[]
  accounts: Account[]
  cards: Card[]
  people: Person[]
  payment_methods: PaymentMethod[]
  statuses: Status[]
}

export interface BulkImportResult {
  rows: Transaction[]
  skipped: number
  source: 'tabela' | 'json' | 'texto'
  catalogs: BulkImportCatalogs
}

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')

function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/).find((line) => line.trim()) ?? ''
  const count = (char: string) => first.split(char).length - 1
  const candidates: Array<[string, number]> = [
    ['\t', count('\t')],
    [';', count(';')],
    [',', count(',')],
  ]
  candidates.sort((a, b) => b[1] - a[1])
  return candidates[0][1] > 0 ? candidates[0][0] : '\t'
}

function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"'
        i++
      } else quoted = !quoted
    } else if (char === delimiter && !quoted) {
      cells.push(current.trim())
      current = ''
    } else current += char
  }
  cells.push(current.trim())
  return cells
}

function parseAmount(raw: string): number | null {
  if (!raw) return null
  const text = raw.replace(/R\$/gi, '').replace(/\s/g, '')
  const negative = /^\(.*\)$/.test(text) || /^-/.test(text)
  const digits = text.replace(/[^\d.,]/g, '')
  if (!digits) return null
  const hasComma = digits.includes(',')
  const normalized = hasComma
    ? digits.replace(/\./g, '').replace(',', '.')
    : digits.replace(/,/g, '')
  const value = Number(normalized)
  if (!Number.isFinite(value)) return null
  return negative ? -Math.abs(value) : Math.abs(value)
}

function parseDate(raw: string, fallbackYear: number): string | null {
  const value = raw.trim()
  let match = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (match) return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
  match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (match) {
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3])
    return `${year}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`
  }
  match = value.match(/^(\d{1,2})\/(\d{1,2})(?!\/)/)
  if (match) return `${fallbackYear}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`
  return null
}

function findByName<T extends { id: string; name: string }>(items: T[], value: string): T | undefined {
  const term = normalize(value)
  if (!term) return undefined
  return items.find((item) => normalize(item.name) === term) ?? items.find((item) => normalize(item.name).includes(term))
}

interface BulkContext {
  data: DataSet
  kind: 'despesa' | 'receita'
  fallbackYear: number
  categories: Map<string, Category>
  subcategories: Map<string, Subcategory>
  accounts: Map<string, Account>
  cards: Map<string, Card>
  people: Map<string, Person>
  paymentMethods: Map<string, PaymentMethod>
  statuses: Map<string, Status>
}

function ensureCategory(ctx: BulkContext, primary: string, fallback: string): { id: string; created?: Category } {
  const names = Array.from(new Set([primary, fallback].map((name) => name.trim()).filter(Boolean)))
  for (const name of names) {
    const term = normalize(name)
    const existing = ctx.data.categories.find((item) => normalize(item.name) === term)
    if (existing) return { id: existing.id }
    const created = ctx.categories.get(term)
    if (created) return { id: created.id, created }
    const item: Category = { id: newId('CAT'), name, color: '#3b82f6', icon: '🏷️', active: true }
    ctx.categories.set(term, item)
    return { id: item.id, created: item }
  }
  return { id: '' }
}

function ensureSubcategory(ctx: BulkContext, categoryId: string, primary: string, fallback = ''): string {
  const names = Array.from(new Set([primary, fallback].map((name) => name.trim()).filter(Boolean)))
  for (const name of names) {
    const term = normalize(name)
    const existing = ctx.data.subcategories.find((item) => item.category_id === categoryId && normalize(item.name) === term)
    if (existing) return existing.id
    const created = ctx.subcategories.get(`${categoryId}:${term}`)
    if (created) return created.id
    const item: Subcategory = { id: newId('SUB'), category_id: categoryId, name, active: true }
    ctx.subcategories.set(`${categoryId}:${term}`, item)
    return item.id
  }
  return ''
}

function ensureAccount(ctx: BulkContext, primary: string, fallback = 'Conta principal'): string {
  const names = Array.from(new Set([primary, fallback].map((name) => name.trim()).filter(Boolean)))
  for (const name of names) {
    const term = normalize(name)
    const existing = ctx.data.accounts.find((item) => normalize(item.name) === term)
    if (existing) return existing.id
    const created = ctx.accounts.get(term)
    if (created) return created.id
    const item: Account = { id: newId('ACC'), name, type: 'Corrente', initial_balance: 0 }
    ctx.accounts.set(term, item)
    return item.id
  }
  return ''
}

function ensurePerson(ctx: BulkContext, primary: string, fallback = 'Titular'): string {
  const names = Array.from(new Set([primary, fallback].map((name) => name.trim()).filter(Boolean)))
  for (const name of names) {
    const term = normalize(name)
    const existing = ctx.data.people.find((item) => normalize(item.name) === term)
    if (existing) return existing.id
    const created = ctx.people.get(term)
    if (created) return created.id
    const item: Person = { id: newId('PES'), name, relationship: 'Contato', active: true }
    ctx.people.set(term, item)
    return item.id
  }
  return ''
}

function ensureCard(ctx: BulkContext, primary: string, fallback = 'Cartão'): string {
  const names = Array.from(new Set([primary, fallback].map((name) => name.trim()).filter(Boolean)))
  for (const name of names) {
    const term = normalize(name)
    const existing = ctx.data.cards.find((item) => normalize(item.name) === term)
    if (existing) return existing.id
    const created = ctx.cards.get(term)
    if (created) return created.id
    const item: Card = { id: newId('CARD'), name, account_id: ensureAccount(ctx, primary, fallback), limit_amount: 0, closing_day: 10, due_day: 20, active: true }
    ctx.cards.set(term, item)
    return item.id
  }
  return ''
}

function ensurePaymentMethod(ctx: BulkContext, primary: string, fallback = 'Pix'): string {
  const names = Array.from(new Set([primary, fallback].map((name) => name.trim()).filter(Boolean)))
  for (const name of names) {
    const term = normalize(name)
    const existing = ctx.data.payment_methods.find((item) => normalize(item.name) === term)
    if (existing) return existing.id
    const created = ctx.paymentMethods.get(term)
    if (created) return created.id
    const item: PaymentMethod = { id: newId('PAY'), name }
    ctx.paymentMethods.set(term, item)
    return item.id
  }
  return ''
}

function ensureStatus(ctx: BulkContext, primary: string, fallback: string): string {
  const names = Array.from(new Set([primary, fallback].map((name) => name.trim()).filter(Boolean)))
  for (const name of names) {
    const term = normalize(name)
    const existing = ctx.data.statuses.find((item) => normalize(item.name) === term)
    if (existing) return existing.id
    const created = ctx.statuses.get(term)
    if (created) return created.id
    const item: Status = { id: newId('ST'), name }
    ctx.statuses.set(term, item)
    return item.id
  }
  return ''
}

function inferCategoryLabel(ctx: BulkContext, description: string): string {
  const text = normalize(description)
  for (const tag of ctx.data.tags) {
    if (!tag.pattern.trim() || !text) continue
    try {
      if (new RegExp(normalize(tag.pattern), 'i').test(text)) {
        const match = findByName(ctx.data.categories, tag.group_name)
        if (match) return ctx.data.categories.find((item) => item.id === match.id)?.name ?? tag.group_name
      }
    } catch {
      /* ignora expressões inválidas cadastradas pelo usuário */
    }
  }
  return ctx.kind === 'receita' ? 'Receitas' : 'Diversos'
}

interface RawRecord {
  id?: string
  date?: string
  description?: string
  amount?: string
  category?: string
  subcategory?: string
  payment?: string
  card?: string
  account?: string
  person?: string
  status?: string
  installment?: string
  totalInstallments?: string
  monthPayment?: string
  yearPayment?: string
  notes?: string
}

function recordToTransaction(ctx: BulkContext, record: RawRecord): Transaction | null {
  const date = parseDate(record.date ?? '', ctx.fallbackYear)
  const amount = parseAmount(record.amount ?? '')
  const description = (record.description ?? '').trim()
  if (!date || amount === null || !description) return null

  const fallbackCategory = ctx.kind === 'receita' ? 'Receitas' : 'Diversos'
  const categoryLabel = record.category?.trim() || inferCategoryLabel(ctx, description)
  const categoryResolution = ensureCategory(ctx, categoryLabel, fallbackCategory)
  const categoryId = categoryResolution.id
  const subcategory = record.subcategory ? ensureSubcategory(ctx, categoryId, record.subcategory) : ''
  const paymentResolution = ensurePaymentMethod(ctx, record.payment ?? '', 'Pix')
  const cardId = record.card ? ensureCard(ctx, record.card) : ''
  const account = ensureAccount(ctx, record.account ?? '', 'Conta principal')
  const person = ensurePerson(ctx, record.person ?? '', 'Titular')
  const status = ensureStatus(ctx, record.status ?? '', ctx.kind === 'receita' ? 'Recebido' : 'Pago')
  const monthPayment = Number(record.monthPayment) || Number(date.slice(5, 7))
  const yearPayment = Number(record.yearPayment) || Number(date.slice(0, 4))
  const totalInstallments = Number(record.totalInstallments) || null
  const installment = Number(record.installment) || (totalInstallments && totalInstallments > 1 ? 1 : null)
  const timestamp = new Date().toISOString()

  return {
    id: record.id?.trim() || newId('TXN'),
    date,
    description,
    amount: Math.abs(amount),
    payment_method_id: paymentResolution,
    category_id: categoryId,
    subcategory_id: subcategory,
    card_id: cardId,
    account_id: account,
    person_id: person,
    status_id: status,
    installment,
    total_installments: totalInstallments && totalInstallments > 1 ? totalInstallments : null,
    total_amount: totalInstallments && totalInstallments > 1 ? Math.abs(amount) * totalInstallments : null,
    month_payment: monthPayment,
    year_payment: yearPayment,
    tag_id: '',
    notes: record.notes ?? '',
    series_id: null,
    created_at: timestamp,
    updated_at: timestamp,
  }
}

function freeTextRecords(text: string): RawRecord[] {
  const datePattern = /(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}\/\d{1,2})/
  const amountPattern = /(?:R\$\s*)?\(?-?\d{1,3}(?:\.\d{3})*,\d{2}\)?|(?:R\$\s*)?\(?-?\d+(?:[.,]\d{1,2})\)?/g
  return text
    .split(/\r?\n/)
    .map((line) => {
      const clean = line.trim().replace(/^[-•*]\s*\d*\s*[.)]?\s*/, '')
      if (!clean) return null
      const dateMatch = clean.match(datePattern)
      const amounts = [...clean.matchAll(amountPattern)]
      const amountMatch = amounts.at(-1)
      if (!dateMatch || !amountMatch) return null
      const description = clean
        .replace(dateMatch[0], ' ')
        .replace(amountMatch[0], ' ')
        .replace(/[|\t;]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
      if (!description) return null
      const record: RawRecord = { date: dateMatch[0], description, amount: amountMatch[0] }
      return record
    })
    .filter((record): record is RawRecord => Boolean(record))
}

/** Interpreta texto copiado do Google Sheets (TSV/CSV), JSON ou linhas soltas de um PDF. */
export function parseBulkText(
  text: string,
  data: DataSet,
  options: { kind?: 'despesa' | 'receita' } = {},
): BulkImportResult {
  const fallbackYear = new Date().getFullYear()
  const kind = options.kind ?? 'despesa'
  const trimmed = text.trim()
  const emptyCatalogs: BulkImportCatalogs = {
    categories: [],
    subcategories: [],
    accounts: [],
    cards: [],
    people: [],
    payment_methods: [],
    statuses: [],
  }
  if (!trimmed) return { rows: [], skipped: 0, source: 'tabela', catalogs: emptyCatalogs }

  const ctx: BulkContext = {
    data,
    kind,
    fallbackYear,
    categories: new Map(),
    subcategories: new Map(),
    accounts: new Map(),
    cards: new Map(),
    people: new Map(),
    paymentMethods: new Map(),
    statuses: new Map(),
  }

  let records: RawRecord[] = []
  let source: BulkImportResult['source'] = 'tabela'

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      const list = Array.isArray(parsed)
        ? parsed
        : ((parsed as { transactions?: unknown[] }).transactions ?? [])
      if (!Array.isArray(list)) throw new Error('JSON sem lista de lançamentos.')
      records = list.map((item) => {
        const object = item as Record<string, unknown>
        const mapped: RawRecord = {}
        for (const [key, value] of Object.entries(object)) {
          const field = (Object.keys(ALIASES) as Field[]).find((name) => ALIASES[name].includes(normalize(key)))
          if (field && value !== null && value !== undefined) mapped[field] = String(value)
        }
        return mapped
      })
      source = 'json'
    } catch {
      records = freeTextRecords(trimmed)
      source = 'texto'
    }
  } else {
    const delimiter = detectDelimiter(trimmed)
    const lines = trimmed.split(/\r?\n/).filter((line) => line.trim())
    const headers = splitLine(lines[0] ?? '', delimiter).map(normalize)
    const hasHeader = headers.some((header) =>
      (Object.keys(ALIASES) as Field[]).some((field) => ALIASES[field].includes(header)),
    )
    if (hasHeader && lines.length > 1) {
      records = lines.slice(1).map((line) => {
        const cells = splitLine(line, delimiter)
        const record: RawRecord = {}
        headers.forEach((header, index) => {
          const field = (Object.keys(ALIASES) as Field[]).find((name) => ALIASES[name].includes(header))
          if (field) record[field] = cells[index] ?? ''
        })
        return record
      })
    } else {
      records = freeTextRecords(trimmed)
      source = 'texto'
    }
  }

  const rows = records
    .map((record) => recordToTransaction(ctx, record))
    .filter((row): row is Transaction => Boolean(row))
  const created = (map: Map<string, unknown>) => Array.from(map.values()).filter(Boolean)
  return {
    rows,
    skipped: records.length - rows.length,
    source,
    catalogs: {
      categories: created(ctx.categories) as Category[],
      subcategories: created(ctx.subcategories) as Subcategory[],
      accounts: created(ctx.accounts) as Account[],
      cards: created(ctx.cards) as Card[],
      people: created(ctx.people) as Person[],
      payment_methods: created(ctx.paymentMethods) as PaymentMethod[],
      statuses: created(ctx.statuses) as Status[],
    },
  }
}
