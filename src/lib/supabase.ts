import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null

export const isSupabaseMode = Boolean(supabase)

const signupFlag = import.meta.env.VITE_DISABLE_SIGNUP?.trim().toLowerCase() ?? ''
export const isSignupDisabled = ['1', 'true', 'yes'].includes(signupFlag)
