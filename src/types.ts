export type ID = string

export interface Category {
  id: ID
  name: string
  color: string
  icon: string
  active: boolean
}

export interface Subcategory {
  id: ID
  category_id: ID
  name: string
  active: boolean
}

export interface Account {
  id: ID
  name: string
  type: string
  initial_balance: number
}

export interface Card {
  id: ID
  name: string
  account_id: ID
  limit_amount: number
  closing_day: number
  due_day: number
  active: boolean
}

export interface Person {
  id: ID
  name: string
  relationship: string
  active: boolean
}

export interface PaymentMethod {
  id: ID
  name: string
}

export interface Status {
  id: ID
  name: string
}

export interface Tag {
  id: ID
  name: string
  group_name: string
  pattern: string
}

export type ConfigBlock = 'Receitas' | 'Fixos' | 'Variavel' | 'Investimento'

export interface ConfigItem {
  id: ID
  block: ConfigBlock
  res_id: string
  show: boolean
  category_id: ID
  subcategory_id: ID | ''
  name: string
  type: 'Categoria' | 'Subcategoria'
  color: string
  icon: string
  card_id: ID | ''
}

export interface Savings {
  id: ID
  name: string
  target: number
  current: number
  color: string
  icon: string
}

export interface Transaction {
  id: ID
  date: string
  description: string
  amount: number
  payment_method_id: ID
  category_id: ID
  subcategory_id: ID | ''
  card_id: ID | ''
  account_id: ID
  person_id: ID
  status_id: ID
  installment: number | null
  total_installments: number | null
  total_amount: number | null
  month_payment: number
  year_payment: number
  tag_id: ID | ''
  notes: string
  series_id: ID | null
  created_at: string
  updated_at: string
}

export interface Database {
  categories: Category
  subcategories: Subcategory
  accounts: Account
  cards: Card
  people: Person
  payment_methods: PaymentMethod
  statuses: Status
  tags: Tag
  config: ConfigItem
  savings: Savings
  transactions: Transaction
}

export type TableName = keyof Database

export type DataSet = { [K in TableName]: Database[K][] }

export const TABLES: TableName[] = [
  'categories',
  'subcategories',
  'accounts',
  'cards',
  'people',
  'payment_methods',
  'statuses',
  'tags',
  'config',
  'savings',
  'transactions',
]
