import { useEffect, useMemo, useState } from 'react'
import {
  Bell,
  Check,
  CheckSquare,
  Gift,
  Headset,
  Megaphone,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  Wallet,
  X,
} from 'lucide-react'
import { useNotifications } from '../../context/NotificationContext'
import type { AppNotification } from '../../types'

function getCategoryMeta(category?: string) {
  switch (category) {
    case 'activation':
    case 'welcome':
      return { label: 'স্বাগতম', icon: ShieldCheck, color: 'text-emerald-300', bg: 'bg-emerald-500/15 border-emerald-400/35' }
    case 'referral':
      return { label: 'রেফার বোনাস', icon: Gift, color: 'text-amber-300', bg: 'bg-amber-500/15 border-amber-400/35' }
    case 'withdrawal':
      return { label: 'উইথড্রয়াল', icon: Wallet, color: 'text-cyan-300', bg: 'bg-cyan-500/15 border-cyan-400/35' }
    case 'target':
      return { label: 'টার্গেট অর্জন', icon: Trophy, color: 'text-yellow-300', bg: 'bg-yellow-500/15 border-yellow-400/35' }
    case 'deposit':
      return { label: 'ডিপোজিট', icon: Wallet, color: 'text-emerald-300', bg: 'bg-emerald-500/15 border-emerald-400/35' }
    case 'support':
      return { label: 'সাপোর্ট', icon: Headset, color: 'text-sky-300', bg: 'bg-sky-500/15 border-sky-400/35' }
    case 'campaign':
      return { label: 'ক্যাম্পেইন', icon: Trophy, color: 'text-purple-300', bg: 'bg-purple-500/15 border-purple-400/35' }
    case 'broadcast':
    case 'announcement':
      return { label: 'অফিশিয়াল ঘোষণা', icon: Megaphone, color: 'text-cyan-300', bg: 'bg-cyan-500/15 border-cyan-400/35' }
    case 'personal':
    case 'direct':
      return { label: 'ব্যক্তিগত বার্তা', icon: Sparkles, color: 'text-indigo-300', bg: 'bg-indigo-500/15 border-indigo-400/35' }
    default:
      return { label: 'নোটিশ', icon: Bell, color: 'text-slate-300', bg: 'bg-slate-500/15 border-slate-400/30' }
  }
}

function formatDateTimeBn(iso?: string | null) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('bn-BD', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
  } catch {
    return new Date(iso).toLocaleString()
  }
}

export default function NotificationInboxModal() {
  const {
    notifications,
    newlyReadIds,
    loading,
    deleting,
    deletingIds,
    isInboxOpen,
    closeInbox,
    deleteNotifications,
  } = useNotifications()

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (!isInboxOpen) {
      setSelectedIds([])
      setFeedback(null)
    }
  }, [isInboxOpen])

  // Prune any selected IDs that are no longer in the list
  useEffect(() => {
    const valid = new Set(notifications.map((n) => n.id))
    setSelectedIds((prev) => prev.filter((id) => valid.has(id)))
  }, [notifications])

  const newlyReadSet = useMemo(() => new Set(newlyReadIds), [newlyReadIds])
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const deletingSet = useMemo(() => new Set(deletingIds), [deletingIds])
  const allSelected = notifications.length > 0 && selectedIds.length === notifications.length

  if (!isInboxOpen) return null

  const toggleSelect = (id: string) => {
    setFeedback(null)
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const toggleSelectAll = () => {
    setFeedback(null)
    if (allSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(notifications.map((n) => n.id))
    }
  }

  const handleDeleteSelected = async () => {
    if (selectedIds.length === 0 || deleting) return
    setFeedback(null)
    const res = await deleteNotifications(selectedIds)
    if (res.ok) {
      setSelectedIds([])
      setFeedback({ type: 'success', text: 'নির্বাচিত নোটিফিকেশন স্থায়ীভাবে মুছে ফেলা হয়েছে।' })
    } else {
      setFeedback({ type: 'error', text: res.error || 'মুছে ফেলা যায়নি। আবার চেষ্টা করুন।' })
    }
  }

  const handleDeleteSingle = async (id: string) => {
    if (!id || deleting) return
    setFeedback(null)
    const res = await deleteNotifications([id])
    if (res.ok) {
      setSelectedIds((prev) => prev.filter((x) => x !== id))
      setFeedback({ type: 'success', text: 'নোটিফিকেশন মুছে ফেলা হয়েছে।' })
    } else {
      setFeedback({ type: 'error', text: res.error || 'মুছে ফেলা যায়নি। আবার চেষ্টা করুন।' })
    }
  }

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-[#020817]/80 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="নোটিফিকেশন ইনবক্স"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeInbox()
      }}
    >
      <div className="w-full max-w-md max-h-[88vh] sm:max-h-[82vh] flex flex-col rounded-t-[26px] sm:rounded-[26px] border border-cyan-400/35 bg-[#07132c] text-white shadow-[0_20px_60px_rgba(0,0,0,0.65)] overflow-hidden">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-white/10 bg-[#0b1a3b]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-2xl border border-cyan-400/40 bg-cyan-500/15 flex items-center justify-center text-cyan-300">
              <Bell size={19} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-black tracking-tight text-white truncate">
                নোটিফিকেশন ইনবক্স
              </h2>
              <p className="text-[11px] text-slate-300/85 truncate tabular-nums">
                সর্বোচ্চ ১০টি বার্তা · মোট {notifications.length}টি
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeInbox}
            aria-label="বন্ধ করুন"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 active:scale-95 transition"
          >
            <X size={19} />
          </button>
        </div>

        {/* Multi-Select & Delete Toolbar */}
        {notifications.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-white/10 bg-[#091633]">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="min-h-[44px] px-2.5 flex items-center gap-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-white/5 active:scale-95 transition"
            >
              {allSelected ? (
                <CheckSquare size={17} className="text-cyan-300 shrink-0" />
              ) : (
                <Square size={17} className="text-slate-400 shrink-0" />
              )}
              <span>{allSelected ? 'সব বাদ দিন' : 'সবগুলো সিলেক্ট করুন'}</span>
            </button>

            {selectedIds.length > 0 ? (
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteSelected}
                className="min-h-[44px] px-3.5 flex items-center gap-1.5 rounded-xl border border-rose-400/45 bg-rose-500/20 text-xs font-extrabold text-rose-200 hover:bg-rose-500/30 disabled:opacity-60 active:scale-95 transition tabular-nums"
              >
                <Trash2 size={15} />
                <span>{deleting ? 'মুছছে...' : `মুছে ফেলুন (${selectedIds.length})`}</span>
              </button>
            ) : (
              <span className="text-[11px] text-slate-400 pr-1">ডিলিট করতে আইকনে চাপুন</span>
            )}
          </div>
        )}

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`px-4 py-2.5 border-b text-[11px] font-semibold leading-snug ${
              feedback.type === 'error'
                ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                : 'bg-cyan-500/10 border-cyan-400/25 text-cyan-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Chat-style Chronological Messages Feed */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-2.5">
          {loading && notifications.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              নোটিফিকেশন লোড হচ্ছে...
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2.5">
              <div className="mx-auto h-12 w-12 rounded-2xl border border-white/10 bg-white/5 flex items-center justify-center text-slate-400">
                <Bell size={22} />
              </div>
              <p className="text-sm font-bold text-slate-200">কোনো নোটিফিকেশন নেই</p>
              <p className="text-xs text-slate-400 leading-relaxed">
                অ্যাকাউন্ট, রেফার, উইথড্রয়াল বা অ্যাডমিন থেকে কোনো বার্তা এলে এখানে দেখতে পাবেন।
              </p>
            </div>
          ) : (
            notifications.map((item: AppNotification) => {
              const meta = getCategoryMeta(item.category)
              const Icon = meta.icon
              const isSelected = selectedSet.has(item.id)
              const isFresh = newlyReadSet.has(item.id) || !item.is_read
              const isItemDeleting = deletingSet.has(item.id)

              return (
                <div
                  key={item.id}
                  onClick={() => toggleSelect(item.id)}
                  className={`flex items-start gap-2 rounded-2xl border p-3 cursor-pointer transition ${
                    isSelected
                      ? 'border-cyan-400/65 bg-cyan-500/12'
                      : isFresh
                        ? 'border-cyan-400/40 bg-[#0d1f47]'
                        : 'border-white/10 bg-[#0b1838]/90'
                  } ${isItemDeleting ? 'opacity-50 pointer-events-none' : ''}`}
                >
                  {/* 44x44 Multi-Select Checkbox */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleSelect(item.id)
                    }}
                    aria-label={isSelected ? 'নির্বাচন বাতিল' : 'নির্বাচন করুন'}
                    className="min-h-[44px] min-w-[44px] -ml-1.5 -mt-1 flex items-center justify-center rounded-xl shrink-0 text-slate-300 hover:bg-white/5 transition"
                  >
                    <span
                      className={`h-5 w-5 rounded-md border flex items-center justify-center transition ${
                        isSelected
                          ? 'border-cyan-400 bg-cyan-400 text-slate-950'
                          : 'border-slate-500/70 bg-slate-900/60'
                      }`}
                    >
                      {isSelected && <Check size={13} strokeWidth={3} />}
                    </span>
                  </button>

                  {/* Chat Bubble Body */}
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`h-7 w-7 shrink-0 rounded-xl border flex items-center justify-center ${meta.bg} ${meta.color}`}
                        >
                          <Icon size={14} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 tabular-nums truncate">
                            <span className={meta.color}>{meta.label}</span>
                            <span>·</span>
                            <span>{formatDateTimeBn(item.created_at)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 -mr-1.5 -mt-1.5">
                        {isFresh && (
                          <span className="text-[10px] font-black text-cyan-300 pr-0.5">
                            নতুন
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleDeleteSingle(item.id)
                          }}
                          aria-label="এই মেসেজটি মুছে ফেলুন"
                          title="মুছে ফেলুন"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-rose-300/85 hover:text-rose-200 hover:bg-rose-500/15 disabled:opacity-50 active:scale-95 transition"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>

                    <h3 className="text-[13px] font-extrabold text-white leading-snug break-words">
                      {item.title}
                    </h3>
                    <p className="text-xs text-slate-200/90 leading-relaxed whitespace-pre-line break-words">
                      {item.body}
                    </p>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Clean Read-Only Footer */}
        <div className="px-4 py-2.5 border-t border-white/10 bg-[#081530] flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>এটি শুধু পড়ার জন্য (রিপ্লাই অপশন নেই)</span>
          <span className="tabular-nums">সর্বোচ্চ ১০টি অটো-সেভ</span>
        </div>
      </div>
    </div>
  )
}
