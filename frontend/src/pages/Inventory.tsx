import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { api, formatMoney, formatNumber, formatQty, localizeDigits } from '../api'
import MetricDeck, { type MetricCard } from '../components/MetricDeck'

const DECK_GRADIENTS = {
  forest: 'linear-gradient(144.18deg, #266D3E 2.42%, #174627 97.58%)',
  amber: 'linear-gradient(144.18deg, #E39A4A 2.42%, #B85A21 97.58%)',
  sage: 'linear-gradient(144.18deg, #BBDCA0 2.42%, #8BD763 97.58%)',
  indigo: 'linear-gradient(144.18deg, #546EC0 2.42%, #3A549C 97.58%)',
  periwinkle: 'linear-gradient(144.18deg, #CBD3F7 2.42%, #B7BCEE 97.58%)',
}
import type { ProductOut, ProductUpdatePayload } from '../types'
import { normalizeText, REQUIRED_TEXT_PATTERN, REQUIRED_TEXT_TITLE } from '../validation'
import { bn, localizeUnit, normalizeUnitInput, useAppLanguage } from '../components/LanguageContext'
import { LocalizedNumberInput } from '../components/LocalizedNumberInput'

type StatusFilter = 'all' | 'low' | 'slow' | 'healthy'

function ActionIcon({ name }: { name: 'edit' | 'delete' | 'search' | 'plus' }) {
  const common = {
    'aria-hidden': true,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'h-4 w-4',
  }
  if (name === 'edit') {
    return (
      <svg {...common}>
        <path d="m12.9 3.1 4 4M3 17l3.8-.8L16 7a1.8 1.8 0 0 0-2.6-2.6l-9.2 9.2L3 17Z" />
      </svg>
    )
  }
  if (name === 'delete') {
    return (
      <svg {...common}>
        <path d="M3.5 5.5h13m-11.5 0 .8 11h7.4l.8-11M7.5 5.5V3.7h5v1.8m-4 3v5m3-5v5" />
      </svg>
    )
  }
  if (name === 'search') {
    return (
      <svg {...common}>
        <circle cx="9" cy="9" r="5.5" />
        <path d="m13.2 13.2 3.3 3.3" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d="M10 4v12M4 10h12" />
    </svg>
  )
}

function formatWholeMoney(raw: string | number, currency: string, language: 'en' | 'bn'): string {
  const num = Number(raw)
  if (!Number.isFinite(num)) return String(raw)
  const rounded = Math.round(num)
  const sym =
    currency.toUpperCase() === 'BDT' ? '৳' : currency.toUpperCase() === 'USD' ? '$' : `${currency} `
  const formatted = formatNumber(Math.abs(rounded), language)
  return rounded < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`
}

function getTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function InventoryPage() {
  const { language } = useAppLanguage()
  const queryClient = useQueryClient()
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains('cp-dark-theme'),
  )
  const [formTab, setFormTab] = useState<'product' | 'stock'>('product')
  const [feedback, setFeedback] = useState('')
  const [feedbackSubject, setFeedbackSubject] = useState('')

  // Add product form
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [kind, setKind] = useState<'goods' | 'service'>('goods')
  const [unit, setUnit] = useState('pcs')
  const [salePrice, setSalePrice] = useState('0')
  const [avgCost, setAvgCost] = useState('0')
  const [reorderLevel, setReorderLevel] = useState('5')

  // Starting stock form
  const [stockProdId, setStockProdId] = useState('')
  const [openingQty, setOpeningQty] = useState('')
  const [openingCost, setOpeningCost] = useState('')

  // Table controls
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

  // Edit / Delete dialogs
  const [editingProduct, setEditingProduct] = useState<ProductOut | null>(null)
  const [editForm, setEditForm] = useState<ProductUpdatePayload | null>(null)
  const [deletingProduct, setDeletingProduct] = useState<ProductOut | null>(null)

  useEffect(() => {
    const obs = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('cp-dark-theme'))
    })
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])

  const invQuery = useQuery({ queryKey: ['inventory'], queryFn: api.getInventory })
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: api.listProducts })

  const createProductMutation = useMutation({
    mutationFn: () =>
      api.createProduct({
        name: normalizeText(name),
        sku: normalizeText(sku),
        kind,
        unit: normalizeText(unit),
        track_inventory: kind === 'goods',
        reorder_level: reorderLevel,
        sale_price: salePrice,
        avg_cost: avgCost,
      }),
    onSuccess: (created) => {
      setName('')
      setSku('')
      setFeedback('Product added. Add starting stock to begin tracking.')
      setFeedbackSubject(created.name)
      if (created.track_inventory) {
        setStockProdId(created.id)
        setOpeningCost(String(Number(created.avg_cost)))
      }
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
  })

  const openingStockMutation = useMutation({
    mutationFn: () =>
      api.setOpeningStock({
        product_id: stockProdId,
        qty: openingQty,
        unit_cost: openingCost,
        date: getTodayIso(),
      }),
    onSuccess: () => {
      setStockProdId('')
      setOpeningQty('')
      setOpeningCost('')
      setFeedback('Starting stock added to inventory.')
      setFeedbackSubject('')
      void queryClient.invalidateQueries()
    },
  })

  const editProductMutation = useMutation({
    mutationFn: ({ productId, payload }: { productId: string; payload: ProductUpdatePayload }) =>
      api.updateProduct(productId, payload),
    onSuccess: () => {
      setEditingProduct(null)
      setEditForm(null)
      setFeedback('Product details updated.')
      setFeedbackSubject('')
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
  })

  const deleteProductMutation = useMutation({
    mutationFn: (product: ProductOut) => api.deleteProduct(product.id),
    onSuccess: () => {
      const deletedName = deletingProduct?.name ?? 'Product'
      setDeletingProduct(null)
      setFeedback('Product deleted.')
      setFeedbackSubject(deletedName)
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
  })

  const inv = invQuery.data
  const productById = useMemo(
    () => new Map((productsQuery.data ?? []).map((p) => [p.id, p])),
    [productsQuery.data],
  )
  const trackedProducts = useMemo(
    () => (productsQuery.data ?? []).filter((p) => p.track_inventory),
    [productsQuery.data],
  )
  const untrackedProducts = useMemo(
    () => (productsQuery.data ?? []).filter((p) => !p.track_inventory),
    [productsQuery.data],
  )

  const items = inv?.items ?? []
  const lowCount = items.filter((i) => i.low_stock).length
  const totalUnits = items.reduce((sum, i) => sum + Number(i.on_hand_qty), 0)

  const visibleRows = items.filter((item) => {
    const q = query.trim().toLowerCase()
    if (q && !`${item.name} ${item.sku}`.toLowerCase().includes(q)) return false
    if (statusFilter === 'low') return item.low_stock
    if (statusFilter === 'slow') return item.slow_stock
    if (statusFilter === 'healthy') return !item.low_stock && !item.slow_stock
    return true
  })

  const currency = inv?.currency ?? 'BDT'
  const deck: MetricCard[] = [
    {
      chip: 'Value',
      value: formatWholeMoney(inv?.total_stock_value ?? '0', currency, language),
      caption: 'Total stock value',
      gradient: DECK_GRADIENTS.forest,
      tone: 'light',
    },
    {
      chip: 'Idle',
      value: formatWholeMoney(inv?.slow_stock_value_flagged ?? '0', currency, language),
      caption: language === 'bn'
        ? `ধীরগতিতে বিক্রি হওয়া পণ্য · ${formatNumber(Number(inv?.slow_stock_pct_of_inventory ?? 0), language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
        : `Slow-Moving Stock · ${formatNumber(Number(inv?.slow_stock_pct_of_inventory ?? 0), language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`,
      gradient: DECK_GRADIENTS.amber,
      tone: 'light',
    },
    {
      chip: 'Alerts',
      value: formatNumber(lowCount, language),
      caption: language === 'bn'
        ? `পুনঃক্রয় সীমার নিচে পণ্যের সংখ্যা: ${formatNumber(lowCount, language)}`
        : lowCount === 1 ? 'Item below reorder level' : 'Items below reorder level',
      gradient: DECK_GRADIENTS.sage,
      tone: 'dark',
    },
    {
      chip: 'Window',
      value: `${formatNumber(inv?.velocity_window_days ?? 14, language)}${language === 'bn' ? ' দিন' : 'd'}`,
      caption: language === 'bn'
        ? `বিক্রির গতি · ${formatNumber(inv?.slow_stock_days_threshold ?? 45, language)} দিনের বেশি হলে ধীর`
        : `Velocity · slow at ≥ ${formatNumber(inv?.slow_stock_days_threshold ?? 45, language)}d`,
      gradient: DECK_GRADIENTS.indigo,
      tone: 'light',
    },
    {
      chip: 'Units',
      value: formatQty(String(totalUnits), language),
      caption: language === 'bn'
        ? `${formatNumber(items.length, language)}টি পণ্যের মোট মজুত`
        : `On hand across ${formatNumber(items.length, language)} SKUs`,
      gradient: DECK_GRADIENTS.periwinkle,
      tone: 'dark',
    },
  ]

  // Landing-page Light & Dark palette tokens
  const t = isDark
    ? {
        bg: '#0E1A11',
        card: '#152418',
        cardSoft: '#101D13',
        border: '#263B2A',
        ink: '#F2F6EE',
        muted: '#99AA9B',
        accent: '#8BD763',
        accentInk: '#0F1B12',
        accentSoft: 'rgba(139, 215, 99, 0.14)',
        pillBg: '#0E1A11',
      }
    : {
        bg: '#EEF3E4',
        card: '#F7FAF0',
        cardSoft: '#F9FBF5',
        border: '#D5DFC6',
        ink: '#162319',
        muted: '#526356',
        accent: '#266D3E',
        accentInk: '#FFFFFF',
        accentSoft: '#DDE9D2',
        pillBg: '#E6EDD9',
      }

  const inputStyle = {
    backgroundColor: t.cardSoft,
    borderColor: t.border,
    color: t.ink,
  }

  return (
    <div style={{ color: t.ink }} className="space-y-8 cp-enter">
      {/* Editorial Header */}
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium" style={{ color: t.accent }}>
            <span style={{ backgroundColor: t.accent }} className="inline-block h-[1.5px] w-4" />
            <span className="uppercase tracking-[0.18em]">{bn(language, 'Inventory')}</span>
          </div>
          <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight">{bn(language, 'Stock overview')}</h1>
          <p style={{ color: t.muted }} className="mt-2 max-w-lg text-sm leading-relaxed">
            {bn(language, 'Stock valuation, sales velocity, days of stock, and capital tied up in slow items.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {inv && (
            <span
              style={{ borderColor: t.border, backgroundColor: t.card, color: t.muted }}
              className="rounded-full border px-4 py-2 text-xs font-medium"
            >
              {bn(language, 'As of date')} {inv.as_of}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setFormTab('product')
              document
                .getElementById('inventory-forms')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
            style={{ backgroundColor: t.accent, color: t.accentInk }}
            className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold transition-opacity hover:opacity-90"
          >
            <ActionIcon name="plus" />
            {bn(language, 'New product')}
          </button>
        </div>
      </header>

      {feedback && (
        <div
          role="status"
          style={{ borderColor: t.accent, backgroundColor: t.accentSoft, color: t.ink }}
          className="flex items-center justify-between gap-4 rounded-2xl border px-5 py-3 text-sm"
        >
          <span>{feedbackSubject ? `${localizeDigits(feedbackSubject, language)} ${bn(language, feedback)}` : bn(language, feedback)}</span>
          <button
            type="button"
            onClick={() => { setFeedback(''); setFeedbackSubject('') }}
            style={{ color: t.muted }}
            className="text-xs font-medium hover:opacity-100"
          >
            {bn(language, 'Dismiss')}
          </button>
        </div>
      )}

      {/* Top Split: MetricDeck Carousel + Tabbed Product/Stock Form */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <MetricDeck cards={deck} />
        </div>

        <section
          id="inventory-forms"
          style={{ backgroundColor: t.card, borderColor: t.border }}
          className="scroll-mt-8 rounded-3xl border p-6 sm:p-7 lg:col-span-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                {bn(language, formTab === 'product' ? 'Add product' : 'Add Starting Stock')}
              </h2>
              <p style={{ color: t.muted }} className="mt-1 text-xs">
                {formTab === 'product'
                  ? bn(language, 'Set your selling price.')
                  : bn(language, 'Enter stock & supplier cost.')}
              </p>
            </div>

            <div
              style={{ backgroundColor: t.pillBg }}
              className="flex rounded-full p-1"
              role="tablist"
            >
              {(['product', 'stock'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={formTab === tab}
                  onClick={() => setFormTab(tab)}
                  style={
                    formTab === tab
                      ? { backgroundColor: t.card, color: t.ink }
                      : { color: t.muted }
                  }
                  className="rounded-full px-4 py-1.5 text-xs font-semibold transition-colors"
                >
                  {bn(language, tab === 'product' ? 'Product' : 'Stock')}
                </button>
              ))}
            </div>
          </div>

          {formTab === 'product' ? (
            <form
              className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-6"
              onInput={() => {
                createProductMutation.reset()
                setFeedback('')
                setFeedbackSubject('')
              }}
              onSubmit={(e: FormEvent) => {
                e.preventDefault()
                createProductMutation.mutate()
              }}
            >
              <label className="block sm:col-span-4">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Product name')}
                </span>
                <input
                  type="text"
                  required
                  pattern={REQUIRED_TEXT_PATTERN}
                  title={bn(language, REQUIRED_TEXT_TITLE)}
                  placeholder={bn(language, 'Product name')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                />
              </label>

              <label className="block sm:col-span-2">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'SKU')}
                </span>
                <input
                  type="text"
                  required
                  pattern={REQUIRED_TEXT_PATTERN}
                  title={bn(language, REQUIRED_TEXT_TITLE)}
                  placeholder={bn(language, 'SKU')}
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                />
              </label>

              <label className="block sm:col-span-2">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Category')}
                </span>
                <select
                  aria-label={bn(language, 'Product category')}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as 'goods' | 'service')}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                >
                  <option value="goods">{bn(language, 'Goods')}</option>
                  <option value="service">{bn(language, 'Service')}</option>
                </select>
              </label>

              <label className="block sm:col-span-2">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Unit type (e.g., pcs, kg)')}
                </span>
                <input
                  type="text"
                  required
                  pattern={REQUIRED_TEXT_PATTERN}
                  title={bn(language, REQUIRED_TEXT_TITLE)}
                  placeholder={bn(language, 'Unit type (e.g., pcs, kg)')}
                  list="inventory-unit-suggestions"
                  value={localizeUnit(language, unit)}
                  onChange={(e) => setUnit(normalizeUnitInput(language, e.target.value))}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                />
                <datalist id="inventory-unit-suggestions">
                  {['pcs', 'kg', 'g', 'liter', 'ml', 'box', 'pack', 'bottle', 'dozen'].map((suggestion) => (
                    <option key={suggestion} value={localizeUnit(language, suggestion)} />
                  ))}
                </datalist>
              </label>

              <label className="block sm:col-span-2">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Low-Stock Alert Limit')}
                </span>
                <LocalizedNumberInput
                  required
                  min="0"
                  step="1"
                  placeholder={bn(language, 'Low-Stock Alert Limit')}
                  value={reorderLevel}
                  onValueChange={setReorderLevel}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm tabular-nums focus:outline-none"
                />
              </label>

              <label className="block sm:col-span-3">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Customer selling price')}
                </span>
                <LocalizedNumberInput
                  required
                  min="0"
                  step="0.01"
                  placeholder={bn(language, 'Customer selling price')}
                  value={salePrice}
                  onValueChange={setSalePrice}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm tabular-nums focus:outline-none"
                />
              </label>

              <label className="block sm:col-span-3">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Default supplier cost')}
                </span>
                <LocalizedNumberInput
                  required
                  min="0"
                  step="0.01"
                  placeholder={bn(language, 'Default supplier cost')}
                  value={avgCost}
                  onValueChange={setAvgCost}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm tabular-nums focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 sm:col-span-6">
                <p style={{ color: t.muted }} className="text-xs">
                  {salePrice && avgCost && Number(salePrice) > 0
                    ? `${bn(language, 'Estimated margin')}: ${formatNumber(((Number(salePrice) - Number(avgCost)) / Number(salePrice)) * 100, language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
                    : bn(language, 'Margin is calculated from selling price and cost.')}
                </p>
                <button
                  type="submit"
                  disabled={createProductMutation.isPending}
                  style={{ backgroundColor: t.accent, color: t.accentInk }}
                  className="rounded-full px-5 py-2.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  {createProductMutation.isPending ? bn(language, 'Adding...') : bn(language, 'Add product')}
                </button>
              </div>

              {createProductMutation.isError && (
                <p role="alert" className="text-xs text-red-500 sm:col-span-6">
                  {bn(language, createProductMutation.error.message)}
                </p>
              )}
            </form>
          ) : (
            <form
              className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2"
              onInput={() => openingStockMutation.reset()}
              onSubmit={(e: FormEvent) => {
                e.preventDefault()
                openingStockMutation.mutate()
              }}
            >
              <label className="block sm:col-span-2">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Product')}
                </span>
                <select
                  required
                  value={stockProdId}
                  onChange={(e) => setStockProdId(e.target.value)}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                >
                  <option value="">{bn(language, 'Select product...')}</option>
                  {trackedProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {localizeDigits(p.name, language)} ({localizeDigits(p.sku, language)})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Quantity on hand')}
                </span>
                <LocalizedNumberInput
                  required
                  min="0.0001"
                  step="any"
                  placeholder={bn(language, 'Quantity on hand')}
                  value={openingQty}
                  onValueChange={setOpeningQty}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm tabular-nums focus:outline-none"
                />
              </label>

              <label className="block">
                <span style={{ color: t.muted }} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider">
                  {bn(language, 'Supplier purchase cost (per unit)')}
                </span>
                <LocalizedNumberInput
                  required
                  min="0"
                  step="0.01"
                  placeholder={bn(language, 'Supplier purchase cost (per unit)')}
                  value={openingCost}
                  onValueChange={setOpeningCost}
                  style={inputStyle}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm tabular-nums focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 sm:col-span-2">
                <p style={{ color: t.muted }} className="text-xs" role="status">
                  {openingQty && openingCost
                    ? `${bn(language, 'Adds')} ${formatMoney(Number(openingQty) * Number(openingCost), currency, language)} ${bn(language, 'to stock value')}`
                    : bn(language, 'Costs blend into the weighted average.')}
                </p>
                <button
                  type="submit"
                  disabled={openingStockMutation.isPending}
                  style={{ backgroundColor: t.accent, color: t.accentInk }}
                  className="rounded-full px-5 py-2.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  {openingStockMutation.isPending ? bn(language, 'Saving...') : bn(language, 'Add to Inventory')}
                </button>
              </div>

              {openingStockMutation.isError && (
                <p role="alert" className="text-xs text-red-500 sm:col-span-2">
                  {bn(language, openingStockMutation.error.message)}
                </p>
              )}
            </form>
          )}
        </section>
      </div>

      {/* Bottom Inventory Table Panel */}
      <section
        style={{ backgroundColor: t.card, borderColor: t.border }}
        className="overflow-hidden rounded-3xl border"
      >
        <div
          style={{ borderColor: t.border }}
          className="flex flex-col gap-4 border-b p-6 lg:flex-row lg:items-center lg:justify-between"
        >
          <div>
            <h2 className="text-lg font-bold tracking-tight">{bn(language, 'Products')}</h2>
            <p style={{ color: t.muted }} className="mt-0.5 text-xs">
              {visibleRows.length} / {items.length} {bn(language, 'tracked items')}
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['low', 'Low stock'],
                  ['slow', 'Slow capital'],
                  ['healthy', 'Healthy'],
                ] as const
              ).map(([key, label]) => {
                const active = statusFilter === key
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(key)}
                    style={
                      active
                        ? { backgroundColor: t.accent, borderColor: t.accent, color: t.accentInk }
                        : { borderColor: t.border, color: t.muted }
                    }
                    className="rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors"
                  >
                    {bn(language, label)}
                  </button>
                )
              })}
            </div>

            <div className="relative">
              <span
                style={{ color: t.muted }}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              >
                <ActionIcon name="search" />
              </span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={bn(language, 'Filter products...')}
                style={inputStyle}
                className="w-full sm:w-52 rounded-full border py-1.5 pl-9 pr-4 text-xs focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead
              style={{ borderColor: t.border, color: t.muted }}
              className="border-b text-[11px] font-semibold uppercase tracking-wider"
            >
              <tr>
                <th className="px-6 py-3">{bn(language, 'Product / SKU')}</th>
                <th className="px-4 py-3 text-right">{bn(language, 'Qty on hand')}</th>
                <th className="px-4 py-3 text-right">{bn(language, 'Avg. supplier cost')}</th>
                <th className="px-4 py-3 text-right">{bn(language, 'Total value')}</th>
                <th className="px-4 py-3 text-right">{bn(language, 'Avg. daily sales')}</th>
                <th className="px-4 py-3 text-right">{bn(language, 'Est. days left')}</th>
                <th className="px-4 py-3 text-right">{bn(language, 'Status')}</th>
                <th className="px-6 py-3 text-right">{bn(language, 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: t.border }}>
              {visibleRows.map((item) => {
                const prod = productById.get(item.product_id)
                return (
                  <tr
                    key={item.product_id}
                    style={{ borderColor: t.border }}
                    className="transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                  >
                    <td className="px-6 py-3.5">
                      <p className="font-semibold">{localizeDigits(item.name, language)}</p>
                      <p style={{ color: t.muted }} className="text-xs">
                        {localizeDigits(item.sku, language)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {formatQty(item.on_hand_qty, language)} {localizeUnit(language, item.unit)}
                    </td>
                    <td style={{ color: t.muted }} className="px-4 py-3.5 text-right tabular-nums">
                      {formatMoney(item.avg_cost, currency, language)}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums font-semibold">
                      {formatMoney(item.stock_value, currency, language)}
                    </td>
                    <td style={{ color: t.muted }} className="px-4 py-3.5 text-right tabular-nums">
                      {formatQty(item.daily_velocity, language)}/{language === 'bn' ? bn(language, 'per day') : 'd'}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {item.days_of_stock ? `${formatQty(item.days_of_stock, language)} ${bn(language, 'days')}` : bn(language, 'No sales')}
                    </td>
                    <td className="px-4 py-3.5 text-right space-x-1">
                      {item.slow_stock && (
                        <span className="inline-block rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                          {bn(language, 'Slow capital')}
                        </span>
                      )}
                      {item.low_stock && (
                        <span className="inline-block rounded-full border border-red-500/35 bg-red-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-300">
                          {bn(language, 'Low stock')}
                        </span>
                      )}
                      {!item.slow_stock && !item.low_stock && (
                        <span className="inline-block rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {bn(language, 'Healthy')}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      {prod ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(prod)
                              setEditForm({
                                name: prod.name,
                                sku: prod.sku,
                                kind: prod.kind,
                                unit: prod.unit,
                                track_inventory: prod.track_inventory,
                                reorder_level: prod.reorder_level,
                                sale_price: prod.sale_price,
                                avg_cost: prod.avg_cost,
                                expiry_date: prod.expiry_date,
                              })
                              editProductMutation.reset()
                            }}
                            style={{ color: t.accent }}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium hover:opacity-80"
                            aria-label={`${bn(language, 'Edit')} ${item.name}`}
                          >
                            <ActionIcon name="edit" />
                            <span>{bn(language, 'Edit')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeletingProduct(prod)
                              deleteProductMutation.reset()
                            }}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-500 hover:bg-red-500/10"
                            aria-label={`${bn(language, 'Delete')} ${item.name}`}
                          >
                            <ActionIcon name="delete" />
                            <span>{bn(language, 'Delete')}</span>
                          </button>
                        </div>
                      ) : (
                        <span style={{ color: t.muted }} className="text-xs">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ color: t.muted }} className="py-10 text-center text-sm">
                    {items.length === 0
                      ? bn(language, 'No tracked products yet. Add a product above to get started.')
                      : bn(language, 'No products match your filter.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {untrackedProducts.length > 0 && (
          <div
            style={{ borderColor: t.border }}
            className="flex flex-wrap items-center gap-2 border-t px-6 py-3 text-xs"
          >
            <span style={{ color: t.muted }} className="font-medium">
              {bn(language, 'Services (not stock-tracked):')}
            </span>
            {untrackedProducts.map((s) => (
              <span
                key={s.id}
                style={{ borderColor: t.border, color: t.muted }}
                className="rounded-full border px-2.5 py-0.5"
              >
                {localizeDigits(s.name, language)} ({localizeDigits(s.sku, language)})
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Edit Product Modal */}
      {editingProduct &&
        editForm &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
            <section
              role="dialog"
              aria-modal="true"
              style={{ backgroundColor: t.card, borderColor: t.border, color: t.ink }}
              className="w-full max-w-lg rounded-3xl border p-6 shadow-2xl"
            >
              <h2 className="text-lg font-bold">{bn(language, 'Edit product')}: {localizeDigits(editingProduct.name, language)}</h2>
              <form
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  editProductMutation.mutate({
                    productId: editingProduct.id,
                    payload: editForm,
                  })
                }}
              >
                <label className="block sm:col-span-2 text-xs">
                  <span style={{ color: t.muted }} className="block mb-1 font-medium">
                    {bn(language, 'Product name')}
                  </span>
                  <input
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    style={inputStyle}
                    className="w-full rounded-xl border px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-xs">
                  <span style={{ color: t.muted }} className="block mb-1 font-medium">
                    {bn(language, 'SKU')}
                  </span>
                  <input
                    type="text"
                    required
                    value={editForm.sku}
                    onChange={(e) => setEditForm({ ...editForm, sku: e.target.value })}
                    style={inputStyle}
                    className="w-full rounded-xl border px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-xs">
                  <span style={{ color: t.muted }} className="block mb-1 font-medium">
                    {bn(language, 'Unit type')}
                  </span>
                  <input
                    type="text"
                    required
                    list="inventory-edit-unit-suggestions"
                    value={localizeUnit(language, editForm.unit)}
                    onChange={(e) => setEditForm({ ...editForm, unit: normalizeUnitInput(language, e.target.value) })}
                    style={inputStyle}
                    className="w-full rounded-xl border px-3 py-2 text-sm"
                  />
                  <datalist id="inventory-edit-unit-suggestions">
                    {['pcs', 'kg', 'g', 'liter', 'ml', 'box', 'pack', 'bottle', 'dozen'].map((suggestion) => (
                      <option key={suggestion} value={localizeUnit(language, suggestion)} />
                    ))}
                  </datalist>
                </label>
                <label className="block text-xs">
                  <span style={{ color: t.muted }} className="block mb-1 font-medium">
                    {bn(language, 'Customer selling price')}
                  </span>
                  <LocalizedNumberInput
                    required
                    min="0"
                    step="0.01"
                    value={editForm.sale_price}
                    onValueChange={(value) => setEditForm({ ...editForm, sale_price: value })}
                    style={inputStyle}
                    className="w-full rounded-xl border px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs">
                  <span style={{ color: t.muted }} className="block mb-1 font-medium">
                    {bn(language, 'Low-Stock Alert Limit')}
                  </span>
                  <LocalizedNumberInput
                    required
                    min="0"
                    step="1"
                    value={editForm.reorder_level}
                    onValueChange={(value) => setEditForm({ ...editForm, reorder_level: value })}
                    style={inputStyle}
                    className="w-full rounded-xl border px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                {editProductMutation.isError && (
                  <p className="text-xs text-red-500 sm:col-span-2">
                    {bn(language, editProductMutation.error.message)}
                  </p>
                )}
                <div className="flex justify-end gap-2 pt-3 sm:col-span-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(null)
                      setEditForm(null)
                    }}
                    style={{ borderColor: t.border, color: t.muted }}
                    className="rounded-full border px-4 py-2 text-xs font-medium"
                  >
                    {bn(language, 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={editProductMutation.isPending}
                    style={{ backgroundColor: t.accent, color: t.accentInk }}
                    className="rounded-full px-5 py-2 text-xs font-semibold"
                  >
                    {editProductMutation.isPending ? bn(language, 'Saving...') : bn(language, 'Save changes')}
                  </button>
                </div>
              </form>
            </section>
          </div>,
          document.body,
        )}

      {/* Delete Product Modal */}
      {deletingProduct &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
            <section
              role="alertdialog"
              aria-modal="true"
              style={{ backgroundColor: t.card, borderColor: t.border, color: t.ink }}
              className="w-full max-w-md rounded-3xl border p-6 shadow-2xl"
            >
              <h2 className="text-lg font-bold">{bn(language, 'Delete product')}: {localizeDigits(deletingProduct.name, language)}?</h2>
              <p style={{ color: t.muted }} className="mt-2 text-xs leading-relaxed">
                {bn(language, 'This removes the product from your catalog. Products linked to existing ledger transactions cannot be deleted.')}
              </p>
              {deleteProductMutation.isError && (
                <p className="mt-3 text-xs text-red-500">{bn(language, deleteProductMutation.error.message)}</p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeletingProduct(null)}
                  style={{ borderColor: t.border, color: t.muted }}
                  className="rounded-full border px-4 py-2 text-xs font-medium"
                >
                  {bn(language, 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={deleteProductMutation.isPending}
                  onClick={() => deleteProductMutation.mutate(deletingProduct)}
                  className="rounded-full bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  {deleteProductMutation.isPending ? bn(language, 'Deleting...') : bn(language, 'Delete')}
                </button>
              </div>
            </section>
          </div>,
          document.body,
        )}
    </div>
  )
}
