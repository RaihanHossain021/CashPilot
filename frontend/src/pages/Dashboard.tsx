import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { AnimatedMoney } from '../components/AnimatedMoney'
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api, formatMoney } from '../api'
import type { DashboardResponse, ScenarioRequestPayload } from '../types'

interface DashboardPageProps {
  onOpenScenario?: (scenario: ScenarioRequestPayload) => void
}

function useDashboardSectionReveal(staggerActionCards = false) {
  const [section, setSection] = useState<HTMLElement | null>(null)
  const ref = useCallback((node: HTMLElement | null) => setSection(node), [])

  useEffect(() => {
    if (!section || section.classList.contains('cp-dashboard-revealed')) return
    if (!('IntersectionObserver' in window)) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let observer: IntersectionObserver | undefined
    try {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return

        section.classList.add('cp-dashboard-revealed')
        if (staggerActionCards) {
          section
            .querySelectorAll<HTMLElement>('.cp-recommendation-grid > .cp-recommendation-card')
            .forEach((card, index) => {
              card.style.setProperty('--cp-dashboard-card-delay', `${95 + index * 55}ms`)
              const finishCardEntrance = () => {
                card.classList.remove('cp-dashboard-action-card-revealed')
                card.style.removeProperty('--cp-dashboard-card-delay')
                card.removeEventListener('animationend', finishCardEntrance)
                card.removeEventListener('animationcancel', finishCardEntrance)
              }
              card.addEventListener('animationend', finishCardEntrance)
              card.addEventListener('animationcancel', finishCardEntrance)
              card.classList.add('cp-dashboard-action-card-revealed')
            })
        }
        observer?.unobserve(section)
      }, { threshold: 0, rootMargin: '0px 0px -40px 0px' })
      observer.observe(section)
    } catch {
      observer?.disconnect()
    }

    return () => observer?.disconnect()
  }, [section, staggerActionCards])

  return ref
}

const STATUS_BADGE: Record<'green' | 'amber' | 'red', string> = {
  green: 'bg-emerald-500/15 text-emerald-800 border-emerald-500/30',
  amber: 'bg-amber-500/15 text-amber-800 border-amber-500/30',
  red: 'bg-red-500/15 text-red-800 border-red-500/30',
}

const STATUS_DOT: Record<'green' | 'amber' | 'red', string> = {
  green: 'bg-emerald-600',
  amber: 'bg-amber-600',
  red: 'bg-red-600',
}

const STATUS_LABEL: Record<'green' | 'amber' | 'red', string> = {
  green: 'Healthy',
  amber: 'Needs Attention',
  red: 'At Risk',
}

const DIMENSION_LABEL: Record<string, string> = {
  record_completeness: 'Financial History',
  liquidity_buffer: 'Cash Available Today',
  projected_resilience: 'Future Cash Position',
  working_capital_efficiency: 'Stock & Customer Payments',
}

const EVIDENCE_META: Record<string, { label: string }> = {
  opening_cash_set: {
    label: 'Starting cash recorded',
  },
  history_days: {
    label: 'Days of records available',
  },
  tx_missing_due_date: {
    label: 'Credit entries missing a payment date',
  },
  cash_on_hand: {
    label: 'Cash available now',
  },
  min_cash_reserve: {
    label: 'Your cash reserve goal',
  },
  reserve_coverage_ratio: {
    label: 'Cash compared with your reserve goal',
  },
  horizon_days: {
    label: 'Forecast period',
  },
  lowest_cash_amount: {
    label: 'Lowest forecast cash balance',
  },
  lowest_cash_date: {
    label: 'Date of lowest forecast balance',
  },
  estimated_cash_gap_vs_reserve: {
    label: 'Forecast amount below your reserve',
  },
  estimated_cash_gap_vs_zero: {
    label: 'Forecast amount below zero',
  },
  slow_stock_value_flagged: {
    label: 'Money tied up in slower-selling products',
  },
  slow_stock_pct_of_inventory: {
    label: 'Share of stock value in slower-selling products',
  },
  overdue_receivables: {
    label: 'Overdue customer payments',
  },
  overdue_receivables_pct: {
    label: 'Share of customer balances overdue',
  },
}

function formatDisplayMoney(value: string | number, currency: string): string {
  const amount = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(amount)) return `${value} ${currency}`
  const formatted = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const signed = amount < 0 ? `-${formatted}` : formatted
  return currency.toUpperCase() === 'BDT' ? `৳${signed}` : `${signed} ${currency}`
}

function formatReadableDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

function formatChartDate(value: string, includeYear = false): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: includeYear ? 'long' : 'short',
    ...(includeYear ? { year: 'numeric' as const } : {}),
  }).format(date)
}

function DashboardKpiIcon({ name }: { name: 'cash' | 'forecast' | 'inventory' | 'receivables' | 'payables' }) {
  const shared = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'h-[18px] w-[18px]',
    'aria-hidden': true as const,
  }

  switch (name) {
    case 'cash':
      return <svg {...shared}><rect x="3" y="5.5" width="18" height="14" rx="2.5"/><path d="M3 9h18m-5 4h3m-13-10h13"/></svg>
    case 'forecast':
      return <svg {...shared}><path d="M4 19V5m0 14h16"/><path d="m7 15 4-4 3 2 5-6m-4 0h4v4"/></svg>
    case 'inventory':
      return <svg {...shared}><path d="m4 7 8-4 8 4v9l-8 5-8-5V7Z"/><path d="m4.5 7.5 7.5 4 7.5-4M12 12v8"/><circle cx="17.5" cy="16.5" r="3"/><path d="m19.7 18.7 2 2"/></svg>
    case 'receivables':
      return <svg {...shared}><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0m2-10h4m-2-2 2 2-2 2m-2 3h2"/></svg>
    case 'payables':
      return <svg {...shared}><circle cx="8" cy="8" r="4"/><path d="M3 18h4l2 2h5a2 2 0 0 0 0-4h-3m4-7 5-5m-5 0h5v5"/></svg>
  }
}

function formatFinancialCopy(value: string, fallbackCurrency: string): string {
  return value
    .replace(/([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s+([A-Z]{3})\b/g, (_match, sign: string, amountText: string, currency: string) => {
      const amount = Number(amountText.replaceAll(',', '')) * (sign === '-' ? -1 : 1)
      const formatted = formatDisplayMoney(amount, currency || fallbackCurrency)
      return sign === '+' && amount >= 0 ? `+${formatted}` : formatted
    })
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, formatReadableDate)
    .replace(/lowest projected cash/gi, 'lowest forecast cash balance')
    .replace(/projected cash/gi, 'forecast cash')
    .replace(/reserve gap/gi, 'shortfall below your reserve')
    .replace(/cash[- ]gap/gi, 'cash shortfall')
    .replace(/overdue receivables/gi, 'overdue customer payments')
    .replace(/receivables/gi, 'customer payments')
    .replace(/slow-moving stock/gi, 'products that are selling slowly')
    .replace(/slow stock/gi, 'slower-selling products')
    .replace(/minimum cash reserve/gi, 'cash reserve goal')
    .replace(/min cash reserve/gi, 'cash reserve goal')
    .replace(/cash-on-hand/gi, 'cash available')
    .replace(/cash on hand/gi, 'cash available')
    .replace(/due dates/gi, 'payment dates')
    .replace(/due date/gi, 'payment date')
    .replace(/limited data/gi, 'limited financial history')
    .replace(/baseline estimates are provisional/gi, 'the forecast is an estimate and may change')
    .replace(/payment moves outside this period/gi, 'the payment would fall after this forecast period')
    .replace(/cash impact/gi, 'effect on forecast cash')
}

function formatEvidenceValue(key: string, value: string, currency: string): string {
  if (key === 'opening_cash_set') return value === 'true' ? 'Recorded' : 'Not recorded'
  if (key === 'lowest_cash_date') return formatReadableDate(value)
  if (['cash_on_hand', 'min_cash_reserve', 'lowest_cash_amount', 'estimated_cash_gap_vs_reserve', 'estimated_cash_gap_vs_zero', 'slow_stock_value_flagged', 'overdue_receivables'].includes(key)) {
    return formatDisplayMoney(value, currency)
  }
  if (key.endsWith('_pct')) {
    const amount = Number(value)
    return Number.isFinite(amount)
      ? `${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`
      : value
  }
  if (key === 'reserve_coverage_ratio') {
    const ratio = /^(-?\d+(?:\.\d+)?)x$/.exec(value)
    return ratio
      ? `${Number(ratio[1]).toLocaleString('en-US', { maximumFractionDigits: 2 })}x`
      : value
  }
  if (key === 'history_days' || key === 'horizon_days') {
    return `${value} ${value === '1' ? 'day' : 'days'}`
  }
  if (key === 'tx_missing_due_date') {
    const count = Number(value)
    return `${value} ${count === 1 ? 'entry' : 'entries'}`
  }
  return formatFinancialCopy(value, currency)
}

function getDimensionSummary(
  key: string,
  evidence: Record<string, string>,
  currency: string,
): string {
  if (key === 'record_completeness') {
    const cashRecorded = evidence.opening_cash_set === 'true'
    const days = formatEvidenceValue('history_days', evidence.history_days ?? '0', currency)
    const missing = Number(evidence.tx_missing_due_date ?? 0)
    return `You have ${days} of financial records. Starting cash is ${cashRecorded ? 'recorded' : 'not recorded'}${missing > 0 ? `, and ${missing} credit ${missing === 1 ? 'entry is' : 'entries are'} missing a payment date` : ''}.`
  }
  if (key === 'liquidity_buffer') {
    return `Your ledger shows ${formatEvidenceValue('cash_on_hand', evidence.cash_on_hand ?? '0', currency)} available today, against a cash reserve goal of ${formatEvidenceValue('min_cash_reserve', evidence.min_cash_reserve ?? '0', currency)}.`
  }
  if (key === 'projected_resilience') {
    const low = formatEvidenceValue('lowest_cash_amount', evidence.lowest_cash_amount ?? '0', currency)
    const date = formatEvidenceValue('lowest_cash_date', evidence.lowest_cash_date ?? '', currency)
    const days = formatEvidenceValue('horizon_days', evidence.horizon_days ?? '0', currency)
    const reserveGap = Number(evidence.estimated_cash_gap_vs_reserve ?? 0)
    const zeroGap = Number(evidence.estimated_cash_gap_vs_zero ?? 0)
    const outlook = zeroGap > 0
      ? `It may fall ${formatEvidenceValue('estimated_cash_gap_vs_zero', evidence.estimated_cash_gap_vs_zero, currency)} below zero.`
      : reserveGap > 0
        ? `That is ${formatEvidenceValue('estimated_cash_gap_vs_reserve', evidence.estimated_cash_gap_vs_reserve, currency)} below your reserve goal.`
        : 'It is expected to stay at or above your reserve goal.'
    return `Over the next ${days}, the forecast estimates a low of ${low} on ${date}. ${outlook}`
  }
  if (key === 'working_capital_efficiency') {
    return `${formatEvidenceValue('slow_stock_value_flagged', evidence.slow_stock_value_flagged ?? '0', currency)} is tied up in slower-selling products (${formatEvidenceValue('slow_stock_pct_of_inventory', evidence.slow_stock_pct_of_inventory ?? '0', currency)} of stock value). Customers have ${formatEvidenceValue('overdue_receivables', evidence.overdue_receivables ?? '0', currency)} in overdue payments (${formatEvidenceValue('overdue_receivables_pct', evidence.overdue_receivables_pct ?? '0', currency)} of customer balances).`
  }
  return ''
}

function getRecommendationTitle(code: string, title: string): string {
  if (code === 'COLLECT_OVERDUE_DUES') return 'Follow up on overdue customer payments'
  if (code === 'RELEASE_SLOW_STOCK') return 'Free cash from slower-selling products'
  if (code === 'DELAY_LARGE_PAYABLE') return 'Ask about adjusting a supplier payment'
  if (code === 'SET_OPENING_CASH') return 'Record your starting cash balance'
  return formatFinancialCopy(title, 'BDT')
}

function getRecommendationSituation(code: string, issue: string, dashboard: DashboardResponse): string {
  if (code === 'COLLECT_OVERDUE_DUES') {
    return `Customers still owe you ${formatDisplayMoney(dashboard.overdue_receivables, dashboard.currency)} past their payment dates.`
  }
  if (code === 'RELEASE_SLOW_STOCK') {
    return `${formatDisplayMoney(dashboard.slow_stock_value_flagged, dashboard.currency)} is tied up in slower-selling products (${Number(dashboard.slow_stock_pct_of_inventory).toLocaleString('en-US', { maximumFractionDigits: 2 })}% of stock value).`
  }
  return formatFinancialCopy(issue, dashboard.currency)
}

function getRecommendationWhy(dashboard: DashboardResponse): string {
  if (dashboard.incomplete_data) {
    return 'Your forecast is incomplete until you record the cash your business had when you started using CashPilot.'
  }
  return `Your ${dashboard.period_days}-day forecast shows cash may fall ${formatDisplayMoney(dashboard.estimated_cash_gap_vs_reserve, dashboard.currency)} below your reserve goal. Keeping enough cash available helps cover everyday business costs.`
}

function getRecommendationAction(code: string, action: string, currency: string): string {
  if (code === 'COLLECT_OVERDUE_DUES') return 'Contact customers with overdue payments and agree on a clear date for settling each balance.'
  if (code === 'RELEASE_SLOW_STOCK') return 'Pause reorders for the flagged products and consider a promotion to sell the stock already on hand.'
  if (code === 'DELAY_LARGE_PAYABLE') return 'Ask the supplier whether they can extend the payment date or accept smaller payments.'
  return formatFinancialCopy(action, currency)
}

export function DashboardPage({ onOpenScenario }: DashboardPageProps) {
  const [chartDays, setChartDays] = useState<7 | 14 | 30>(14)
  const [alertSlideIndex, setAlertSlideIndex] = useState(0)
  const [alertHovered, setAlertHovered] = useState(false)
  const [alertFocused, setAlertFocused] = useState(false)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const readinessRevealRef = useDashboardSectionReveal()
  const recommendationsRevealRef = useDashboardSectionReveal(true)

  const dashboardQuery = useQuery({
    queryKey: ['dashboard', 14],
    queryFn: () => api.getDashboard(14),
  })

  const forecastQuery = useQuery({
    queryKey: ['forecast', chartDays],
    queryFn: () => api.getForecast(chartDays),
  })

  const recommendationCount = dashboardQuery.data?.recommendations.length ?? 0
  const alertCarouselPaused = alertHovered || alertFocused

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updatePreference = () => setPrefersReducedMotion(media.matches)
    updatePreference()
    media.addEventListener('change', updatePreference)
    return () => media.removeEventListener('change', updatePreference)
  }, [])

  useEffect(() => {
    setAlertSlideIndex((current) => Math.min(current, Math.max(0, recommendationCount - 1)))
  }, [recommendationCount])

  useEffect(() => {
    if (recommendationCount < 2 || alertCarouselPaused || prefersReducedMotion) return
    const timer = window.setInterval(() => {
      setAlertSlideIndex((current) => (current + 1) % recommendationCount)
    }, 7000)
    return () => window.clearInterval(timer)
  }, [alertCarouselPaused, alertSlideIndex, prefersReducedMotion, recommendationCount])

  if (dashboardQuery.isLoading) {
    return (
      <div className="space-y-6">
        <div className="glass-panel rounded-3xl p-8 h-40 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="glass-panel rounded-2xl p-5 h-28 animate-pulse" />
          ))}
        </div>
      </div>
    )
  }

  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <div className="glass-panel rounded-2xl p-6 border-red-200 text-red-800">
        <h2 className="font-semibold">Unable to load dashboard</h2>
        <p className="text-sm mt-1">{dashboardQuery.error?.message ?? 'Unknown error'}</p>
      </div>
    )
  }

  const d = dashboardQuery.data
  const fc = forecastQuery.data
  const activeAlertSlideIndex = Math.min(alertSlideIndex, Math.max(0, d.recommendations.length - 1))
  const hasGap = Number(d.estimated_cash_gap_vs_reserve) > 0
  const unlockableTotal = Number(d.slow_stock_value_flagged) + Number(d.overdue_receivables)

  const actualCash = Number(d.cash_on_hand)
  const chartData = fc
    ? [
        {
          date: fc.as_of,
          actualCash,
          projectedCash: actualCash,
        },
        ...fc.daily.map((day) => ({
          date: day.date,
          actualCash: null,
          projectedCash: Number(day.closing_cash),
          closingCashNegative: Number(day.closing_cash) < 0 ? Number(day.closing_cash) : null,
          confirmedOutflows: -Number(day.confirmed_outflows),
          expectedInflows: Number(day.expected_inflows),
          estimatedNet: Number(day.estimated_inflows) - Number(day.estimated_outflows),
        })),
      ]
    : []
  const hasNegativeCashBalance = chartData.some((day) => (day.projectedCash ?? 0) < 0)

  return (
    <div className="cp-dashboard space-y-6 cp-enter">
      <div className="cp-eyebrow-text flex items-center gap-2 text-xs font-medium">
        <span className="cp-eyebrow-line" />
        <span className="uppercase tracking-[0.18em]">Dashboard</span>
      </div>
      {/* Cash-Gap Command Banner */}
      <section className="glass-slate cp-command-banner rounded-3xl p-6 sm:p-7 text-white">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`cp-cash-status-badge ${hasGap ? 'cp-cash-status-alert' : 'cp-cash-status-healthy'} inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium`}>
                <span className="cp-cash-status-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="none" className="h-3.5 w-3.5">
                    {hasGap ? (
                      <path d="M10 2.5 18 17H2L10 2.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                    ) : (
                      <path d="m4.5 10.2 3.6 3.5 7.4-7.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    )}
                    {hasGap && <path d="M10 7v4m0 2.5v.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
                  </svg>
                </span>
                <span className={hasGap ? 'cp-cash-status-title' : ''}>
                  {hasGap ? 'Projected Cash Gap Alert (14-day radar)' : 'Liquidity Healthy'}
                </span>
              </span>
              {d.incomplete_data && (
                <span className="rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30 px-3 py-1 text-xs font-medium">
                  Incomplete data: set opening cash
                </span>
              )}
            </div>

            <h1 className="cp-command-title text-2xl sm:text-3xl font-semibold tracking-tight">
              {hasGap
                ? <>Estimated cash gap of <span className="cp-command-amount">{formatMoney(d.estimated_cash_gap_vs_reserve, d.currency)}</span> below reserve by {d.gap_date}</>
                : <>Cash stays above your <span className="cp-command-amount">{formatMoney(d.min_cash_reserve, d.currency)}</span> reserve over the next 14 days</>}
            </h1>
            <p className="cp-command-description text-sm">
              {hasGap
                ? `Peak deficit below zero: ${formatMoney(d.estimated_cash_gap_vs_zero, d.currency)}. You have ${formatMoney(unlockableTotal, d.currency)} in unlockable internal capital (${formatMoney(d.slow_stock_value_flagged, d.currency)} slow stock + ${formatMoney(d.overdue_receivables, d.currency)} overdue dues) to tap before considering borrowing.`
                : `Current cash on hand is ${formatMoney(d.cash_on_hand, d.currency)}. Keep monitoring payables and slow-moving stock.`}
            </p>

            {d.recommendations.length > 1 && (
              <div
                className="cp-alert-carousel mt-4"
                role="region"
                aria-roledescription="carousel"
                aria-label="Cash-flow recommendations"
                tabIndex={0}
                onMouseEnter={() => setAlertHovered(true)}
                onMouseLeave={() => setAlertHovered(false)}
                onFocus={() => setAlertFocused(true)}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setAlertFocused(false)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft') {
                    event.preventDefault()
                    setAlertSlideIndex((current) => (current - 1 + d.recommendations.length) % d.recommendations.length)
                  } else if (event.key === 'ArrowRight') {
                    event.preventDefault()
                    setAlertSlideIndex((current) => (current + 1) % d.recommendations.length)
                  } else if (event.key === 'Home') {
                    event.preventDefault()
                    setAlertSlideIndex(0)
                  } else if (event.key === 'End') {
                    event.preventDefault()
                    setAlertSlideIndex(d.recommendations.length - 1)
                  }
                }}
              >
                <div className="cp-alert-carousel-content" aria-live={alertCarouselPaused ? 'polite' : 'off'}>
                  {(() => {
                    const recommendation = d.recommendations[activeAlertSlideIndex]
                    return (
                      <div
                        key={recommendation.id}
                        className="cp-alert-slide"
                        role="group"
                        aria-roledescription="slide"
                        aria-label={`${activeAlertSlideIndex + 1} of ${d.recommendations.length}`}
                      >
                        <p className="cp-alert-slide-kicker">A cash-flow action to consider</p>
                        <p className="cp-alert-slide-title">{getRecommendationTitle(recommendation.code, recommendation.title)}</p>
                        <p className="cp-alert-slide-copy">{getRecommendationSituation(recommendation.code, recommendation.issue, d)}</p>
                      </div>
                    )
                  })()}
                </div>
                <div className="cp-alert-carousel-controls">
                  <button
                    type="button"
                    aria-label="Previous cash-flow recommendation"
                    onClick={() => setAlertSlideIndex((current) => (current - 1 + d.recommendations.length) % d.recommendations.length)}
                  >
                    ‹
                  </button>
                  <div className="cp-alert-pagination" aria-label="Choose a recommendation">
                    {d.recommendations.map((recommendation, index) => (
                      <button
                        key={recommendation.id}
                        type="button"
                        aria-label={`Show recommendation ${index + 1}: ${getRecommendationTitle(recommendation.code, recommendation.title)}`}
                        aria-pressed={index === activeAlertSlideIndex}
                        className={index === activeAlertSlideIndex ? 'is-active' : ''}
                        onClick={() => setAlertSlideIndex(index)}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    aria-label="Next cash-flow recommendation"
                    onClick={() => setAlertSlideIndex((current) => (current + 1) % d.recommendations.length)}
                  >
                    ›
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 shrink-0">
            <div
              className="rounded-2xl p-4 bg-white/[0.08] border border-white/15"
            >
              <p className="text-xs text-slate-300">
                Unlockable slow stock
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums">
                <AnimatedMoney amount={d.slow_stock_value_flagged} currency={d.currency} />
              </p>
              <p className="text-[11px] text-teal-200">
                {Number(d.slow_stock_pct_of_inventory).toFixed(1)}% of inventory
              </p>
            </div>
            <div
              className="rounded-2xl p-4 bg-white/[0.08] border border-white/15"
            >
              <p className="text-xs text-slate-300">
                Overdue dues
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums">
                <AnimatedMoney amount={d.overdue_receivables} currency={d.currency} />
              </p>
              <p className="text-[11px] text-amber-200">
                Collect before borrowing
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 5 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="cash" /></span><p className="text-xs font-medium text-slate-500">Cash on hand (Now)</p></div>
          <p className="mt-2 text-xl font-semibold text-[#0d7480] tabular-nums">
            <AnimatedMoney amount={d.cash_on_hand} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Reserve: {formatMoney(d.min_cash_reserve, d.currency)}
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="forecast" /></span><p className="text-xs font-medium text-slate-500">Estimated cash gap (14d)</p></div>
          <p
            className={`mt-2 text-xl font-semibold tabular-nums ${
              hasGap ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            <AnimatedMoney amount={d.estimated_cash_gap_vs_reserve} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {d.gap_date ? `Lowest on ${d.gap_date}` : 'No reserve breach'}
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="inventory" /></span><p className="text-xs font-medium text-slate-500">Slow-stock flagged</p></div>
          <p className="mt-2 text-xl font-semibold text-amber-700 tabular-nums">
            <AnimatedMoney amount={d.slow_stock_value_flagged} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Of {formatMoney(d.total_stock_value, d.currency)} stock
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="receivables" /></span><p className="text-xs font-medium text-slate-500">Customers owe</p></div>
          <p className="mt-2 text-xl font-semibold text-emerald-700 tabular-nums">
            <AnimatedMoney amount={d.customers_owe} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {formatMoney(d.overdue_receivables, d.currency)} overdue
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="payables" /></span><p className="text-xs font-medium text-slate-500">We owe suppliers</p></div>
          <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
            <AnimatedMoney amount={d.we_owe_suppliers} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">Open payables</p>
        </div>
      </section>

      {/* Forecast Chart + Gap Causes */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="cp-radar-panel lg:col-span-8 glass-panel rounded-3xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Cash-Flow Radar</h2>
              <p className="text-xs text-slate-500">
                Actual cash and {chartDays}-day projected closing cash ({d.currency}) · confirmed, expected &amp; estimated flows
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-xl bg-slate-900/[0.05] p-1">
              {([7, 14, 30] as const).map((horizon) => (
                <button
                  key={horizon}
                  type="button"
                  onClick={() => setChartDays(horizon)}
                  className={`cp-btn px-3 py-1.5 rounded-lg text-xs font-medium ${
                    chartDays === horizon
                      ? 'cp-horizon-active bg-[#13252f] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  aria-pressed={chartDays === horizon}
                >
                  {horizon}d
                </button>
              ))}
            </div>
          </div>

          {chartDays === 7 && hasGap && (
            <p className="mt-3 text-xs text-amber-800 bg-amber-50/90 border border-amber-200 rounded-xl px-3 py-2">
              Note: the 7-day view stops before the {d.gap_date} reserve breach shown on the 14-day
              radar.
            </p>
          )}

          <div className="mt-3 h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="cashpilotProjectedCashFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38C9D9" stopOpacity={0.3} />
                    <stop offset="72%" stopColor="#38C9D9" stopOpacity={0.075} />
                    <stop offset="100%" stopColor="#38C9D9" stopOpacity={0} />
                  </linearGradient>
                  <filter id="cashpilotCashLineGlow" x="-30%" y="-30%" width="160%" height="160%">
                    <feGaussianBlur stdDeviation="2.2" result="softGlow" />
                    <feMerge>
                      <feMergeNode in="softGlow" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                <CartesianGrid strokeDasharray="3 4" stroke="var(--border-glass)" vertical={false} />
                <XAxis
                  dataKey="date"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 10, fill: 'var(--ink-muted)' }}
                  tickFormatter={(value: string) => formatChartDate(value)}
                  interval={chartDays === 30 ? 4 : chartDays === 14 ? 1 : 0}
                  minTickGap={12}
                />
                <YAxis
                  width={92}
                  axisLine={false}
                  tickLine={false}
                  tickMargin={8}
                  tick={{ fontSize: 10, fill: 'var(--ink-muted)' }}
                  tickFormatter={(value: number) => formatMoney(value, d.currency)}
                />
                <Tooltip
                  cursor={{ stroke: 'rgba(56, 201, 217, 0.38)', strokeWidth: 1 }}
                  labelFormatter={(value) => formatChartDate(String(value), true)}
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    color: 'var(--ink)',
                    borderRadius: '12px',
                    border: '1px solid var(--border-glass)',
                    boxShadow: '0 16px 38px rgba(0, 0, 0, 0.22)',
                    backdropFilter: 'blur(12px)',
                    fontSize: '12px',
                  }}
                  labelStyle={{ color: 'var(--ink)', fontWeight: 600, paddingBottom: 4 }}
                  formatter={(value, name) => [
                    formatMoney(String(value ?? 0), d.currency),
                    String(name ?? ''),
                  ]}
                />
                <ReferenceLine
                  y={Number(d.min_cash_reserve)}
                  stroke="#FB7185"
                  strokeDasharray="5 5"
                  label={{
                    value: 'Reserve goal',
                    position: 'insideTopRight',
                    fill: '#FDA4AF',
                    fontSize: 11,
                  }}
                />
                <ReferenceLine
                  y={0}
                  stroke="#A85A66"
                  strokeDasharray="3 4"
                  label={{ value: 'Zero cash', position: 'insideBottomRight', fill: '#BA727C', fontSize: 10 }}
                />
                <Area
                  type="monotone"
                  dataKey="projectedCash"
                  name="Projected Cash Balance"
                  legendType="none"
                  stroke="none"
                  fill="url(#cashpilotProjectedCashFill)"
                  isAnimationActive
                  animationDuration={850}
                  animationEasing="ease-out"
                />
                <Bar
                  dataKey="confirmedOutflows"
                  name="Confirmed Outflows"
                  fill="#FB7185"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="expectedInflows"
                  name="Expected Inflows"
                  fill="var(--accent)"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="estimatedNet"
                  name="Estimated Daily Net"
                  fill="var(--accent-secondary)"
                  radius={[4, 4, 0, 0]}
                />
                <Line
                  type="monotone"
                  dataKey="actualCash"
                  name="Actual Cash Balance"
                  stroke="var(--accent)"
                  strokeWidth={3}
                  dot={{ r: 4, strokeWidth: 2, fill: 'var(--bg-surface-strong)' }}
                  activeDot={{ r: 5, strokeWidth: 2, fill: 'var(--bg-surface-strong)' }}
                  connectNulls={false}
                  filter="url(#cashpilotCashLineGlow)"
                  isAnimationActive
                  animationDuration={700}
                  animationEasing="ease-out"
                />
                <Line
                  type="monotone"
                  dataKey="projectedCash"
                  name="Projected Closing Cash"
                  stroke="#38C9D9"
                  strokeWidth={3}
                  dot={false}
                  activeDot={{ r: 5, strokeWidth: 2, fill: 'var(--bg-surface-strong)' }}
                  filter="url(#cashpilotCashLineGlow)"
                  isAnimationActive
                  animationDuration={900}
                  animationEasing="ease-out"
                />
                {hasNegativeCashBalance && (
                  <Line
                    type="monotone"
                    dataKey="closingCashNegative"
                    name="Below-zero Cash Balance"
                    stroke="#A94759"
                    strokeWidth={3.5}
                    connectNulls={false}
                    dot={{ r: 3.5, strokeWidth: 1, fill: '#A94759', stroke: '#F3C0C6' }}
                    activeDot={{ r: 5, fill: '#A94759', stroke: '#F3C0C6', strokeWidth: 2 }}
                  />
                )}
                <Legend
                  verticalAlign="bottom"
                  align="right"
                  height={38}
                  iconSize={8}
                  wrapperStyle={{ fontSize: 10, paddingTop: 8 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {fc && (
            <p className="mt-3 text-[11px] text-slate-500">
              {fc.limited_data ? 'Limited data (<14 days history) · ' : ''}
              {fc.assumptions_note}
            </p>
          )}
        </div>

        {/* Causes & Unlockable Capital */}
        <div className="cp-gap-causes-panel lg:col-span-4 glass-panel rounded-3xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Gap Causes &amp; Mitigations</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Outflows and uncollected dues driving liquidity pressure
            </p>

            <div className="mt-4 space-y-2.5">
              {fc?.causes.length ? (
                fc.causes.map((cause, idx) => (
                  <div
                    key={`${cause.label}-${idx}`}
                    className="glass-panel-soft rounded-2xl p-3.5 flex items-start justify-between gap-3"
                  >
                    <div>
                      <span
                        className={`inline-block text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                          cause.kind === 'outflow'
                            ? 'bg-red-500/12 text-red-700'
                            : 'bg-amber-500/12 text-amber-800'
                        }`}
                      >
                        {cause.kind === 'outflow' ? 'Outflow' : 'Overdue due'}
                      </span>
                      <p className="mt-1 text-sm font-medium text-slate-900">{cause.label}</p>
                      {cause.due_on && (
                        <p className="text-xs text-slate-500">Due: {cause.due_on}</p>
                      )}
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-slate-900 shrink-0">
                      {formatMoney(cause.amount, d.currency)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500">No upcoming outflows or overdue dues.</p>
              )}
            </div>
          </div>

          <div className="mt-5 rounded-2xl bg-teal-900/[0.06] border border-teal-900/15 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0d7480]">
              Unlockable Capital (Mitigation)
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
              {formatMoney(d.slow_stock_value_flagged, d.currency)}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Tied up in slow-moving stock — shown separately as capital you can free before taking
              a loan.
            </p>
          </div>
        </div>
      </section>

      {/* Transparent Financial-Readiness Profile */}
      <section ref={readinessRevealRef} className="cp-readiness-section glass-panel rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-semibold text-slate-900">
                Financial-Readiness Profile
              </h2>
              <span
                className={`cp-status-badge inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold border ${
                  STATUS_BADGE[d.readiness_summary.overall_status]
                }`}
                aria-label={`Overall status: ${STATUS_LABEL[d.readiness_summary.overall_status]}`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    STATUS_DOT[d.readiness_summary.overall_status]
                  }`}
                />
                {STATUS_LABEL[d.readiness_summary.overall_status]}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Understand how prepared your business is to manage upcoming payments, maintain cash
              reserves and handle financial challenges.
            </p>
            <p className="mt-2 text-xs text-slate-500">
              This is a business financial-health indicator, not a credit score or lending decision.{' '}
              {d.readiness_summary.disclaimer}
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4">
          {d.readiness_summary.dimensions.map((dim) => (
            <article
              key={dim.key}
              className={`cp-readiness-card glass-panel-soft cp-card-lift rounded-2xl p-4 flex flex-col justify-between ${dim.status}`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {DIMENSION_LABEL[dim.key] ?? dim.label}
                  </h3>
                  <span
                    className={`cp-status-badge shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                      STATUS_BADGE[dim.status]
                    }`}
                    aria-label={`Status: ${STATUS_LABEL[dim.status]}`}
                  >
                    {STATUS_LABEL[dim.status]}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  {getDimensionSummary(dim.key, dim.evidence, d.currency) ||
                    formatFinancialCopy(dim.summary, d.currency)}
                </p>
                <dl className="cp-metric-list mt-4 space-y-2 border-t border-slate-900/8 pt-3">
                  {Object.entries(dim.evidence).map(([k, v]) => (
                    <div key={k} className="cp-metric-row flex items-start justify-between text-xs gap-2">
                      <dt className="min-w-0 text-slate-500">
                        {EVIDENCE_META[k]?.label ?? k.replaceAll('_', ' ')}
                      </dt>
                      <dd className="shrink-0 text-right font-semibold text-slate-800 tabular-nums">
                        {formatEvidenceValue(k, v, d.currency)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <p className="cp-readiness-next mt-4 rounded-xl px-3 py-2.5 text-xs leading-relaxed">
                <span className="font-semibold">A helpful next step</span>
                <span className="block mt-1">{formatFinancialCopy(dim.improvement_action, d.currency)}</span>
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* Internal-Capital-First Recommendations */}
      <section ref={recommendationsRevealRef} className="cp-recommendations-section glass-panel rounded-3xl p-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Recommended Actions to Protect Your Cash
          </h2>
          <p className="text-sm text-slate-500 mt-1 max-w-3xl">
            Practical suggestions to help manage upcoming payments, collect money customers owe and
            keep enough cash for daily operations.
          </p>
        </div>

        {d.recommendations.length === 0 ? (
          <div className="cp-no-recommendations mt-5 rounded-2xl glass-panel-soft p-5 text-sm">
            <p className="font-semibold">No urgent action is recommended right now.</p>
            <p className="mt-1 text-slate-500">
              Your {d.period_days}-day forecast shows cash staying above your reserve goal.
            </p>
          </div>
        ) : (
          <div className="cp-recommendation-grid mt-5 grid grid-cols-1 xl:grid-cols-2 gap-4">
            {d.recommendations.map((rec) => (
              <article
                key={rec.id}
                className={`cp-recommendation-card glass-panel-soft cp-card-lift rounded-2xl p-5 ${d.recommendations.length === 1 ? 'xl:col-span-2 mx-auto w-full max-w-5xl' : ''}`}
              >
                <h3 className="text-base font-semibold text-slate-900">
                  {getRecommendationTitle(rec.code, rec.title)}
                </h3>

                <div className="cp-recommendation-body mt-4 grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-4">
                    <div>
                      <p className="cp-content-label">What’s happening</p>
                      <p className="mt-1 text-sm leading-relaxed text-slate-700">
                        {getRecommendationSituation(rec.code, rec.issue, d)}
                      </p>
                    </div>
                    <div>
                      <p className="cp-content-label">Why it matters</p>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        {getRecommendationWhy(d)}
                      </p>
                    </div>
                    <details className="cp-recommendation-details">
                      <summary>See details from your records</summary>
                      <p className="mt-2 text-xs leading-relaxed text-slate-500">
                        {formatFinancialCopy(rec.evidence, d.currency)}
                      </p>
                    </details>
                  </div>

                  <div className="cp-recommendation-outcome flex flex-col">
                    <div>
                      <p className="cp-content-label">What you could do</p>
                      <p className="cp-action-copy mt-1 rounded-xl p-3 text-sm leading-relaxed">
                        {getRecommendationAction(rec.code, rec.suggested_action, d.currency)}
                      </p>
                    </div>
                    <div className="cp-benefit-panel mt-3 rounded-xl p-3.5">
                      <p className="cp-content-label">Potential benefit</p>
                      <p className="mt-1 text-sm font-semibold leading-relaxed tabular-nums">
                        {rec.estimated_impact.toLowerCase() === 'not quantifiable'
                          ? 'There isn’t enough information to estimate a cash benefit yet.'
                          : formatFinancialCopy(rec.estimated_impact, d.currency)
                              .replace(/improves lowest forecast cash balance/gi, 'could raise your lowest forecast cash balance')
                              .replace(/lowest-cash impact/gi, 'effect on your lowest forecast cash balance')
                              .replace(/moves the reserve shortfall/gi, 'changes the amount below your reserve')}
                      </p>
                    </div>
                    <div className="mt-3">
                      <p className="cp-content-label">Important note</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        {formatFinancialCopy(rec.limitations, d.currency)}
                      </p>
                    </div>
                    {rec.suggested_scenario && onOpenScenario && (
                      <button
                        type="button"
                        onClick={() => onOpenScenario(rec.suggested_scenario!)}
                        className="cp-btn cp-scenario-link mt-4 w-full py-2.5 px-3 rounded-xl text-sm font-semibold"
                      >
                        Explore this option in Scenario Lab →
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
