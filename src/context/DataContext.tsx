import type { Session } from '@supabase/supabase-js'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { TABLES, type DataSet, type Database, type TableName } from '../types'
import * as repository from '../lib/repository'
import { isSupabaseMode, supabase } from '../lib/supabase'
import { computeDashboard, type DashboardFilters } from '../lib/metrics'
import type { DashboardData } from '../lib/metrics'

interface AuthUser {
  email: string
  provider: string | null
}

/** A conta pode ter sido criada por e-mail e depois vinculada ao Google. */
function authUserFromSession(session: Session | null): AuthUser | null {
  if (!session?.user?.email) return null
  const meta = session.user.app_metadata as { provider?: string; providers?: string[] }
  return {
    email: session.user.email,
    provider: meta.providers?.includes('google') ? 'google' : meta.provider ?? null,
  }
}

interface DataContextValue {
  data: DataSet
  loading: boolean
  authLoading: boolean
  error: string | null
  mode: 'demo' | 'supabase'
  user: AuthUser | null
  filters: DashboardFilters
  setFilters: (patch: Partial<DashboardFilters>) => void
  dashboard: DashboardData
  save: <K extends TableName>(table: K, row: Database[K]) => Promise<void>
  saveMany: <K extends TableName>(table: K, rows: Database[K][]) => Promise<void>
  remove: (table: TableName, id: string) => Promise<void>
  reload: () => Promise<void>
  resetDemo: () => Promise<void>
  importData: (dataset: DataSet) => Promise<void>
  reapplyCatalogTemplate: () => Promise<void>
  signIn: (email: string, password: string) => Promise<void>
  signInWithGoogle: () => Promise<void>
  signUp: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const emptyDataSet = (): DataSet =>
  ({
    categories: [],
    subcategories: [],
    accounts: [],
    cards: [],
    people: [],
    payment_methods: [],
    statuses: [],
    tags: [],
    config: [],
    savings: [],
    transactions: [],
  }) as DataSet

const DataContext = createContext<DataContextValue | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<DataSet>(emptyDataSet)
  const [loading, setLoading] = useState(true)
  const [authLoading, setAuthLoading] = useState(isSupabaseMode)
  const [error, setError] = useState<string | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const now = new Date()
  const [filters, setFiltersState] = useState<DashboardFilters>({
    month: now.getMonth() + 1,
    year: now.getFullYear(),
    cardId: '',
    personId: '',
  })
  const filtersTouched = useRef(false)

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (supabase) {
        try {
          await repository.applyCatalogTemplate(false)
        } catch (templateError) {
          console.warn('Catálogo inicial não aplicado agora:', templateError)
        }
      }
      const next = await repository.loadAll()
      setData(next)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar os dados.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!supabase) {
      void reload()
      return
    }
    setAuthLoading(true)
    let knownUserId: string | null | undefined
    const syncSession = (session: Session | null) => {
      const nextUserId = session?.user?.id ?? null
      const changed = nextUserId !== knownUserId
      knownUserId = nextUserId
      setUser(authUserFromSession(session))
      setAuthLoading(false)
      if (nextUserId && changed) void reload()
    }
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      syncSession(session)
    })
    void supabase.auth.getSession().then(({ data: sessionData }) => {
      syncSession(sessionData.session)
    })
    return () => subscription.subscription.unsubscribe()
  }, [reload])

  useEffect(() => {
    if (!data.transactions.length || filtersTouched.current) return
    const available = data.transactions.some(
      (transaction) => transaction.month_payment === filters.month && transaction.year_payment === filters.year,
    )
    if (available) return
    const latest = data.transactions.reduce((best, transaction) => {
      const current = transaction.year_payment * 12 + transaction.month_payment
      const bestValue = best.year * 12 + best.month
      return current > bestValue
        ? { year: transaction.year_payment, month: transaction.month_payment }
        : best
    }, { year: filters.year, month: filters.month })
    setFiltersState((previous) => ({ ...previous, ...latest }))
  }, [data.transactions, filters.month, filters.year])

  const setFilters = useCallback((patch: Partial<DashboardFilters>) => {
    filtersTouched.current = true
    setFiltersState((previous) => ({ ...previous, ...patch }))
  }, [])

  const mergeRows = useCallback(<K extends TableName,>(table: K, rows: Database[K][]) => {
    setData((previous) => {
      const list = [...previous[table]]
      for (const row of rows) {
        const index = list.findIndex((current) => current.id === row.id)
        if (index >= 0) list[index] = row
        else list.push(row)
      }
      return { ...previous, [table]: list }
    })
  }, [])

  const save = useCallback(
    async <K extends TableName,>(table: K, row: Database[K]) => {
      const saved = await repository.upsertRow(table, row)
      mergeRows(table, [saved])
    },
    [mergeRows],
  )

  const saveMany = useCallback(
    async <K extends TableName,>(table: K, rows: Database[K][]) => {
      const saved = await repository.upsertRows(table, rows)
      mergeRows(table, saved)
    },
    [mergeRows],
  )

  const remove = useCallback(async (table: TableName, id: string) => {
    await repository.deleteRow(table, id)
    setData((previous) => ({
      ...previous,
      [table]: (previous[table] as Array<{ id: string }>).filter((row) => row.id !== id),
    }))
  }, [])

  const resetDemo = useCallback(async () => {
    const next = repository.resetLocalDataset()
    setData(next)
    filtersTouched.current = false
  }, [])

  const importData = useCallback(async (dataset: DataSet) => {
    await repository.importDataset(dataset)
    await reload()
  }, [reload])

  const reapplyCatalogTemplate = useCallback(async () => {
    if (!supabase) return
    await repository.applyCatalogTemplate(true)
    await reload()
  }, [reload])

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError) throw new Error(signInError.message)
    await reload()
  }, [reload])

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) return
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        scopes: 'openid email profile https://www.googleapis.com/auth/drive.file',
        redirectTo: window.location.href.split('#')[0],
      },
    })
    if (oauthError) throw new Error(oauthError.message)
  }, [])

  const signUp = useCallback(async (email: string, password: string) => {
    if (!supabase) return
    const { error: signUpError } = await supabase.auth.signUp({ email, password })
    if (signUpError) throw new Error(signUpError.message)
  }, [])

  const signOut = useCallback(async () => {
    if (!supabase) return
    await supabase.auth.signOut()
    setData(emptyDataSet())
  }, [])

  const dashboard = useMemo(() => computeDashboard(data, filters), [data, filters])

  const value = useMemo<DataContextValue>(
    () => ({
      data,
      loading,
      authLoading,
      error,
      mode: isSupabaseMode ? 'supabase' : 'demo',
      user,
      filters,
      setFilters,
      dashboard,
      save,
      saveMany,
      remove,
      reload,
      resetDemo,
      importData,
      reapplyCatalogTemplate,
      signIn,
      signInWithGoogle,
      signUp,
      signOut,
    }),
    [data, loading, authLoading, error, user, filters, setFilters, dashboard, save, saveMany, remove, reload, resetDemo, importData, reapplyCatalogTemplate, signIn, signInWithGoogle, signUp, signOut],
  )

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): DataContextValue {
  const context = useContext(DataContext)
  if (!context) throw new Error('useData precisa estar dentro de DataProvider')
  return context
}

export { TABLES }
