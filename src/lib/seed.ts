import type { ConfigItem, DataSet, Transaction } from '../types'

/**
 * Dados 100% fictícios usados no modo demo e no portfólio.
 * Nenhum nome, valor ou descrição desta planilha original foi preservado.
 */

function mulberry32(seed: number) {
  let value = seed
  return () => {
    value |= 0
    value = (value + 0x6d2b79f5) | 0
    let t = Math.imul(value ^ (value >>> 15), 1 | value)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const random = mulberry32(20261129)
const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]
const between = (min: number, max: number) => Math.round((min + random() * (max - min)) * 100) / 100
const money = (value: number) => Math.round(value * 100) / 100
const pad = (value: number) => String(value).padStart(3, '0')

const categoryDefs = [
  ['CAT001', 'Alimentação', '#f59e0b', '🍔'],
  ['CAT002', 'Mercado', '#22c55e', '🛒'],
  ['CAT003', 'Transporte', '#3b82f6', '🚗'],
  ['CAT004', 'Moradia', '#a16207', '🏠'],
  ['CAT005', 'Saúde', '#ef4444', '❤️'],
  ['CAT006', 'Compras', '#a855f7', '🛍️'],
  ['CAT007', 'Assinaturas', '#6366f1', '📺'],
  ['CAT008', 'Educação', '#14b8a6', '📚'],
  ['CAT009', 'Lazer', '#eab308', '🎮'],
  ['CAT010', 'Financeiro', '#64748b', '💳'],
  ['CAT011', 'Receitas', '#16a34a', '💰'],
  ['CAT012', 'Investimentos', '#0f766e', '📈'],
  ['CAT013', 'Transferências', '#92400e', '🔄'],
  ['CAT014', 'Trabalho', '#7c3aed', '💼'],
  ['CAT015', 'Diversos', '#94a3b8', '📌'],
] as const

const subcategoryNames: Record<string, string[]> = {
  CAT001: ['Restaurantes', 'Mercadinho', 'Lanchonete', 'Delivery'],
  CAT002: ['Supermercado', 'Hortifruti', 'Atacado'],
  CAT003: ['Combustível', 'Corridas', 'Manutenção', 'Estacionamento'],
  CAT004: ['Aluguel', 'Condomínio', 'Energia', 'Água', 'Internet'],
  CAT005: ['Farmácia', 'Consulta', 'Plano de saúde'],
  CAT006: ['Eletrônicos', 'Casa', 'Vestuário', 'Marketplace'],
  CAT007: ['Streaming', 'Música', 'Nuvem', 'Recarga'],
  CAT008: ['Mensalidade', 'Curso', 'Livros'],
  CAT009: ['Cinema', 'Viagem', 'Bebidas', 'Hobby'],
  CAT010: ['Tarifas', 'IOF', 'Seguros'],
  CAT011: ['Salário', 'Bolsa', 'Pix recebido', 'Reembolsos', 'Horas extras'],
  CAT012: ['Reserva de emergência', 'Reserva de oportunidade', 'Renda fixa', 'Fundos'],
  CAT013: ['Pix enviado', 'Transferência', 'Pagamento de fatura'],
  CAT014: ['Material', 'Ferramentas', 'Serviços'],
  CAT015: ['Diversos', 'Doações', 'Presentes'],
}

const subcategoryId = new Map<string, string>()
let subCounter = 0
const subcategories = Object.entries(subcategoryNames).flatMap(([categoryId, names]) =>
  names.map((name) => {
    const id = `SUB${pad(++subCounter)}`
    subcategoryId.set(`${categoryId}:${name}`, id)
    return { id, category_id: categoryId, name, active: true }
  }),
)

const categories = categoryDefs.map(([id, name, color, icon]) => ({ id, name, color, icon, active: true }))

const accounts = [
  { id: 'ACC001', name: 'Carteira', type: 'Dinheiro', initial_balance: 240 },
  { id: 'ACC002', name: 'Conta principal', type: 'PIX', initial_balance: 1850 },
  { id: 'ACC003', name: 'Conta corrente', type: 'Débito', initial_balance: 620 },
  { id: 'ACC004', name: 'Cartão principal', type: 'Crédito', initial_balance: 0 },
  { id: 'ACC005', name: 'Cartão secundário', type: 'Crédito', initial_balance: 0 },
]

const cards = [
  { id: 'CRD001', name: 'Cartão principal', account_id: 'ACC004', limit_amount: 6800, closing_day: 5, due_day: 12, active: true },
  { id: 'CRD002', name: 'Cartão secundário', account_id: 'ACC005', limit_amount: 3200, closing_day: 12, due_day: 20, active: true },
]

const people = [
  { id: 'PES001', name: 'Titular', relationship: 'Titular', active: true },
  { id: 'PES002', name: 'Familiar A', relationship: 'Família', active: true },
  { id: 'PES003', name: 'Familiar B', relationship: 'Família', active: true },
  { id: 'PES004', name: 'Colega A', relationship: 'Rateio', active: true },
  { id: 'PES005', name: 'Colega B', relationship: 'Rateio', active: true },
  { id: 'PES006', name: 'Colega C', relationship: 'Rateio', active: true },
  { id: 'PES007', name: 'Inquilino', relationship: 'Imóvel', active: true },
]

const paymentMethods = [
  { id: 'PAY001', name: 'Pix' },
  { id: 'PAY002', name: 'Cartão de débito' },
  { id: 'PAY003', name: 'Cartão de crédito' },
  { id: 'PAY004', name: 'Dinheiro' },
  { id: 'PAY005', name: 'Transferência' },
  { id: 'PAY006', name: 'Débito automático' },
  { id: 'PAY007', name: 'Recebidos' },
]

const statuses = [
  { id: 'ST001', name: 'Pago' },
  { id: 'ST002', name: 'Cancelado' },
  { id: 'ST003', name: 'Recebido' },
  { id: 'ST004', name: 'Pendente' },
  { id: 'ST005', name: 'Devendo' },
]

const tags = [
  { id: 'TAG001', name: 'marketplace', group_name: 'Compras', pattern: 'mercado livre|mercadolivre|amazon' },
  { id: 'TAG002', name: 'combustível', group_name: 'Transporte', pattern: 'posto|combustível' },
  { id: 'TAG003', name: 'delivery', group_name: 'Alimentação', pattern: 'ifood|99food|delivery' },
  { id: 'TAG004', name: 'farmácia', group_name: 'Saúde', pattern: 'farmácia|drogaria' },
  { id: 'TAG005', name: 'streaming', group_name: 'Assinaturas', pattern: 'prime video|crunchyroll|streaming' },
  { id: 'TAG006', name: 'supermercado', group_name: 'Mercado', pattern: 'mercado|supermercado|atacarejo' },
]

const config: ConfigItem[] = [
  { id: 'CFG001', block: 'Receitas', res_id: 'RES001', show: true, category_id: 'CAT011', subcategory_id: subId('CAT011', 'Salário'), name: 'Salário', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG002', block: 'Receitas', res_id: 'RES002', show: true, category_id: 'CAT011', subcategory_id: subId('CAT011', 'Bolsa'), name: 'Bolsa', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG003', block: 'Receitas', res_id: 'RES003', show: true, category_id: 'CAT011', subcategory_id: subId('CAT011', 'Pix recebido'), name: 'Pix recebido', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG004', block: 'Receitas', res_id: 'RES004', show: true, category_id: 'CAT011', subcategory_id: subId('CAT011', 'Reembolsos'), name: 'Reembolsos', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG010', block: 'Fixos', res_id: 'RES010', show: true, category_id: 'CAT004', subcategory_id: subId('CAT004', 'Aluguel'), name: 'Aluguel', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG011', block: 'Fixos', res_id: 'RES011', show: true, category_id: 'CAT004', subcategory_id: subId('CAT004', 'Condomínio'), name: 'Condomínio', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG012', block: 'Fixos', res_id: 'RES012', show: true, category_id: 'CAT004', subcategory_id: subId('CAT004', 'Energia'), name: 'Energia', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG013', block: 'Fixos', res_id: 'RES013', show: true, category_id: 'CAT004', subcategory_id: subId('CAT004', 'Água'), name: 'Água', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG014', block: 'Fixos', res_id: 'RES014', show: true, category_id: 'CAT004', subcategory_id: subId('CAT004', 'Internet'), name: 'Internet', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG015', block: 'Fixos', res_id: 'RES015', show: true, category_id: 'CAT008', subcategory_id: subId('CAT008', 'Mensalidade'), name: 'Mensalidade', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG016', block: 'Fixos', res_id: 'RES016', show: true, category_id: 'CAT007', subcategory_id: subId('CAT007', 'Recarga'), name: 'Recarga', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG020', block: 'Variavel', res_id: 'RES020', show: true, category_id: 'CAT001', subcategory_id: '', name: 'Alimentação', type: 'Categoria', color: '', icon: '', card_id: '' },
  { id: 'CFG021', block: 'Variavel', res_id: 'RES021', show: true, category_id: 'CAT002', subcategory_id: '', name: 'Mercado', type: 'Categoria', color: '', icon: '', card_id: '' },
  { id: 'CFG022', block: 'Variavel', res_id: 'RES022', show: true, category_id: 'CAT003', subcategory_id: '', name: 'Transporte', type: 'Categoria', color: '', icon: '', card_id: '' },
  { id: 'CFG023', block: 'Variavel', res_id: 'RES023', show: true, category_id: 'CAT005', subcategory_id: subId('CAT005', 'Farmácia'), name: 'Saúde', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG024', block: 'Variavel', res_id: 'RES024', show: true, category_id: 'CAT006', subcategory_id: '', name: 'Compras', type: 'Categoria', color: '', icon: '', card_id: '' },
  { id: 'CFG025', block: 'Variavel', res_id: 'RES025', show: true, category_id: 'CAT009', subcategory_id: '', name: 'Lazer', type: 'Categoria', color: '', icon: '', card_id: '' },
  { id: 'CFG026', block: 'Variavel', res_id: 'RES026', show: true, category_id: 'CAT013', subcategory_id: subId('CAT013', 'Pix enviado'), name: 'Pix enviado', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG027', block: 'Variavel', res_id: 'RES027', show: true, category_id: 'CAT015', subcategory_id: '', name: 'Diversos', type: 'Categoria', color: '', icon: '', card_id: '' },
  { id: 'CFG030', block: 'Investimento', res_id: 'RES030', show: true, category_id: 'CAT012', subcategory_id: subId('CAT012', 'Reserva de emergência'), name: 'Reserva de emergência', type: 'Subcategoria', color: '', icon: '', card_id: '' },
  { id: 'CFG031', block: 'Investimento', res_id: 'RES031', show: true, category_id: 'CAT012', subcategory_id: subId('CAT012', 'Reserva de oportunidade'), name: 'Reserva de oportunidade', type: 'Subcategoria', color: '', icon: '', card_id: '' },
]

const savings = [
  { id: 'SAV001', name: 'Reserva de emergência', target: 18000, current: 6420, color: '#34d399', icon: '🛟' },
  { id: 'SAV002', name: 'Reserva de oportunidade', target: 12000, current: 4180, color: '#818cf8', icon: '✨' },
  { id: 'SAV003', name: 'Viagem', target: 8000, current: 1950, color: '#fbbf24', icon: '✈️' },
]

function subId(categoryId: string, name: string): string {
  return subcategoryId.get(`${categoryId}:${name}`) ?? ''
}

let transactionCounter = 0

interface SeedInput {
  description: string
  amount: number
  category_id: string
  subcategory_id?: string
  payment_method_id?: string
  card_id?: string
  account_id?: string
  person_id?: string
  status_id?: string
  tag_id?: string
  date: string
  month: number
  year: number
  installment?: number
  total_installments?: number
  total_amount?: number
  series_id?: string | null
  notes?: string
}

function transaction(input: SeedInput): Transaction {
  const id = `TXN${pad(++transactionCounter)}`
  const now = `${input.year}-${String(input.month).padStart(2, '0')}-03T12:00:00`
  return {
    id,
    date: input.date,
    description: input.description,
    amount: money(input.amount),
    payment_method_id: input.payment_method_id ?? 'PAY001',
    category_id: input.category_id,
    subcategory_id: input.subcategory_id ?? '',
    card_id: input.card_id ?? '',
    account_id: input.account_id ?? 'ACC002',
    person_id: input.person_id ?? 'PES001',
    status_id: input.status_id ?? 'ST001',
    installment: input.installment ?? null,
    total_installments: input.total_installments ?? null,
    total_amount: input.total_amount ?? null,
    month_payment: input.month,
    year_payment: input.year,
    tag_id: input.tag_id ?? '',
    notes: input.notes ?? '',
    series_id: input.series_id ?? null,
    created_at: now,
    updated_at: now,
  }
}

const expenseTemplates: Array<{
  description: string
  category: string
  subcategory: string
  payment?: string
  tag?: string
  min: number
  max: number
}> = [
  { description: 'Mercado Natural', category: 'CAT002', subcategory: 'Supermercado', tag: 'TAG006', min: 45, max: 280 },
  { description: 'Hortifruti da Esquina', category: 'CAT002', subcategory: 'Hortifruti', tag: 'TAG006', min: 18, max: 95 },
  { description: 'Atacado Bom Preço', category: 'CAT002', subcategory: 'Atacado', tag: 'TAG006', min: 60, max: 320 },
  { description: 'Restaurante Sabor', category: 'CAT001', subcategory: 'Restaurantes', min: 22, max: 130 },
  { description: 'Padaria do Bairro', category: 'CAT001', subcategory: 'Lanchonete', min: 8, max: 45 },
  { description: 'Delivery Rápido', category: 'CAT001', subcategory: 'Delivery', tag: 'TAG003', min: 25, max: 90 },
  { description: 'Posto Combustível', category: 'CAT003', subcategory: 'Combustível', tag: 'TAG002', min: 40, max: 180 },
  { description: 'Corrida App', category: 'CAT003', subcategory: 'Corridas', min: 7, max: 35 },
  { description: 'Oficina Mecânica', category: 'CAT003', subcategory: 'Manutenção', min: 60, max: 260 },
  { description: 'Marketplace Geral', category: 'CAT006', subcategory: 'Marketplace', tag: 'TAG001', min: 30, max: 240 },
  { description: 'Loja de Eletrônicos', category: 'CAT006', subcategory: 'Eletrônicos', tag: 'TAG001', min: 50, max: 390 },
  { description: 'Material de Casa', category: 'CAT006', subcategory: 'Casa', min: 20, max: 160 },
  { description: 'Farmácia Central', category: 'CAT005', subcategory: 'Farmácia', tag: 'TAG004', min: 12, max: 140 },
  { description: 'Assinatura Streaming', category: 'CAT007', subcategory: 'Streaming', tag: 'TAG005', min: 15, max: 45 },
  { description: 'Cinema', category: 'CAT009', subcategory: 'Cinema', min: 20, max: 60 },
  { description: 'Presente', category: 'CAT015', subcategory: 'Presentes', min: 25, max: 150 },
  { description: 'Pagamento de fatura', category: 'CAT013', subcategory: 'Pagamento de fatura', min: 120, max: 520 },
]

function buildTransactions(): Transaction[] {
  const result: Transaction[] = []
  const months = [8, 9, 10, 11]
  const year = 2026

  for (const month of months) {
    const date = (day: number) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

    result.push(
      transaction({ description: 'Salário', amount: 3200 + between(0, 180), category_id: 'CAT011', subcategory_id: subId('CAT011', 'Salário'), date: date(5), month, year, status_id: 'ST003', payment_method_id: 'PAY007' }),
      transaction({ description: 'Bolsa', amount: 820, category_id: 'CAT011', subcategory_id: subId('CAT011', 'Bolsa'), date: date(8), month, year, status_id: 'ST003', payment_method_id: 'PAY007' }),
      transaction({ description: 'Pix recebido', amount: between(80, 420), category_id: 'CAT011', subcategory_id: subId('CAT011', 'Pix recebido'), date: date(14), month, year, status_id: 'ST003', payment_method_id: 'PAY007', person_id: pick(people).id }),
      transaction({ description: 'Reembolso', amount: between(30, 180), category_id: 'CAT011', subcategory_id: subId('CAT011', 'Reembolsos'), date: date(21), month, year, status_id: 'ST003', payment_method_id: 'PAY007', person_id: pick(people).id }),
    )

    const fixed = [
      ['Aluguel', 1250, 'Aluguel', 'PAY001'],
      ['Condomínio', 285, 'Condomínio', 'PAY001'],
      ['Energia', between(105, 165), 'Energia', 'PAY006'],
      ['Água', between(62, 95), 'Água', 'PAY006'],
      ['Internet', 99.9, 'Internet', 'PAY001'],
      ['Mensalidade', 480, 'Mensalidade', 'PAY001'],
      ['Recarga', 60, 'Recarga', 'PAY001'],
    ] as const

    for (const [description, amount, subcategory, payment] of fixed) {
      result.push(
        transaction({
          description,
          amount,
          category_id: description === 'Mensalidade' ? 'CAT008' : description === 'Recarga' ? 'CAT007' : 'CAT004',
          subcategory_id: subId(description === 'Mensalidade' ? 'CAT008' : description === 'Recarga' ? 'CAT007' : 'CAT004', subcategory),
          payment_method_id: payment,
          date: date(6 + Math.floor(random() * 8)),
          month,
          year,
        }),
      )
    }

    for (let index = 0; index < 30; index += 1) {
      const template = pick(expenseTemplates)
      const isCard = random() > 0.45
      const card = pick(cards)
      result.push(
        transaction({
          description: template.description,
          amount: between(template.min, template.max),
          category_id: template.category,
          subcategory_id: subId(template.category, template.subcategory),
          payment_method_id: isCard ? 'PAY003' : template.payment ?? 'PAY001',
          card_id: isCard ? card.id : '',
          account_id: isCard ? card.account_id : 'ACC002',
          person_id: random() > 0.78 ? pick(people.slice(1)).id : 'PES001',
          status_id: random() > 0.82 ? 'ST005' : 'ST001',
          tag_id: template.tag ?? '',
          date: date(1 + Math.floor(random() * 27)),
          month,
          year,
          notes: random() > 0.92 ? 'Lançamento de exemplo' : '',
        }),
      )
    }

    for (let seriesIndex = 0; seriesIndex < 3; seriesIndex += 1) {
      const total = 3 + Math.floor(random() * 4)
      const amount = between(45, 180)
      const card = pick(cards)
      const seriesId = `SER${month}${seriesIndex}`
      for (let installment = 1; installment <= total; installment += 1) {
        const targetMonth = month + installment - 1
        const targetYear = targetMonth > 12 ? year + 1 : year
        const normalizedMonth = targetMonth > 12 ? targetMonth - 12 : targetMonth
        result.push(
          transaction({
            description: `Parcela ${installment}/${total}`,
            amount,
            total_amount: money(amount * total),
            category_id: 'CAT006',
            subcategory_id: subId('CAT006', 'Casa'),
            payment_method_id: 'PAY003',
            card_id: card.id,
            account_id: card.account_id,
            status_id: installment === 1 ? 'ST001' : 'ST005',
            date: `${targetYear}-${String(normalizedMonth).padStart(2, '0')}-03`,
            month: normalizedMonth,
            year: targetYear,
            installment,
            total_installments: total,
            series_id: seriesId,
          }),
        )
      }
    }
  }

  return result
}

export function createSeedData(): DataSet {
  return {
    categories,
    subcategories,
    accounts,
    cards,
    people,
    payment_methods: paymentMethods,
    statuses,
    tags,
    config,
    savings,
    transactions: buildTransactions(),
  }
}
