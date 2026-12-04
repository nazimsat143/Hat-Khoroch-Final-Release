import { createClient } from '@supabase/supabase-js'

// This project is pinned to the newly supplied Supabase project.
// Browser code must only use the public publishable key; never add a secret/service-role key here.
const metaEnv = (import.meta as any)?.env || {}
const url = (metaEnv.VITE_SUPABASE_URL as string | undefined) || 'https://zeeinbrbljsuaysdotow.supabase.co'
const publishableKey = (metaEnv.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) || 'sb_publishable_3w6c-_NKj-mNn4bzQCqwEg_M53A3aGS'

function createResilientStorage() {
  const memoryStore = new Map<string, string>()

  return {
    getItem(key: string): string | null {
      try {
        const val = window.localStorage.getItem(key)
        if (val !== null) return val
      } catch {
        // ignore localStorage access restrictions
      }
      try {
        const sVal = window.sessionStorage.getItem(key)
        if (sVal !== null) return sVal
      } catch {
        // ignore sessionStorage access restrictions
      }
      return memoryStore.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      memoryStore.set(key, value)
      try {
        window.localStorage.setItem(key, value)
      } catch {
        // ignore quota or iframe storage restrictions
      }
      try {
        window.sessionStorage.setItem(key, value)
      } catch {
        // ignore sessionStorage restrictions
      }
    },
    removeItem(key: string): void {
      memoryStore.delete(key)
      try {
        window.localStorage.removeItem(key)
      } catch {
        // ignore
      }
      try {
        window.sessionStorage.removeItem(key)
      } catch {
        // ignore
      }
    },
  }
}

export const isSupabaseConfigured = Boolean(url && publishableKey && !url.includes('YOUR_PROJECT'))
export const supabase = isSupabaseConfigured
  ? createClient(url, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: typeof window !== 'undefined' ? createResilientStorage() : undefined,
      },
    })
  : null

// Isolated Admin Supabase client with dedicated storageKey so testing/logging out
// inside the User App never overwrites or logs out the Admin App session.
export const adminSupabase = isSupabaseConfigured
  ? createClient(url, publishableKey, {
      auth: {
        storageKey: 'hat-khoroch-admin-auth-token',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storage: typeof window !== 'undefined' ? createResilientStorage() : undefined,
      },
    })
  : null
