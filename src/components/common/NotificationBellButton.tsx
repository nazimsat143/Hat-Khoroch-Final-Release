import { Bell } from 'lucide-react'
import { useNotifications } from '../../context/NotificationContext'

interface NotificationBellButtonProps {
  className?: string
  iconSize?: number
  badgeClassName?: string
}

export default function NotificationBellButton({
  className = 'w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center relative hover:bg-white/10 transition',
  iconSize = 17,
  badgeClassName = '-top-1 -right-1 bg-rose-500 text-white text-[9px] font-extrabold min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center shadow-sm tabular-nums',
}: NotificationBellButtonProps) {
  const { unreadCount, openInbox } = useNotifications()

  return (
    <button
      type="button"
      onClick={openInbox}
      className={className}
      aria-label={unreadCount > 0 ? `নোটিফিকেশন (${unreadCount}টি অপঠিত)` : 'নোটিফিকেশন'}
    >
      <Bell size={iconSize} />
      {unreadCount > 0 && (
        <span className={`absolute pointer-events-none ${badgeClassName}`}>
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  )
}
