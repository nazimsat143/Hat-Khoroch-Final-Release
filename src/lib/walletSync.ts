import { supabase } from './supabase'

export interface WalletSyncPayload {
  kind: 'deposit' | 'withdrawal' | 'activation' | 'wallet'
  status?: string
  at: number
}

export function getUserWalletSyncChannel(userId: string): string {
  return `user-wallet-sync-${userId}`
}

export async function notifyUserWalletSync(
  targetUserId: string | null | undefined,
  kind: WalletSyncPayload['kind'],
  status?: string
): Promise<void> {
  if (!supabase || !targetUserId) return
  const client = supabase
  const channelName = getUserWalletSyncChannel(targetUserId)
  const payload: WalletSyncPayload = { kind, status, at: Date.now() }

  await new Promise<void>((resolve) => {
    let settled = false
    let cleanupDone = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve()
    }

    const ch = client.channel(channelName)
    const cleanupChannel = () => {
      if (cleanupDone) return
      cleanupDone = true
      try {
        void client.removeChannel(ch)
      } catch {
        // ignore channel cleanup errors
      }
    }

    const timeout = window.setTimeout(() => {
      cleanupChannel()
      finish()
    }, 1800)

    ch.subscribe(async (subStatus) => {
      if (subStatus === 'SUBSCRIBED') {
        try {
          await ch.send({
            type: 'broadcast',
            event: 'wallet-refresh',
            payload,
          })
        } catch {
          // Best-effort broadcast; DB postgres_changes remains primary
        } finally {
          window.clearTimeout(timeout)
          window.setTimeout(cleanupChannel, 350)
          finish()
        }
      } else if (subStatus === 'CLOSED') {
        cleanupDone = true
        window.clearTimeout(timeout)
        finish()
      } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT') {
        window.clearTimeout(timeout)
        window.setTimeout(cleanupChannel, 0)
        finish()
      }
    })
  })
}
