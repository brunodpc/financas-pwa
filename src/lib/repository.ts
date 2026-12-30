import { TABLES, type DataSet, type Database, type TableName } from '../types'
import { supabase } from './supabase'
import { createSeedData } from './seed'

const STORAGE_KEY = 'financas:v1:dataset'
let localCache: DataSet | null = null

function persistLocal() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(localCache))
}

function ensureLocal(): DataSet {
  if (localCache) return localCache

  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored) {
    try {
      localCache = JSON.parse(stored) as DataSet
      return localCache
    } catch {
      localStorage.removeItem(STORAGE_KEY)
    }
  }

  localCache = createSeedData()
  persistLocal()
  return localCache
}

export function resetLocalDataset(): DataSet {
  localCache = createSeedData()
  persistLocal()
  return localCache
}

export function replaceLocalDataset(dataset: DataSet): DataSet {
  localCache = dataset
  persistLocal()
  return localCache
}

export async function loadAll(): Promise<DataSet> {
  if (!supabase) return structuredClone(ensureLocal())

  const result = {} as DataSet
  for (const table of TABLES) {
    const { data, error } = await supabase.from(table).select('*').order('id')
    if (error) throw new Error(`Falha ao carregar ${table}: ${error.message}`)
    result[table] = (data ?? []) as never
  }
  return result
}

export async function upsertRows<K extends TableName>(table: K, rows: Database[K][]): Promise<Database[K][]> {
  if (!rows.length) return rows

  // Nunca enviar strings vazias em chaves estrangeiras: converta '' → null.
  const cleanRows = rows.map((row) => {
    const cleaned: Record<string, unknown> = { ...row }
    for (const key of Object.keys(cleaned)) {
      if (key.endsWith('_id') && cleaned[key] === '') cleaned[key] = null
    }
    return cleaned as unknown as Database[K]
  })

  if (!supabase) {
    const dataset = ensureLocal()
    const list = dataset[table] as Database[K][]
    for (const row of cleanRows) {
      const index = list.findIndex((current) => current.id === row.id)
      if (index >= 0) list[index] = row
      else list.push(row)
    }
    persistLocal()
    return cleanRows
  }

  const userId = (await supabase.auth.getUser()).data.user?.id ?? null
  const payload = cleanRows.map((row) => ({ ...row, user_id: userId }))
  const { data, error } = await supabase.from(table).upsert(payload).select()
  if (error) throw new Error(`Falha ao salvar em ${table}: ${error.message}`)
  return (data ?? cleanRows) as Database[K][]
}

export async function upsertRow<K extends TableName>(table: K, row: Database[K]): Promise<Database[K]> {
  const [saved] = await upsertRows(table, [row])
  return saved ?? row
}

export interface CatalogTemplateApplyResult {
  applied: boolean
  version: number
  applied_version: number
  categories?: number
  subcategories?: number
  config?: number
}

export async function applyCatalogTemplate(force = false): Promise<CatalogTemplateApplyResult | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('apply_catalog_template', { p_force: force })
  if (error) throw new Error(`Falha ao aplicar catálogo inicial: ${error.message}`)
  return data as CatalogTemplateApplyResult
}

export async function deleteRow(table: TableName, id: string): Promise<void> {
  if (!supabase) {
    const dataset = ensureLocal()
    const list = dataset[table] as Array<{ id: string }>
    const index = list.findIndex((row) => row.id === id)
    if (index >= 0) list.splice(index, 1)
    persistLocal()
    return
  }

  const { error } = await supabase.from(table).delete().eq('id', id)
  if (error) throw new Error(`Falha ao excluir de ${table}: ${error.message}`)
}

export async function importDataset(dataset: DataSet): Promise<void> {
  if (!supabase) {
    replaceLocalDataset(dataset)
    return
  }
  for (const table of TABLES) {
    await upsertRows(table, dataset[table] as never)
  }
}
