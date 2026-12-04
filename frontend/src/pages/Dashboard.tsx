import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { AnimatedMoney } from '../components/AnimatedMoney'
import { useAppLanguage, bn, type AppLanguage } from '../components/LanguageContext'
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

function formatReadableDate(value: string, language: AppLanguage = 'en'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

function formatChartDate(value: string, includeYear = false, language: AppLanguage = 'en'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: includeYear ? 'long' : 'short',
    ...(includeYear ? { year: 'numeric' as const } : {}),
  }).format(date)
}

function DashboardKpiIcon({ name }: { name: 'cash' | 'forecast' | 'inventory' | 'receivables' | 'payables' }) {
  const shared = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className: 'h-[18px] w-[18px]', 'aria-hidden': true as const }
  switch (name) {
    case 'cash': return <svg {...shared}><rect x="3" y="5.5" width="18" height="14" rx="2.5"/><path d="M3 9h18m-5 4h3m-13-10h13"/></svg>
    case 'forecast': return <svg {...shared}><path d="M4 19V5m0 14h16"/><path d="m7 15 4-4 3 2 5-6m-4 0h4v4"/></svg>
    case 'inventory': return <svg {...shared}><path d="m4 7 8-4 8 4v9l-8 5-8-5V7Z"/><path d="m4.5 7.5 7.5 4 7.5-4M12 12v8"/></svg>
    case 'receivables': return <svg {...shared}><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0m2-10h4m-2-2 2 2-2 2"/></svg>
    case 'payables': return <svg {...shared}><circle cx="8" cy="8" r="4"/><path d="M3 18h4l2 2h5a2 2 0 0 0 0-4h-3m4-7 5-5m-5 0h5v5"/></svg>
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

function formatEvidenceValue(key: string, value: string, currency: string, language: AppLanguage = 'en'): string {
  if (key === 'opening_cash_set') return bn(language, value === 'true' ? 'Recorded' : 'Not recorded')
  if (key === 'lowest_cash_date') return formatReadableDate(value, language)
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
    return `${value} ${bn(language, value === '1' ? 'day' : 'days')}`
  }
  if (key === 'tx_missing_due_date') {
    const count = Number(value)
    return `${value} ${bn(language, count === 1 ? 'entry' : 'entries')}`
  }
  return formatFinancialCopy(value, currency)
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
      return `আপনার কাছে ${days} দিনের আর্থিক হিসাব আছে। প্রারম্ভিক নগদ ${cashRecorded ? 'নথিভুক্ত হয়েছে' : 'এখনো নথিভুক্ত হয়নি'}${missing > 0 ? `, এবং ${missing}টি বাকির লেনদেনে পরিশোধের তারিখ দেওয়া নেই` : '।'}`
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

function getRecommendationTitle(code: string, title: string, language: AppLanguage = 'en'): string {
  if (language === 'bn') {
    if (code === 'COLLECT_OVERDUE_DUES') return 'মেয়াদোত্তীর্ণ গ্রাহক-পাওনা আদায়ে যোগাযোগ করুন'
    if (code === 'RELEASE_SLOW_STOCK') return 'ধীরগতির পণ্যে আটকে থাকা অর্থ কাজে লাগান'
    if (code === 'DELAY_LARGE_PAYABLE') return 'সরবরাহকারীকে পরিশোধের সময় নিয়ে কথা বলুন'
    if (code === 'SET_OPENING_CASH') return 'ব্যবসার প্রারম্ভিক নগদ নথিভুক্ত করুন'
  }
  if (code === 'COLLECT_OVERDUE_DUES') return 'Follow up on overdue customer payments'
  if (code === 'RELEASE_SLOW_STOCK') return 'Free cash from slower-selling products'
  if (code === 'DELAY_LARGE_PAYABLE') return 'Ask about adjusting a supplier payment'
  if (code === 'SET_OPENING_CASH') return 'Record your starting cash balance'
  return formatFinancialCopy(title, 'BDT')
}

function getRecommendationSituation(code: string, issue: string, dashboard: DashboardResponse, language: AppLanguage = 'en'): string {
  if (code === 'SET_OPENING_CASH' && language === 'bn') {
    return 'প্রারম্ভিক নগদ নথিভুক্ত না থাকায় হাতে থাকা নগদ ও ঘাটতির পূর্বাভাস অসম্পূর্ণ।'
  }
  if (code === 'COLLECT_OVERDUE_DUES') {
    if (language === 'bn') return `গ্রাহকদের কাছে ${formatDisplayMoney(dashboard.overdue_receivables, dashboard.currency)} মেয়াদোত্তীর্ণ পাওনা রয়েছে।`
    return `Customers still owe you ${formatDisplayMoney(dashboard.overdue_receivables, dashboard.currency)} past their payment dates.`
  }
  if (code === 'RELEASE_SLOW_STOCK') {
    if (language === 'bn') return `ধীরগতিতে বিক্রি হওয়া পণ্যে ${formatDisplayMoney(dashboard.slow_stock_value_flagged, dashboard.currency)} আটকে আছে (${Number(dashboard.slow_stock_pct_of_inventory).toLocaleString('bn-BD', { maximumFractionDigits: 2 })}% মজুতের মূল্যের মধ্যে)।`
    return `${formatDisplayMoney(dashboard.slow_stock_value_flagged, dashboard.currency)} is tied up in slower-selling products (${Number(dashboard.slow_stock_pct_of_inventory).toLocaleString('en-US', { maximumFractionDigits: 2 })}% of stock value).`
  }
  if (code === 'DELAY_LARGE_PAYABLE' && language === 'bn') {
    const match = /^(.+) \(([\d,.]+) ([A-Z]{3})\) on (\d{4}-\d{2}-\d{2}) drives the cash gap \(([\d,.]+) ([A-Z]{3}) below zero, ([\d,.]+) ([A-Z]{3}) below reserve\)\.$/.exec(issue)
    if (match) {
      return `${match[1]} (${formatDisplayMoney(match[2], match[3])}) ${formatReadableDate(match[4], language)} তারিখে পরিশোধ করতে হবে। এতে নগদ শূন্যের নিচে ${formatDisplayMoney(match[5], match[6])} এবং জরুরি সঞ্চয়ের লক্ষ্যের নিচে ${formatDisplayMoney(match[7], match[8])} থাকতে পারে।`
    }
  }
  return formatFinancialCopy(issue, dashboard.currency)
}

function getRecommendationWhy(dashboard: DashboardResponse, language: AppLanguage = 'en'): string {
  if (dashboard.incomplete_data) {
    if (language === 'bn') return 'ক্যাশপাইলট ব্যবহার শুরু করার সময় ব্যবসায় হাতে থাকা নগদের পরিমাণ না দিলে পূর্বাভাস সম্পূর্ণ হবে না।'
    return 'Your forecast is incomplete until you record the cash your business had when you started using CashPilot.'
  }
  if (language === 'bn') return `আগামী ${dashboard.period_days} দিনের পূর্বাভাসে নগদ জরুরি সঞ্চয়ের লক্ষ্যের চেয়ে ${formatDisplayMoney(dashboard.estimated_cash_gap_vs_reserve, dashboard.currency)} কমে যেতে পারে। দৈনন্দিন খরচ মেটাতে পর্যাপ্ত নগদ রাখা জরুরি।`
  return `Your ${dashboard.period_days}-day forecast shows cash may fall ${formatDisplayMoney(dashboard.estimated_cash_gap_vs_reserve, dashboard.currency)} below your reserve goal. Keeping enough cash available helps cover everyday business costs.`
}

function getRecommendationAction(code: string, action: string, currency: string, language: AppLanguage = 'en'): string {
  if (language === 'bn') {
    if (code === 'COLLECT_OVERDUE_DUES') return 'যেসব গ্রাহকের পরিশোধের তারিখ পেরিয়েছে, তাঁদের সঙ্গে যোগাযোগ করে বকেয়া মেটানোর নির্দিষ্ট তারিখ ঠিক করুন।'
    if (code === 'RELEASE_SLOW_STOCK') return 'চিহ্নিত পণ্যের পুনঃক্রয় সাময়িক বন্ধ রাখুন এবং হাতে থাকা মজুত বিক্রির জন্য প্রচার বা ছাড়ের কথা ভাবুন।'
    if (code === 'DELAY_LARGE_PAYABLE') return 'সরবরাহকারীকে পরিশোধের সময় বাড়ানো বা কিস্তিতে পরিশোধের সুযোগ আছে কি না জিজ্ঞাসা করুন।'
    if (code === 'SET_OPENING_CASH') return 'লেনদেন পেজ খুলে ব্যবসার প্রারম্ভিক নগদের পরিমাণ নথিভুক্ত করুন।'
  }
  if (code === 'COLLECT_OVERDUE_DUES') return 'Contact customers with overdue payments and agree on a clear date for settling each balance.'
  if (code === 'RELEASE_SLOW_STOCK') return 'Pause reorders for the flagged products and consider a promotion to sell the stock already on hand.'
  if (code === 'DELAY_LARGE_PAYABLE') return 'Ask the supplier whether they can extend the payment date or accept smaller payments.'
  return formatFinancialCopy(action, currency)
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

function translateCoverageContext(value: string, currency: string): string {
  const covered = /^Up to ([\d,.]+) ([A-Z]{3}) is tied up in overdue dues and slow stock, which could cover the ([\d,.]+) [A-Z]{3} reserve gap internally if realized\.$/.exec(value)
  if (covered) {
    return `মেয়াদোত্তীর্ণ পাওনা ও ধীরগতির পণ্যে ${formatDisplayMoney(covered[1], covered[2])} পর্যন্ত আটকে আছে; আদায় বা বিক্রি হলে জরুরি সঞ্চয়ের ${formatDisplayMoney(covered[3], currency)} ঘাটতি পূরণ হতে পারে।`
  }
  const shortfall = /^Up to ([\d,.]+) ([A-Z]{3}) is tied up internally, leaving a remaining shortfall of ([\d,.]+) [A-Z]{3} against the ([\d,.]+) [A-Z]{3} reserve gap\.$/.exec(value)
  if (shortfall) {
    return `ব্যবসার ভেতরে ${formatDisplayMoney(shortfall[1], shortfall[2])} পর্যন্ত আটকে আছে; তা কাজে লাগালেও জরুরি সঞ্চয়ের ${formatDisplayMoney(shortfall[4], currency)} লক্ষ্যের বিপরীতে ${formatDisplayMoney(shortfall[3], currency)} ঘাটতি থাকবে।`
  }
  return value
}

function getRecommendationEvidence(code: string, evidence: string, currency: string, language: AppLanguage): string {
  if (language === 'en') return formatFinancialCopy(evidence, currency)
  if (code === 'SET_OPENING_CASH') return 'লেনদেনের খাতায় প্রারম্ভিক নগদের কোনো হিসাব নেই।'
  if (code === 'DELAY_LARGE_PAYABLE') {
    const match = /^Lowest projected balance hits ([\d,.]+) ([A-Z]{3}) on (\d{4}-\d{2}-\d{2})\.$/.exec(evidence)
    if (match) return `পূর্বাভাস অনুযায়ী ${formatReadableDate(match[3], language)} তারিখে সর্বনিম্ন নগদ ${formatDisplayMoney(match[1], match[2])} হতে পারে।`
  }
  const match = /^(Overdue balances|Slow items flagged): (.+)\. (Up to .+)$/.exec(evidence)
  if (match) {
    const label = match[1] === 'Overdue balances' ? 'মেয়াদোত্তীর্ণ বকেয়া' : 'ধীরগতির পণ্য'
    return `${label}: ${match[2]}। ${translateCoverageContext(match[3], currency)}`
  }
  return evidence
}

function getRecommendationImpact(code: string, impact: string, currency: string, language: AppLanguage): string {
  if (language === 'en') return formatFinancialCopy(impact, currency)
  if (impact.toLowerCase() === 'not quantifiable') return 'সম্ভাব্য নগদ প্রভাব হিসাব করার মতো তথ্য এখনো নেই।'
  if (code === 'COLLECT_OVERDUE_DUES') {
    const match = /^Collecting 50% improves lowest projected cash by \+([\d,.]+) ([A-Z]{3}) \(reduces reserve gap by ([\d,.]+) [A-Z]{3}\)\.$/.exec(impact)
    if (match) return `বকেয়ার ৫০% আদায় হলে পূর্বাভাস অনুযায়ী সর্বনিম্ন নগদ ${formatDisplayMoney(match[1], match[2])} বাড়তে পারে এবং জরুরি সঞ্চয়ের ঘাটতি ${formatDisplayMoney(match[3], match[2])} কমতে পারে।`
  }
  if (code === 'RELEASE_SLOW_STOCK') {
    const match = /^Cutting '(.+)' by 50% saves ([\d,.]+) ([A-Z]{3}) \(lowest-cash impact: \+([\d,.]+) [A-Z]{3}\)\.$/.exec(impact)
    if (match) return `‘${match[1]}’-এর নির্ধারিত পুনঃক্রয় ৫০% কমালে ${formatDisplayMoney(match[2], match[3])} সাশ্রয় হতে পারে (সর্বনিম্ন নগদ ${formatDisplayMoney(match[4], match[3])} বাড়তে পারে)।`
  }
  if (code === 'DELAY_LARGE_PAYABLE') {
    const match = /^Deferring by (\d+) days improves lowest projected cash by \+([\d,.]+) ([A-Z]{3})( \(payment moves outside this period\))?\.$/.exec(impact)
    if (match) {
      const outside = match[4] ? ' পরিশোধের তারিখ এই পূর্বাভাসের সময়সীমার বাইরে চলে যাবে।' : ''
      return `পরিশোধ ${match[1]} দিন পিছিয়ে দিলে পূর্বাভাস অনুযায়ী সর্বনিম্ন নগদ ${formatDisplayMoney(match[2], match[3])} বাড়তে পারে।${outside}`
    }
  }
  return impact
}

function getRecommendationLimitations(code: string, limitations: string, currency: string, language: AppLanguage): string {
  if (language === 'en') return formatFinancialCopy(limitations, currency)
  const limited = /Limited data \((\d+) days history < 14\); baseline estimates are provisional\./.exec(limitations)
  const limitedNote = limited ? ` তথ্য সীমিত: ${limited[1]} দিনের হিসাব পাওয়া গেছে; ১৪ দিনের কম হওয়ায় পূর্বাভাস প্রাথমিক অনুমান।` : ''
  if (code === 'SET_OPENING_CASH') return 'প্রারম্ভিক নগদ নথিভুক্ত না হওয়া পর্যন্ত পূর্বাভাস ও ঘাটতির পরামর্শ দেখানো হবে না।'
  if (code === 'COLLECT_OVERDUE_DUES') return `পূর্বাভাসের সময়সীমার মধ্যে গ্রাহকেরা বকেয়া পরিশোধ করবেন ধরে নেওয়া হয়েছে; আদায় না হওয়া টাকা এখনো নগদ নয়।${limitedNote}`
  if (code === 'RELEASE_SLOW_STOCK') return `পণ্য বিক্রি না হওয়া পর্যন্ত তার মজুতের মূল্য নগদ নয়; বিক্রির গতি চাহিদার ওপর নির্ভর করে।${limitedNote}`
  if (code === 'DELAY_LARGE_PAYABLE') return `এর জন্য সরবরাহকারীর সম্মতি প্রয়োজন; মোট দেনা না কমিয়ে শুধু পরিশোধের সময় বদলায়।${limitedNote}`
  return limitations
}

function getCauseLabel(label: string, language: AppLanguage): string {
  if (language === 'en') return label
  const prefixes: Record<string, string> = {
    'Overdue payable: ': 'মেয়াদোত্তীর্ণ সরবরাহকারী বকেয়া: ',
    'Supplier payable: ': 'সরবরাহকারীর বকেয়া: ',
    'Overdue receivable: ': 'মেয়াদোত্তীর্ণ গ্রাহক-পাওনা: ',
    'Scheduled outflow: ': 'নির্ধারিত অর্থপ্রদান: ',
  }
  const prefix = Object.keys(prefixes).find((candidate) => label.startsWith(candidate))
  return prefix ? `${prefixes[prefix]}${label.slice(prefix.length)}` : bn(language, label)
}

export function DashboardPage({ onOpenScenario }: DashboardPageProps) {
  const { language } = useAppLanguage()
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
        <h2 className="font-semibold">{bn(language, 'Unable to load dashboard')}</h2>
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
                {hasGap ? bn(language, 'Projected Cash Gap Alert (14-day forecast)', 'সম্ভাব্য নগদ ঘাটতি (১৪ দিনের পূর্বাভাস)') : bn(language, 'Liquidity Healthy', 'নগদ স্থিতি ভালো')}
                </span>
              </span>
              {d.incomplete_data && (
                <span className="rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30 px-3 py-1 text-xs font-medium">
                {bn(language, 'Incomplete data: set opening cash')}
                </span>
              )}
            </div>

            <h1 className="cp-command-title text-2xl sm:text-3xl font-semibold tracking-tight">
              {hasGap
              ? <>{bn(language, 'Estimated cash gap of')} <span className="cp-command-amount">{formatMoney(d.estimated_cash_gap_vs_reserve, d.currency)}</span> {bn(language, 'below reserve by')} {d.gap_date}</>
              : <>{bn(language, 'For the next 14 days, cash is expected to stay above the reserve of')} <span className="cp-command-amount">{formatMoney(d.min_cash_reserve, d.currency)}</span>.</>}
            </h1>
            <p className="cp-command-description text-sm">
              {hasGap
                ? <>{bn(language, 'Peak deficit below zero')}: {formatMoney(d.estimated_cash_gap_vs_zero, d.currency)}. {bn(language, 'Your business has')} {formatMoney(unlockableTotal, d.currency)} {bn(language, 'in internal capital to recover')} ({formatMoney(d.slow_stock_value_flagged, d.currency)} {bn(language, 'slow stock')} + {formatMoney(d.overdue_receivables, d.currency)} {bn(language, 'overdue dues')}). {bn(language, 'Review these funds before considering a loan.')}</>
                : <>{bn(language, 'Current cash on hand is')} {formatMoney(d.cash_on_hand, d.currency)}. {bn(language, 'Keep monitoring payables and slow-moving stock.')}</>}
            </p>

            {d.recommendations.length > 1 && (
              <div
                className="cp-alert-carousel mt-4"
                role="region"
                aria-roledescription="carousel"
                aria-label={bn(language, 'Cash-flow recommendations')}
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
                        aria-label={`${activeAlertSlideIndex + 1} / ${d.recommendations.length}`}
                      >
                        <p className="cp-alert-slide-kicker">{bn(language, 'A cash-flow action to consider')}</p>
                        <p className="cp-alert-slide-title">{getRecommendationTitle(recommendation.code, recommendation.title, language)}</p>
                        <p className="cp-alert-slide-copy">{getRecommendationSituation(recommendation.code, recommendation.issue, d, language)}</p>
                      </div>
                    )
                  })()}
                </div>
                <div className="cp-alert-carousel-controls">
                  <button
                    type="button"
                    aria-label={bn(language, 'Previous cash-flow recommendation')}
                    onClick={() => setAlertSlideIndex((current) => (current - 1 + d.recommendations.length) % d.recommendations.length)}
                  >
                    ‹
                  </button>
                  <div className="cp-alert-pagination" aria-label={bn(language, 'Choose a recommendation')}>
                    {d.recommendations.map((recommendation, index) => (
                      <button
                        key={recommendation.id}
                        type="button"
                        aria-label={`${bn(language, 'Show recommendation')} ${index + 1}: ${getRecommendationTitle(recommendation.code, recommendation.title, language)}`}
                        aria-pressed={index === activeAlertSlideIndex}
                        className={index === activeAlertSlideIndex ? 'is-active' : ''}
                        onClick={() => setAlertSlideIndex(index)}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    aria-label={bn(language, 'Next cash-flow recommendation')}
                    onClick={() => setAlertSlideIndex((current) => (current + 1) % d.recommendations.length)}
                  >
                    ›
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>
      </section>

      {/* 5 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="cash" /></span><p className="text-xs font-medium text-slate-500">{bn(language, 'Cash on hand', 'হাতে নগদ')}</p></div>
          <p className="mt-2 text-xl font-semibold text-[#0d7480] tabular-nums">
            <AnimatedMoney amount={d.cash_on_hand} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {bn(language, 'Reserve')}: {formatMoney(d.min_cash_reserve, d.currency)}
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="forecast" /></span><p className="text-xs font-medium text-slate-500">{bn(language, 'Estimated cash gap (14d)', 'সম্ভাব্য নগদ ঘাটতি (১৪ দিন)')}</p></div>
          <p
            className={`mt-2 text-xl font-semibold tabular-nums ${
              hasGap ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            <AnimatedMoney amount={d.estimated_cash_gap_vs_reserve} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {d.gap_date ? `${bn(language, 'Lowest on')} ${d.gap_date}` : bn(language, 'No reserve breach')}
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="inventory" /></span><p className="text-xs font-medium text-slate-500">{bn(language, 'Slow stock', 'ধীরগতির পণ্য')}</p></div>
          <p className="mt-2 text-xl font-semibold text-amber-700 tabular-nums">
            <AnimatedMoney amount={d.slow_stock_value_flagged} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {bn(language, 'Of')} {formatMoney(d.total_stock_value, d.currency)} {bn(language, 'stock')}
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="receivables" /></span><p className="text-xs font-medium text-slate-500">{bn(language, 'Customers owe', 'গ্রাহকের কাছে পাওনা')}</p></div>
          <p className="mt-2 text-xl font-semibold text-emerald-700 tabular-nums">
            <AnimatedMoney amount={d.customers_owe} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {formatMoney(d.overdue_receivables, d.currency)} {bn(language, 'overdue')}
          </p>
        </div>

        <div className="glass-panel cp-card-lift cp-kpi-card rounded-2xl p-5">
          <div className="cp-kpi-label flex items-center gap-2"><span className="cp-kpi-icon"><DashboardKpiIcon name="payables" /></span><p className="text-xs font-medium text-slate-500">{bn(language, 'We owe suppliers', 'সরবরাহকারীর কাছে দেনা')}</p></div>
          <p className="mt-2 text-xl font-semibold text-slate-900 tabular-nums">
            <AnimatedMoney amount={d.we_owe_suppliers} currency={d.currency} />
          </p>
          <p className="mt-1 text-xs text-slate-500">{bn(language, 'Open payables')}</p>
        </div>
      </section>

      {/* Forecast Chart + Gap Causes */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="cp-radar-panel lg:col-span-8 glass-panel rounded-3xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{bn(language, 'Cash forecast', 'নগদ পূর্বাভাস')}</h2>
              <p className="text-xs text-slate-500">
                {bn(language, 'Actual cash and')} {chartDays} {bn(language, 'day projected closing cash')} ({d.currency}) · {bn(language, 'confirmed, expected & estimated flows')}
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
              {bn(language, 'Note: the 7-day view stops before the')} {d.gap_date} {bn(language, 'reserve breach shown on the 14-day forecast.')}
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
                  tickFormatter={(value: string) => formatChartDate(value, false, language)}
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
                  labelFormatter={(value) => formatChartDate(String(value), true, language)}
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
                    value: bn(language, 'Reserve goal'),
                    position: 'insideTopRight',
                    fill: '#FDA4AF',
                    fontSize: 11,
                  }}
                />
                <ReferenceLine
                  y={0}
                  stroke="#A85A66"
                  strokeDasharray="3 4"
                  label={{ value: bn(language, 'Zero cash'), position: 'insideBottomRight', fill: '#BA727C', fontSize: 10 }}
                />
                <Area
                  type="monotone"
                  dataKey="projectedCash"
                  name={bn(language, 'Projected Cash Balance')}
                  legendType="none"
                  stroke="none"
                  fill="url(#cashpilotProjectedCashFill)"
                  isAnimationActive
                  animationDuration={850}
                  animationEasing="ease-out"
                />
                <Bar
                  dataKey="confirmedOutflows"
                  name={bn(language, 'Confirmed Outflows')}
                  fill="#FB7185"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="expectedInflows"
                  name={bn(language, 'Expected Inflows')}
                  fill="var(--accent)"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="estimatedNet"
                  name={bn(language, 'Estimated Daily Net')}
                  fill="var(--accent-secondary)"
                  radius={[4, 4, 0, 0]}
                />
                <Line
                  type="monotone"
                  dataKey="actualCash"
                  name={bn(language, 'Actual Cash Balance')}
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
                  name={bn(language, 'Projected Closing Cash')}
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
                    name={bn(language, 'Below-zero Cash Balance')}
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
              {fc.limited_data ? `${bn(language, 'Limited data (<14 days history)')} · ` : ''}
              {bn(language, fc.assumptions_note)}
            </p>
          )}
        </div>

        {/* Causes & Unlockable Capital */}
        <div className="cp-gap-causes-panel lg:col-span-4 glass-panel rounded-3xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{bn(language, 'Gap Causes & Mitigations')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {bn(language, 'Outflows and uncollected dues driving liquidity pressure')}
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
                        {bn(language, cause.kind === 'outflow' ? 'Outflow' : 'Overdue due')}
                      </span>
                      <p className="mt-1 text-sm font-medium text-slate-900">{getCauseLabel(cause.label, language)}</p>
                      {cause.due_on && (
                        <p className="text-xs text-slate-500">{bn(language, 'Due')}: {formatReadableDate(cause.due_on, language)}</p>
                      )}
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-slate-900 shrink-0">
                      {formatMoney(cause.amount, d.currency)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500">{bn(language, 'No upcoming outflows or overdue dues.')}</p>
              )}
            </div>
          </div>

          <div className="mt-5 rounded-2xl bg-teal-900/[0.06] border border-teal-900/15 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0d7480]">
              {bn(language, 'Unlockable Capital (Mitigation)')}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
              {formatMoney(d.slow_stock_value_flagged, d.currency)}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {bn(language, 'Tied up in slow-moving stock — shown separately as capital you can free before taking a loan.')}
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
                {bn(language, 'Financial-Readiness Profile')}
              </h2>
              <span
                className={`cp-status-badge inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold border ${
                  STATUS_BADGE[d.readiness_summary.overall_status]
                }`}
                aria-label={`${bn(language, 'Overall status')}: ${bn(language, STATUS_LABEL[d.readiness_summary.overall_status])}`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    STATUS_DOT[d.readiness_summary.overall_status]
                  }`}
                />
                {bn(language, STATUS_LABEL[d.readiness_summary.overall_status])}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {bn(language, 'Understand how prepared your business is to manage upcoming payments, maintain cash reserves and handle financial challenges.')}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {bn(language, 'This is a business financial-health indicator, not a credit score or lending decision.')} {' '}
              {bn(language, d.readiness_summary.disclaimer)}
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
                    {bn(language, DIMENSION_LABEL[dim.key] ?? dim.label)}
                  </h3>
                  <span
                    className={`cp-status-badge shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                      STATUS_BADGE[dim.status]
                    }`}
                    aria-label={`${bn(language, 'Status')}: ${bn(language, STATUS_LABEL[dim.status])}`}
                  >
                    {bn(language, STATUS_LABEL[dim.status])}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  {getDimensionSummary(dim.key, dim.evidence, d.currency, language) ||
                    bn(language, formatFinancialCopy(dim.summary, d.currency))}
                </p>
                <dl className="cp-metric-list mt-4 space-y-2 border-t border-slate-900/8 pt-3">
                  {Object.entries(dim.evidence).map(([k, v]) => (
                    <div key={k} className="cp-metric-row flex items-start justify-between text-xs gap-2">
                      <dt className="min-w-0 text-slate-500">
                        {bn(language, EVIDENCE_META[k]?.label ?? k.replaceAll('_', ' '))}
                      </dt>
                      <dd className="shrink-0 text-right font-semibold text-slate-800 tabular-nums">
                        {formatEvidenceValue(k, v, d.currency, language)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <p className="cp-readiness-next mt-4 rounded-xl px-3 py-2.5 text-xs leading-relaxed">
                <span className="font-semibold">{bn(language, 'A helpful next step')}</span>
                <span className="block mt-1">{getReadinessAction(dim.key, dim.status, language) || bn(language, formatFinancialCopy(dim.improvement_action, d.currency))}</span>
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* Internal-Capital-First Recommendations */}
      <section ref={recommendationsRevealRef} className="cp-recommendations-section glass-panel rounded-3xl p-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {bn(language, 'Recommended Actions to Protect Your Cash')}
          </h2>
          <p className="text-sm text-slate-500 mt-1 max-w-3xl">
            {bn(language, 'Practical suggestions to help manage upcoming payments, collect money customers owe and keep enough cash for daily operations.')}
          </p>
        </div>

        {d.recommendations.length === 0 ? (
          <div className="cp-no-recommendations mt-5 rounded-2xl glass-panel-soft p-5 text-sm">
            <p className="font-semibold">{bn(language, 'No urgent action is recommended right now.')}</p>
            <p className="mt-1 text-slate-500">
              {bn(language, 'Your forecast shows cash staying above your reserve goal.')}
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
                  {getRecommendationTitle(rec.code, rec.title, language)}
                </h3>

                <div className="cp-recommendation-body mt-4 grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-4">
                    <div>
                      <p className="cp-content-label">{bn(language, 'What’s happening')}</p>
                      <p className="mt-1 text-sm leading-relaxed text-slate-700">
                        {getRecommendationSituation(rec.code, rec.issue, d, language)}
                      </p>
                    </div>
                    <div>
                      <p className="cp-content-label">{bn(language, 'Why it matters')}</p>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        {getRecommendationWhy(d, language)}
                      </p>
                    </div>
                    <details className="cp-recommendation-details">
                      <summary>{bn(language, 'See details from your records')}</summary>
                      <p className="mt-2 text-xs leading-relaxed text-slate-500">
                        {getRecommendationEvidence(rec.code, rec.evidence, d.currency, language)}
                      </p>
                    </details>
                  </div>

                  <div className="cp-recommendation-outcome flex flex-col">
                    <div>
                      <p className="cp-content-label">{bn(language, 'What you could do')}</p>
                      <p className="cp-action-copy mt-1 rounded-xl p-3 text-sm leading-relaxed">
                        {getRecommendationAction(rec.code, rec.suggested_action, d.currency, language)}
                      </p>
                    </div>
                    <div className="cp-benefit-panel mt-3 rounded-xl p-3.5">
                      <p className="cp-content-label">{bn(language, 'Potential benefit')}</p>
                      <p className="mt-1 text-sm font-semibold leading-relaxed tabular-nums">
                        {rec.estimated_impact.toLowerCase() === 'not quantifiable'
                          ? bn(language, 'There isn’t enough information to estimate a cash benefit yet.')
                          : getRecommendationImpact(rec.code, rec.estimated_impact, d.currency, language)}
                      </p>
                    </div>
                    <div className="mt-3">
                      <p className="cp-content-label">{bn(language, 'Important note')}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        {getRecommendationLimitations(rec.code, rec.limitations, d.currency, language)}
                      </p>
                    </div>
                    {rec.suggested_scenario && onOpenScenario && (
                      <button
                        type="button"
                        onClick={() => onOpenScenario(rec.suggested_scenario!)}
                        className="cp-btn cp-scenario-link mt-4 w-full py-2.5 px-3 rounded-xl text-sm font-semibold"
                      >
                        {bn(language, 'Explore this option in Scenario Lab →')}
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
