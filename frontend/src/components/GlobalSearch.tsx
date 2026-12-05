import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, formatDate, formatMoney, formatNumber, formatQty, localizeDigits } from '../api'
import type { BusinessOut } from '../types'
import { bn, localizeUnit, localizeUnitText, useAppLanguage } from './LanguageContext'

interface GlobalSearchProps {
  business: BusinessOut
}

interface SearchResult {
  category: string
  label: string
  detail: string
  href: string
}

const PAGE_RESULTS: SearchResult[] = [
  { category: 'Pages', label: 'Dashboard', detail: 'Cash position, forecasts, and business overview', href: '#/dashboard' },
  { category: 'Pages', label: 'Ledger', detail: 'Sales, purchases, expenses, and payments', href: '#/ledger' },
  { category: 'Pages', label: 'Parties', detail: 'Customers and suppliers', href: '#/parties' },
  { category: 'Pages', label: 'Inventory', detail: 'Products, stock levels, and valuation', href: '#/inventory' },
  { category: 'Pages', label: 'AI Advisor', detail: 'Ask about your business records', href: '#/advisor' },
  { category: 'Pages', label: 'Scenario Lab', detail: 'Compare cash-flow scenarios', href: '#/scenarios' },
  { category: 'Pages', label: 'Business Profile', detail: 'Business information and preferences', href: '#/profile' },
]

const QUICK_ACTIONS: SearchResult[] = [
  { category: 'Quick actions', label: 'Record Sale', detail: 'Open the Ledger sale form', href: '#/ledger?type=sale' },
  { category: 'Quick actions', label: 'Record Purchase', detail: 'Open the Ledger purchase form', href: '#/ledger?type=purchase' },
  { category: 'Quick actions', label: 'Record Expense', detail: 'Open the Ledger expense form', href: '#/ledger?type=expense' },
  { category: 'Quick actions', label: 'Add Product', detail: 'Open Inventory product entry', href: '#/inventory?action=add-product' },
  { category: 'Quick actions', label: 'Add Customer', detail: 'Open the customer form', href: '#/parties?kind=customer' },
  { category: 'Quick actions', label: 'Add Supplier', detail: 'Open the supplier form', href: '#/parties?kind=supplier' },
]

function isMatch(query: string, haystack: string) {
  if (!query) return true
  const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const searchable = haystack.toLocaleLowerCase()
  return terms.every((term) => searchable.includes(term))
}

function SearchGlyph({ kind = 'search' }: { kind?: 'search' | 'page' | 'money' | 'person' | 'product' | 'action' }) {
  const shared = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const }
  switch (kind) {
    case 'page': return <svg {...shared}><rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>
    case 'money': return <svg {...shared}><path d="M4 7.5h16v12H4zM7 7.5V5a2 2 0 0 1 2-2h10"/><circle cx="12" cy="13.5" r="2.5"/></svg>
    case 'person': return <svg {...shared}><circle cx="9" cy="8" r="3"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0m2-9h4m-2-2 2 2-2 2m-2 3h3"/></svg>
    case 'product': return <svg {...shared}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.5 7.5 7.5 4 7.5-4M12 12v8.5"/></svg>
    case 'action': return <svg {...shared}><path d="M12 4v16m-8-8h16"/></svg>
    default: return <svg {...shared}><circle cx="10.8" cy="10.8" r="6.6"/><path d="m16 16 4.2 4.2"/></svg>
  }
}

function categoryIcon(category: string): 'page' | 'money' | 'person' | 'product' | 'action' {
  if (category === 'Pages') return 'page'
  if (category === 'Financial records') return 'money'
  if (category === 'Customers' || category === 'Suppliers' || category === 'Businesses') return 'person'
  if (category === 'Inventory') return 'product'
  if (category === 'Advisor history') return 'page'
  return 'action'
}

export function GlobalSearch({ business }: GlobalSearchProps) {
  const { language } = useAppLanguage()
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const searchRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLInputElement>(null)
  const resultRefs = useRef<Array<HTMLButtonElement | null>>([])

  const transactionsQuery = useQuery({
    queryKey: ['global-search', 'transactions'],
    queryFn: () => api.listTransactions(),
    enabled: isOpen && Boolean(query.trim()),
    staleTime: 45_000,
    retry: false,
  })
  const customersQuery = useQuery({ queryKey: ['customers'], queryFn: api.listCustomers, enabled: isOpen && Boolean(query.trim()), staleTime: 45_000, retry: false })
  const suppliersQuery = useQuery({ queryKey: ['suppliers'], queryFn: api.listSuppliers, enabled: isOpen && Boolean(query.trim()), staleTime: 45_000, retry: false })
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: api.listProducts, enabled: isOpen && Boolean(query.trim()), staleTime: 45_000, retry: false })
  const inventoryQuery = useQuery({ queryKey: ['inventory'], queryFn: api.getInventory, enabled: isOpen && Boolean(query.trim()), staleTime: 45_000, retry: false })
  const advisorHistoryQuery = useQuery({ queryKey: ['advisor-history'], queryFn: api.getAdvisorHistory, enabled: isOpen && Boolean(query.trim()), staleTime: 45_000, retry: false })

  const closeSearch = () => {
    setIsOpen(false)
  }

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setIsOpen(true)
      } else if (isOpen && event.key === 'Escape') {
        event.preventDefault()
        closeSearch()
      }
    }
    window.addEventListener('keydown', onGlobalKeyDown)
    return () => window.removeEventListener('keydown', onGlobalKeyDown)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const frame = window.requestAnimationFrame(() => triggerRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [isOpen])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) closeSearch()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [])

  const results = useMemo(() => {
    const normalized = query.trim()
    const pages = PAGE_RESULTS.filter((item) =>
      isMatch(normalized, `${item.label} ${item.detail} ${bn(language, item.label)} ${bn(language, item.detail)}`),
    )
    const productNames = new Map((productsQuery.data ?? []).map((product) => [product.id, `${product.name} ${product.sku}`]))
    const transactions = (transactionsQuery.data ?? [])
      .filter((item) => {
        const productLabels = item.items.map((line) => productNames.get(line.product_id ?? '') ?? line.product_id ?? '').join(' ')
        return isMatch(normalized, `${item.id} ${item.type} ${item.date} ${item.due_date ?? ''} ${item.total} ${item.amount_paid} ${item.balance_due} ${item.notes ?? ''} ${productLabels} ${item.status}`)
      })
      .slice(0, 5)
      .map((item) => ({
        category: 'Financial records',
        label: `${bn(language, item.type.replaceAll('_', ' '))} · ${formatDate(item.date, language, { day: '2-digit', month: '2-digit', year: 'numeric' })}`,
        detail: `${formatMoney(item.total, business.currency, language)}${item.notes ? ` · ${localizeUnitText(language, localizeDigits(item.notes, language))}` : ` · ${formatNumber(item.items.length, language)} ${bn(language, 'item(s)')}`}`,
        href: '#/ledger',
      }))
    const customers = (customersQuery.data ?? [])
      .filter((person) => isMatch(normalized, `${person.name} ${person.phone ?? ''}`))
      .slice(0, 5)
      .map((person) => ({ category: 'Customers', label: localizeDigits(person.name, language), detail: person.phone ? localizeDigits(person.phone, language) : bn(language, 'Customer record'), href: '#/parties' }))
    const suppliers = (suppliersQuery.data ?? [])
      .filter((person) => isMatch(normalized, `${person.name} ${person.phone ?? ''}`))
      .slice(0, 5)
      .map((person) => ({ category: 'Suppliers', label: localizeDigits(person.name, language), detail: person.phone ? localizeDigits(person.phone, language) : bn(language, 'Supplier record'), href: '#/parties' }))
    const stockByProduct = new Map((inventoryQuery.data?.items ?? []).map((item) => [item.product_id, item]))
    const products = (productsQuery.data ?? [])
      .filter((product) => {
        const stock = stockByProduct.get(product.id)
        const textMatch = isMatch(normalized, `${product.name} ${product.sku} ${product.id} ${product.kind} ${product.unit}`)
        const stockFlagMatch = normalized.toLocaleLowerCase().includes('low') && Boolean(stock?.low_stock)
          || normalized.toLocaleLowerCase().includes('slow') && Boolean(stock?.slow_stock)
        return textMatch || stockFlagMatch
      })
      .slice(0, 6)
      .map((product) => {
        const stock = stockByProduct.get(product.id)
        const stockDetails = stock
          ? `${bn(language, stock.low_stock ? 'Low stock' : stock.slow_stock ? 'Slow stock' : 'On hand')}${stock.low_stock || stock.slow_stock ? '' : ` · ${formatQty(stock.on_hand_qty, language)} ${localizeUnit(language, stock.unit)}`} · SKU ${localizeDigits(product.sku, language)}`
          : `SKU ${product.sku} · ${product.kind}`
        return { category: 'Inventory', label: localizeDigits(product.name, language), detail: localizeUnitText(language, localizeDigits(stockDetails, language)), href: '#/inventory' }
      })
    const businessResult = isMatch(normalized, `${business.name} ${business.vertical} ${business.currency}`)
      ? [{ category: 'Businesses', label: localizeDigits(business.name, language), detail: `${bn(language, business.vertical)} · ${business.currency}`, href: '#/profile' }]
      : []
    const advisorHistory = (advisorHistoryQuery.data ?? [])
      .filter((log) => isMatch(normalized, `${log.question} ${log.answer} ${log.created_at}`))
      .slice(0, 4)
      .map((log) => ({ category: 'Advisor history', label: localizeUnitText(language, localizeDigits(log.question, language)), detail: formatDate(log.created_at.slice(0, 10), language, { day: '2-digit', month: '2-digit', year: 'numeric' }), href: '#/advisor' }))
    const actions = QUICK_ACTIONS.filter((item) =>
      isMatch(normalized, `${item.label} ${item.detail} ${bn(language, item.label)} ${bn(language, item.detail)}`),
    )
    if (!normalized) return [...pages, ...actions]
    return [...pages, ...transactions, ...customers, ...suppliers, ...businessResult, ...products, ...advisorHistory, ...actions]
  }, [query, language, transactionsQuery.data, customersQuery.data, suppliersQuery.data, productsQuery.data, inventoryQuery.data, advisorHistoryQuery.data, business])

  useEffect(() => {
    resultRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  const groupedResults = useMemo(() => {
    const groups = new Map<string, SearchResult[]>()
    results.forEach((result) => groups.set(result.category, [...(groups.get(result.category) ?? []), result]))
    return [...groups.entries()]
  }, [results])

  const selectResult = (result: SearchResult) => {
    const target = result.href
    closeSearch()
    if (window.location.hash !== target) window.location.hash = target
    else window.dispatchEvent(new Event('hashchange'))
  }

  const isRecordsLoading = isOpen && [transactionsQuery, customersQuery, suppliersQuery, productsQuery, inventoryQuery, advisorHistoryQuery]
    .some((item) => item.isLoading) && Boolean(query.trim())
  const hasRecordError = [transactionsQuery, customersQuery, suppliersQuery, productsQuery, inventoryQuery, advisorHistoryQuery]
    .some((item) => item.isError) && Boolean(query.trim())
  let resultOffset = 0

  return (
    <div className={`cp-global-search ${isOpen ? 'cp-global-search-open' : ''}`} ref={searchRef}>
      <div className="cp-global-search-control">
        <SearchGlyph />
        <input
          ref={triggerRef}
          type="search"
          value={query}
          onFocus={() => setIsOpen(true)}
          onClick={() => setIsOpen(true)}
          onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); setIsOpen(true) }}
          placeholder={bn(language, 'Search anything...')}
          aria-label={bn(language, 'Search CashPilot records and pages')}
          style={{ background: 'transparent', border: 'none', boxShadow: 'none', outline: 'none' }}
          aria-expanded={Boolean(isOpen && query.trim())}
          aria-controls="cp-search-results"
          aria-activedescendant={isOpen && query.trim() && results.length ? `cp-search-result-${activeIndex}` : undefined}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              closeSearch()
              triggerRef.current?.blur()
            } else if (event.key === 'ArrowDown' && results.length) {
              event.preventDefault()
              setActiveIndex((index) => (index + 1) % results.length)
            } else if (event.key === 'ArrowUp' && results.length) {
              event.preventDefault()
              setActiveIndex((index) => (index - 1 + results.length) % results.length)
            } else if (event.key === 'Enter' && isOpen && query.trim() && results[activeIndex]) {
              event.preventDefault()
              selectResult(results[activeIndex])
            }
          }}
        />
        {query && <button type="button" className="cp-search-clear" onClick={() => { setQuery(''); setActiveIndex(0); triggerRef.current?.focus() }} aria-label={bn(language, 'Clear search')}>×</button>}
        <button
          type="button"
          className="cp-btn cp-global-search-mobile"
          aria-label={bn(language, 'Search CashPilot')}
          onClick={() => { setIsOpen(true); window.requestAnimationFrame(() => triggerRef.current?.focus()) }}
        >
          <SearchGlyph />
        </button>
      </div>

      {isOpen && query.trim() && (
        <section className="cp-search-dropdown" aria-label={bn(language, 'Search results')}>
          <div id="cp-search-results" className="cp-search-results" role="listbox" aria-label={bn(language, 'Search results')}>
            {isRecordsLoading && <p className="cp-search-status">{bn(language, 'Loading your workspace records…')}</p>}
            {hasRecordError && <p className="cp-search-status">{bn(language, 'Some workspace records could not be loaded. Available pages and results are still searchable.')}</p>}
            {groupedResults.map(([category, items]) => {
              const startIndex = resultOffset
              resultOffset += items.length
              return (
                <div className="cp-search-group" key={category} role="group" aria-labelledby={`cp-search-group-${category.replaceAll(' ', '-')}`}>
                  <h3 id={`cp-search-group-${category.replaceAll(' ', '-')}`}>{bn(language, category)}</h3>
                  {items.map((result, itemIndex) => {
                    const flatIndex = startIndex + itemIndex
                    return (
                      <button
                        key={`${category}-${result.label}-${result.href}`}
                        id={`cp-search-result-${flatIndex}`}
                        ref={(node) => { resultRefs.current[flatIndex] = node }}
                        type="button"
                        role="option"
                        aria-selected={activeIndex === flatIndex}
                        className={`cp-search-result ${activeIndex === flatIndex ? 'cp-search-result-active' : ''}`}
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={() => selectResult(result)}
                      >
                        <span className="cp-search-result-icon"><SearchGlyph kind={categoryIcon(category)} /></span>
                        <span className="cp-search-result-copy"><span>{localizeUnitText(language, bn(language, result.label))}</span><small>{localizeUnitText(language, bn(language, result.detail))}</small></span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
            {!isRecordsLoading && results.length === 0 && (
              <p className="cp-search-status">{bn(language, 'No matching pages or records. Try another name, date, SKU, or transaction type.')}</p>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
