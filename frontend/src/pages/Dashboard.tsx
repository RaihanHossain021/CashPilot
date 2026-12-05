import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useAppLanguage, bn, localizeUnitText, type AppLanguage } from '../components/LanguageContext'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api, formatMoney, formatNumber, localizeDigits } from '../api'
import type { ForecastResponse, ScenarioRequestPayload } from '../types'

interface DashboardPageProps {
  onOpenScenario?: (scenario: ScenarioRequestPayload) => void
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

function formatDisplayMoney(value: string | number, currency: string, language: AppLanguage = 'en'): string {
  const amount = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(amount)) return `${localizeDigits(value, language)} ${currency}`
  const formatted = formatNumber(Math.abs(amount), language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const signed = amount < 0 ? `-${formatted}` : formatted
  return currency.toUpperCase() === 'BDT' ? `৳${signed}` : `${signed} ${currency}`
}

function formatDashboardMoney(value: string | number, currency: string, language: AppLanguage = 'en'): string {
  const amount = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(amount)) return `${localizeDigits(value, language)} ${currency}`
  const formatted = formatNumber(Math.abs(amount), language, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
  const signed = amount < 0 ? `-${formatted}` : formatted
  return currency.toUpperCase() === 'BDT' ? `৳${signed}` : `${signed} ${currency}`
}

function formatForecastAxisMoney(value: number, currency: string, language: AppLanguage = 'en'): string {
  const absAmount = Math.abs(value)
  const compact = language === 'bn'
    ? formatNumber(absAmount, language, { notation: 'compact', maximumFractionDigits: 1 })
    : absAmount >= 1_000_000
    ? `${(absAmount / 1_000_000).toLocaleString('en-US', { maximumFractionDigits: 1 })}m`
    : absAmount >= 1_000
      ? `${(absAmount / 1_000).toLocaleString('en-US', { maximumFractionDigits: 0 })}k`
      : absAmount.toLocaleString('en-US', { maximumFractionDigits: 0 })
  const signed = value < 0 ? `-${compact}` : compact
  return currency.toUpperCase() === 'BDT' ? `৳${signed}` : `${signed} ${currency}`
}

function formatReadableDate(value: string, language: AppLanguage = 'en'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return localizeDigits(value, language)
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

function formatPaymentDate(value: string, language: AppLanguage): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return localizeDigits(value, language)
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'long',
  }).format(date)
}

function formatChartDate(value: string, includeYear = false, language: AppLanguage = 'en'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return localizeDigits(value, language)
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: includeYear ? 'long' : 'short',
    ...(includeYear ? { year: 'numeric' as const } : {}),
  }).format(date)
}

function formatFinancialCopy(value: string, fallbackCurrency: string, language: AppLanguage = 'en'): string {
  return value
    .replace(/([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s+([A-Z]{3})\b/g, (_match, sign: string, amountText: string, currency: string) => {
      const amount = Number(amountText.replaceAll(',', '')) * (sign === '-' ? -1 : 1)
      const formatted = formatDisplayMoney(amount, currency || fallbackCurrency, language)
      return sign === '+' && amount >= 0 ? `+${formatted}` : formatted
    })
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, (date) => formatReadableDate(date, language))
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

function formatEvidenceValue(key: string, value: string, currency: string, language: AppLanguage = 'en'): string {
  if (key === 'opening_cash_set') return bn(language, value === 'true' ? 'Recorded' : 'Not recorded')
  if (key === 'lowest_cash_date') return formatReadableDate(value, language)
  if (['cash_on_hand', 'min_cash_reserve', 'lowest_cash_amount', 'estimated_cash_gap_vs_reserve', 'estimated_cash_gap_vs_zero', 'slow_stock_value_flagged', 'overdue_receivables'].includes(key)) {
    return formatDisplayMoney(value, currency, language)
  }
  if (key.endsWith('_pct')) {
    const amount = Number(value)
    return Number.isFinite(amount)
      ? `${formatNumber(amount, language, { maximumFractionDigits: 2 })}%`
      : value
  }
  if (key === 'reserve_coverage_ratio') {
    const ratio = /^(-?\d+(?:\.\d+)?)x$/.exec(value)
    return ratio
      ? `${formatNumber(Number(ratio[1]), language, { maximumFractionDigits: 2 })}x`
      : value
  }
  if (key === 'history_days' || key === 'horizon_days') {
    return `${formatNumber(value, language)} ${bn(language, value === '1' ? 'day' : 'days')}`
  }
  if (key === 'tx_missing_due_date') {
    const count = Number(value)
    return `${formatNumber(value, language)} ${bn(language, count === 1 ? 'entry' : 'entries')}`
  }
  return formatFinancialCopy(value, currency, language)
}

function getDimensionSummary(
  key: string,
  evidence: Record<string, string>,
  currency: string,
  language: AppLanguage = 'en',
): string {
  if (key === 'record_completeness') {
    const cashRecorded = evidence.opening_cash_set === 'true'
    const days = formatEvidenceValue('history_days', evidence.history_days ?? '0', currency, language)
    const missing = Number(evidence.tx_missing_due_date ?? 0)
    if (language === 'bn') {
      return `আপনার কাছে ${days} দিনের আর্থিক হিসাব আছে। প্রারম্ভিক নগদ ${cashRecorded ? 'নথিভুক্ত হয়েছে' : 'এখনো নথিভুক্ত হয়নি'}${missing > 0 ? `, এবং ${formatNumber(missing, language)}টি বাকির লেনদেনে পরিশোধের তারিখ দেওয়া নেই` : '।'}`
    }
    return `You have ${days} of financial records. Starting cash is ${cashRecorded ? 'recorded' : 'not recorded'}${missing > 0 ? `, and ${missing} credit ${missing === 1 ? 'entry is' : 'entries are'} missing a payment date` : ''}.`
  }
  if (key === 'liquidity_buffer') {
    if (language === 'bn') {
      return `লেনদেনের খাতায় আজ হাতে নগদ ${formatEvidenceValue('cash_on_hand', evidence.cash_on_hand ?? '0', currency, language)}; জরুরি সঞ্চয়ের লক্ষ্য ${formatEvidenceValue('min_cash_reserve', evidence.min_cash_reserve ?? '0', currency, language)}।`
    }
    return `Your ledger shows ${formatEvidenceValue('cash_on_hand', evidence.cash_on_hand ?? '0', currency, language)} available today, against a cash reserve goal of ${formatEvidenceValue('min_cash_reserve', evidence.min_cash_reserve ?? '0', currency, language)}.`
  }
  if (key === 'projected_resilience') {
    const low = formatEvidenceValue('lowest_cash_amount', evidence.lowest_cash_amount ?? '0', currency, language)
    const date = formatEvidenceValue('lowest_cash_date', evidence.lowest_cash_date ?? '', currency, language)
    const days = formatEvidenceValue('horizon_days', evidence.horizon_days ?? '0', currency, language)
    const reserveGap = Number(evidence.estimated_cash_gap_vs_reserve ?? 0)
    const zeroGap = Number(evidence.estimated_cash_gap_vs_zero ?? 0)
    if (language === 'bn') {
      const forecastNote = zeroGap > 0
        ? `নগদ ${formatEvidenceValue('estimated_cash_gap_vs_zero', evidence.estimated_cash_gap_vs_zero, currency, language)} শূন্যের নিচে নামতে পারে।`
        : reserveGap > 0
          ? `এটি জরুরি সঞ্চয়ের লক্ষ্যের চেয়ে ${formatEvidenceValue('estimated_cash_gap_vs_reserve', evidence.estimated_cash_gap_vs_reserve, currency, language)} কম।`
          : 'নগদ জরুরি সঞ্চয়ের লক্ষ্যের সমান বা তার বেশি থাকবে বলে ধারণা করা হচ্ছে।'
      return `আগামী ${days} দিনে পূর্বাভাস অনুযায়ী ${date}-এ নগদ সর্বনিম্ন ${low} হতে পারে। ${forecastNote}`
    }
    const outlook = zeroGap > 0
      ? `It may fall ${formatEvidenceValue('estimated_cash_gap_vs_zero', evidence.estimated_cash_gap_vs_zero, currency)} below zero.`
      : reserveGap > 0
        ? `That is ${formatEvidenceValue('estimated_cash_gap_vs_reserve', evidence.estimated_cash_gap_vs_reserve, currency)} below your reserve goal.`
        : 'It is expected to stay at or above your reserve goal.'
    return `Over the next ${days}, the forecast estimates a low of ${low} on ${date}. ${outlook}`
  }
  if (key === 'working_capital_efficiency') {
    if (language === 'bn') {
      return `ধীরগতিতে বিক্রি হওয়া পণ্যে ${formatEvidenceValue('slow_stock_value_flagged', evidence.slow_stock_value_flagged ?? '0', currency, language)} আটকে আছে (${formatEvidenceValue('slow_stock_pct_of_inventory', evidence.slow_stock_pct_of_inventory ?? '0', currency, language)} মজুতের মূল্যের মধ্যে)। গ্রাহকদের কাছে ${formatEvidenceValue('overdue_receivables', evidence.overdue_receivables ?? '0', currency, language)} মেয়াদোত্তীর্ণ পাওনা রয়েছে (${formatEvidenceValue('overdue_receivables_pct', evidence.overdue_receivables_pct ?? '0', currency, language)} গ্রাহকের মোট বকেয়ার মধ্যে)।`
    }
    return `${formatEvidenceValue('slow_stock_value_flagged', evidence.slow_stock_value_flagged ?? '0', currency)} is tied up in slower-selling products (${formatEvidenceValue('slow_stock_pct_of_inventory', evidence.slow_stock_pct_of_inventory ?? '0', currency)} of stock value). Customers have ${formatEvidenceValue('overdue_receivables', evidence.overdue_receivables ?? '0', currency)} in overdue payments (${formatEvidenceValue('overdue_receivables_pct', evidence.overdue_receivables_pct ?? '0', currency)} of customer balances).`
  }
  return ''
}

function getReadinessAction(key: string, status: string, language: AppLanguage): string {
  if (language === 'en') return ''
  if (key === 'record_completeness') {
    if (status === 'red') return 'লেনদেনের খাতায় ব্যবসা শুরুর সময়কার নগদের পরিমাণ নথিভুক্ত করুন।'
    if (status === 'amber') return 'প্রতিদিনের লেনদেন নথিভুক্ত করতে থাকুন এবং বাকির লেনদেনে পরিশোধের তারিখ দিন।'
    return 'লেনদেনের খাতা নিয়মিত হালনাগাদ রাখুন।'
  }
  if (key === 'liquidity_buffer') {
    return status === 'green'
      ? 'বর্তমান নগদ সঞ্চয় জরুরি লক্ষ্যের চেয়ে যথেষ্ট বেশি।'
      : 'হাতে ন্যূনতম নগদ সঞ্চয়ের দেড় গুণ রাখার চেষ্টা করুন।'
  }
  if (key === 'projected_resilience') {
    if (status === 'red') return 'নতুন ঋণের কথা ভাবার আগে মেয়াদোত্তীর্ণ পাওনা আদায়, ধীরগতির পণ্যে আটকে থাকা অর্থ কাজে লাগানো বা সামনের বকেয়া পরিশোধ পিছিয়ে দেওয়ার সুযোগ দেখুন।'
    if (status === 'amber') return 'জরুরি সঞ্চয় বজায় রাখতে গ্রাহকের কাছ থেকে পাওনা দ্রুত আদায় বা সামনের পুনঃক্রয় কমানোর কথা ভাবুন।'
    return 'পূর্বাভাসে নগদ জরুরি সঞ্চয়ের লক্ষ্যের ওপরে থাকবে।'
  }
  if (key === 'working_capital_efficiency') {
    return status === 'green'
      ? 'পণ্য বিক্রির গতি ও গ্রাহকের কাছ থেকে পাওনা আদায়ের অবস্থা ভালো।'
      : 'মেয়াদোত্তীর্ণ পাওনা আদায়ে যোগাযোগ করুন এবং নগদ হাতে পেতে ধীরগতির পণ্যে ছাড় বা প্রচারের কথা ভাবুন।'
  }
  return ''
}

function getReadinessStatusLabel(status: 'green' | 'amber' | 'red', language: AppLanguage): string {
  if (language === 'bn') {
    return {
      green: 'ভালো',
      amber: 'মনোযোগ প্রয়োজন',
      red: 'ঝুঁকিতে',
    }[status]
  }
  return status === 'green' ? 'Healthy' : status === 'amber' ? 'Needs attention' : 'At risk'
}

function getUpcomingPayments(forecast: ForecastResponse) {
  const horizonEnd = forecast.daily[forecast.daily.length - 1]?.date
  return forecast.causes
    .filter((cause) =>
      cause.kind === 'outflow' &&
      cause.due_on !== null &&
      cause.due_on >= forecast.as_of &&
      (!horizonEnd || cause.due_on <= horizonEnd),
    )
    .sort((left, right) => (left.due_on ?? '').localeCompare(right.due_on ?? ''))
    .slice(0, 4)
}

function getPaymentName(label: string): string {
  const separator = label.indexOf(': ')
  return separator === -1 ? label : label.slice(separator + 2)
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
      return <svg {...shared}><rect x="3" y="5.5" width="18" height="14" rx="2.5" /><path d="M3 9h18m-5 4h3m-13-10h13" /></svg>
    case 'forecast':
      return <svg {...shared}><path d="M4 19V5m0 14h16" /><path d="m7 15 4-4 3 2 5-6m-4 0h4v4" /></svg>
    case 'inventory':
      return <svg {...shared}><path d="m4 7 8-4 8 4v9l-8 5-8-5V7Z" /><path d="m4.5 7.5 7.5 4 7.5-4M12 12v8" /></svg>
    case 'receivables':
      return <svg {...shared}><circle cx="9" cy="8" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0m2-10h4m-2-2 2 2-2 2" /></svg>
    case 'payables':
      return <svg {...shared}><circle cx="8" cy="8" r="4" /><path d="M3 18h4l2 2h5a2 2 0 0 0 0-4h-3m4-7 5-5m-5 0h5v5" /></svg>
  }
}

export function DashboardPage(_props: DashboardPageProps) {
  const { language } = useAppLanguage()
  const [chartForecastDays, setChartForecastDays] = useState<7 | 14 | 30>(14)

  const dashboardQuery = useQuery({
    queryKey: ['dashboard', 14],
    queryFn: () => api.getDashboard(14),
  })

  const forecastQuery = useQuery({
    queryKey: ['forecast', 14],
    queryFn: () => api.getForecast(14),
  })
  const chartForecastQuery = useQuery({
    queryKey: ['forecast-chart', chartForecastDays],
    queryFn: () => api.getForecast(chartForecastDays),
    enabled: chartForecastDays !== 14,
  })
  const activeChartForecastQuery = chartForecastDays === 14 ? forecastQuery : chartForecastQuery

  if (dashboardQuery.isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-56 animate-pulse rounded-3xl bg-[var(--surface-secondary)]" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-32 animate-pulse rounded-2xl bg-[var(--surface-secondary)]" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="glass-panel h-64 animate-pulse rounded-2xl" />
          <div className="glass-panel h-64 animate-pulse rounded-2xl" />
        </div>
      </div>
    )
  }

  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <div className="glass-panel rounded-2xl p-6 border-red-200 text-red-800">
        <h2 className="font-semibold">{bn(language, 'Unable to load dashboard')}</h2>
        <p className="text-sm mt-1">{dashboardQuery.error?.message ?? 'Unknown error'}</p>
      </div>
    )
  }

  const d = dashboardQuery.data
  const fc = forecastQuery.data
  const hasGap = Number(d.estimated_cash_gap_vs_reserve) > 0
  const alert = d.business_alert
  const alertLabels = {
    critical: bn(language, 'Critical', 'সংকটজনক'),
    watch: bn(language, 'Need attention', 'মনোযোগ প্রয়োজন'),
    healthy: bn(language, 'Healthy', 'স্থিতিশীল'),
    insufficient_data: bn(language, 'Insufficient data', 'পর্যাপ্ত তথ্য নেই'),
  }
  const alertStyles = {
    critical: 'cp-cash-status-alert',
    watch: 'cp-cash-status-watch',
    healthy: 'cp-cash-status-healthy',
    insufficient_data: 'cp-cash-status-incomplete',
  }
  const money = (value: string) => formatMoney(value, d.currency, language)
  const date = (value: string) => formatReadableDate(value, language)
  const describe = ({ code, evidence: e }: typeof alert.reasons[number]) => {
    switch (code) {
      case 'negative_cash': {
        const payment = e.outflow_amount && e.outflow_date
          ? bn(language, ` A forecast payment of ${money(e.outflow_amount)} falls on ${date(e.outflow_date)}.`,
            ` ${date(e.outflow_date)}-এ ${money(e.outflow_amount)} পরিশোধের পূর্বাভাস রয়েছে।`)
          : ''
        return bn(language,
          `Cash first drops below zero on ${date(e.date)} (${money(e.amount)}). The 14-day low is ${money(e.lowest_amount)} on ${date(e.lowest_date)}, ${money(e.gap_vs_reserve)} below reserve. Review upcoming payments.`,
          `${date(e.date)}-এ নগদ প্রথম শূন্যের নিচে নামতে পারে (${money(e.amount)})। ১৪ দিনের সর্বনিম্ন ${money(e.lowest_amount)} (${date(e.lowest_date)}), সঞ্চয়ের লক্ষ্য থেকে ${money(e.gap_vs_reserve)} কম। আসন্ন পরিশোধ দেখুন।`) + payment
      }
      case 'cash_below_reserve':
        return bn(language, `Cash today is ${money(e.cash)}, below the ${money(e.reserve)} reserve. Review available cash.`, `আজ হাতে ${money(e.cash)}, যা ${money(e.reserve)} সঞ্চয় লক্ষ্যের নিচে। হাতে থাকা নগদ যাচাই করুন।`)
      case 'reserve_breach':
        return bn(language, `Cash is projected to reach ${money(e.cash)} on ${date(e.date)}, below the ${money(e.reserve)} reserve. Review your forecast.`, `${date(e.date)}-এ সম্ভাব্য নগদ ${money(e.cash)}, যা ${money(e.reserve)} সঞ্চয় লক্ষ্যের নিচে। পূর্বাভাস দেখুন।`)
      case 'readiness':
        return bn(language, `${e.count} readiness indicators are red. Review the readiness profile.`, `প্রস্তুতির ${formatNumber(Number(e.count), language)}টি সূচক লাল। প্রস্তুতির বিবরণ দেখুন।`)
      case 'overdue_dues':
        return bn(language, `${formatNumber(Number(e.percent), language)}% of customer balances are overdue (${money(e.overdue)}). Follow up on overdue payments.`, `গ্রাহকের মোট পাওনার ${formatNumber(Number(e.percent), language)}% বকেয়া (${money(e.overdue)})। গ্রাহকদের সঙ্গে যোগাযোগ করুন।`)
      case 'weekly_bills':
        return bn(language, `Bills due within seven days total ${money(e.bills)}, above ${money(e.available)} in cash plus expected collections. Check payment and collection dates.`, `সাত দিনের মধ্যে ${money(e.bills)} বিল দিতে হবে, যা নগদ ও সম্ভাব্য আদায়ের মোট ${money(e.available)} থেকে বেশি। পরিশোধ ও আদায়ের তারিখ দেখুন।`)
      case 'slow_stock':
        return bn(language, `${formatNumber(Number(e.percent), language)}% of inventory value is in slow stock (${money(e.amount)}). Review planned reorders.`, `মজুতের মূল্যের ${formatNumber(Number(e.percent), language)}% ধীরগতির পণ্যে আটকে আছে (${money(e.amount)})। পুনরায় অর্ডারের পরিকল্পনা দেখুন।`)
    }
    return null
  }
  const actualCash = Number(d.cash_on_hand)
  const chartForecast = activeChartForecastQuery.data
  const chartData = chartForecast
    ? [
        {
          date: chartForecast.as_of,
          projectedCash: actualCash,
        },
        ...chartForecast.daily.map((day) => ({
          date: day.date,
          projectedCash: Number(day.closing_cash),
        })),
      ]
    : []
  const chartCashValues = chartData.map((day) => day.projectedCash)
  const reserveValue = Number(d.min_cash_reserve)
  const chartMin = Math.min(0, reserveValue, ...chartCashValues)
  const chartMax = Math.max(0, reserveValue, ...chartCashValues)
  const chartPadding = Math.max((chartMax - chartMin) * 0.08, 1)
  const chartDomain: [number, number] = [chartMin - chartPadding, chartMax + chartPadding]
  const dateTickInterval = Math.max(0, Math.ceil(Math.max(0, chartData.length - 1) / 7) - 1)
  const upcomingPayments = fc ? getUpcomingPayments(fc) : []
  const cashOutlookHeading = d.incomplete_data
    ? language === 'bn'
      ? 'প্রারম্ভিক নগদ নথিভুক্ত করে নির্ভরযোগ্য পূর্বাভাস দেখুন।'
      : 'Record your opening cash to get a more reliable forecast.'
    : hasGap
      ? language === 'bn'
        ? <>জরুরি সঞ্চয়ের লক্ষ্যের নিচে <span className="cp-command-amount">{formatMoney(d.estimated_cash_gap_vs_reserve, d.currency, language)}</span> নগদ ঘাটতি হতে পারে{d.gap_date ? ` — ${formatReadableDate(d.gap_date, language)}` : ''}।</>
        : <>A cash gap of <span className="cp-command-amount">{formatMoney(d.estimated_cash_gap_vs_reserve, d.currency, language)}</span> below reserve is expected{d.gap_date ? ` around ${formatReadableDate(d.gap_date, language)}` : ''}.</>
      : language === 'bn'
        ? <>আগামী ১৪ দিন নগদ <span className="cp-command-amount">{formatMoney(d.min_cash_reserve, d.currency, language)}</span> সঞ্চয় লক্ষ্যের নিচে নামার পূর্বাভাস নেই।</>
        : <>The 14-day forecast shows no dip below the reserve of <span className="cp-command-amount">{formatMoney(d.min_cash_reserve, d.currency, language)}</span>.</>
  const cashOutlookDescription = d.incomplete_data
    ? language === 'bn'
      ? <>এখন হাতে নগদ {formatMoney(d.cash_on_hand, d.currency, language)}। প্রতিদিনের লেনদেন ও পরিশোধের তথ্য হালনাগাদ রাখুন।</>
      : <>Current cash on hand is {formatMoney(d.cash_on_hand, d.currency, language)}. Keep transaction and payment details up to date.</>
    : hasGap
      ? language === 'bn'
        ? <>এখন হাতে নগদ {formatMoney(d.cash_on_hand, d.currency, language)}। আসন্ন বকেয়া পরিশোধ ও ধীরগতির পণ্যে আটকে থাকা অর্থ পর্যালোচনা করুন।</>
        : <>Current cash on hand is {formatMoney(d.cash_on_hand, d.currency, language)}. Review upcoming payables and money tied up in slow-moving stock.</>
      : language === 'bn'
        ? <>এখন হাতে নগদ {formatMoney(d.cash_on_hand, d.currency, language)}। সরবরাহকারীর পাওনা ও ধীরগতির পণ্যের দিকে নজর রাখুন।</>
        : <>Current cash on hand is {formatMoney(d.cash_on_hand, d.currency, language)}. Keep monitoring payables and slow-moving stock.</>

  return (
    <div className="cp-dashboard space-y-6 cp-enter">
      <section className={`glass-slate cp-command-banner cp-command-banner--${alert.status} rounded-3xl p-6 text-white sm:p-7`}>
        <div className="cp-command-layout">
          <div className="cp-command-copy space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`cp-cash-status-badge ${alertStyles[alert.status]} inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium`}>
                <span className="cp-cash-status-icon" aria-hidden="true">
                  {alert.status === 'critical' ? (
                    <svg viewBox="0 0 20 20" fill="none" className="h-3.5 w-3.5">
                      <path d="M10 2.5 18 17H2L10 2.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      <path d="M10 7v4m0 2.5v.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  ) : alert.status === 'healthy' ? (
                    <svg viewBox="0 0 20 20" fill="none" className="h-3.5 w-3.5">
                      <path d="m4.5 10.2 3.6 3.5 7.4-7.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 20 20" fill="none" className="h-3.5 w-3.5">
                      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.6" />
                      <path d="M10 6v4.5m0 2.5v.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                  )}
                </span>
                {alertLabels[alert.status]}
              </span>
            </div>
            <h1 className="cp-command-title text-2xl font-semibold tracking-tight sm:text-3xl">
              {cashOutlookHeading}
            </h1>
            <p className="cp-command-description text-sm">{cashOutlookDescription}</p>
            {alert.limited_data && alert.status !== 'insufficient_data' &&
              <p className="cp-command-description text-sm">{bn(language, 'Forecast uses limited transaction history.', 'পূর্বাভাসে সীমিত লেনদেনের তথ্য ব্যবহৃত হয়েছে।')}</p>}
            {alert.reasons.length > 0 && (
              <ul className="cp-command-description list-disc space-y-1 pl-5 text-sm">
                {alert.reasons.map((reason) => <li key={reason.code}>{describe(reason)}</li>)}
              </ul>
            )}
            {alert.status === 'healthy' && (
              <div className="cp-command-summary">
                <div>
                  <span>{bn(language, 'Current cash', 'বর্তমান নগদ')}</span>
                  <strong>{formatMoney(d.cash_on_hand, d.currency, language)}</strong>
                </div>
                <div>
                  <span>{bn(language, 'Required reserve', 'প্রয়োজনীয় সঞ্চয়')}</span>
                  <strong>{formatMoney(d.min_cash_reserve, d.currency, language)}</strong>
                </div>
                <div>
                  <span>{bn(language, 'Forecast date', 'পূর্বাভাসের তারিখ')}</span>
                  <strong>
                    {fc?.daily.length
                      ? formatReadableDate(fc.daily[fc.daily.length - 1].date, language)
                      : bn(language, 'Not available', 'পাওয়া যায়নি')}
                  </strong>
                </div>
              </div>
            )}
          </div>
          <div className={`cp-command-art cp-command-art--${alert.status}`} aria-hidden="true">
            {alert.status === 'healthy' ? (
              <svg viewBox="0 0 280 240" fill="none">
                <defs>
                  <linearGradient id="cash-shield-fill" x1="140" y1="25" x2="140" y2="205" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#52F2B1" stopOpacity=".78" />
                    <stop offset="1" stopColor="#07966B" stopOpacity=".28" />
                  </linearGradient>
                  <filter id="cash-shield-glow" filterUnits="userSpaceOnUse" x="30" y="12" width="220" height="220" colorInterpolationFilters="sRGB">
                    <feGaussianBlur stdDeviation="6" result="blur" />
                    <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                </defs>
                <g opacity=".36" fill="#13C98B">
                  <rect x="208" y="88" width="14" height="78" rx="4" />
                  <rect x="230" y="63" width="14" height="103" rx="4" />
                  <rect x="252" y="38" width="14" height="128" rx="4" />
                </g>
                <ellipse cx="153" cy="143" rx="113" ry="43" stroke="#20E9AA" strokeOpacity=".64" />
                <ellipse cx="153" cy="143" rx="96" ry="31" stroke="#20E9AA" strokeOpacity=".3" transform="rotate(-17 153 143)" />
                <circle cx="60" cy="147" r="4" fill="#55FFC3" />
                <circle cx="241" cy="144" r="4" fill="#55FFC3" />
                <path d="M116 46c0-6 5-10 11-12l36-14 40 14c6 2 11 6 11 12v60c0 34-19 60-51 78l-8 5-8-5c-32-18-51-44-51-78V46Z" fill="url(#cash-shield-fill)" stroke="#77FFD0" strokeWidth="3" filter="url(#cash-shield-glow)" />
                <path d="m131 97 20 20 39-42" stroke="#D8FFF0" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M110 52c14 8 30 12 48 12 19 0 36-4 50-12" stroke="#B4FFE1" strokeOpacity=".65" strokeWidth="2" />
              </svg>
            ) : alert.status === 'watch' || alert.status === 'insufficient_data' ? (
              <svg viewBox="0 0 280 240" fill="none">
                <defs>
                  <linearGradient id="cash-calendar-fill" x1="142" y1="50" x2="142" y2="193" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#32DDA6" stopOpacity=".72" />
                    <stop offset="1" stopColor="#087956" stopOpacity=".25" />
                  </linearGradient>
                  <filter id="cash-calendar-glow" filterUnits="userSpaceOnUse" x="42" y="24" width="214" height="212" colorInterpolationFilters="sRGB">
                    <feGaussianBlur stdDeviation="5" result="blur" />
                    <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                </defs>
                <ellipse cx="147" cy="144" rx="109" ry="50" stroke="#20E9AA" strokeOpacity=".55" transform="rotate(-13 147 144)" />
                <ellipse cx="147" cy="144" rx="92" ry="37" stroke="#20E9AA" strokeOpacity=".24" />
                <circle cx="56" cy="133" r="3.5" fill="#55FFC3" />
                <circle cx="236" cy="119" r="3.5" fill="#55FFC3" />
                <g filter="url(#cash-calendar-glow)">
                  <rect x="73" y="66" width="137" height="118" rx="19" fill="url(#cash-calendar-fill)" stroke="#73FFD0" strokeWidth="3" />
                  <path d="M74 98h135" stroke="#A8FFE0" strokeOpacity=".76" strokeWidth="3" />
                  <path d="M105 54v25m73-25v25" stroke="#78FFD1" strokeWidth="10" strokeLinecap="round" />
                  <path d="M105 54v25m73-25v25" stroke="#D1FFED" strokeOpacity=".58" strokeWidth="2" strokeLinecap="round" />
                  <g fill="#4CF0B6" stroke="#A5FFE0" strokeOpacity=".36">
                    <rect x="93" y="116" width="20" height="19" rx="4" />
                    <rect x="131" y="116" width="20" height="19" rx="4" />
                    <rect x="169" y="116" width="20" height="19" rx="4" />
                    <rect x="93" y="148" width="20" height="19" rx="4" />
                    <rect x="131" y="148" width="20" height="19" rx="4" />
                    <rect x="169" y="148" width="20" height="19" rx="4" />
                  </g>
                </g>
                <g className="cp-command-art__attention">
                  <circle cx="207" cy="164" r="29" fill="#073E32" stroke="#FFD166" strokeWidth="3" />
                  <circle cx="207" cy="164" r="22" stroke="#FFD166" strokeOpacity=".45" />
                  <path d="M207 151v14m0 7v.1" stroke="#FFE39A" strokeWidth="5" strokeLinecap="round" />
                </g>
              </svg>
            ) : (
              <svg viewBox="0 0 280 240" fill="none">
                <defs>
                  <linearGradient id="cash-wallet-fill" x1="145" y1="62" x2="145" y2="180" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#23C995" stopOpacity=".76" />
                    <stop offset="1" stopColor="#075C48" stopOpacity=".32" />
                  </linearGradient>
                  <filter id="cash-wallet-glow" filterUnits="userSpaceOnUse" x="30" y="20" width="230" height="210" colorInterpolationFilters="sRGB">
                    <feGaussianBlur stdDeviation="5" result="blur" />
                    <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                </defs>
                <g opacity=".38" fill="#13C98B">
                  <rect x="194" y="93" width="13" height="70" rx="4" />
                  <rect x="214" y="72" width="13" height="91" rx="4" />
                  <rect x="234" y="53" width="13" height="110" rx="4" />
                </g>
                <path d="m169 39 24 20 22-9 24 28 20 18" stroke="#53F3B9" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="m247 93 12 3 1-13" stroke="#53F3B9" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
                <ellipse cx="141" cy="174" rx="107" ry="30" stroke="#20E9AA" strokeOpacity=".5" />
                <ellipse cx="141" cy="174" rx="88" ry="19" stroke="#20E9AA" strokeOpacity=".24" transform="rotate(-8 141 174)" />
                <g filter="url(#cash-wallet-glow)">
                  <path d="M67 83c0-10 8-18 18-18h106c12 0 21 9 21 21v75c0 12-9 21-21 21H79c-12 0-21-9-21-21V86c0-2 0-3 1-3h8Z" fill="url(#cash-wallet-fill)" stroke="#6AFFCA" strokeWidth="3" />
                  <path d="M67 91c26 12 55 18 88 18 21 0 41-3 59-9" stroke="#B7FFE5" strokeOpacity=".65" strokeWidth="3" />
                  <path d="M157 111h46c12 0 22 10 22 22v20c0 12-10 22-22 22h-46c-12 0-22-10-22-22v-20c0-12 10-22 22-22Z" fill="#075843" stroke="#46E9B2" strokeWidth="3" />
                  <circle cx="164" cy="143" r="7" fill="#C5FFEC" />
                </g>
                <g className="cp-command-art__critical">
                  <circle cx="229" cy="158" r="28" fill="#551C2C" stroke="#FF8A96" strokeWidth="3" />
                  <circle cx="229" cy="158" r="21" stroke="#FF8A96" strokeOpacity=".5" />
                  <path d="M229 145v15m0 8v.1" stroke="#FFF0F1" strokeWidth="5" strokeLinecap="round" />
                </g>
              </svg>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2">
            <span className="cp-kpi-icon"><DashboardKpiIcon name="cash" /></span>
            <p className="text-xs font-medium text-slate-500">{bn(language, 'Cash on hand', 'হাতে নগদ')}</p>
          </div>
          <p className="mt-2 text-xl font-semibold text-[#0d7480] tabular-nums">{formatMoney(d.cash_on_hand, d.currency, language)}</p>
          <p className="mt-1 text-xs text-slate-500">{bn(language, 'Reserve')}: {formatMoney(d.min_cash_reserve, d.currency, language)}</p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2">
            <span className="cp-kpi-icon"><DashboardKpiIcon name="forecast" /></span>
            <p className="text-xs font-medium text-slate-500">{bn(language, 'Estimated cash gap (14d)', 'সম্ভাব্য নগদ ঘাটতি (১৪ দিন)')}</p>
          </div>
          <p className={`mt-2 text-xl font-semibold tabular-nums ${hasGap ? 'text-red-700' : 'text-emerald-700'}`}>
            {formatMoney(d.estimated_cash_gap_vs_reserve, d.currency, language)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {hasGap && d.gap_date
              ? `${bn(language, 'Lowest on')} ${formatPaymentDate(d.gap_date, language)}`
              : bn(language, 'No reserve breach')}
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2">
            <span className="cp-kpi-icon"><DashboardKpiIcon name="inventory" /></span>
            <p className="text-xs font-medium text-slate-500">{bn(language, 'Slow stock', 'ধীরগতির পণ্য')}</p>
          </div>
          <p className="mt-2 text-xl font-semibold text-amber-700 tabular-nums">{formatMoney(d.slow_stock_value_flagged, d.currency, language)}</p>
          <p className="mt-1 text-xs text-slate-500">
            {bn(language, 'Of')} {formatMoney(d.total_stock_value, d.currency, language)} {bn(language, 'stock')}
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2">
            <span className="cp-kpi-icon"><DashboardKpiIcon name="receivables" /></span>
            <p className="text-xs font-medium text-slate-500">{bn(language, 'Customers owe', 'গ্রাহকের কাছে পাওনা')}</p>
          </div>
          <p className="mt-2 text-xl font-semibold text-emerald-700 tabular-nums">{formatMoney(d.customers_owe, d.currency, language)}</p>
          <p className="mt-1 text-xs text-slate-500">{formatMoney(d.overdue_receivables, d.currency, language)} {bn(language, 'overdue')}</p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2">
            <span className="cp-kpi-icon"><DashboardKpiIcon name="payables" /></span>
            <p className="text-xs font-medium text-slate-500">{bn(language, 'We owe suppliers', 'সরবরাহকারীর কাছে দেনা')}</p>
          </div>
          <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">{formatMoney(d.we_owe_suppliers, d.currency, language)}</p>
          <p className="mt-1 text-xs text-slate-500">{bn(language, 'Open payables')}</p>
        </div>
      </section>

      <section className="cp-dashboard-overview">
        <article className="cp-forecast-panel cp-cash-forecast-card glass-panel rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">{bn(language, 'Cash forecast', 'নগদ পূর্বাভাস')}</h2>
            <select
              aria-label={bn(language, 'Forecast period', 'পূর্বাভাসের সময়কাল')}
              value={chartForecastDays}
              onChange={(event) => {
                const days = Number(event.currentTarget.value)
                if (days === 7 || days === 14 || days === 30) setChartForecastDays(days)
              }}
              className="cp-cash-forecast-period"
            >
              <option value={7}>{bn(language, 'Next 7 days', 'আগামী ৭ দিন')}</option>
              <option value={14}>{bn(language, 'Next 14 days', 'আগামী ১৪ দিন')}</option>
              <option value={30}>{bn(language, 'Next 30 days', 'আগামী ৩০ দিন')}</option>
            </select>
          </div>

          <div className="mt-4 h-56 w-full sm:h-60">
            {activeChartForecastQuery.isLoading ? (
              <p className="flex h-full items-center justify-center text-sm text-slate-500">
                {bn(language, 'Loading forecast...', 'পূর্বাভাস লোড হচ্ছে...')}
              </p>
            ) : activeChartForecastQuery.isError ? (
              <p role="alert" className="flex h-full items-center justify-center text-sm text-rose-400">
                {bn(language, 'Unable to load forecast', 'পূর্বাভাস লোড করা যায়নি')}: {bn(language, activeChartForecastQuery.error.message)}
              </p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 28, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cpCashForecastFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#19A765" stopOpacity={0.2} />
                      <stop offset="100%" stopColor="#19A765" stopOpacity={0.015} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 5" stroke="#E5ECE7" vertical={false} />
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: '#61736A' }}
                    tickFormatter={(value: string) => formatChartDate(value, false, language)}
                    interval={dateTickInterval}
                    minTickGap={8}
                  />
                  <YAxis
                    width={58}
                    domain={chartDomain}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={7}
                    tick={{ fontSize: 10, fill: '#61736A' }}
                    tickFormatter={(value: number) => formatForecastAxisMoney(value, d.currency, language)}
                  />
                  <Tooltip
                    cursor={{ stroke: '#D6E3DB', strokeWidth: 1 }}
                    labelFormatter={(value) => formatChartDate(String(value), true, language)}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      color: '#183226',
                      borderRadius: '10px',
                      border: '1px solid #DCE7DF',
                      fontSize: '12px',
                      boxShadow: '0 8px 24px rgba(27, 67, 45, 0.12)',
                    }}
                    formatter={(value) => [
                      formatDashboardMoney(String(value ?? 0), d.currency, language),
                      bn(language, 'Cash on Hand', 'হাতে নগদ'),
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="projectedCash"
                    name={bn(language, 'Cash on Hand', 'হাতে নগদ')}
                    stroke="#19A765"
                    strokeWidth={2.5}
                    fill="url(#cpCashForecastFill)"
                    dot={false}
                    activeDot={{ r: 4, fill: '#19A765', stroke: '#FFFFFF', strokeWidth: 2 }}
                    isAnimationActive
                    animationDuration={700}
                  />
                  <ReferenceLine
                    y={reserveValue}
                    stroke="#168653"
                    strokeDasharray="5 5"
                    label={{
                      value: `${bn(language, 'Reserve')} ${formatForecastAxisMoney(reserveValue, d.currency, language)}`,
                      position: 'insideTopRight',
                      fill: '#256B4A',
                      fontSize: 9,
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    align="left"
                    height={24}
                    content={() => (
                      <div className="cp-cash-forecast-legend" role="list" aria-label={bn(language, 'Forecast legend', 'পূর্বাভাসের নির্দেশক')}>
                        <span role="listitem">
                          <i className="cp-cash-forecast-legend-cash" aria-hidden="true" />
                          {bn(language, 'Cash on Hand', 'হাতে নগদ')}
                        </span>
                        <span role="listitem">
                          <i className="cp-cash-forecast-legend-reserve" aria-hidden="true" />
                          {bn(language, 'Reserve Level', 'সঞ্চয়ের লক্ষ্য')}
                        </span>
                      </div>
                    )}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>

          {chartForecast?.limited_data && (
            <p className="mt-2 text-[11px] text-slate-500">
              {bn(
                language,
                `Limited data: less than ${chartForecastDays} days of history.`,
                `তথ্য সীমিত: ${formatNumber(chartForecastDays, language)} দিনের কম সময়ের হিসাব আছে।`,
              )}
            </p>
          )}
        </article>

        <aside className="cp-upcoming-panel glass-panel rounded-2xl p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            {bn(language, 'Upcoming payments', 'আসন্ন পরিশোধ')}
          </h2>
          <div className="mt-4 divide-y divide-[var(--border-glass)]">
            {forecastQuery.isLoading ? (
              <p className="py-3 text-sm text-slate-500">{bn(language, 'Loading payments...', 'পরিশোধের তথ্য লোড হচ্ছে...')}</p>
            ) : forecastQuery.isError ? (
              <p role="alert" className="py-3 text-sm text-rose-400">
                {bn(language, 'Unable to load upcoming payments', 'আসন্ন পরিশোধের তথ্য লোড করা যায়নি')}
              </p>
            ) : upcomingPayments.length ? (
              upcomingPayments.map((payment) => (
                <div
                  key={`${payment.record_id ?? payment.label}-${payment.due_on}`}
                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {localizeUnitText(language, localizeDigits(getPaymentName(payment.label), language))}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {bn(language, 'Due', 'পরিশোধের তারিখ')} {payment.due_on ? formatPaymentDate(payment.due_on, language) : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                    {formatDashboardMoney(payment.amount, d.currency, language)}
                  </span>
                </div>
              ))
            ) : (
              <p className="py-3 text-sm text-slate-500">
                {bn(language, 'No upcoming payments.', 'আসন্ন কোনো পরিশোধ নেই।')}
              </p>
            )}
          </div>
        </aside>
      </section>

      <section className="cp-readiness-panel glass-panel rounded-2xl p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          {bn(language, 'Financial readiness', 'আর্থিক প্রস্তুতি')}
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          {bn(language, 'A guide for decisions, not a credit score or lending decision.', 'সিদ্ধান্ত নেওয়ার সহায়ক—এটি ঋণযোগ্যতার স্কোর বা ঋণ অনুমোদন নয়।')}
        </p>

        <div className="mt-3">
          {d.readiness_summary.dimensions.map((dim) => (
            <details key={dim.key} className="cp-readiness-row">
              <summary className="cp-readiness-summary">
                <span className="cp-readiness-chevron" aria-hidden="true">▸</span>
                <span className="min-w-0 flex-1 text-sm font-medium">
                  {bn(language, DIMENSION_LABEL[dim.key] ?? dim.label)}
                </span>
                <span className={`cp-readiness-status ${dim.status}`}>
                  {getReadinessStatusLabel(dim.status, language)}
                </span>
              </summary>
              <div className="cp-readiness-detail">
                <p className="text-sm text-slate-500">
                  {getDimensionSummary(dim.key, dim.evidence, d.currency, language) ||
                    bn(language, formatFinancialCopy(dim.summary, d.currency, language))}
                </p>
                <dl className="mt-3 space-y-2 border-t border-[var(--border-glass)] pt-3">
                  {Object.entries(dim.evidence).map(([key, value]) => (
                    <div key={key} className="flex items-start justify-between gap-4 text-xs">
                      <dt className="text-slate-500">{bn(language, EVIDENCE_META[key]?.label ?? key.replaceAll('_', ' '))}</dt>
                      <dd className="shrink-0 text-right font-medium tabular-nums text-slate-900">
                        {formatEvidenceValue(key, value, d.currency, language)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  <span className="font-semibold">{bn(language, 'A helpful next step')}</span>
                  {' '}{getReadinessAction(dim.key, dim.status, language) || bn(language, formatFinancialCopy(dim.improvement_action, d.currency, language))}
                </p>
              </div>
            </details>
          ))}
        </div>
      </section>

    </div>
  )
}
