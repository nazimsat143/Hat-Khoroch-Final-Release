import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import type { AppNotification } from '../types'
import NotificationInboxModal from '../components/common/NotificationInboxModal'

interface NotificationContextValue {
  notifications: AppNotification[]
  unreadCount: number
  newlyReadIds: string[]
  loading: boolean
  deleting: boolean
  deletingIds: string[]
  isInboxOpen: boolean
  openInbox: () => void
  closeInbox: () => void
  refreshNotifications: (forceDispatch?: boolean) => Promise<void>
  markAllAsRead: () => Promise<void>
  deleteNotifications: (ids: string[]) => Promise<{ ok: boolean; error?: string }>
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined)

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [newlyReadIds, setNewlyReadIds] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deletingIds, setDeletingIds] = useState<string[]>([])
  const [isInboxOpen, setIsInboxOpen] = useState(false)

  const lastDispatchAtRef = useRef<number>(0)
  const syncTimerRef = useRef<number | null>(null)
  const userIdRef = useRef<string | null>(null)

  useEffect(() => {
    userIdRef.current = user?.id ?? null
    if (!user?.id) {
      setNotifications([])
      setNewlyReadIds([])
      setDeletingIds([])
      setIsInboxOpen(false)
    }
  }, [user?.id])

  const loadNotifications = useCallback(async (forceDispatch = false) => {
    const uid = userIdRef.current
    if (!uid) {
      setNotifications([])
      return
    }

    const now = Date.now()
    if (forceDispatch || now - lastDispatchAtRef.current > 25_000) {
      lastDispatchAtRef.current = now
      try {
        await supabase.rpc('dispatch_due_scheduled_notifications')
      } catch {
        // Ignore if RPC not yet applied in DB during transition
      }
    }

    const res = await supabase
      .from('notifications')
      .select('id, user_id, title, body, category, is_read, read_at, metadata, created_at')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(10)

    if (!res.error && Array.isArray(res.data)) {
      setNotifications(res.data as AppNotification[])
      return
    }

    // Minimal column fallback if newer columns aren't migrated yet
    const fallback = await supabase
      .from('notifications')
      .select('id, user_id, title, body, is_read, created_at')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(10)

    if (!fallback.error && Array.isArray(fallback.data)) {
      setNotifications(fallback.data as AppNotification[])
    }
  }, [])

  const refreshNotifications = useCallback(async (forceDispatch = false) => {
    setLoading(true)
    try {
      await loadNotifications(forceDispatch)
    } finally {
      setLoading(false)
    }
  }, [loadNotifications])

  const markAllAsRead = useCallback(async () => {
    const uid = userIdRef.current
    if (!uid) return

    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id)
    if (unreadIds.length === 0) return

    const readIso = new Date().toISOString()
    setNotifications((prev) =>
      prev.map((n) => (n.is_read ? n : { ...n, is_read: true, read_at: n.read_at || readIso })),
    )

    try {
      const { error } = await supabase.rpc('mark_my_notifications_read', { p_ids: null })
      if (error) {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('user_id', uid)
          .eq('is_read', false)
      }
    } catch {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', uid)
        .eq('is_read', false)
    }
  }, [notifications])

  const openInbox = useCallback(() => {
    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id)
    setNewlyReadIds(unreadIds)
    setIsInboxOpen(true)
    void markAllAsRead()
    void loadNotifications(true)
  }, [notifications, markAllAsRead, loadNotifications])

  const closeInbox = useCallback(() => {
    setIsInboxOpen(false)
    setNewlyReadIds([])
  }, [])

  const deleteNotifications = useCallback(async (ids: string[]) => {
    const uid = userIdRef.current
    const cleanIds = Array.from(new Set(ids.filter(Boolean)))
    if (!uid || cleanIds.length === 0) {
      return { ok: false, error: 'কোনো মেসেজ নির্বাচন করা হয়নি।' }
    }

    setDeleting(true)
    setDeletingIds((prev) => Array.from(new Set([...prev, ...cleanIds])))
    try {
      let confirmedDeleted = false
      let lastErrorMessage: string | null = null

      // 1. Primary path: SECURITY DEFINER RPC (works even if direct table RLS differs)
      const rpcRes = await supabase.rpc('delete_my_notifications', { p_ids: cleanIds })
      if (!rpcRes.error) {
        const deletedCount = Number(rpcRes.data ?? 0)
        if (deletedCount > 0) {
          confirmedDeleted = true
        }
      } else {
        lastErrorMessage = rpcRes.error.message || null
      }

      // 2. Fallback / secondary verification: direct table delete with .select('id') so 0-row RLS blocks are detected
      if (!confirmedDeleted) {
        const direct = await supabase
          .from('notifications')
          .delete()
          .eq('user_id', uid)
          .in('id', cleanIds)
          .select('id')

        if (direct.error) {
          lastErrorMessage = direct.error.message || lastErrorMessage
        } else if (Array.isArray(direct.data) && direct.data.length > 0) {
          confirmedDeleted = true
        }
      }

      // 3. Final ground-truth check: verify whether any targeted rows still exist in DB
      if (!confirmedDeleted) {
        const verify = await supabase
          .from('notifications')
          .select('id')
          .eq('user_id', uid)
          .in('id', cleanIds)

        if (!verify.error && Array.isArray(verify.data) && verify.data.length === 0) {
          confirmedDeleted = true
        } else {
          await loadNotifications(false)
          return {
            ok: false,
            error:
              lastErrorMessage && !lastErrorMessage.includes('delete_my_notifications')
                ? `মেসেজ ডিলিট ব্যর্থ: ${lastErrorMessage}`
                : 'ডাটাবেজ থেকে মেসেজ ডিলিট করা যায়নি। অনুগ্রহ করে নতুন SQL আপডেট Supabase SQL Editor-এ Run করুন।',
          }
        }
      }

      const deletedSet = new Set(cleanIds)
      setNotifications((prev) => prev.filter((n) => !deletedSet.has(n.id)))
      setNewlyReadIds((prev) => prev.filter((id) => !deletedSet.has(id)))
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e?.message || 'মেসেজ মুছে ফেলা যায়নি।' }
    } finally {
      setDeleting(false)
      setDeletingIds((prev) => prev.filter((id) => !cleanIds.includes(id)))
    }
  }, [loadNotifications])

  // Initial fetch + Realtime subscription + scheduled notification check
  useEffect(() => {
    const uid = user?.id
    if (!uid) return

    void refreshNotifications(true)

    const scheduleReload = () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current)
      syncTimerRef.current = window.setTimeout(() => {
        void loadNotifications(false)
      }, 220)
    }

    const channel = supabase
      .channel(`notifications-inbox-${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` },
        () => {
          scheduleReload()
        },
      )
      .subscribe()

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadNotifications(true)
      }
    }
    const onFocus = () => {
      void loadNotifications(true)
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    const interval = window.setInterval(() => {
      void loadNotifications(true)
    }, 45_000)

    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      void supabase.removeChannel(channel)
    }
  }, [user?.id, loadNotifications, refreshNotifications])

  // If inbox is currently open and a fresh unread notification arrives via Realtime, mark it read cleanly
  useEffect(() => {
    if (!isInboxOpen) return
    const unread = notifications.filter((n) => !n.is_read).map((n) => n.id)
    if (unread.length > 0) {
      setNewlyReadIds((prev) => Array.from(new Set([...prev, ...unread])))
      void markAllAsRead()
    }
  }, [isInboxOpen, notifications, markAllAsRead])

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications],
  )

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      newlyReadIds,
      loading,
      deleting,
      deletingIds,
      isInboxOpen,
      openInbox,
      closeInbox,
      refreshNotifications,
      markAllAsRead,
      deleteNotifications,
    }),
    [
      notifications,
      unreadCount,
      newlyReadIds,
      loading,
      deleting,
      deletingIds,
      isInboxOpen,
      openInbox,
      closeInbox,
      refreshNotifications,
      markAllAsRead,
      deleteNotifications,
    ],
  )

  return (
    <NotificationContext.Provider value={value}>
      {children}
      {user ? <NotificationInboxModal /> : null}
    </NotificationContext.Provider>
  )
}

export function useNotifications() {
  const ctx = useContext(NotificationContext)
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider')
  }
  return ctx
}
