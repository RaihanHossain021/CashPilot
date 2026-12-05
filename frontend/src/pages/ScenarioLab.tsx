import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import {
  Area,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api, formatDate, formatMoney, formatNumber, localizeDigits } from '../api'
import type {
  BusinessOut,
  ScenarioRequestPayload,
  ScenarioResponse,
} from '../types'
import { bn, useAppLanguage } from '../components/LanguageContext'
import { LocalizedDateInput } from '../components/LocalizedDateInput'
import { LocalizedNumberInput } from '../components/LocalizedNumberInput'

interface ScenarioLabPageProps {
  business: BusinessOut
  prefill: ScenarioRequestPayload | null
}

type ScenarioKind = 'collect_dues' | 'delay_payment' | 'reorder_less' | 'planned_purchase'

interface PinnedScenario {
  key: string
  label: string
  color: string
  response: ScenarioResponse
}

const PIN_COLORS = ['#059669', '#2563eb', '#d97706']

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

function formatSignedMoney(val: string, currency: string, language: 'en' | 'bn'): string {
  const num = Number(val)
  const prefix = num > 0 ? '+' : ''
  return `${prefix}${formatMoney(val, currency, language)}`
}

export function ScenarioLabPage({
  business,
  prefill,
}: ScenarioLabPageProps) {
  const { language } = useAppLanguage()
  const optionsQuery = useQuery({
    queryKey: ['scenario-options'],
    queryFn: api.getScenarioOptions,
  })

  const [fallbackToday] = useState(() => new Date().toISOString().slice(0, 10))
  const [scenarioType, setScenarioType] = useState<ScenarioKind>(() => prefill?.type ?? 'collect_dues')
  const [horizonDays, setHorizonDays] = useState<7 | 14 | 30>(() => prefill?.horizon_days ?? 14)
  const [collectPct, setCollectPct] = useState(() =>
    prefill?.collect_pct ? Number(prefill.collect_pct) : 50,
  )
  const [delayDays, setDelayDays] = useState(() =>
    prefill?.delay_days ? Math.min(prefill.delay_days, prefill.horizon_days) : 7,
  )
  const [reorderPct, setReorderPct] = useState(() =>
    prefill?.reorder_reduction_pct ? Number(prefill.reorder_reduction_pct) : 50,
  )
  const [selectedTxId, setSelectedTxId] = useState<string>(() => prefill?.transaction_id ?? '')
  const [selectedEventId, setSelectedEventId] = useState<string>(
    () => prefill?.scheduled_event_id ?? '',
  )
  const [purchaseAmount, setPurchaseAmount] = useState(() =>
    prefill?.planned_purchase_amount ? String(Number(prefill.planned_purchase_amount)) : '15000',
  )
  const [purchaseDate, setPurchaseDate] = useState<string>(
    () => prefill?.planned_purchase_date ?? addDaysIso(fallbackToday, 3),
  )

  const purchaseAmountIsValid = /^\d+(?:\.\d{0,2})?$/.test(purchaseAmount.trim())
    && Number.isFinite(Number(purchaseAmount))
    && Number(purchaseAmount) > 0

  const [lastResult, setLastResult] = useState<ScenarioResponse | null>(null)
  const [pinned, setPinned] = useState<PinnedScenario[]>([])

  const options = optionsQuery.data
  const asOfIso = options?.as_of ?? fallbackToday
  const minPurchaseDate = addDaysIso(asOfIso, 1)
  const maxPurchaseDate = addDaysIso(asOfIso, horizonDays)
  const purchaseDateIsValid = Boolean(purchaseDate)
    && purchaseDate >= minPurchaseDate
    && purchaseDate <= maxPurchaseDate

  const resolvedTxId = useMemo(() => {
    if (!selectedTxId || !options) return selectedTxId
    const pool = scenarioType === 'collect_dues' ? options.receivables : options.payables
    return pool.some((item) => item.id === selectedTxId) ? selectedTxId : ''
  }, [selectedTxId, options, scenarioType])

  const resolvedEventId = useMemo(() => {
    if (!selectedEventId || !options) return selectedEventId
    return options.reorders.some((item) => item.id === selectedEventId) ? selectedEventId : ''
  }, [selectedEventId, options])

  const prefillNotice = useMemo(() => {
    if (!options) return null
    if (selectedTxId && !resolvedTxId) {
      return 'The recommended invoice/payable is no longer open; switched to default target.'
    }
    if (selectedEventId && !resolvedEventId) {
      return 'The recommended planned reorder is no longer active; switched to default target.'
    }
    return null
  }, [options, selectedTxId, resolvedTxId, selectedEventId, resolvedEventId])

  const handleHorizonChange = (h: 7 | 14 | 30) => {
    scenarioMutation.reset()
    setHorizonDays(h)
    if (delayDays > h) setDelayDays(h)
    const nextMax = addDaysIso(asOfIso, h)
    if (purchaseDate < minPurchaseDate || purchaseDate > nextMax) {
      setPurchaseDate(addDaysIso(asOfIso, Math.min(3, h)))
    }
  }

  // Switch off disabled tab if options are empty and user is on an unavailable type
  const availability = useMemo(() => {
    if (!options) {
      return {
        collect_dues: true,
        delay_payment: true,
        reorder_less: true,
        planned_purchase: true,
      }
    }
    return {
      collect_dues: options.receivables.length > 0,
      delay_payment: options.payables.length > 0,
      reorder_less: options.reorders.length > 0 || options.payables.length > 0,
      planned_purchase: true,
    }
  }, [options])

  const requestPayload: ScenarioRequestPayload | null = useMemo(() => {
    if (!availability[scenarioType]) return null
    if (scenarioType === 'collect_dues') {
      return {
        type: 'collect_dues',
        horizon_days: horizonDays,
        collect_pct: String(collectPct),
        transaction_id: resolvedTxId || null,
      }
    }
    if (scenarioType === 'delay_payment') {
      return {
        type: 'delay_payment',
        horizon_days: horizonDays,
        delay_days: Math.min(delayDays, horizonDays),
        transaction_id: resolvedTxId || null,
      }
    }
    if (scenarioType === 'reorder_less') {
      return {
        type: 'reorder_less',
        horizon_days: horizonDays,
        reorder_reduction_pct: String(reorderPct),
        scheduled_event_id: resolvedEventId || null,
      }
    }
    const amtNum = Number(purchaseAmount)
    if (!purchaseAmountIsValid || !purchaseDateIsValid || !Number.isFinite(amtNum)) return null
    return {
      type: 'planned_purchase',
      horizon_days: horizonDays,
      planned_purchase_amount: String(amtNum),
      planned_purchase_date: purchaseDate,
    }
  }, [
    availability,
    scenarioType,
    horizonDays,
    collectPct,
    delayDays,
    reorderPct,
    resolvedTxId,
    resolvedEventId,
    purchaseAmount,
    purchaseAmountIsValid,
    purchaseDate,
    purchaseDateIsValid,
    minPurchaseDate,
    maxPurchaseDate,
    asOfIso,
  ])

  const scenarioMutation = useMutation({
    mutationFn: (payload: ScenarioRequestPayload) => api.runScenario(payload),
    onSuccess: (res) => {
      setLastResult(res)
    },
  })

  // Debounce scenario execution (300ms) when controls change
  useEffect(() => {
    if (!options || !requestPayload) return
    const timer = window.setTimeout(() => {
      scenarioMutation.mutate(requestPayload)
    }, 300)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, JSON.stringify(requestPayload)])

  const compareDefaultsMutation = useMutation({
    mutationFn: async () => {
      const calls: Array<{ key: string; label: string; req: ScenarioRequestPayload }> = []
      if (availability.collect_dues) {
        calls.push({
          key: `collect-${horizonDays}`,
          label: 'Collect 50% dues',
          req: { type: 'collect_dues', horizon_days: horizonDays, collect_pct: '50' },
        })
      }
      if (availability.delay_payment) {
        calls.push({
          key: `delay-${horizonDays}`,
          label: `Delay payable ${Math.min(7, horizonDays)}d`,
          req: {
            type: 'delay_payment',
            horizon_days: horizonDays,
            delay_days: Math.min(7, horizonDays),
          },
        })
      }
      if (availability.reorder_less) {
        calls.push({
          key: `reorder-${horizonDays}`,
          label: 'Reorder 50% less',
          req: {
            type: 'reorder_less',
            horizon_days: horizonDays,
            reorder_reduction_pct: '50',
          },
        })
      }
      const results = await Promise.all(
        calls.map(async (c, idx) => ({
          key: c.key,
          label: c.label,
          color: PIN_COLORS[idx % PIN_COLORS.length],
          response: await api.runScenario(c.req),
        })),
      )
      return results
    },
    onSuccess: (items) => {
      setPinned(items.slice(0, 3))
    },
  })

  const handlePinCurrent = () => {
    if (!lastResult) return
    const labelMap: Record<ScenarioKind, string> = {
      collect_dues: `Collect ${collectPct}% dues`,
      delay_payment: `Delay ${Math.min(delayDays, horizonDays)}d`,
      reorder_less: `Reorder -${reorderPct}%`,
      planned_purchase: `${bn(language, 'Purchase')} ${formatMoney(purchaseAmount, business.currency, language)}`,
    }
    const label = labelMap[scenarioType]
    const key = `${scenarioType}-${horizonDays}-${label}`
    setPinned((prev) => {
      const filtered = prev.filter((p) => p.key !== key)
      const next = [
        ...filtered,
        {
          key,
          label,
          color: PIN_COLORS[filtered.length % PIN_COLORS.length],
          response: lastResult,
        },
      ]
      return next.slice(-3)
    })
  }

  const activePinned = useMemo(
    () => pinned.filter((p) => p.response.baseline.horizon_days === horizonDays),
    [pinned, horizonDays],
  )

  // Synchronized chart data (same y-axis scale across baseline, simulated, and pinned)
  const { chartData, yDomain } = useMemo(() => {
    if (!lastResult) return { chartData: [], yDomain: [0, 100] as [number, number] }
    const values: number[] = [Number(lastResult.baseline.min_cash_reserve)]

    const rows = lastResult.baseline.daily.map((bDay, idx) => {
      const simVal = Number(lastResult.simulated.daily[idx]?.closing_cash ?? bDay.closing_cash)
      const baseVal = Number(bDay.closing_cash)
      values.push(baseVal, simVal)

      const row: Record<string, string | number> = {
        date: bDay.date,
        baseline: baseVal,
        simulated: simVal,
      }
      activePinned.forEach((pin, pIdx) => {
        const pVal = Number(pin.response.simulated.daily[idx]?.closing_cash ?? baseVal)
        row[`pin_${pIdx}`] = pVal
        values.push(pVal)
      })
      return row
    })

    const minV = Math.min(...values)
    const maxV = Math.max(...values)
    const pad = Math.max(1000, Math.round((maxV - minV) * 0.1))
    return {
      chartData: rows,
      yDomain: [minV - pad, maxV + pad] as [number, number],
    }
  }, [lastResult, activePinned])

  return (
    <div className="space-y-6 cp-enter">
      {/* Top Bar */}
      <section className="glass-panel rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="cp-eyebrow-text flex items-center gap-2 text-xs font-medium">
              <span className="cp-eyebrow-line" />
              <span className="uppercase tracking-[0.18em]">{bn(language, 'Scenario Lab')}</span>
            </div>
            <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {bn(language, 'Scenario Lab')}
            </h1>
            <p className="text-sm text-slate-500">
              {bn(language, 'Simulate changes against your live baseline without touching ledger records.')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => compareDefaultsMutation.mutate()}
              disabled={compareDefaultsMutation.isPending || !options}
              className="cp-btn px-3.5 py-2 rounded-xl bg-[#0d7480]/10 text-[#0d7480] text-xs font-semibold hover:bg-[#0d7480] hover:text-white disabled:opacity-50"
            >
              {compareDefaultsMutation.isPending ? bn(language, 'Comparing...') : bn(language, 'Compare defaults side-by-side')}
            </button>
            <div className="flex rounded-xl bg-slate-900/[0.05] p-1">
              {([7, 14, 30] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => handleHorizonChange(h)}
                  className={`cp-btn px-3 py-1.5 rounded-lg text-xs font-medium ${
                    horizonDays === h ? 'bg-[#13252f] text-white' : 'text-slate-600'
                  }`}
                >
                  {h} {bn(language, 'days')}
                </button>
              ))}
            </div>
          </div>
        </div>

        {compareDefaultsMutation.isError && <p role="alert" className="mt-3 text-xs text-red-700">{bn(language, compareDefaultsMutation.error.message)}</p>}

        {prefillNotice && (
          <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800">
            {bn(language, prefillNotice)}
          </div>
        )}

        {/* Scenario Tabs */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { id: 'collect_dues', label: 'Collect dues', emptyMsg: 'No overdue customer dues' },
              { id: 'delay_payment', label: 'Delay payment', emptyMsg: 'No open payables' },
              { id: 'reorder_less', label: 'Reorder less', emptyMsg: 'No planned reorders' },
              { id: 'planned_purchase', label: 'Planned purchase', emptyMsg: '' },
            ] as const
          ).map((tab) => {
            const enabled = availability[tab.id]
            const active = scenarioType === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                disabled={!enabled}
                title={!enabled ? bn(language, tab.emptyMsg) : undefined}
                onClick={() => {
                  scenarioMutation.reset()
                  setScenarioType(tab.id)
                  setSelectedTxId('')
                  setSelectedEventId('')
                }}
                className={`cp-btn cp-scenario-action-card p-3 rounded-2xl text-left border ${
                  active
                    ? 'cp-scenario-action-active bg-[#13252f] text-white border-[#13252f]'
                    : 'glass-panel-soft text-slate-800 border-slate-900/10'
                } disabled:opacity-45 disabled:cursor-not-allowed`}
              >
                <p className="text-sm font-semibold">{bn(language, tab.label)}</p>
                {!enabled && <p className="text-[11px] text-slate-500 mt-0.5">{bn(language, tab.emptyMsg)}</p>}
              </button>
            )
          })}
        </div>

        {/* Dynamic Parameter Controls */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          {scenarioType === 'collect_dues' && (
            <>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">
                  Collect overdue percentage:                   <strong className="tabular-nums">{collectPct}%</strong>
                </span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={collectPct}
                  onChange={(e) => { scenarioMutation.reset(); setCollectPct(Number(e.target.value)) }}
                  className="mt-2 w-full accent-[#0d7480]"
                />
              </label>
              <label className="block text-xs md:col-span-2">
                <span className="font-medium text-slate-700">{bn(language, 'Target overdue customer invoice')}</span>
                <select
                  value={selectedTxId}
                  onChange={(e) => { scenarioMutation.reset(); setSelectedTxId(e.target.value) }}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                >
                  <option value="">{bn(language, 'All overdue customer invoices')}</option>
                  {options?.receivables.map((item) => (
                    <option key={item.id} value={item.id}>
                      {bn(language, item.label)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {scenarioType === 'delay_payment' && (
            <>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">
                  {bn(language, 'Delay by days')} (1–{horizonDays} {bn(language, 'days')}):{' '}
                  <strong className="tabular-nums">{delayDays}d</strong>
                </span>
                <input
                  type="range"
                  min={1}
                  max={horizonDays}
                  step={1}
                  value={Math.min(delayDays, horizonDays)}
                  onChange={(e) => { scenarioMutation.reset(); setDelayDays(Number(e.target.value)) }}
                  className="mt-2 w-full accent-[#0d7480]"
                />
              </label>
              <label className="block text-xs md:col-span-2">
                <span className="font-medium text-slate-700">{bn(language, 'Target supplier payable')}</span>
                <select
                  value={selectedTxId}
                  onChange={(e) => { scenarioMutation.reset(); setSelectedTxId(e.target.value) }}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                >
                  <option value="">{bn(language, 'Largest upcoming payable in horizon')}</option>
                  {options?.payables.map((item) => (
                    <option key={item.id} value={item.id}>
                      {bn(language, item.label)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {scenarioType === 'reorder_less' && (
            <>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">
                  {bn(language, 'Reduce reorder by')}: <strong className="tabular-nums">{reorderPct}%</strong>
                </span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={reorderPct}
                  onChange={(e) => { scenarioMutation.reset(); setReorderPct(Number(e.target.value)) }}
                  className="mt-2 w-full accent-[#0d7480]"
                />
              </label>
              <label className="block text-xs md:col-span-2">
                <span className="font-medium text-slate-700">{bn(language, 'Target planned reorder')}</span>
                <select
                  value={selectedEventId}
                  onChange={(e) => { scenarioMutation.reset(); setSelectedEventId(e.target.value) }}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                >
                  <option value="">{bn(language, 'Default planned reorder in horizon')}</option>
                  {options?.reorders.map((item) => (
                    <option key={item.id} value={item.id}>
                      {bn(language, item.label)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {scenarioType === 'planned_purchase' && (
            <>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">
                  {bn(language, 'Purchase amount')} ({business.currency})
                </span>
                <LocalizedNumberInput
                  required
                  min="0.01"
                  step="0.01"
                  value={purchaseAmount}
                  aria-invalid={scenarioType === 'planned_purchase' && !purchaseAmountIsValid}
                  onValueChange={(value) => { setPurchaseAmount(value); scenarioMutation.reset() }}
                  className={`cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums ${scenarioType === 'planned_purchase' && !purchaseAmountIsValid ? 'cp-validation-invalid' : ''}`}
                />
                {scenarioType === 'planned_purchase' && !purchaseAmountIsValid && <span role="alert" className="mt-1 block text-[11px] text-red-700">{bn(language, 'Enter a valid purchase amount greater than zero, with up to two decimal places.')}</span>}
              </label>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">
                  {bn(language, 'Purchase date')} ({formatDate(minPurchaseDate, language)}–{formatDate(maxPurchaseDate, language)})
                </span>
                <LocalizedDateInput
                  required
                  min={minPurchaseDate}
                  max={maxPurchaseDate}
                  value={purchaseDate}
                  aria-invalid={scenarioType === 'planned_purchase' && !purchaseDateIsValid}
                  className={`cp-input w-full rounded-xl px-3 py-2 text-sm ${scenarioType === 'planned_purchase' && !purchaseDateIsValid ? 'cp-validation-invalid' : ''}`}
                  onValueChange={(value) => { scenarioMutation.reset(); setPurchaseDate(value) }}
                />
                {scenarioType === 'planned_purchase' && !purchaseDateIsValid && <span role="alert" className="mt-1 block text-[11px] text-red-700">{bn(language, 'Choose a date within the available purchase window.')}</span>}
              </label>
            </>
          )}
        </div>
      </section>

      {scenarioMutation.isError && (
        <div role="alert" className="glass-panel rounded-2xl p-4 border-red-200 text-xs text-red-700">
          {bn(language, scenarioMutation.error.message)}
        </div>
      )}

      {/* Results & Comparison Chart */}
      {lastResult && (
        <div
          className={`space-y-6 transition-opacity duration-150 ${
            scenarioMutation.isPending ? 'opacity-60' : 'opacity-100'
          }`}
        >
          {/* Impact Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-panel rounded-2xl p-5">
              <p className="text-xs font-medium text-slate-500">{bn(language, 'Cash impact (Simulated)')}</p>
              <p
                className={`mt-1.5 text-xl font-semibold tabular-nums ${
                  Number(lastResult.impact.cash_impact) >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatSignedMoney(lastResult.impact.cash_impact, lastResult.currency, language)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {bn(language, 'Lowest')}: {formatMoney(lastResult.simulated.lowest_cash_amount, lastResult.currency, language)}
              </p>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <p className="text-xs font-medium text-slate-500">{bn(language, 'Gap reduction vs. reserve')}</p>
              <p className="mt-1.5 text-xl font-semibold tabular-nums text-[#0d7480]">
                {formatSignedMoney(lastResult.impact.gap_reduction_vs_reserve, lastResult.currency, language)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {bn(language, 'Simulated gap')}:{' '}
                {formatMoney(
                  lastResult.simulated.estimated_cash_gap_vs_reserve,
                  lastResult.currency,
                  language,
                )}
              </p>
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <p className="text-xs font-medium text-slate-500">{bn(language, 'Breach days change')}</p>
              <p
                className={`mt-1.5 text-xl font-semibold tabular-nums ${
                  lastResult.impact.breach_days_change <= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {lastResult.impact.breach_days_change > 0
                  ? `+${formatNumber(lastResult.impact.breach_days_change, language)}`
                  : formatNumber(lastResult.impact.breach_days_change, language)}{' '}
                {bn(language, 'days')}
              </p>
              {lastResult.impact.affordable_above_reserve !== null && (
                <p
                  className={`mt-1 text-xs font-semibold ${
                    lastResult.impact.affordable_above_reserve
                      ? 'text-emerald-700'
                      : 'text-red-700'
                  }`}
                >
                  {lastResult.impact.affordable_above_reserve
                    ? bn(language, 'Affordable (stays above reserve)')
                    : bn(language, 'Not affordable (breaches reserve)')}
                </p>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <p className="text-xs font-medium text-slate-500">
                {bn(language, 'Trapped internal capital (Context only)')}
              </p>
              <p className="mt-1.5 text-xl font-semibold tabular-nums text-slate-900">
                {formatMoney(lastResult.impact.trapped_internal_capital, lastResult.currency, language)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">{bn(language, 'Unchanged by scenario')}</p>
            </div>
          </section>

          {/* Baseline vs Simulated Chart */}
          <section className="cp-scenario-chart glass-panel rounded-3xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {bn(language, 'Baseline vs. Simulated Closing Cash')} ({formatNumber(horizonDays, language)} {bn(language, 'days')}, {lastResult.currency})
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">{lastResult.impact.assumption_note}</p>
                {lastResult.impact.affordability_note && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lastResult.impact.affordability_note}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {lastResult.impact.moved_beyond_horizon && (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-800 border border-amber-500/30">
                    {bn(language, 'Payment moves outside this period')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handlePinCurrent}
                  className="cp-btn px-3 py-1.5 rounded-xl glass-panel-soft text-xs font-medium text-[#0d7480] hover:bg-white"
                >
                  {bn(language, 'Pin to compare')} ({activePinned.length}/3)
                </button>
                {pinned.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPinned([])}
                    className="cp-btn px-2.5 py-1.5 rounded-xl text-xs text-slate-500 hover:bg-slate-100"
                  >
                    {bn(language, 'Clear pins')}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 h-[22rem] w-full sm:h-[25rem]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 16, right: 8, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="scenarioBaselineFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#38C9D9" stopOpacity={0.22} />
                      <stop offset="72%" stopColor="#38C9D9" stopOpacity={0.055} />
                      <stop offset="100%" stopColor="#38C9D9" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="scenarioSimulatedFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.34} />
                      <stop offset="72%" stopColor="var(--accent)" stopOpacity={0.1} />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                    </linearGradient>
                    <filter id="scenarioCashLineGlow" x="-30%" y="-30%" width="160%" height="160%">
                      <feGaussianBlur stdDeviation="2" result="softGlow" />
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
                    height={34}
                    tickMargin={12}
                    minTickGap={18}
                    interval="preserveStartEnd"
                    padding={{ left: 16, right: 16 }}
                    tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
                    tickFormatter={(value: string) => formatDate(value, language, { day: 'numeric', month: 'short' })}
                  />
                  <YAxis
                    domain={yDomain}
                    axisLine={false}
                    tickLine={false}
                    width={72}
                    tickMargin={8}
                    tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
                    tickFormatter={(value: number) => formatNumber(value, language, {
                      notation: 'compact', maximumFractionDigits: 2,
                    })}
                  />
                  <Tooltip
                    cursor={{ stroke: 'rgba(56, 201, 217, 0.38)', strokeWidth: 1 }}
                    labelFormatter={(value) => formatDate(String(value), language, { day: 'numeric', month: 'short' })}
                    itemStyle={{ color: 'var(--ink)' }}
                    labelStyle={{ color: 'var(--ink)', fontWeight: 600, paddingBottom: 4 }}
                    contentStyle={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      backdropFilter: 'blur(12px)',
                      borderRadius: '12px',
                      border: '1px solid var(--border-glass)',
                      color: 'var(--ink)',
                      boxShadow: '0 16px 38px rgba(0, 0, 0, 0.22)',
                      fontSize: '12px',
                    }}
                    formatter={(val, name) => [
                      formatMoney(String(val ?? 0), lastResult.currency, language),
                      String(name ?? ''),
                    ]}
                  />
                  <ReferenceLine
                    y={Number(lastResult.baseline.min_cash_reserve)}
                    stroke="#FB7185"
                    strokeDasharray="5 5"
                  />
                  <ReferenceLine y={0} stroke="rgba(154, 184, 172, 0.35)" />
                  <Area
                    type="monotone"
                    dataKey="baseline"
                    name={bn(language, 'Baseline')}
                    legendType="none"
                    tooltipType="none"
                    stroke="none"
                    fill="url(#scenarioBaselineFill)"
                    isAnimationActive
                    animationDuration={800}
                    animationEasing="ease-out"
                  />
                  <Area
                    type="monotone"
                    dataKey="simulated"
                    name={bn(language, 'Simulated (Active)')}
                    legendType="none"
                    tooltipType="none"
                    stroke="none"
                    fill="url(#scenarioSimulatedFill)"
                    isAnimationActive
                    animationDuration={900}
                    animationEasing="ease-out"
                  />
                  <Line
                    type="monotone"
                    dataKey="baseline"
                    name="Baseline"
                    stroke="#38C9D9"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    dot={false}
                    filter="url(#scenarioCashLineGlow)"
                    isAnimationActive
                    animationDuration={800}
                    animationEasing="ease-out"
                  />
                  <Line
                    type="monotone"
                    dataKey="simulated"
                    name="Simulated (Active)"
                    stroke="#00D69A"
                    strokeWidth={3}
                    dot={false}
                    activeDot={{ r: 5, strokeWidth: 2, fill: 'var(--bg-surface-strong)' }}
                    filter="url(#scenarioCashLineGlow)"
                    isAnimationActive
                    animationDuration={900}
                    animationEasing="ease-out"
                  />
                  {activePinned.map((pin, idx) => (
                    <Line
                      key={pin.key}
                      type="monotone"
                      dataKey={`pin_${idx}`}
                      name={`${bn(language, 'Simulated')}: ${bn(language, pin.label)}`}
                      stroke={pin.color}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4, strokeWidth: 2, fill: 'var(--bg-surface-strong)' }}
                      isAnimationActive
                      animationDuration={900}
                      animationEasing="ease-out"
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-2 flex flex-wrap justify-start gap-x-5 gap-y-2 text-xs text-slate-600 sm:justify-end">
              {[
                { key: 'baseline', label: bn(language, 'Baseline'), color: '#38C9D9', dashed: true },
                { key: 'active', label: bn(language, 'Simulated (Active)'), color: '#00D69A', dashed: false },
                { key: 'reserve', label: bn(language, 'Min Reserve'), color: '#FB7185', dashed: true },
                ...activePinned.map((pin) => ({ key: pin.key, label: `${bn(language, 'Simulated')}: ${bn(language, pin.label)}`, color: pin.color, dashed: false })),
              ].map(({ key, label, color, dashed }) => (
                <li key={key} className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className={`w-4 shrink-0 border-t-2 ${dashed ? 'border-dashed' : ''}`} style={{ borderColor: color }} />
                  <span className="break-words">{label}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Side-by-side Pinned Comparison Table */}
          {activePinned.length > 0 && (
            <section className="glass-panel rounded-3xl p-6">
              <h3 className="text-base font-semibold text-slate-900">
                {bn(language, 'Side-by-Side Pinned Comparison')} ({horizonDays} {bn(language, 'days')})
              </h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-900/10 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">{bn(language, 'Scenario (Simulated)')}</th>
                      <th className="py-2 pr-4 text-right">{bn(language, 'Lowest Cash')}</th>
                      <th className="py-2 pr-4 text-right">{bn(language, 'Cash Impact')}</th>
                      <th className="py-2 pr-4 text-right">{bn(language, 'Gap vs. Reserve')}</th>
                      <th className="py-2 pr-4 text-right">{bn(language, 'Breach Days Δ')}</th>
                      <th className="py-2">{bn(language, 'Assumption')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/8">
                    {activePinned.map((pin) => (
                      <tr key={pin.key}>
                        <td className="py-2.5 pr-4 font-medium flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full inline-block"
                            style={{ backgroundColor: pin.color }}
                          />
                          {bn(language, pin.label)}
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">
                          {formatMoney(pin.response.simulated.lowest_cash_amount, lastResult.currency, language)}
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums font-semibold text-[#0d7480]">
                          {formatSignedMoney(pin.response.impact.cash_impact, lastResult.currency, language)}
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">
                          {formatMoney(
                            pin.response.simulated.estimated_cash_gap_vs_reserve,
                            lastResult.currency,
                            language,
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">
                          {formatNumber(pin.response.impact.breach_days_change, language)}
                        </td>
                        <td className="py-2.5 text-xs text-slate-500">
                          {localizeDigits(bn(language, pin.response.impact.assumption_note), language)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
