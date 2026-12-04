import { useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { TrendingUp } from 'lucide-react'

interface ReferralRecord {
  id?: string
  referrer_id?: string | null
  referred_id?: string | null
  status?: string | null
  created_at?: string | null
  activated_at?: string | null
}

interface DayGrowthPoint {
  key: string
  label: string
  fullDate: string
  dailyNew: number
  dailyQualified: number
  cumulativeTotal: number
}

function toLocalDayKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export default function ReferralGrowthChart({ referrals }: { referrals: ReferralRecord[] }) {
  const [viewMode, setViewMode] = useState<'daily' | 'cumulative'>('daily')

  const { series, last30Total, last30Qualified, growthText, growthPositive } = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const dayMs = 86400 * 1000
    const windowStart = new Date(today.getTime() - 29 * dayMs)
    const prevWindowStart = new Date(windowStart.getTime() - 30 * dayMs)

    const dailyNewMap = new Map<string, number>()
    const dailyQualMap = new Map<string, number>()

    let baselineBeforeWindow = 0
    let prev30Count = 0
    let windowTotal = 0
    let windowQualified = 0

    for (const rel of referrals) {
      if (!rel?.created_at) continue
      const created = new Date(rel.created_at)
      if (Number.isNaN(created.getTime())) continue

      const createdDay = new Date(created)
      createdDay.setHours(0, 0, 0, 0)
      const createdMs = createdDay.getTime()

      if (createdMs < windowStart.getTime()) {
        baselineBeforeWindow += 1
        if (createdMs >= prevWindowStart.getTime()) {
          prev30Count += 1
        }
      } else if (createdMs <= today.getTime()) {
        const key = toLocalDayKey(createdDay)
        dailyNewMap.set(key, (dailyNewMap.get(key) || 0) + 1)
        windowTotal += 1
      }

      const isQual = rel.status === 'qualified' || rel.status === 'rewarded'
      if (isQual) {
        const qDate = rel.activated_at ? new Date(rel.activated_at) : created
        if (!Number.isNaN(qDate.getTime())) {
          const qDay = new Date(qDate)
          qDay.setHours(0, 0, 0, 0)
          const qMs = qDay.getTime()
          if (qMs >= windowStart.getTime() && qMs <= today.getTime()) {
            const qKey = toLocalDayKey(qDay)
            dailyQualMap.set(qKey, (dailyQualMap.get(qKey) || 0) + 1)
            windowQualified += 1
          }
        }
      }
    }

    let runningTotal = baselineBeforeWindow
    const points: DayGrowthPoint[] = []

    for (let i = 0; i < 30; i += 1) {
      const d = new Date(windowStart.getTime() + i * dayMs)
      const key = toLocalDayKey(d)
      const dailyNew = dailyNewMap.get(key) || 0
      const dailyQualified = dailyQualMap.get(key) || 0
      runningTotal += dailyNew

      points.push({
        key,
        label: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        fullDate: d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' }),
        dailyNew,
        dailyQualified,
        cumulativeTotal: runningTotal,
      })
    }

    let gText = '০%'
    let gPos = true
    if (prev30Count === 0) {
      gText = windowTotal > 0 ? `+${windowTotal} নতুন` : '০%'
      gPos = windowTotal >= 0
    } else {
      const pct = ((windowTotal - prev30Count) / prev30Count) * 100
      gPos = pct >= 0
      gText = `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`
    }

    return {
      series: points,
      last30Total: windowTotal,
      last30Qualified: windowQualified,
      growthText: gText,
      growthPositive: gPos,
    }
  }, [referrals])

  return (
    <section
      aria-label="Last 30 Days Referral Growth"
      className="rounded-3xl border border-cyan-500/30 bg-[#0d1b3e]/90 p-4 space-y-3.5 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-400/30 text-cyan-300">
            <TrendingUp size={18} />
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-black text-white truncate">গত ৩০ দিনের রেফারেল প্রবৃদ্ধি</h4>
            <p className="text-[11px] text-slate-400 truncate">Last 30 Days Referral Growth Analytics</p>
          </div>
        </div>

        <div className="inline-flex rounded-xl border border-white/10 bg-[#071225] p-0.5 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setViewMode('daily')}
            className={`rounded-lg px-2.5 py-1 transition ${
              viewMode === 'daily'
                ? 'bg-cyan-500 text-slate-950 font-black'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            দৈনিক
          </button>
          <button
            type="button"
            onClick={() => setViewMode('cumulative')}
            className={`rounded-lg px-2.5 py-1 transition ${
              viewMode === 'cumulative'
                ? 'bg-cyan-500 text-slate-950 font-black'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            মোট ট্রেন্ড
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-black/30 border border-white/5 px-2 py-2">
          <p className="text-base font-black text-cyan-300 tabular-nums">{last30Total}</p>
          <p className="text-[10px] text-slate-400">৩০ দিনে নতুন</p>
        </div>
        <div className="rounded-2xl bg-black/30 border border-white/5 px-2 py-2">
          <p className="text-base font-black text-emerald-300 tabular-nums">{last30Qualified}</p>
          <p className="text-[10px] text-slate-400">সক্রিয় (Qualified)</p>
        </div>
        <div className="rounded-2xl bg-black/30 border border-white/5 px-2 py-2">
          <p className={`text-base font-black tabular-nums ${growthPositive ? 'text-amber-300' : 'text-rose-300'}`}>
            {growthText}
          </p>
          <p className="text-[10px] text-slate-400">আগের ৩০ দিন বনাম</p>
        </div>
      </div>

      {/* Recharts Visualization */}
      <div className="h-56 w-full min-w-0 pt-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={series} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
            <defs>
              <linearGradient id="refNewGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.45} />
                <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="refQualGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#34d399" stopOpacity={0.4} />
                <stop offset="95%" stopColor="#34d399" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="refCumGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.48} />
                <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: '#94a3b8', fontSize: 10 }}
              axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
              tickLine={false}
              interval={5}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: '#94a3b8', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#071225',
                border: '1px solid rgba(34,211,238,0.4)',
                borderRadius: '14px',
                fontSize: '11px',
                color: '#f8fafc',
              }}
              labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullDate || ''}
            />
            {viewMode === 'daily' ? (
              <>
                <Area
                  type="monotone"
                  dataKey="dailyNew"
                  name="নতুন রেফারেল"
                  stroke="#22d3ee"
                  strokeWidth={2.2}
                  fill="url(#refNewGrad)"
                  activeDot={{ r: 4, fill: '#22d3ee' }}
                />
                <Area
                  type="monotone"
                  dataKey="dailyQualified"
                  name="সক্রিয় (Qualified)"
                  stroke="#34d399"
                  strokeWidth={2}
                  fill="url(#refQualGrad)"
                  activeDot={{ r: 4, fill: '#34d399' }}
                />
              </>
            ) : (
              <Area
                type="monotone"
                dataKey="cumulativeTotal"
                name="মোট রেফারেল"
                stroke="#38bdf8"
                strokeWidth={2.4}
                fill="url(#refCumGrad)"
                activeDot={{ r: 4, fill: '#38bdf8' }}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-300 pt-0.5">
        {viewMode === 'daily' ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
              <span>দৈনিক নতুন রেফারেল</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <span>সক্রিয় / Qualified</span>
            </span>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
            <span>ক্রমবর্ধমান মোট রেফারেল (৩০ দিন)</span>
          </span>
        )}
      </div>
    </section>
  )
}
