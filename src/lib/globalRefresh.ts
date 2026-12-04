import type { SupabaseClient } from '@supabase/supabase-js'
import { ADMIN_APP_VERSION, USER_APP_VERSION, fetchRemoteVersionManifest, getCompiledBuildId } from './pwa'
import { supabase as defaultUserSupabase } from './supabase'

export type RefreshTargetApp = 'all' | 'user' | 'admin'

export const SOFT_DATA_REFRESH_EVENT = 'hat-khoroch:soft-data-refresh'
export const REFRESH_STATE_CHANGED_EVENT = 'hat-khoroch:refresh-state-changed'

const LAST_EXECUTED_CMD_KEY = 'hat_khoroch_last_executed_refresh_cmd_id'
const PENDING_OFFLINE_CMD_KEY = 'hat_khoroch_pending_offline_refresh'
const CLIENT_REFRESH_STATE_KEY = 'hat_khoroch_global_refresh_client_state'
const RELOAD_GUARD_SESSION_KEY = 'hat_khoroch_global_reload_guard'

export interface GlobalRefreshCommand {
  id: string
  target_app: RefreshTargetApp
  command_version: number
  min_delay_ms: number
  max_delay_ms: number
  clear_caches: boolean
  reload_sw: boolean
  reason: string
  app_version_tag: string
  status: 'active' | 'superseded' | 'completed'
  issued_by?: string | null
  created_at: string
}

export interface GlobalRefreshClientState {
  lastCommandId: string
  lastExecutedAt: string
  lastStatus: 'success' | 'offline_queued' | 'failed' | 'idle'
  lastTarget: 'user' | 'admin'
  lastVersionTag: string
  lastReason: string
  lastDelayMs: number
  cachesClearedCount: number
  pendingOffline: boolean
  lastError?: string
}

let activeExecutionTimer: number | null = null
let activeCommandIdInFlight = ''

export function getGlobalRefreshClientState(): GlobalRefreshClientState {
  const defaultState: GlobalRefreshClientState = {
    lastCommandId: '',
    lastExecutedAt: '',
    lastStatus: 'idle',
    lastTarget: 'user',
    lastVersionTag: USER_APP_VERSION,
    lastReason: '',
    lastDelayMs: 0,
    cachesClearedCount: 0,
    pendingOffline: false,
  }
  if (typeof window === 'undefined') return defaultState
  try {
    const raw = window.localStorage.getItem(CLIENT_REFRESH_STATE_KEY)
    if (!raw) return defaultState
    return { ...defaultState, ...JSON.parse(raw) }
  } catch {
    return defaultState
  }
}

function saveGlobalRefreshClientState(next: GlobalRefreshClientState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(CLIENT_REFRESH_STATE_KEY, JSON.stringify(next))
    window.dispatchEvent(new CustomEvent(REFRESH_STATE_CHANGED_EVENT, { detail: next }))
  } catch {
    // ignore storage limits
  }
}

function getLastExecutedCommandId(): string {
  if (typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(LAST_EXECUTED_CMD_KEY) || ''
  } catch {
    return ''
  }
}

function markCommandExecuted(commandId: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LAST_EXECUTED_CMD_KEY, commandId)
    window.localStorage.removeItem(PENDING_OFFLINE_CMD_KEY)
  } catch {
    // ignore
  }
}

/**
 * Safely deletes Browser CacheStorage entries ONLY.
 * Strictly NEVER touches localStorage/sessionStorage auth sessions (sb-*,
 * hat-khoroch-admin-auth-token), balances, profiles, referrals, or form drafts.
 */
export async function clearSafeBrowserCachesOnly(): Promise<number> {
  if (typeof window === 'undefined' || !('caches' in window)) return 0
  try {
    const keys = await window.caches.keys()
    let cleared = 0
    await Promise.all(
      keys.map(async (key) => {
        const deleted = await window.caches.delete(key)
        if (deleted) cleared += 1
      })
    )
    return cleared
  } catch {
    return 0
  }
}

function shouldTargetExecute(cmdTarget: RefreshTargetApp, clientTarget: 'user' | 'admin'): boolean {
  return cmdTarget === 'all' || cmdTarget === clientTarget
}

function pickStaggerDelayMs(minMs: number, maxMs: number): number {
  const safeMin = Math.max(0, Number(minMs) || 0)
  const safeMax = Math.max(safeMin, Number(maxMs) || safeMin)
  if (safeMax === safeMin) return safeMin
  return safeMin + Math.floor(Math.random() * (safeMax - safeMin + 1))
}

async function performRefreshWork(
  cmd: GlobalRefreshCommand,
  clientTarget: 'user' | 'admin',
  delayMs: number,
  forceHardReload = false
): Promise<GlobalRefreshClientState> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    try {
      window.localStorage.setItem(PENDING_OFFLINE_CMD_KEY, JSON.stringify(cmd))
    } catch {
      // ignore
    }
    const offlineState: GlobalRefreshClientState = {
      lastCommandId: cmd.id,
      lastExecutedAt: new Date().toISOString(),
      lastStatus: 'offline_queued',
      lastTarget: clientTarget,
      lastVersionTag: cmd.app_version_tag || (clientTarget === 'admin' ? ADMIN_APP_VERSION : USER_APP_VERSION),
      lastReason: cmd.reason || 'Offline queued',
      lastDelayMs: delayMs,
      cachesClearedCount: 0,
      pendingOffline: true,
    }
    saveGlobalRefreshClientState(offlineState)
    return offlineState
  }

  let cachesClearedCount = 0
  let buildMismatch = false
  let swActivated = false

  try {
    if (cmd.clear_caches) {
      cachesClearedCount = await clearSafeBrowserCachesOnly()
    }

    const remoteManifest = await fetchRemoteVersionManifest()
    const compiledBuildId = getCompiledBuildId()
    if (remoteManifest?.buildId && compiledBuildId && remoteManifest.buildId !== compiledBuildId) {
      buildMismatch = true
    }

    const isDevMode = Boolean((import.meta as any)?.env?.DEV)
    if (cmd.reload_sw && !isDevMode && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration()
        if (reg) {
          await reg.update().catch(() => {})
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' })
            swActivated = true
          }
        }
      } catch {
        // ignore SW update check failures
      }
    }

    markCommandExecuted(cmd.id)

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(SOFT_DATA_REFRESH_EVENT, {
          detail: { command: cmd, target: clientTarget },
        })
      )
    }

    const doneState: GlobalRefreshClientState = {
      lastCommandId: cmd.id,
      lastExecutedAt: new Date().toISOString(),
      lastStatus: 'success',
      lastTarget: clientTarget,
      lastVersionTag: cmd.app_version_tag || (clientTarget === 'admin' ? ADMIN_APP_VERSION : USER_APP_VERSION),
      lastReason: cmd.reason || 'Safe Global Refresh',
      lastDelayMs: delayMs,
      cachesClearedCount,
      pendingOffline: false,
    }
    saveGlobalRefreshClientState(doneState)

    // Only reload the active viewport if an updated build/service-worker exists or
    // explicit hard reload was requested, and never loop reloads (< 12s guard).
    if ((forceHardReload || buildMismatch || swActivated) && typeof window !== 'undefined') {
      try {
        const lastReload = Number(window.sessionStorage.getItem(RELOAD_GUARD_SESSION_KEY) || 0)
        if (Date.now() - lastReload >= 12_000) {
          window.sessionStorage.setItem(RELOAD_GUARD_SESSION_KEY, String(Date.now()))
          window.location.reload()
        }
      } catch {
        // fallback skip forced reload if sessionStorage locked
      }
    }

    return doneState
  } catch (err: any) {
    const failedState: GlobalRefreshClientState = {
      lastCommandId: cmd.id,
      lastExecutedAt: new Date().toISOString(),
      lastStatus: 'failed',
      lastTarget: clientTarget,
      lastVersionTag: cmd.app_version_tag || (clientTarget === 'admin' ? ADMIN_APP_VERSION : USER_APP_VERSION),
      lastReason: cmd.reason || 'Safe Global Refresh',
      lastDelayMs: delayMs,
      cachesClearedCount,
      pendingOffline: false,
      lastError: err?.message || 'Refresh failed',
    }
    saveGlobalRefreshClientState(failedState)
    return failedState
  }
}

export function scheduleSafeGlobalRefreshCommand(
  cmd: GlobalRefreshCommand,
  clientTarget: 'user' | 'admin',
  options?: { immediate?: boolean; forceHardReload?: boolean }
): void {
  if (!cmd || !cmd.id) return
  if (!shouldTargetExecute(cmd.target_app, clientTarget)) return
  if (getLastExecutedCommandId() === cmd.id && !options?.forceHardReload) return
  if (activeCommandIdInFlight === cmd.id) return

  if (activeExecutionTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeExecutionTimer)
    activeExecutionTimer = null
  }

  activeCommandIdInFlight = cmd.id
  const delayMs = options?.immediate ? 0 : pickStaggerDelayMs(cmd.min_delay_ms, cmd.max_delay_ms)

  if (delayMs === 0 || typeof window === 'undefined') {
    void performRefreshWork(cmd, clientTarget, delayMs, options?.forceHardReload).finally(() => {
      activeCommandIdInFlight = ''
    })
    return
  }

  activeExecutionTimer = window.setTimeout(() => {
    activeExecutionTimer = null
    void performRefreshWork(cmd, clientTarget, delayMs, options?.forceHardReload).finally(() => {
      activeCommandIdInFlight = ''
    })
  }, delayMs)
}

export function subscribeGlobalRefreshCommands(
  clientTarget: 'user' | 'admin',
  clientOverride?: SupabaseClient | null
): () => void {
  const client = clientOverride || defaultUserSupabase
  if (!client || typeof window === 'undefined') return () => {}

  const checkLatestCommand = async () => {
    try {
      const pendingRaw = window.localStorage.getItem(PENDING_OFFLINE_CMD_KEY)
      if (pendingRaw && navigator.onLine) {
        const pendingCmd = JSON.parse(pendingRaw) as GlobalRefreshCommand
        if (pendingCmd?.id) {
          scheduleSafeGlobalRefreshCommand(pendingCmd, clientTarget, { immediate: true })
          return
        }
      }
    } catch {
      // ignore storage errors
    }

    try {
      const { data, error } = await client
        .from('app_refresh_commands')
        .select('*')
        .eq('status', 'active')
        .in('target_app', ['all', clientTarget])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (error || !data) return
      const cmd = data as GlobalRefreshCommand
      // Ignore very old commands (> 24 hours) so first-time visitors don't immediately reload
      const ageMs = Date.now() - new Date(cmd.created_at).getTime()
      if (Number.isFinite(ageMs) && ageMs > 24 * 60 * 60 * 1000) {
        markCommandExecuted(cmd.id)
        return
      }
      scheduleSafeGlobalRefreshCommand(cmd, clientTarget)
    } catch {
      // silent if migration SQL not yet executed
    }
  }

  void checkLatestCommand()

  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      void checkLatestCommand()
    }
  }
  const onOnline = () => {
    void checkLatestCommand()
  }

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('online', onOnline)

  const channel = client
    .channel(`global-refresh-listener-${clientTarget}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'app_refresh_commands' },
      (payload: any) => {
        const cmd = payload?.new as GlobalRefreshCommand | undefined
        if (cmd?.id) {
          scheduleSafeGlobalRefreshCommand(cmd, clientTarget)
        }
      }
    )
    .subscribe()

  return () => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('online', onOnline)
    void client.removeChannel(channel)
  }
}

export async function issueGlobalRefresh(
  adminClient: SupabaseClient | null,
  params: {
    targetApp: RefreshTargetApp
    minDelayMs?: number
    maxDelayMs?: number
    clearCaches?: boolean
    reloadSw?: boolean
    reason?: string
  }
): Promise<{ ok: boolean; deduplicated?: boolean; command?: GlobalRefreshCommand; error?: string }> {
  if (!adminClient) {
    return { ok: false, error: 'Admin Supabase client unavailable' }
  }

  const versionTag =
    params.targetApp === 'admin' ? ADMIN_APP_VERSION : USER_APP_VERSION

  try {
    const { data, error } = await adminClient.rpc('issue_global_refresh_command', {
      p_target_app: params.targetApp,
      p_min_delay_ms: params.minDelayMs ?? 200,
      p_max_delay_ms: params.maxDelayMs ?? 3500,
      p_clear_caches: params.clearCaches ?? true,
      p_reload_sw: params.reloadSw ?? true,
      p_reason: params.reason || 'Admin triggered safe global refresh',
      p_app_version_tag: versionTag,
    })

    if (error) {
      return { ok: false, error: error.message }
    }

    const command = data?.command as GlobalRefreshCommand | undefined
    if (command && (params.targetApp === 'all' || params.targetApp === 'admin')) {
      // Refresh admin UI data cleanly without abruptly disrupting the admin click response
      scheduleSafeGlobalRefreshCommand(command, 'admin', { immediate: true, forceHardReload: false })
    }

    return {
      ok: true,
      deduplicated: Boolean(data?.deduplicated),
      command,
    }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to issue refresh command' }
  }
}

export async function triggerLocalAdminRefresh(): Promise<GlobalRefreshClientState> {
  const localCmd: GlobalRefreshCommand = {
    id: `local-admin-${Date.now()}`,
    target_app: 'admin',
    command_version: 1,
    min_delay_ms: 0,
    max_delay_ms: 0,
    clear_caches: true,
    reload_sw: true,
    reason: 'Admin manual local cache & data recovery refresh',
    app_version_tag: ADMIN_APP_VERSION,
    status: 'completed',
    created_at: new Date().toISOString(),
  }
  return performRefreshWork(localCmd, 'admin', 0, false)
}

export async function fetchRefreshHistory(
  adminClient: SupabaseClient | null
): Promise<{ rows: GlobalRefreshCommand[]; remoteSupported: boolean; error?: string }> {
  if (!adminClient) return { rows: [], remoteSupported: false }
  try {
    const { data, error } = await adminClient
      .from('app_refresh_commands')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20)
    if (error) {
      return { rows: [], remoteSupported: false, error: error.message }
    }
    return { rows: (data || []) as GlobalRefreshCommand[], remoteSupported: true }
  } catch (err: any) {
    return { rows: [], remoteSupported: false, error: err?.message || 'Failed to load refresh history' }
  }
}
