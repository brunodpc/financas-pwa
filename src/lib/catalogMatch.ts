import type { Category, DataSet, PaymentMethod, Status, Subcategory } from '../types'
import { SHEET_CATEGORY_IDS, SHEET_PAYMENT_IDS, SHEET_STATUS_IDS, SHEET_SUBCATEGORY_IDS } from './sheetCatalogIds'
import { newId } from './format'

export type CatalogKind = 'category' | 'subcategory' | 'payment' | 'status' | 'account' | 'card' | 'person'

export const normalizeText = (value: string): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const compactText = (value: string): string => normalizeText(value).replace(/\s+/g, '')

export const normalizeHeaderKey = (value: string): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')

/** Códigos técnicos como BANK001, CARD001, PES001, ACC001: nunca viram nomes de catálogo. */
export function looksLikeCatalogCode(value: string): boolean {
  return /^(cat|sub|pag|st|sta|bank|acc|card|crd|car|pes|peo|tag|txn|ser)[_-]?\d+$/i.test(value.trim())
}

type Tag =
  | 'payCredito'
  | 'payDebito'
  | 'payPix'
  | 'payDinheiro'
  | 'payTransferencia'
  | 'payDebitoAutomatico'
  | 'payRecebidos'
  | 'payBoleto'
  | 'stPago'
  | 'stRecebido'
  | 'stDevendo'
  | 'stPendente'
  | 'stCancelado'

export type CatalogTag = Tag

export function paymentTagOf(value: string): CatalogTag | null {
  const n = normalizeText(value)
  if (!n) return null
  if (/debito automatico/.test(n)) return 'payDebitoAutomatico'
  if (/\bpix\b/.test(n)) return 'payPix'
  if (/dinheiro|especie|cash/.test(n)) return 'payDinheiro'
  if (/transferencia|\bted\b|\bdoc\b/.test(n) && !/credito/.test(n)) return 'payTransferencia'
  if (/boleto/.test(n)) return 'payBoleto'
  if (/credito|credit/.test(n) && /cartao|cart|cred/.test(n)) return 'payCredito'
  if (/^credito$/.test(n)) return 'payCredito'
  if (/debito/.test(n) && !/automatico/.test(n)) return 'payDebito'
  if (/recebidos?/.test(n)) return 'payRecebidos'
  if (/rendimento/.test(n)) return 'payRecebidos'
  return null
}

export function statusTagOf(value: string): CatalogTag | null {
  const n = normalizeText(value)
  if (!n) return null
  if (/cancel|anulad|estornado/.test(n)) return 'stCancelado'
  if (/recebid/.test(n)) return 'stRecebido'
  if (/devendo|devido|em debito|a receber|nao pago|nao quitado|em andamento/.test(n)) return 'stDevendo'
  if (/pendente|pendencia|em aberto|aberto|a pagar|aguardando/.test(n)) return 'stPendente'
  if (/^pago$|^paga$|quitad|liquidado|efetivado/.test(n)) return 'stPago'
  return null
}

const CANONICAL_STATUS_NAME: Record<string, string> = {
  stPago: 'Pago',
  stRecebido: 'Recebido',
  stDevendo: 'Devendo',
  stPendente: 'Pendente',
  stCancelado: 'Cancelado',
}

function tagMatchesItem(kind: CatalogKind, tag: Tag, itemName: string): boolean {
  const n = normalizeText(itemName)
  if (kind === 'status') {
    if (tag === 'stPago') return statusTagOf(n) === 'stPago'
    if (tag === 'stRecebido') return statusTagOf(n) === 'stRecebido'
    if (tag === 'stDevendo') return statusTagOf(n) === 'stDevendo'
    if (tag === 'stPendente') return statusTagOf(n) === 'stPendente'
    if (tag === 'stCancelado') return statusTagOf(n) === 'stCancelado'
    return false
  }
  if (kind === 'payment') {
    if (tag === 'payCredito') return paymentTagOf(n) === 'payCredito' || n === 'credito' || n === 'cartao de credito'
    return paymentTagOf(n) === tag
  }
  return false
}

export interface MatchOptions {
  categoryId?: string
  preferCategoryId?: string
}

/**
 * Procura um item de catálogo de forma segura: por ID real, código da planilha (PAG003, CAT006...),
 * nome exato normalizado, sinônimos conhecidos (Cartao de Credito -> Crédito) e prefixo de palavra inteira.
 * Nunca usa includes genérico que confunde "Mercado" com "Mercado Livre".
 */
export function matchInCatalog<T extends { id: string; name: string }>(
  items: T[],
  raw: string | null | undefined,
  kind: CatalogKind,
  options: MatchOptions = {},
): T | undefined {
  const text = String(raw ?? '').trim()
  if (!text || !items.length) return undefined

  const pool = options.categoryId
    ? items.filter((item) => (item as unknown as { category_id?: string }).category_id === options.categoryId)
    : items
  const activePool = pool.length || !options.categoryId ? pool : items

  const byId = activePool.find((item) => item.id.toLowerCase() === text.toLowerCase()) ?? items.find((i) => i.id.toLowerCase() === text.toLowerCase())
  if (byId) return byId

  // Códigos públicos da planilha modelo: traduzem para nome e procuram nos itens do usuário.
  const upper = text.toUpperCase().replace(/\s+/g, '')
  let mappedName: string | undefined
  if (kind === 'category') mappedName = SHEET_CATEGORY_IDS[upper]
  else if (kind === 'payment') mappedName = SHEET_PAYMENT_IDS[upper]
  else if (kind === 'status') mappedName = SHEET_STATUS_IDS[upper]
  else if (kind === 'subcategory') mappedName = SHEET_SUBCATEGORY_IDS[upper]?.[1]
  if (mappedName) {
    const mapped = matchInCatalog(items, mappedName, kind, { categoryId: options.categoryId })
    if (mapped) return mapped
  }

  // IDs que só existem na planilha antiga (BANK001, CARD001...) nunca casam por prefixo de código.
  const n = normalizeText(text)
  const c = compactText(text)
  if (!n) return undefined

  const exact = activePool.find((item) => normalizeText(item.name) === n)
  if (exact) return exact
  if (n.length >= 3) {
    const compactExact = activePool.find((item) => compactText(item.name) === c)
    if (compactExact) return compactExact
  }

  // Sinônimos de forma de pagamento e status (PAG003/Cartao de Credito -> Crédito).
  if (kind === 'payment') {
    const tag = paymentTagOf(text)
    if (tag) {
      const found = activePool.find((item) => tagMatchesItem('payment', tag, item.name))
      if (found) return found
    }
  }
  if (kind === 'status') {
    const tag = statusTagOf(text)
    if (tag) {
      const found = activePool.find((item) => tagMatchesItem('status', tag, item.name))
      if (found) return found
      // Pendente não vira Pago; se não existe Pendente e o termo era aberto/a pagar, evita Pago.
      return undefined
    }
  }

  if (kind === 'status' || kind === 'payment') {
    // Não faz prefixo parcial em status/pagamento para não misturar Pago com Pendente.
    return undefined
  }

  if (looksLikeCatalogCode(text)) return undefined

  // Prefixo de palavra inteira (ex.: "Rosa Maria" -> "Rosa Maria de Paula", "Mercado Livr" não casa "Mercado").
  if (n.length >= 4) {
    const prefixMatches = activePool.filter((item) => {
      const iname = normalizeText(item.name)
      return iname.startsWith(`${n} `) || n.startsWith(`${iname} `)
    })
    if (prefixMatches.length === 1) return prefixMatches[0]
    if (prefixMatches.length > 1 && options.preferCategoryId) {
      const inCat = prefixMatches.find(
        (item) => (item as unknown as { category_id?: string }).category_id === options.preferCategoryId,
      )
      if (inCat) return inCat
    }
  }

  // Pessoa: primeiro nome único (ex.: "Bruno P Costa" -> "Bruno de Paula").
  if (kind === 'person') {
    const first = n.split(' ')[0]
    if (first && first.length >= 2) {
      const sameFirst = activePool.filter((item) => normalizeText(item.name).split(' ')[0] === first)
      if (sameFirst.length === 1) return sameFirst[0]
    }
    // Todos os tokens significativos presentes (ex.: "Rosa Paula" -> "Rosa Maria de Paula").
    const tokens = n.split(' ').filter((token) => token.length >= 3 && !['dos', 'das'].includes(token))
    if (tokens.length >= 2) {
      const subset = activePool.filter((item) => {
        const iname = ` ${normalizeText(item.name)} `
        return tokens.every((token) => iname.includes(` ${token} `))
      })
      if (subset.length === 1) return subset[0]
    }
  }

  return undefined
}

export function isIncomeCategory(
  data: Pick<DataSet, 'categories' | 'config'>,
  categoryId: string,
): boolean {
  if (!categoryId) return false
  if (categoryId === 'CAT011') return true
  if (data.config?.some((item) => item.block === 'Receitas' && item.show !== false && item.category_id === categoryId)) return true
  const cat = data.categories.find((item) => item.id === categoryId)
  const n = cat ? normalizeText(cat.name) : ''
  return n === 'receitas' || n === 'receita' || n === 'renda' || n === 'income'
}

export function findIncomeCategoryId(data: Pick<DataSet, 'categories' | 'config'>): string {
  const fromConfig = data.config?.filter((item) => item.block === 'Receitas' && item.show !== false) ?? []
  if (fromConfig.length) {
    const counts = new Map<string, number>()
    for (const item of fromConfig) counts.set(item.category_id, (counts.get(item.category_id) ?? 0) + 1)
    const best = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0]
    if (best && data.categories.some((c) => c.id === best)) return best
  }
  const named = data.categories.find((item) => {
    const n = normalizeText(item.name)
    return n === 'receitas' || n === 'receita'
  })
  if (named) return named.id
  const cat11 = data.categories.find((item) => item.id === 'CAT011')
  if (cat11) return cat11.id
  return data.categories[0]?.id ?? ''
}

export function findExpenseCategoryId(data: Pick<DataSet, 'categories' | 'config'>): string {
  const diversos = data.categories.find((item) => normalizeText(item.name) === 'diversos' && !isIncomeCategory(data, item.id))
  if (diversos) return diversos.id
  const nonIncome = data.categories.find((item) => item.active !== false && !isIncomeCategory(data, item.id))
  return nonIncome?.id ?? data.categories[0]?.id ?? ''
}

export function findTitularPersonId(data: Pick<DataSet, 'people'>): string {
  const titular = data.people.find((item) => normalizeText(item.relationship ?? '') === 'titular')
  if (titular) return titular.id
  const byName = data.people.find((item) => /^titular$/i.test(normalizeText(item.name)))
  return byName?.id ?? data.people[0]?.id ?? ''
}

export function resolvePaymentMethodTag(
  paymentMethods: PaymentMethod[],
  tag: Tag,
): PaymentMethod | undefined {
  return paymentMethods.find((item) => tagMatchesItem('payment', tag, item.name))
}

export function resolveStatusByTag(statuses: Status[], tag: Tag): Status | undefined {
  return statuses.find((item) => tagMatchesItem('status', tag, item.name))
}

export interface StatusResolution {
  id: string
  name: string
  create?: Status
}

/**
 * Resolve o status respeitando 100% a escolha do usuário.
 * - Se pediu "Devendo"/"Pendente" e não existe no banco, cria o status em vez de trocar por "Pago".
 * - fallbackName só é usado quando NENHUM status foi informado na linha.
 */
export function resolveStatus(
  statuses: Status[],
  requested: string | undefined,
  fallbackName: string,
  pendingCreated: Map<string, Status>,
): StatusResolution {
  const explicit = String(requested ?? '').trim()
  const lookup = (term: string): Status | undefined =>
    statuses.find((s) => s.id.toLowerCase() === term.toLowerCase()) ??
    matchInCatalog(statuses, term, 'status') ??
    Array.from(pendingCreated.values()).find(
      (s) => s.id.toLowerCase() === term.toLowerCase() || normalizeText(s.name) === normalizeText(term),
    )

  if (explicit) {
    const found = lookup(explicit)
    if (found) return { id: found.id, name: found.name }
    const mapped = SHEET_STATUS_IDS[explicit.toUpperCase().replace(/\s+/g, '')]
    const tag = statusTagOf(mapped ?? explicit)
    const canonicalName = (tag && CANONICAL_STATUS_NAME[tag]) || mapped || explicit
    // Evita criar status com código cru (inclusive STxxx desconhecido).
    if (looksLikeCatalogCode(explicit) && !mapped) {
      const fb = lookup(fallbackName) ?? resolveStatusByTag(statuses, 'stPago') ?? statuses[0]
      if (fb) return { id: fb.id, name: fb.name }
    }
    const key = normalizeText(canonicalName)
    const already = pendingCreated.get(key)
    if (already) return { id: already.id, name: already.name }
    const item: Status = { id: newId('ST'), name: canonicalName }
    pendingCreated.set(key, item)
    return { id: item.id, name: item.name, create: item }
  }

  // Sem status informado: fallback seguro que nunca força "Pago" quando o fallback era Devendo/Pendente.
  const direct = lookup(fallbackName)
  if (direct) return { id: direct.id, name: direct.name }
  const fbTag = statusTagOf(fallbackName)
  if (fbTag === 'stPendente') {
    const devendo = resolveStatusByTag(statuses, 'stDevendo')
    if (devendo) return { id: devendo.id, name: devendo.name }
  }
  if (fbTag === 'stRecebido') {
    const pago = resolveStatusByTag(statuses, 'stPago')
    if (pago) return { id: pago.id, name: pago.name }
  }
  const fallback = statuses[0]
  if (fallback) return { id: fallback.id, name: fallback.name }
  // Banco ainda sem nenhum status: cria o status padrão pedido.
  const item: Status = { id: newId('ST'), name: CANONICAL_STATUS_NAME[fbTag ?? 'stPago'] ?? fallbackName ?? 'Pago' }
  pendingCreated.set(normalizeText(item.name), item)
  return { id: item.id, name: item.name, create: item }
}

export function defaultPaymentMethodFor(data: Pick<DataSet, 'payment_methods'>, useCredit: boolean, description = ''): PaymentMethod | undefined {
  if (useCredit) {
    const credit = resolvePaymentMethodTag(data.payment_methods, 'payCredito')
    if (credit) return credit
  }
  const d = normalizeText(description)
  if (/^pix\b|pix enviado|pix recebido/.test(d)) {
    const pix = resolvePaymentMethodTag(data.payment_methods, 'payPix')
    if (pix) return pix
  }
  const pix = resolvePaymentMethodTag(data.payment_methods, 'payPix')
  return pix ?? data.payment_methods[0]
}

// ---------------------------------------------------------------------------
// Regras públicas de categorização da planilha modelo (somente padrões de estabelecimento
// e nomes de categorias/subcategorias do catálogo padrão — sem dados financeiros pessoais).
// prio menor = mais específico (mesma convenção da coluna prioridade da planilha).
// ---------------------------------------------------------------------------
export interface DefaultCategoryRule {
  pattern: string
  categoryName: string
  subcategoryName: string
  prio: number
}

export const DEFAULT_CATEGORY_RULES: DefaultCategoryRule[] = [
  { pattern: 'amazon prime|prime video', categoryName: 'Assinaturas', subcategoryName: 'Prime Video', prio: 10 },
  { pattern: 'crunchyroll', categoryName: 'Assinaturas', subcategoryName: 'Crunchyroll', prio: 10 },
  { pattern: 'melimais|meli plus|meli\\b', categoryName: 'Assinaturas', subcategoryName: 'Meli Plus', prio: 10 },
  { pattern: 'netflix', categoryName: 'Assinaturas', subcategoryName: 'Netflix', prio: 10 },
  { pattern: 'spotify|deezer|youtube premium', categoryName: 'Assinaturas', subcategoryName: 'Servicos Digitais', prio: 20 },
  { pattern: 'pix recebido', categoryName: 'Receitas', subcategoryName: 'PIX Recebido', prio: 5 },
  { pattern: 'salario|folha de pagamento', categoryName: 'Receitas', subcategoryName: 'Salario', prio: 20 },
  { pattern: 'bolsa', categoryName: 'Receitas', subcategoryName: 'Bolsa', prio: 20 },
  { pattern: 'ifood|\\bifd\\b|delivery|rappi', categoryName: 'Alimentacao', subcategoryName: 'Delivery', prio: 20 },
  { pattern: 'pizza|pizzaria', categoryName: 'Alimentacao', subcategoryName: 'Pizza', prio: 25 },
  { pattern: 'lanchonete|restaurante|bistro|churrascaria|sabor|mcdonald|burger king|bk\\b|kfc', categoryName: 'Alimentacao', subcategoryName: 'Restaurante', prio: 30 },
  { pattern: 'marmita|quentinha|refeicao', categoryName: 'Alimentacao', subcategoryName: 'Marmita', prio: 30 },
  { pattern: 'padaria|pastel|pao\\b', categoryName: 'Alimentacao', subcategoryName: 'Pao', prio: 35 },
  { pattern: 'bebida|adega|distribuidora', categoryName: 'Alimentacao', subcategoryName: 'Bebidas', prio: 35 },
  { pattern: 'uber|\\b99app\\b|99pop|99 app', categoryName: 'Transporte', subcategoryName: 'Uber', prio: 20 },
  { pattern: 'combustivel|ipiranga|\\bshell\\b|petrobras|nobrega combust|\\bposto\\b|autoposto', categoryName: 'Transporte', subcategoryName: 'Combustivel', prio: 25 },
  { pattern: 'autopecas|pecas|mpcmotos|mcpecas', categoryName: 'Transporte', subcategoryName: 'Peças', prio: 30 },
  { pattern: 'oficina|mecanica|dudumotos', categoryName: 'Transporte', subcategoryName: 'Oficina', prio: 30 },
  { pattern: 'via motos|honda|yamaha|moto\\b', categoryName: 'Transporte', subcategoryName: 'Moto', prio: 40 },
  { pattern: 'farmacia|drogaria|droga raia|drogasil|pague menos|romero farmacia|g4 farma', categoryName: 'Saude', subcategoryName: 'Farmacia', prio: 20 },
  { pattern: 'manual saude|hapvida|unimed|plano de saude', categoryName: 'Saude', subcategoryName: 'Plano de Saude', prio: 20 },
  { pattern: 'hospital|consulta|clinica|medico', categoryName: 'Saude', subcategoryName: 'Consulta', prio: 30 },
  { pattern: 'energisa|energia eletrica|cpfl|enel', categoryName: 'Moradia', subcategoryName: 'Energia', prio: 30 },
  { pattern: 'cagepa|agua\\b|sanasa', categoryName: 'Moradia', subcategoryName: 'Agua', prio: 30 },
  { pattern: 'internet|claro fibra|vivo fibra|megalink', categoryName: 'Moradia', subcategoryName: 'Internet', prio: 40 },
  { pattern: 'aluguel', categoryName: 'Moradia', subcategoryName: 'Aluguel', prio: 30 },
  { pattern: 'condominio', categoryName: 'Moradia', subcategoryName: 'Condominio', prio: 30 },
  { pattern: 'construcao|cimento|tijolo|casa e construcao|js material', categoryName: 'Moradia', subcategoryName: 'Construcao', prio: 35 },
  { pattern: 'ferragem|parafusos', categoryName: 'Moradia', subcategoryName: 'Ferragens', prio: 35 },
  { pattern: 'mercado livre|mercadolivre|mercado\\*mercadolivre', categoryName: 'Compras', subcategoryName: 'Mercado Livre', prio: 12 },
  { pattern: 'shopee', categoryName: 'Compras', subcategoryName: 'Shopee', prio: 25 },
  { pattern: 'amazon(?! prime)|amazonmktplc', categoryName: 'Compras', subcategoryName: 'Amazon', prio: 40 },
  { pattern: 'shein|renner|riachuelo|\\bcea\\b|zara|roupas', categoryName: 'Compras', subcategoryName: 'Roupas', prio: 30 },
  { pattern: 'aliexpress', categoryName: 'Compras', subcategoryName: 'AliExpress', prio: 25 },
  { pattern: 'magalu|magazine luiza|magazineluiza', categoryName: 'Compras', subcategoryName: 'Magazine Luiza', prio: 30 },
  { pattern: 'casas bahia', categoryName: 'Compras', subcategoryName: 'Casas Bahia', prio: 30 },
  { pattern: 'kabum', categoryName: 'Compras', subcategoryName: 'KaBuM', prio: 30 },
  { pattern: 'terabyte|pichau|monitor|ssd', categoryName: 'Eletronicos', subcategoryName: 'Eletronicos', prio: 35 },
  { pattern: 'otica|oticas', categoryName: 'Saude', subcategoryName: 'Consulta', prio: 45 },
  { pattern: 'cosmetic|beleza|perfum', categoryName: 'Compras', subcategoryName: 'Outros', prio: 55 },
  { pattern: 'supermercado|super mercado|carrefour|bompreco|mateus|atacadao|atacado', categoryName: 'Mercado', subcategoryName: 'Supermercado', prio: 30 },
  { pattern: 'mercadinho|mercearia|coveniencia|conveniencia', categoryName: 'Mercado', subcategoryName: 'Mercadinho', prio: 30 },
  { pattern: 'hortifruti|quitanda', categoryName: 'Mercado', subcategoryName: 'Hortifruti', prio: 30 },
  { pattern: 'acougue|frigorifico', categoryName: 'Mercado', subcategoryName: 'Açougue', prio: 30 },
  { pattern: 'udemy|alura|curso|cursos|kiwify|hotmart', categoryName: 'Educacao', subcategoryName: 'Cursos', prio: 35 },
  { pattern: 'steam', categoryName: 'Lazer', subcategoryName: 'Steam', prio: 30 },
  { pattern: 'cinema|cinemark', categoryName: 'Lazer', subcategoryName: 'Cinema', prio: 30 },
  { pattern: 'pousada|hotel|booking|airbnb', categoryName: 'Lazer', subcategoryName: 'Viagens', prio: 35 },
  { pattern: 'tarifa|iof|anuidade|juros de fatura', categoryName: 'Financeiro', subcategoryName: 'Tarifas', prio: 40 },
  { pattern: 'pagamento de cartao|pagamento fatura', categoryName: 'Financeiro', subcategoryName: 'Pagamento de Cartao', prio: 15 },
  { pattern: '\\bpix enviado\\b', categoryName: 'Transferencias', subcategoryName: 'Pix Enviado', prio: 45 },
]

const compiledRules = DEFAULT_CATEGORY_RULES.map((rule) => ({
  ...rule,
  re: new RegExp(rule.pattern, 'i'),
  specificity: rule.pattern.length,
})).sort((a, b) => a.prio - b.prio || b.specificity - a.specificity)

export function inferSubcategoryRule(
  data: Pick<DataSet, 'categories' | 'subcategories' | 'tags' | 'config'>,
  description: string,
): { categoryId: string; subcategoryId: string } | null {
  const text = normalizeText(description)
  if (!text) return null

  // 1) Regras de tags cadastradas pelo próprio usuário têm prioridade máxima.
  for (const tag of data.tags ?? []) {
    if (!tag.pattern?.trim()) continue
    try {
      if (new RegExp(normalizeText(tag.pattern).replace(/\s+/g, '|'), 'i').test(text) || new RegExp(tag.pattern, 'i').test(description)) {
        const cat = matchInCatalog(data.categories, tag.group_name, 'category')
        if (cat) {
          const sub = data.subcategories.find((s) => s.category_id === cat.id && normalizeText(s.name) === normalizeText(tag.name))
          return { categoryId: cat.id, subcategoryId: sub?.id ?? '' }
        }
      }
    } catch {
      /* padrão inválido do usuário é ignorado */
    }
  }

  // 2) Regras públicas do modelo de planilha.
  for (const rule of compiledRules) {
    if (!rule.re.test(text)) continue
    const cat = matchInCatalog(data.categories, rule.categoryName, 'category')
    if (!cat) continue
    const subByName = data.subcategories.find(
      (s) => s.category_id === cat.id && normalizeText(s.name) === normalizeText(rule.subcategoryName),
    ) ?? matchInCatalog(data.subcategories, rule.subcategoryName, 'subcategory', { categoryId: cat.id })
    return { categoryId: cat.id, subcategoryId: subByName && subByName.category_id === cat.id ? subByName.id : '' }
  }

  return null
}

export function resolveSubcategoryInCategory(
  subcategories: Subcategory[],
  categoryId: string,
  raw: string | undefined,
): Subcategory | undefined {
  const text = String(raw ?? '').trim()
  if (!text || !categoryId) return undefined
  const upper = text.toUpperCase()
  if (looksLikeCatalogCode(text) && !SHEET_SUBCATEGORY_IDS[upper]) return undefined
  const pool = subcategories.filter((s) => s.category_id === categoryId)
  const found = matchInCatalog(pool, text, 'subcategory', { categoryId })
  return found && found.category_id === categoryId ? found : undefined
}

export function categoryIdFromSheetSub(subId: string): string | undefined {
  return SHEET_SUBCATEGORY_IDS[subId.toUpperCase()]?.[0]
}

export function sheetCategoryNameFromId(catId: string): string | undefined {
  return SHEET_CATEGORY_IDS[catId.toUpperCase()]
}

export type { Category }
