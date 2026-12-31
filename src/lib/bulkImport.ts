import { newId } from './format'
import {
  compactText,
  defaultPaymentMethodFor,
  findExpenseCategoryId,
  findIncomeCategoryId,
  findTitularPersonId,
  inferSubcategoryRule,
  isIncomeCategory,
  looksLikeCatalogCode,
  matchInCatalog,
  normalizeHeaderKey,
  normalizeText,
  paymentTagOf,
  resolveStatus,
  resolveSubcategoryInCategory,
} from './catalogMatch'
import {
  SHEET_CATEGORY_IDS,
  SHEET_PAYMENT_IDS,
  SHEET_SUBCATEGORY_IDS,
} from './sheetCatalogIds'
import type {
  Account,
  Card,
  Category,
  DataSet,
  PaymentMethod,
  Person,
  Status,
  Subcategory,
  Transaction,
} from '../types'

/**
 * Calcula o mês/ano de pagamento (fatura) baseado na data da compra e no dia de fechamento do cartão.
 * Se a compra for feita antes do dia do fechamento, cai na fatura do mês atual.
 * Se for no dia do fechamento ou depois, cai na fatura do mês seguinte.
 */
export function calculateBillingMonth(
  purchaseDate: string, // ISO format YYYY-MM-DD
  closingDay: number,
): { month: number; year: number } {
  const year = Number(purchaseDate.slice(0, 4))
  const month = Number(purchaseDate.slice(5, 7))
  const day = Number(purchaseDate.slice(8, 10))
  if (!year || !month || !day) return { month, year }
  // Fechamento 29, 30 ou 31 em mês curto: vale o último dia do mês
  if (day < Math.min(closingDay, new Date(year, month, 0).getDate())) return { month, year }
  // Passou do fechamento -> fatura do mês seguinte
  if (month === 12) return { month: 1, year: year + 1 }
  return { month: month + 1, year }
}

export type BulkKind = 'despesa' | 'receita'
type SourceKind = 'tabela' | 'json' | 'texto' | 'pdf' | 'xlsx'

type CellValue = string | number | null | undefined

/** Registro bruto normalizado (de tabela, JSON, texto livre ou extrator de PDF). */
export interface RawRecord {
  date?: CellValue
  description?: CellValue
  amount?: CellValue
  category?: CellValue
  subcategory?: CellValue
  payment?: CellValue
  card?: CellValue
  account?: CellValue
  person?: CellValue
  status?: CellValue
  installment?: CellValue
  totalInstallments?: CellValue
  totalAmount?: CellValue
  monthPayment?: CellValue
  yearPayment?: CellValue
  notes?: CellValue
  /** IDs reais pré-resolvidos (ex.: PDF identificou cartão/conta/pessoa). */
  cardId?: string
  accountId?: string
  personId?: string
  kindHint?: BulkKind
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

export interface BulkImportMeta {
  issuer?: string
  statementMonth?: number
  statementYear?: number
  expectedTotal?: number
  ignored?: number
  warnings?: string[]
}

export interface BulkImportResult {
  rows: Transaction[]
  skipped: number
  source: SourceKind
  catalogs: BulkImportCatalogs
  meta?: BulkImportMeta
}

export interface BulkParseOptions {
  kind?: BulkKind
  defaultStatus?: string
  referenceMonth?: number
  referenceYear?: number
  monthPayment?: number
  yearPayment?: number
  source?: SourceKind
  defaultCardId?: string
  defaultPersonId?: string
  defaultAccountId?: string
  /** Se true, recalcula month_payment/year_payment baseado no dia de fechamento do cartão, ignorando o que vier no CSV. */
  recalculateBillingMonth?: boolean
}

type Field =
  | 'date'
  | 'description'
  | 'amount'
  | 'totalAmount'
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

// priority 1 = cabeçalho principal; priority 2 = fallback (só usado se o principal estiver vazio/ausente).
const ALIASES: Record<Field, string[]> = {
  date: ['data', 'date', 'data_lancamento', 'data_compra', 'data_da_compra', 'data_movimento', 'data_movimentacao', 'dt'],
  description: ['descricao', 'description', 'historico', 'historico_descricao', 'item', 'nome', 'estabelecimento'],
  amount: ['valor', 'amount', 'value', 'preco', 'valor_parcela', 'valor_unitario', 'valor_lancamento'],
  totalAmount: ['valor_total', 'valor_total_compra', 'total_compra', 'preco_total'],
  category: ['categoria', 'category', 'id_categoria', 'categoria_id'],
  subcategory: ['subcategoria', 'subcategory', 'id_subcategoria', 'subcategoria_id'],
  payment: [
    'tipo_de_pagamento',
    'tipo_pagamento',
    'forma_de_pagamento',
    'forma_pagamento',
    'id_forma_pagamento',
    'pagamento',
    'payment',
    'payment_method',
    'meio_de_pagamento',
    'metodo_de_pagamento',
    'forma',
  ],
  card: ['cartao', 'card', 'id_cartao', 'cartao_id', 'cartao_utilizado'],
  account: ['conta', 'account', 'id_conta', 'conta_id', 'banco'],
  person: ['pessoa', 'person', 'id_pessoa', 'pessoa_id', 'responsavel', 'titular'],
  status: ['status', 'situacao', 'status_id', 'id_status', 'situacao_pagamento'],
  installment: ['parcela_atual', 'parcela', 'numero_parcela', 'installment', 'n_parcela'],
  totalInstallments: ['total_parcelas', 'total_installments', 'quantidade_parcelas', 'qtd_parcelas', 'num_parcelas'],
  monthPayment: ['mes_pagamento', 'month_payment', 'mes_da_fatura', 'mes_fatura', 'competencia', 'mes_competencia'],
  yearPayment: ['ano_pagamento', 'year_payment', 'ano_da_fatura', 'ano_fatura', 'ano_competencia'],
  notes: ['observacoes', 'observacao', 'obs', 'notes', 'notas', 'anotacoes'],
}

const FALLBACK_ALIASES: Partial<Record<Field, string[]>> = {
  monthPayment: ['mes'],
  yearPayment: ['ano'],
  totalAmount: ['total'],
  totalInstallments: ['parcelas'],
  description: ['lancamento'],
}

const HEADER_LOOKUP = new Map<string, { field: Field; priority: number }>()
for (const [field, list] of Object.entries(ALIASES) as Array<[Field, string[]]>) {
  for (const alias of list) {
    const key = normalizeHeaderKey(alias)
    if (!HEADER_LOOKUP.has(key)) HEADER_LOOKUP.set(key, { field, priority: 1 })
  }
}
for (const [field, list] of Object.entries(FALLBACK_ALIASES) as Array<[Field, string[]]>) {
  for (const alias of list) {
    const key = normalizeHeaderKey(alias)
    if (!HEADER_LOOKUP.has(key)) HEADER_LOOKUP.set(key, { field, priority: 2 })
  }
}

const str = (value: unknown): string => (value === null || value === undefined ? '' : String(value)).trim()

const round2 = (value: number) => Math.round(value * 100) / 100

export function parseAmount(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  let text = str(raw).replace(/−/g, '-').replace(/R\$/gi, '').replace(/\s/g, '')
  if (!text) return null
  const negativeParen = /^\(.*\)$/.test(text)
  text = text.replace(/[()]/g, '')
  const negativeSign = text.includes('-')
  const digits = text.replace(/[^\d.,]/g, '')
  if (!/\d/.test(digits)) return null

  let normalized: string
  if (digits.includes(',') && digits.includes('.')) {
    if (digits.lastIndexOf(',') > digits.lastIndexOf('.')) {
      normalized = digits.replace(/\./g, '').replace(',', '.')
    } else {
      normalized = digits.replace(/,/g, '')
    }
  } else if (digits.includes(',')) {
    const parts = digits.split(',')
    if (parts.length > 2) normalized = parts.join('')
    else if (parts[1].length === 3 && parts[0].length >= 1 && parts[0].length <= 3) normalized = parts.join('')
    else normalized = digits.replace(',', '.')
  } else if (digits.includes('.')) {
    const parts = digits.split('.')
    if (parts.length > 2) {
      normalized = parts.join('')
    } else {
      const [intPart, decPart] = parts
      if (decPart.length === 3 && intPart.length >= 1 && intPart.length <= 3) normalized = intPart + decPart
      else normalized = digits
    }
  } else {
    normalized = digits
  }

  const value = Number(normalized)
  if (!Number.isFinite(value)) return null
  return negativeParen || negativeSign ? -Math.abs(value) : value
}

const MONTH_WORDS: Record<string, number> = {
  jan: 1,
  janeiro: 1,
  fev: 2,
  fevereiro: 2,
  mar: 3,
  marco: 3,
  abr: 4,
  abril: 4,
  mai: 5,
  maio: 5,
  jun: 6,
  junho: 6,
  jul: 7,
  julho: 7,
  ago: 8,
  agosto: 8,
  set: 9,
  setembro: 9,
  out: 10,
  outubro: 10,
  nov: 11,
  novembro: 11,
  dez: 12,
  dezembro: 12,
}

function monthFromWord(word: string): number | undefined {
  const key = normalizeText(word).replace(/\s+/g, '')
  return MONTH_WORDS[key] ?? (key.length > 3 ? MONTH_WORDS[key.slice(0, 3)] : undefined)
}

export function parseMonthPayment(raw: unknown): number | null {
  const text = str(raw)
  if (!text) return null
  if (/^\d{1,2}([.,]0+)?$/.test(text)) {
    const n = Math.round(Number(text.replace(',', '.')))
    if (n >= 1 && n <= 12) return n
    return null
  }
  return monthFromWord(text) ?? null
}

export function parseYearPayment(raw: unknown): number | null {
  const text = str(raw)
  if (!text) return null
  const match = text.match(/\b(20\d{2}|19\d{2}|2100)\b/)
  if (match) return Number(match[1])
  return null
}

function buildIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function parseDate(raw: unknown, fallbackYear: number, referenceMonth?: number): string | null {
  const value = str(raw)
  if (!value) return null

  let match = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)
  if (match) return buildIsoDate(Number(match[1]), Number(match[2]), Number(match[3]))

  match = value.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})(?!\d)/)
  if (match) {
    let year = Number(match[3])
    if (year < 100) year += 2000
    return buildIsoDate(year, Number(match[2]), Number(match[1]))
  }

  match = value.match(/^(\d{1,2})[/\-.](\d{1,2})(?!\/)/)
  if (match) {
    const month = Number(match[2])
    const year = referenceMonth !== undefined && month > referenceMonth ? fallbackYear - 1 : fallbackYear
    return buildIsoDate(year, month, Number(match[1]))
  }

  const norm = normalizeText(value)
  match = norm.match(/^(\d{1,2})(?:\s+de)?\s+([a-z]+)(?:\s+de)?(?:\s+(\d{2,4}))?$/)
  if (match) {
    const month = monthFromWord(match[2])
    if (month) {
      let year = match[3] ? Number(match[3]) : fallbackYear
      if (match[3] && match[3].length === 2) year += 2000
      if (!match[3] && referenceMonth !== undefined && month > referenceMonth) year = fallbackYear - 1
      return buildIsoDate(year, month, Number(match[1]))
    }
  }

  if (/^\d{5}(\.\d+)?$/.test(value)) {
    const serial = Math.floor(Number(value))
    if (serial >= 30000 && serial <= 60000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000)
      return dt.toISOString().slice(0, 10)
    }
  }

  return null
}

function toInt(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : null
  const match = str(value).match(/\d+/)
  return match ? Number(match[0]) : null
}

// ---------------------------------------------------------------------------
// Parser de CSV/TSV com suporte a aspas duplas e quebras de linha entre aspas
// ---------------------------------------------------------------------------

function detectDelimiter(text: string): string {
  let first = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') inQuotes = !inQuotes
    if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (first.trim()) break
      first = ''
      continue
    }
    if (!inQuotes || ch !== '\n') first += ch
  }
  let tabs = 0
  let semis = 0
  let commas = 0
  let quoted = false
  for (let i = 0; i < first.length; i++) {
    const ch = first[i]
    if (ch === '"') quoted = !quoted
    else if (!quoted) {
      if (ch === '\t') tabs++
      else if (ch === ';') semis++
      else if (ch === ',') commas++
    }
  }
  if (tabs > 0 && tabs >= semis) return '\t'
  if (semis > 0) return ';'
  if (commas >= 2) return ','
  return '\t'
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"'
        i++
      } else {
        quoted = !quoted
      }
    } else if (ch === delimiter && !quoted) {
      row.push(cell.trim())
      cell = ''
    } else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell.trim())
      if (row.some((c) => c !== '')) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  row.push(cell.trim())
  if (row.some((c) => c !== '')) rows.push(row)
  return rows
}

function headersToRecords(rows: string[][]): RawRecord[] {
  const rawHeaders = rows[0] ?? []
  const headers = rawHeaders.map((h) => HEADER_LOOKUP.get(normalizeHeaderKey(h)))
  return rows.slice(1).map((cells) => {
    const best = new Map<Field, { priority: number; value: string }>()
    headers.forEach((mapped, index) => {
      if (!mapped) return
      const value = cells[index] ?? ''
      const prev = best.get(mapped.field)
      if (!prev || mapped.priority < prev.priority || (!prev.value && value)) {
        best.set(mapped.field, { priority: mapped.priority, value })
      }
    })
    const record: RawRecord = {}
    for (const [field, { value }] of best) record[field] = value
    return record
  })
}

// ---------------------------------------------------------------------------
// Resolução de contas e cartões da planilha (códigos BANK001/CARD001 e apelidos)
// ---------------------------------------------------------------------------

function isMercadoPagoAccount(a: Account): boolean {
  const c = compactText(a.name)
  return c.includes('mercadopago')
}

function isNubankAccount(a: Account): boolean {
  return compactText(a.name).includes('nubank')
}

function isBbAccount(a: Account): boolean {
  const n = normalizeText(a.name)
  return n.split(' ').includes('bb') || compactText(a.name).includes('bancodobrasil')
}

function isMagaluAccount(a: Account): boolean {
  return compactText(a.name).includes('magalu')
}

function findCardForAccount(cards: Card[], accountId: string | undefined): Card | undefined {
  if (!accountId) return undefined
  return cards.find((c) => c.account_id === accountId)
}

function matchSheetAccount(accounts: Account[], raw: string): Account | undefined {
  const code = raw.toUpperCase().replace(/\s+/g, '')
  const n = normalizeText(raw)
  if (code === 'BANK001' || code === 'BANK002' || code === 'BANK003' || n === 'conta mercado pago') {
    return accounts.find(isMercadoPagoAccount)
  }
  if (code === 'BANK004') return accounts.find(isNubankAccount)
  if (code === 'BANK005') return accounts.find(isBbAccount)
  if (code === 'BANK006') return accounts.find(isMagaluAccount)
  return undefined
}

function matchSheetCard(cards: Card[], accounts: Account[], raw: string): Card | undefined {
  const code = raw.toUpperCase().replace(/\s+/g, '')
  const n = normalizeText(raw)
  const c = compactText(raw)
  if (code === 'CARD001' || n === 'cartao black' || c === 'cartaoblack') {
    return (
      cards.find((card) => compactText(card.name).includes('black')) ??
      findCardForAccount(cards, accounts.find(isMercadoPagoAccount)?.id)
    )
  }
  if (code === 'CARD002' || n === 'roxinho') {
    return (
      cards.find((card) => compactText(card.name).includes('roxinho') || compactText(card.name).includes('nubank')) ??
      findCardForAccount(cards, accounts.find(isNubankAccount)?.id)
    )
  }
  if (code === 'CARD003' || n === 'cartao bb') {
    return (
      cards.find((card) => compactText(card.name).includes('bancodobrasil')) ??
      findCardForAccount(cards, accounts.find(isBbAccount)?.id)
    )
  }
  if (code === 'CARD004' || n === 'magalu pay' || c === 'magalupay') {
    return (
      cards.find((card) => compactText(card.name).includes('magalu')) ??
      findCardForAccount(cards, accounts.find(isMagaluAccount)?.id)
    )
  }
  // Fallback: casar por contains (ex.: CSV diz "Nubank" e o cartão do usuário é "Cartão Nubank").
  // Só retorna se houver um único cartão que contenha o texto, para não criar ambiguidade.
  if (c && c.length >= 3) {
    const includesMatches = cards.filter((card) => compactText(card.name).includes(c))
    if (includesMatches.length === 1) return includesMatches[0]
    const reverseMatches = cards.filter((card) => c.includes(compactText(card.name)) && compactText(card.name).length >= 3)
    if (reverseMatches.length === 1) return reverseMatches[0]
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Contexto de construção das transações e catálogos novos
// ---------------------------------------------------------------------------

interface BulkContext {
  data: DataSet
  kind: BulkKind
  defaultStatus?: string
  fallbackYear: number
  referenceMonth?: number
  monthPayment?: number
  yearPayment?: number
  defaultCardId?: string
  defaultPersonId?: string
  defaultAccountId?: string
  /** Se true, recalcula month_payment/year_payment baseado no dia de fechamento do cartão, ignorando o que vier no CSV. */
  recalculateBillingMonth?: boolean
  pendingStatuses: Map<string, Status>
  created: {
    categories: Map<string, Category>
    subcategories: Map<string, Subcategory>
    accounts: Map<string, Account>
    cards: Map<string, Card>
    people: Map<string, Person>
    paymentMethods: Map<string, PaymentMethod>
  }
}

const cleanColor = (index: number) => ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4'][index % 6]

function allCategories(ctx: BulkContext): Category[] {
  return [...ctx.data.categories, ...ctx.created.categories.values()]
}

function allSubcategories(ctx: BulkContext): Subcategory[] {
  return [...ctx.data.subcategories, ...ctx.created.subcategories.values()]
}

function allAccounts(ctx: BulkContext): Account[] {
  return [...ctx.data.accounts, ...ctx.created.accounts.values()]
}

function allCards(ctx: BulkContext): Card[] {
  return [...ctx.data.cards, ...ctx.created.cards.values()]
}

function allPeople(ctx: BulkContext): Person[] {
  return [...ctx.data.people, ...ctx.created.people.values()]
}

function allPayments(ctx: BulkContext): PaymentMethod[] {
  return [...ctx.data.payment_methods, ...ctx.created.paymentMethods.values()]
}

function effectiveData(ctx: BulkContext): DataSet {
  return {
    ...ctx.data,
    categories: allCategories(ctx),
    subcategories: allSubcategories(ctx),
    accounts: allAccounts(ctx),
    cards: allCards(ctx),
    people: allPeople(ctx),
    payment_methods: allPayments(ctx),
    statuses: [...ctx.data.statuses, ...ctx.pendingStatuses.values()],
  }
}

function ensureCategory(ctx: BulkContext, rawName: string): Category | undefined {
  const name = rawName.trim().replace(/\s+/g, ' ')
  if (!name || looksLikeCatalogCode(name)) return undefined
  const cats = allCategories(ctx)
  const found = matchInCatalog(cats, name, 'category')
  if (found) return found
  const key = normalizeText(name)
  for (const item of ctx.created.categories.values()) {
    if (normalizeText(item.name) === key) return item
  }
  const item: Category = {
    id: newId('CAT'),
    name,
    color: cleanColor(ctx.created.categories.size),
    icon: '🏷️',
    active: true,
  }
  ctx.created.categories.set(key, item)
  return item
}

function ensureSubcategory(ctx: BulkContext, categoryId: string, rawName: string): Subcategory | undefined {
  const name = rawName.trim().replace(/\s+/g, ' ')
  if (!name || !categoryId || looksLikeCatalogCode(name)) return undefined
  const subs = allSubcategories(ctx)
  const found = resolveSubcategoryInCategory(subs, categoryId, name)
  if (found) return found
  const key = `${categoryId}:${normalizeText(name)}`
  const created = ctx.created.subcategories.get(key)
  if (created) return created
  const item: Subcategory = { id: newId('SUB'), category_id: categoryId, name, active: true }
  ctx.created.subcategories.set(key, item)
  return item
}

function ensureAccount(ctx: BulkContext, rawName: string): Account | undefined {
  const name = rawName.trim().replace(/\s+/g, ' ')
  if (!name || looksLikeCatalogCode(name)) return undefined
  const accounts = allAccounts(ctx)
  const found = matchSheetAccount(accounts, name) ?? matchInCatalog(accounts, name, 'account')
  if (found) return found
  const key = normalizeText(name)
  const item: Account = { id: newId('ACC'), name, type: 'Corrente', initial_balance: 0 }
  ctx.created.accounts.set(key, item)
  return item
}

function ensureCard(ctx: BulkContext, rawName: string, accountId: string): Card | undefined {
  const name = rawName.trim().replace(/\s+/g, ' ')
  if (!name || looksLikeCatalogCode(name)) return undefined
  const cards = allCards(ctx)
  const found = matchSheetCard(cards, allAccounts(ctx), name) ?? matchInCatalog(cards, name, 'card')
  if (found) return found
  const item: Card = {
    id: newId('CARD'),
    name,
    account_id: accountId,
    limit_amount: 0,
    closing_day: 1,
    due_day: 10,
    active: true,
  }
  ctx.created.cards.set(normalizeText(name), item)
  return item
}

function ensurePerson(ctx: BulkContext, rawName: string): Person | undefined {
  const name = rawName.trim().replace(/\s+/g, ' ')
  if (!name || looksLikeCatalogCode(name)) return undefined
  const people = allPeople(ctx)
  const found = matchInCatalog(people, name, 'person')
  if (found) return found
  const item: Person = { id: newId('PES'), name, relationship: 'Contato', active: true }
  ctx.created.people.set(normalizeText(name), item)
  return item
}

const CANONICAL_PAYMENT: Record<string, string> = {
  payCredito: 'Crédito',
  payDebito: 'Débito',
  payPix: 'Pix',
  payDinheiro: 'Dinheiro',
  payTransferencia: 'Transferência',
  payDebitoAutomatico: 'Débito automático',
  payRecebidos: 'Recebidos',
}

function cleanPaymentLabel(raw: string): string {
  const code = raw.toUpperCase().replace(/\s+/g, '')
  const base = SHEET_PAYMENT_IDS[code] ?? raw
  const tag = paymentTagOf(base)
  if (tag && CANONICAL_PAYMENT[tag]) return CANONICAL_PAYMENT[tag]
  return base
}

function ensurePaymentMethod(ctx: BulkContext, rawName: string): PaymentMethod | undefined {
  const label = cleanPaymentLabel(rawName)
  if (!label || looksLikeCatalogCode(label)) return undefined
  const methods = allPayments(ctx)
  const found = matchInCatalog(methods, label, 'payment')
  if (found) return found
  const item: PaymentMethod = { id: newId('PAY'), name: label }
  ctx.created.paymentMethods.set(normalizeText(label), item)
  return item
}

function cleanDescriptionAndInstallments(
  rawDesc: string,
  record: RawRecord,
): { description: string; installment: number | null; totalInstallments: number | null } {
  let description = rawDesc.replace(/\s+/g, ' ').trim()
  description = description.replace(/^\d{2}\/\d{2}\/\d{4}\s+/, '').trim()

  let inst = toInt(record.installment)
  let total = toInt(record.totalInstallments)

  const instStr = str(record.installment)
  const slashInInst = instStr.match(/^(\d{1,3})\s*\/\s*(\d{1,3})$/)
  if (slashInInst) {
    inst = Number(slashInInst[1])
    total = total ?? Number(slashInInst[2])
  }

  const wordMatch = description.match(/(?:^|\s)(?:parcela\s*)?(\d{1,3})\s*(?:\/|de)\s*(\d{1,3})(?=$|[\s)])/i)
  const explicitParcela = description.match(/parcela\s+(\d{1,3})\s*(?:\/|de)\s*(\d{1,3})/i)
  const parenSuffix = description.match(/\((\d{1,3})\/(\d{1,3})\)\s*$/)

  if (explicitParcela) {
    inst = inst ?? Number(explicitParcela[1])
    total = total ?? Number(explicitParcela[2])
    description = description
      .replace(/\s*[-–—]?\s*parcela\s+\d{1,3}\s*(?:\/|de)\s*\d{1,3}\s*$/i, '')
      .trim()
  } else if (parenSuffix && (inst !== null || Number(parenSuffix[2]) > 1)) {
    const pInst = Number(parenSuffix[1])
    const pTotal = Number(parenSuffix[2])
    if ((inst === null || inst === pInst) && (total === null || total === pTotal) && pTotal > 1 && pTotal <= 120) {
      inst = pInst
      total = pTotal
      description = description.replace(/\s*\(\d{1,3}\/\d{1,3}\)\s*$/, '').trim()
    }
  } else if (wordMatch && total !== null) {
    description = description.replace(/\s+(\d{1,3})\s*\/\s*(\d{1,3})\s*$/, '').trim()
  }

  if (total !== null && total > 1 && total <= 999) {
    const safeInst = Math.min(Math.max(inst ?? 1, 1), total)
    return { description, installment: safeInst, totalInstallments: total }
  }
  return { description, installment: null, totalInstallments: null }
}

function cleanNotes(raw: string): string {
  return raw
    .replace(/\bid_parcela\s*:\s*[^\s,;|]+/gi, '')
    .replace(/\bTAG\d{3,}\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;|·\-–—]+|[\s,;|·\-–—]+$/g, '')
    .trim()
}

function recordToTransaction(ctx: BulkContext, record: RawRecord): Transaction | null {
  const date = parseDate(record.date, ctx.fallbackYear, ctx.referenceMonth)
  const parsedAmount = parseAmount(record.amount)
  const rawDesc = str(record.description)
  if (!date || parsedAmount === null || parsedAmount === 0 || !rawDesc) return null

  const { description, installment, totalInstallments } = cleanDescriptionAndInstallments(rawDesc, record)
  if (!description) return null

  const amount = Math.abs(parsedAmount)
  const totalAmountRaw = parseAmount(record.totalAmount)
  const totalAmount =
    totalInstallments !== null
      ? totalAmountRaw !== null && totalAmountRaw >= amount && totalAmountRaw > 0
        ? Math.abs(totalAmountRaw)
        : round2(amount * totalInstallments)
      : null

  const kindHint: BulkKind = record.kindHint ?? ctx.kind
  const allCats = allCategories(ctx)
  const allSubs = allSubcategories(ctx)

  const rawCat = str(record.category)
  const rawSub = str(record.subcategory)
  const subCodeUpper = rawSub.toUpperCase().replace(/\s+/g, '')
  const sheetSub = SHEET_SUBCATEGORY_IDS[subCodeUpper]

  let cat: Category | undefined
  if (rawCat) {
    cat = matchInCatalog(allCats, rawCat, 'category')
    if (!cat && !looksLikeCatalogCode(rawCat)) cat = ensureCategory(ctx, rawCat)
  }

  // Subcategoria por código SUBxxx da planilha tem par (categoria, nome) conhecido:
  // reconcilia a categoria para não colocar KaBuM (SUB063) em Eletrônicos (CAT016).
  if (sheetSub) {
    const parentCat = matchInCatalog(allCategories(ctx), sheetSub[0], 'category')
    if (parentCat) cat = parentCat
  } else if (rawSub && !rawCat && !looksLikeCatalogCode(rawSub)) {
    const globalSub = matchInCatalog(allSubs, rawSub, 'subcategory')
    if (globalSub) cat = allCategories(ctx).find((c) => c.id === globalSub.category_id)
  }

  let subId = ''
  if (rawSub && cat) {
    const inCat = resolveSubcategoryInCategory(allSubcategories(ctx), cat.id, rawSub)
    if (inCat) subId = inCat.id
    else if (!looksLikeCatalogCode(rawSub)) {
      const createdSub = ensureSubcategory(ctx, cat.id, rawSub)
      if (createdSub) subId = createdSub.id
    }
  } else if (rawSub && sheetSub && !cat) {
    const inCat = matchInCatalog(allSubcategories(ctx), sheetSub[1], 'subcategory')
    if (inCat) {
      subId = inCat.id
      cat = allCategories(ctx).find((c) => c.id === inCat.category_id)
    }
  }

  const dataForRules = effectiveData(ctx)
  if (!cat || (!subId && rawSub === '')) {
    const rule = inferSubcategoryRule(dataForRules, description)
    if (rule && dataForRules.categories.some((c) => c.id === rule.categoryId)) {
      if (!cat) {
        cat = dataForRules.categories.find((c) => c.id === rule.categoryId)
        if (cat && rule.subcategoryId) {
          const sub = dataForRules.subcategories.find(
            (s) => s.id === rule.subcategoryId && s.category_id === cat?.id,
          )
          if (sub) subId = sub.id
        }
      } else if (!subId && rule.categoryId === cat.id && rule.subcategoryId) {
        subId = rule.subcategoryId
      }
    }
  }

  const categoryId =
    cat?.id ??
    (kindHint === 'receita' ? findIncomeCategoryId(dataForRules) : findExpenseCategoryId(dataForRules))

  // Pagamento
  const rawPayment = str(record.payment)
  let payment: PaymentMethod | undefined
  if (rawPayment) {
    payment = matchInCatalog(allPayments(ctx), rawPayment, 'payment')
    if (!payment) {
      if (!looksLikeCatalogCode(rawPayment)) payment = ensurePaymentMethod(ctx, rawPayment)
      else if (SHEET_PAYMENT_IDS[rawPayment.toUpperCase().replace(/\s+/g, '')]) {
        payment = ensurePaymentMethod(ctx, rawPayment)
      }
    }
  }

  // Cartão e Conta
  const allAccs = allAccounts(ctx)
  const allCds = allCards(ctx)
  let cardId = ''
  if (record.cardId && allCds.some((c) => c.id === record.cardId)) {
    cardId = record.cardId
  } else {
    const rawCard = str(record.card)
    if (rawCard) {
      const byName = matchInCatalog(allCds, rawCard, 'card')
      const bySheet = matchSheetCard(allCds, allAccs, rawCard)
      const foundCard = byName ?? bySheet
      if (foundCard) cardId = foundCard.id
      else if (!looksLikeCatalogCode(rawCard)) {
        const resolvedAccountBeforeCard = resolveAccountId(ctx, record, '')
        const createdCard = ensureCard(ctx, rawCard, resolvedAccountBeforeCard)
        if (createdCard) cardId = createdCard.id
      }
    } else if (ctx.defaultCardId && allCds.some((c) => c.id === ctx.defaultCardId)) {
      cardId = ctx.defaultCardId
    }
  }

  if (!payment) {
    payment =
      defaultPaymentMethodFor(dataForRules, Boolean(cardId), description) ??
      ensurePaymentMethod(ctx, 'Pix')
  }

  let accountId = resolveAccountId(ctx, record, cardId)
  if (!accountId && allAccounts(ctx).length === 0) {
    accountId = ensureAccount(ctx, 'Conta principal')?.id ?? ''
  }

  // Pessoa
  let personId = ''
  if (record.personId && allPeople(ctx).some((p) => p.id === record.personId)) {
    personId = record.personId
  } else if (ctx.defaultPersonId && allPeople(ctx).some((p) => p.id === ctx.defaultPersonId)) {
    personId = ctx.defaultPersonId
  } else {
    const rawPerson = str(record.person)
    if (rawPerson && !looksLikeCatalogCode(rawPerson)) {
      personId = ensurePerson(ctx, rawPerson)?.id ?? ''
    } else if (rawPerson) {
      personId = findTitularPersonId({ people: allPeople(ctx) })
    } else {
      personId = findTitularPersonId({ people: allPeople(ctx) })
    }
  }

  const incomeCategory = isIncomeCategory(dataForRules, categoryId)
  const fallbackStatus = ctx.defaultStatus ?? (incomeCategory || kindHint === 'receita' ? 'Recebido' : 'Pago')
  const statusResolution = resolveStatus(
    dataForRules.statuses,
    str(record.status) || undefined,
    fallbackStatus,
    ctx.pendingStatuses,
  )

  // Mês/ano de pagamento: se recalculateBillingMonth=true, usa fatura do cartão (dia de fechamento);
  // senão: explícito no registro > opção de importação > fatura do cartão > mês da compra.
  const card = cardId ? allCds.find((c) => c.id === cardId) : undefined
  const billing =
    card && card.closing_day >= 1 && card.closing_day <= 31
      ? calculateBillingMonth(date, card.closing_day)
      : null
  const monthPayment =
    ctx.recalculateBillingMonth
      ? billing?.month ?? Number(date.slice(5, 7))
      : parseMonthPayment(record.monthPayment) ??
        (ctx.monthPayment && ctx.monthPayment >= 1 && ctx.monthPayment <= 12 ? ctx.monthPayment : null) ??
        billing?.month ??
        Number(date.slice(5, 7))
  const yearPayment =
    ctx.recalculateBillingMonth
      ? billing?.year ?? Number(date.slice(0, 4))
      : parseYearPayment(record.yearPayment) ??
        (ctx.yearPayment && ctx.yearPayment >= 2000 ? ctx.yearPayment : null) ??
        billing?.year ??
        Number(date.slice(0, 4))

  const timestamp = new Date().toISOString()
  return {
    id: newId('TXN'),
    date,
    description,
    amount,
    payment_method_id: payment?.id ?? '',
    category_id: categoryId,
    subcategory_id: subId,
    card_id: cardId,
    account_id: accountId,
    person_id: personId,
    status_id: statusResolution.id,
    installment: totalInstallments !== null ? installment : null,
    total_installments: totalInstallments,
    total_amount: totalInstallments !== null ? totalAmount : null,
    month_payment: monthPayment,
    year_payment: yearPayment,
    tag_id: '',
    notes: cleanNotes(str(record.notes)),
    series_id: null,
    created_at: timestamp,
    updated_at: timestamp,
  }
}

function resolveAccountId(ctx: BulkContext, record: RawRecord, cardId: string): string {
  const allAccs = allAccounts(ctx)
  if (record.accountId && allAccs.some((a) => a.id === record.accountId)) return record.accountId

  const rawAccount = str(record.account)
  if (rawAccount) {
    const bySheet = matchSheetAccount(allAccs, rawAccount)
    if (bySheet) return bySheet.id
    const byName = matchInCatalog(allAccs, rawAccount, 'account')
    if (byName) return byName.id
    if (!looksLikeCatalogCode(rawAccount)) {
      const created = ensureAccount(ctx, rawAccount)
      if (created) return created.id
    }
  }

  if (cardId) {
    const card = allCards(ctx).find((c) => c.id === cardId)
    if (card && allAccs.some((a) => a.id === card.account_id)) return card.account_id
  }

  if (ctx.defaultAccountId && allAccs.some((a) => a.id === ctx.defaultAccountId)) return ctx.defaultAccountId
  return ctx.data.accounts[0]?.id ?? allAccs[0]?.id ?? ''
}

// ---------------------------------------------------------------------------
// Texto livre: extrai data, valor e separa forma de pagamento / categoria / cartão
// ---------------------------------------------------------------------------

const DATE_IN_TEXT = /(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}\/\d{1,2}|\d{1,2}\s+(?:JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[A-ZÇ]*(?:\s+\d{4})?)/i
const MONEY_IN_TEXT = /(?:R\$\s*)?[-−]?\d{1,3}(?:\.\d{3})+,\d{2}|(?:R\$\s*)?[-−]?\d+,\d{2}/g
const PAYMENT_PHRASE = /\b(cart[aã]o\s+de\s+cr[eé]dito|cartao\s+de\s+credito|cr[eé]dito|credito|cart[aã]o\s+de\s+d[eé]bito|cartao\s+de\s+debito|d[eé]bito|debito|pix|dinheiro|boleto)\b/i

function strictMatchName<T extends { id: string; name: string }>(
  items: T[],
  phrase: string,
): T | undefined {
  const n = normalizeText(phrase)
  const c = compactText(phrase)
  if (!n) return undefined
  return items.find((item) => normalizeText(item.name) === n || (c.length >= 3 && compactText(item.name) === c))
}

function extractAfterPaymentTokens(
  afterText: string,
  data: DataSet,
): Pick<RawRecord, 'category' | 'subcategory' | 'account' | 'card'> {
  const tokens = normalizeText(afterText).split(' ').filter(Boolean)
  const result: Pick<RawRecord, 'category' | 'subcategory' | 'account' | 'card'> = {}
  let matchedCatId = ''

  const findCat = (phrase: string) =>
    strictMatchName(data.categories, phrase) ??
    (data.categories.find((c) => normalizeText(c.name) === normalizeText(SHEET_CATEGORY_IDS[phrase.toUpperCase()] ?? '')))
  const findSub = (phrase: string) => {
    const pool = matchedCatId ? data.subcategories.filter((s) => s.category_id === matchedCatId) : data.subcategories
    const local = strictMatchName(pool, phrase)
    if (local) return local
    const mapped = SHEET_SUBCATEGORY_IDS[phrase.toUpperCase()]?.[1]
    if (mapped) return strictMatchName(pool, mapped)
    return undefined
  }
  const findCard = (phrase: string) =>
    matchSheetCard(data.cards, data.accounts, phrase) ?? strictMatchName(data.cards, phrase)

  let i = 0
  while (i < tokens.length) {
    let advanced = false
    for (let len = Math.min(4, tokens.length - i); len >= 1; len--) {
      const phrase = tokens.slice(i, i + len).join(' ')
      if (!result.category) {
        const cat = findCat(phrase)
        if (cat) {
          result.category = cat.name
          matchedCatId = cat.id
          i += len
          advanced = true
          break
        }
      }
      if (!result.subcategory) {
        const sub = findSub(phrase)
        if (sub) {
          result.subcategory = sub.name
          if (!matchedCatId) {
            matchedCatId = sub.category_id
            const cat = data.categories.find((c) => c.id === sub.category_id)
            if (cat) result.category = cat.name
          }
          i += len
          advanced = true
          break
        }
      }
      if (!result.account) {
        const sheetAcc = matchSheetAccount(data.accounts, phrase)
        const acc = sheetAcc ?? strictMatchName(data.accounts, phrase)
        if (acc) {
          result.account = acc.name
          i += len
          advanced = true
          break
        }
      }
      if (!result.card) {
        const card = findCard(phrase)
        if (card) {
          result.card = card.name
          i += len
          advanced = true
          break
        }
      }
    }
    if (!advanced) i++
  }

  return result
}

export function freeTextRecords(text: string, data?: DataSet, fallbackYear = new Date().getFullYear()): RawRecord[] {
  const records: RawRecord[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const clean = rawLine
      .trim()
      .replace(/^[-•*]\s+/, '')
      .replace(/^\d{1,2}[.)]\s+/, '')
    if (!clean) continue

    const dateMatch = clean.match(DATE_IN_TEXT)
    const amounts = [...clean.matchAll(MONEY_IN_TEXT)]
    const amountMatch = amounts.at(-1)
    if (!dateMatch || !amountMatch) continue

    const afterAmountIndex = (amountMatch.index ?? 0) + amountMatch[0].length
    if (clean.slice(0, dateMatch.index).includes('R$')) continue
    const middle = clean.slice((dateMatch.index ?? 0) + dateMatch[0].length, amountMatch.index ?? afterAmountIndex)
      .replace(/\s+/g, ' ')
      .trim()
    if (!middle) continue

    const payMatch = middle.match(PAYMENT_PHRASE)
    const record: RawRecord = {
      date: dateMatch[0],
      amount: amountMatch[0].replace(/R\$\s*/gi, '').trim(),
    }

    if (payMatch && payMatch.index !== undefined) {
      const before = middle.slice(0, payMatch.index).replace(/[\s|;,/-]+$/g, '').trim()
      const after = middle.slice(payMatch.index + payMatch[0].length).replace(/^[\s|;,:/-]+/g, '').trim()
      record.description = before || middle
      record.payment = payMatch[1]
      if (data && after) {
        Object.assign(record, extractAfterPaymentTokens(after, data))
      }
    } else {
      record.description = middle.replace(/[|\t;]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
    }

    if (record.description && parseDate(record.date, fallbackYear) && parseAmount(record.amount) !== null) {
      records.push(record)
    }
  }
  return records
}

// ---------------------------------------------------------------------------
// Parser principal de texto (TSV/CSV colado, JSON, posicional sem cabeçalho, livre)
// ---------------------------------------------------------------------------

function jsonToRecords(value: unknown): RawRecord[] {
  const list = Array.isArray(value)
    ? value
    : ((value as { transactions?: unknown[]; rows?: unknown[] })?.transactions ??
      (value as { rows?: unknown[] })?.rows ??
      [])
  if (!Array.isArray(list)) return []
  const records: RawRecord[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const object = item as Record<string, unknown>
    const mapped: RawRecord = {}
    const prioritySeen = new Map<Field, number>()
    for (const [key, rawVal] of Object.entries(object)) {
      if (rawVal === null || rawVal === undefined) continue
      if (key === 'category_id' && typeof rawVal === 'string') mapped.category = rawVal
      const mappedInfo = HEADER_LOOKUP.get(normalizeHeaderKey(key))
      if (!mappedInfo) continue
      const prev = prioritySeen.get(mappedInfo.field)
      if (prev !== undefined && prev <= mappedInfo.priority) continue
      prioritySeen.set(mappedInfo.field, mappedInfo.priority)
      mapped[mappedInfo.field] = rawVal as CellValue
    }
    // Também aceita chaves camelCase do próprio app (monthPayment, totalInstallments etc.)
    const directKeys: Array<[keyof RawRecord, string]> = [
      ['monthPayment', 'monthPayment'],
      ['yearPayment', 'yearPayment'],
      ['totalInstallments', 'totalInstallments'],
      ['totalAmount', 'totalAmount'],
      ['cardId', 'cardId'],
      ['accountId', 'accountId'],
      ['personId', 'personId'],
    ]
    for (const [target, sourceKey] of directKeys) {
      const v = object[sourceKey]
      if (v !== undefined && v !== null) {
        if (target === 'cardId' || target === 'accountId' || target === 'personId') {
          ;(mapped as Record<string, unknown>)[target] = String(v)
        } else {
          ;(mapped as Record<string, unknown>)[target] = v as CellValue
        }
      }
    }
    records.push(mapped)
  }
  return records
}

function positionalRecords(rows: string[][], delimiter: string, fallbackYear: number): { records: RawRecord[]; rest: string[] } {
  const records: RawRecord[] = []
  const rest: string[] = []
  for (const row of rows) {
    const cells = row.map((c) => c.trim())

    // Aba "Parcelas" exportada sem cabeçalho (linha 1 vazia na planilha):
    // A:índice B:data C:descrição D:valorTotal E:totalParcelas F:valorParcela G:cartão H:categoria
    // I:pagamento J:subcategoria K:conta L:pessoa M:status N:parcelaAtual O:mes P:ano
    if (
      cells.length >= 15 &&
      /^\d+$/.test(cells[0] ?? '') &&
      parseDate(cells[1] ?? '', fallbackYear) &&
      parseAmount(cells[5] ?? '') !== null
    ) {
      records.push({
        date: cells[1],
        description: cells[2],
        amount: cells[5],
        totalAmount: cells[3] || undefined,
        totalInstallments: cells[4] || undefined,
        card: cells[6] || undefined,
        category: cells[7] || undefined,
        payment: cells[8] || undefined,
        subcategory: cells[9] || undefined,
        account: cells[10] || undefined,
        person: cells[11] || undefined,
        status: cells[12] || undefined,
        installment: cells[13] || undefined,
        monthPayment: cells[14] || undefined,
        yearPayment: cells[15] || undefined,
      })
      continue
    }

    const c0Date = parseDate(cells[0] ?? '', fallbackYear)
    const c2Amount = parseAmount(cells[2] ?? '')

    if (cells.length >= 8 && (delimiter === '\t' || delimiter === ';' || delimiter === ',') && c0Date && c2Amount !== null) {
      records.push({
        date: cells[0],
        description: cells[1],
        amount: cells[2],
        payment: cells[3] || undefined,
        category: cells[4] || undefined,
        subcategory: cells[5] || undefined,
        account: cells[6] || undefined,
        card: cells[7] || undefined,
        person: cells[8] || undefined,
        status: cells[9] || undefined,
        installment: cells[10] || undefined,
        totalInstallments: cells[11] || undefined,
        totalAmount: cells[12] || undefined,
        notes: (cells[14] ?? '').trim() || (cells[13] ?? '').trim(),
      })
      continue
    }

    if (cells.length >= 4 && cells.length < 8 && (delimiter === '\t' || delimiter === ';') && c0Date && c2Amount !== null) {
      records.push({
        date: cells[0],
        description: cells[1],
        amount: cells[2],
        payment: cells[3] || undefined,
        category: cells[4] || undefined,
        subcategory: cells[5] || undefined,
      })
      continue
    }

    rest.push(cells.join(' '))
  }
  return { records, rest }
}

export interface BuildFromRecordsExtra {
  skipped?: number
  source?: SourceKind
  meta?: BulkImportMeta
}

export function buildBulkResultFromRecords(
  records: RawRecord[],
  data: DataSet,
  options: BulkParseOptions = {},
  extra: BuildFromRecordsExtra = {},
): BulkImportResult {
  const now = new Date()
  const fallbackYear = options.referenceYear ?? options.yearPayment ?? now.getFullYear()
  const ctx: BulkContext = {
    data,
    kind: options.kind ?? 'despesa',
    defaultStatus: options.defaultStatus,
    fallbackYear,
    referenceMonth: options.referenceMonth,
    monthPayment: options.monthPayment,
    yearPayment: options.yearPayment,
    defaultCardId: options.defaultCardId,
    defaultPersonId: options.defaultPersonId,
    defaultAccountId: options.defaultAccountId,
    recalculateBillingMonth: options.recalculateBillingMonth,
    pendingStatuses: new Map(),
    created: {
      categories: new Map(),
      subcategories: new Map(),
      accounts: new Map(),
      cards: new Map(),
      people: new Map(),
      paymentMethods: new Map(),
    },
  }

  const rows: Transaction[] = []
  for (const record of records) {
    const row = recordToTransaction(ctx, record)
    if (row) rows.push(row)
  }

  const skipped = (extra.skipped ?? 0) + (records.length - rows.length)
  return {
    rows,
    skipped,
    source: extra.source ?? options.source ?? 'tabela',
    catalogs: filterReferencedCatalogs(rows, ctx),
    ...(extra.meta ? { meta: extra.meta } : {}),
  }
}

function filterReferencedCatalogs(rows: Transaction[], ctx: BulkContext): BulkImportCatalogs {
  const categoryIds = new Set(rows.map((r) => r.category_id).filter(Boolean))
  const subcategoryIds = new Set(rows.map((r) => r.subcategory_id).filter(Boolean))
  const accountIds = new Set(rows.map((r) => r.account_id).filter(Boolean))
  const cardIds = new Set(rows.map((r) => r.card_id).filter(Boolean))
  const personIds = new Set(rows.map((r) => r.person_id).filter(Boolean))
  const paymentIds = new Set(rows.map((r) => r.payment_method_id).filter(Boolean))
  const statusIds = new Set(rows.map((r) => r.status_id).filter(Boolean))

  const createdSubs = Array.from(ctx.created.subcategories.values())
  const createdCards = Array.from(ctx.created.cards.values())

  // Ponto fixo simples: subs referenciadas puxam suas categorias; cartões puxam suas contas.
  for (const sub of createdSubs) {
    if (subcategoryIds.has(sub.id)) categoryIds.add(sub.category_id)
  }
  for (const card of createdCards) {
    if (cardIds.has(card.id)) accountIds.add(card.account_id)
  }

  const statusMap = new Map<string, Status>()
  for (const st of ctx.pendingStatuses.values()) {
    if (statusIds.has(st.id)) statusMap.set(st.id, st)
  }

  return {
    categories: Array.from(ctx.created.categories.values()).filter((c) => categoryIds.has(c.id)),
    subcategories: createdSubs.filter((s) => subcategoryIds.has(s.id)),
    accounts: Array.from(ctx.created.accounts.values()).filter((a) => accountIds.has(a.id)),
    cards: createdCards.filter((c) => cardIds.has(c.id)),
    people: Array.from(ctx.created.people.values()).filter((p) => personIds.has(p.id)),
    payment_methods: Array.from(ctx.created.paymentMethods.values()).filter((p) => paymentIds.has(p.id)),
    statuses: Array.from(statusMap.values()),
  }
}

export function parseBulkText(text: string, data: DataSet, options: BulkParseOptions = {}): BulkImportResult {
  const trimmed = text.trim()
  const now = new Date()
  const fallbackYear = options.referenceYear ?? now.getFullYear()

  if (!trimmed) {
    return buildBulkResultFromRecords([], data, options, { source: options.source ?? 'tabela' })
  }

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      const records = jsonToRecords(parsed)
      if (records.length) {
        return buildBulkResultFromRecords(records, data, options, { source: 'json' })
      }
    } catch {
      // JSON inválido: segue para detecção de tabela/texto livre
    }
  }

  const delimiter = detectDelimiter(trimmed)
  const parsedRows = parseDelimited(trimmed, delimiter)

  if (parsedRows.length > 1) {
    const headerMap = (parsedRows[0] ?? []).map((h) => HEADER_LOOKUP.get(normalizeHeaderKey(h)))
    const contentHeaders = headerMap.filter((m) => m && (m.field === 'date' || m.field === 'description' || m.field === 'amount'))
    if (contentHeaders.length >= 1) {
      const records = headersToRecords(parsedRows)
      return buildBulkResultFromRecords(records, data, options, { source: options.source ?? 'tabela' })
    }
  }

  // Sem cabeçalho: tenta layout posicional de células tabuladas antes de texto livre.
  const positionalSource = parsedRows.length ? parsedRows : trimmed.split(/\r?\n/).map((l) => [l])
  const { records: positional, rest } = positionalRecords(positionalSource, delimiter, fallbackYear)
  const free = rest.length ? freeTextRecords(rest.join('\n'), data, fallbackYear) : []
  const combined = [...positional, ...free]
  const hasTabs = positional.length > 0
  return buildBulkResultFromRecords(combined, data, options, {
    source: options.source ?? (hasTabs ? 'tabela' : 'texto'),
  })
}
