import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ContentAreaBackdrop } from '../components/ContentAreaBackdrop'
import { api, formatDate, formatMoney, formatNumber, formatQty, localizeDigits, newIdempotencyKey } from '../api'
import type { BusinessOut, TransactionOut } from '../types'
import { normalizeText } from '../validation'
import { bn, localizeUnitText, useAppLanguage } from '../components/LanguageContext'
import { LocalizedDateInput } from '../components/LocalizedDateInput'
import { LocalizedNumberInput } from '../components/LocalizedNumberInput'

interface LedgerPageProps {
  business: BusinessOut
}

function getTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function LedgerPage({ business }: LedgerPageProps) {
  const { language } = useAppLanguage()
  const queryClient = useQueryClient()

  const [filterType, setFilterType] = useState<string>('')
  const [unpaidOnly, setUnpaidOnly] = useState(false)

  // New transaction state
  const [txType, setTxType] = useState<'sale' | 'purchase' | 'expense'>('sale')
  const [partyId, setPartyId] = useState<string>('')
  const [productId, setProductId] = useState<string>('')
  const [qty, setQty] = useState('1')
  const [unitPrice, setUnitPrice] = useState('')
  const [expenseAmount, setExpenseAmount] = useState('')
  const [discount, setDiscount] = useState('0')
  const [paidAmount, setPaidAmount] = useState('0')
  const [txDate, setTxDate] = useState(getTodayIso)
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')

  useEffect(() => {
    const applySearchAction = () => {
      const query = window.location.hash.split('?')[1]
      const requestedType = new URLSearchParams(query).get('type')
      if (requestedType === 'sale' || requestedType === 'purchase' || requestedType === 'expense') {
        setTxType(requestedType)
        window.requestAnimationFrame(() => document.querySelector('.cp-ledger-entry-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      }
    }
    applySearchAction()
    window.addEventListener('hashchange', applySearchAction)
    return () => window.removeEventListener('hashchange', applySearchAction)
  }, [])

  // Opening cash modal
  const [showOpeningCash, setShowOpeningCash] = useState(false)
  const [openingCashAmount, setOpeningCashAmount] = useState('0')
  const [openingCashDate, setOpeningCashDate] = useState(getTodayIso)

  // Payment modal
  const [payingTx, setPayingTx] = useState<TransactionOut | null>(null)
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentDate, setPaymentDate] = useState(getTodayIso)
  const [paymentNote, setPaymentNote] = useState('')

  useEffect(() => {
    if (!showOpeningCash) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [showOpeningCash])

  const txQuery = useQuery({
    queryKey: ['transactions', filterType, unpaidOnly],
    queryFn: () =>
      api.listTransactions({
        type: filterType || undefined,
        unpaidOnly,
      }),
  })
  const customersQuery = useQuery({ queryKey: ['customers'], queryFn: api.listCustomers })
  const suppliersQuery = useQuery({ queryKey: ['suppliers'], queryFn: api.listSuppliers })
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: api.listProducts })
  const todayIso = getTodayIso()
  const missingProducts = productsQuery.data !== undefined && productsQuery.data.length === 0
  const missingSuppliers =
    txType === 'purchase' && suppliersQuery.data !== undefined && suppliersQuery.data.length === 0

  const createTxMutation = useMutation({
    mutationFn: () => {
      if (txDate < todayIso) {
        throw new Error('Transaction date must be today or an upcoming date.')
      }
      return api.createTransaction({
        type: txType,
        customer_id: txType === 'sale' && partyId ? partyId : null,
        supplier_id: txType === 'purchase' && partyId ? partyId : null,
        date: txDate,
        due_date: txType !== 'expense' && dueDate ? dueDate : null,
        discount,
        paid_amount: paidAmount || '0',
        expense_amount: txType === 'expense' ? expenseAmount : null,
        idempotency_key: newIdempotencyKey('tx'),
        notes: normalizeText(notes) || null,
        items:
          txType === 'expense'
            ? []
            : [
                {
                  product_id: productId || null,
                  qty,
                  unit_price: unitPrice ? unitPrice : null,
                },
              ],
      })
    },
    onSuccess: () => {
      setNotes('')
      setUnitPrice('')
      setExpenseAmount('')
      setDueDate('')
      void queryClient.invalidateQueries()
    },
  })

  const openingCashMutation = useMutation({
    mutationFn: () => {
      if (openingCashDate < todayIso) {
        throw new Error('Opening cash date must be today or an upcoming date.')
      }
      return api.setOpeningCash({
        amount: openingCashAmount,
        date: openingCashDate,
      })
    },
    onSuccess: () => {
      setShowOpeningCash(false)
      void queryClient.invalidateQueries()
    },
  })

  const paymentMutation = useMutation({
    mutationFn: () => {
      if (!payingTx) throw new Error('No transaction selected')
      if (paymentDate < todayIso) {
        throw new Error('Payment date must be today or an upcoming date.')
      }
      return api.recordPayment(payingTx.id, {
        amount: paymentAmount,
        date: paymentDate,
        idempotency_key: newIdempotencyKey('pay'),
        note: normalizeText(paymentNote) || undefined,
      })
    },
    onSuccess: () => {
      setPayingTx(null)
      setPaymentAmount('')
      setPaymentNote('')
      void queryClient.invalidateQueries()
    },
  })

  return (
    <div className="cp-ledger-page space-y-6 cp-enter">
      {/* Header + Opening Cash */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="cp-eyebrow-text flex items-center gap-2 text-xs font-medium">
            <span className="cp-eyebrow-line" />
            <span className="uppercase tracking-[0.18em]">{bn(language, 'Transactions')}</span>
          </div>
          <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {bn(language, 'Transactions')}
          </h1>
          <p className="text-sm text-slate-500">
            {bn(language, 'Post sales, purchases, expenses, and partial payments with server-verified balances.')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowOpeningCash(true)}
          className="cp-btn min-h-[40px] px-4 py-2 rounded-xl glass-panel text-sm font-medium text-[#0d7480] hover:text-[#0a5c66]"
        >
          {bn(language, 'Set opening cash')}
        </button>
      </div>
      {openingCashMutation.isSuccess && <p role="status" className="text-xs text-emerald-700">{bn(language, 'Opening cash saved.')}</p>}
      {paymentMutation.isSuccess && <p role="status" className="text-xs text-emerald-700">{bn(language, 'Payment recorded successfully.')}</p>}

      {/* Create Transaction Form */}
      <section className="cp-ledger-entry-panel">
        <aside className={`cp-ledger-entry-summary cp-ledger-entry-summary--${txType}`} aria-label={bn(language, 'Active transaction mode', 'বর্তমান লেনদেনের ধরন')}>
          <div className="cp-ledger-entry-summary-top">
            <span className="cp-ledger-entry-live-dot" />
            <span>{bn(language, 'Live entry', 'নতুন লেনদেন')}</span>
          </div>
          <div className="cp-ledger-entry-orbit" aria-hidden="true">
            <span className="cp-ledger-entry-orbit-ring cp-ledger-entry-orbit-ring-outer" />
            <span className="cp-ledger-entry-orbit-ring cp-ledger-entry-orbit-ring-inner" />
            <span className="cp-ledger-entry-orbit-path">
              <span className="cp-ledger-entry-orbit-dot" />
            </span>
            <span className="cp-ledger-entry-orbit-path cp-ledger-entry-orbit-path-reverse">
              <span className="cp-ledger-entry-orbit-dot" />
            </span>
            <span className="cp-ledger-entry-orbit-core">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="12" r="6.5" />
                <circle cx="15" cy="12" r="6.5" />
                <path d="M9 9.5v5m-1.6-3.8H10m-1 2.6h1.7" />
              </svg>
            </span>
          </div>
          <div className="cp-ledger-entry-summary-copy">
            <span className="cp-ledger-entry-summary-kicker">{bn(language, 'Active mode', 'নির্বাচিত ধরন')}</span>
            <h2>{bn(
              language,
              txType === 'sale' ? 'Sale' : txType === 'purchase' ? 'Purchase' : 'Expense',
              txType === 'sale' ? 'বিক্রয়' : txType === 'purchase' ? 'ক্রয়' : 'খরচ',
            )}</h2>
            <p>{bn(language, 'Capture a sale, purchase, or expense.', 'বিক্রয়, ক্রয় বা খরচের তথ্য যোগ করুন।')}</p>
          </div>
        </aside>

        <div className="cp-ledger-entry-content">
          {txType !== 'expense' && (missingProducts || missingSuppliers) && (
            <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800">
              {missingProducts
                ? bn(language, 'No products found in Inventory yet. Add products in the Inventory tab first so they appear here.')
                : bn(language, 'No suppliers found in Parties yet. Add a supplier in the Parties tab to link purchases.')}
            </div>
          )}

          <div className="cp-ledger-entry-header flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="cp-ledger-entry-eyebrow">{bn(language, 'Transactions / New entry', 'লেনদেন / নতুন এন্ট্রি')}</div>
              <h2 className="text-xl font-semibold tracking-tight text-slate-900">{bn(language, 'Record entry')}</h2>
              <p className="mt-1 text-sm text-slate-500">{bn(language, 'Capture a sale, purchase, or expense.', 'বিক্রয়, ক্রয় বা খরচের তথ্য যোগ করুন।')}</p>
            </div>
            <div className="cp-ledger-entry-type-switch flex w-full rounded-full p-1 sm:w-auto">
              {(['sale', 'purchase', 'expense'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    if (t === txType) return
                    setTxType(t)
                    setPartyId('')
                    setProductId('')
                    setQty('1')
                    setUnitPrice('')
                    setExpenseAmount('')
                    setDiscount('0')
                    setPaidAmount('0')
                    setTxDate(getTodayIso())
                    setNotes('')
                    createTxMutation.reset()
                  }}
                  className={`cp-btn min-h-10 flex-1 rounded-full px-4 py-2 text-xs font-semibold capitalize sm:flex-none ${
                    txType === t ? 'cp-ledger-entry-type-active text-white' : 'text-slate-600'
                  }`}
                >
                  {bn(language, t === 'sale' ? 'Sales' : t === 'purchase' ? 'Purchases' : 'Expenses')}
                </button>
              ))}
            </div>
          </div>

          <form
            className="cp-ledger-entry-form"
            onInput={() => createTxMutation.reset()}
            onSubmit={(e) => {
              e.preventDefault()
              createTxMutation.mutate()
            }}
          >
            <div className="cp-ledger-entry-fields">
              <div className="cp-ledger-entry-details">
                <div className="cp-ledger-entry-section-label">
                  <span>01</span>
                  <span>{bn(language, 'Entry details', 'লেনদেনের বিবরণ')}</span>
                </div>
                {txType !== 'expense' && (
                  <>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">
                  {bn(language, txType === 'sale' ? 'Customer' : 'Supplier')}
                </span>
                <select
                  value={partyId}
                  onChange={(e) => setPartyId(e.target.value)}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                >
                  <option value="">
                    {bn(language, txType === 'sale' ? 'Walk-in / cash sale' : 'Select supplier')}
                  </option>
                  {(txType === 'sale' ? customersQuery.data : suppliersQuery.data)?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {localizeDigits(p.name, language)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="font-medium text-slate-700">{bn(language, 'Product')}</span>
                <select
                  required
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                >
                  <option value="">{bn(language, 'Select product...')}</option>
                  {productsQuery.data?.map((prod) => (
                    <option key={prod.id} value={prod.id}>
                      {localizeDigits(prod.name, language)} ({localizeDigits(prod.sku, language)})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="font-medium text-slate-700">{bn(language, 'Quantity')}</span>
                <LocalizedNumberInput
                  required
                  min="0.0001"
                  step="any"
                  value={qty}
                  onValueChange={setQty}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                />
              </label>

              <label className="block text-xs">
                <span className="font-medium text-slate-700">
                  {bn(language, 'Unit price (optional, defaults from catalog)')}
                </span>
                <LocalizedNumberInput
                  min="0"
                  step="0.01"
                  placeholder={bn(language, 'Default')}
                  value={unitPrice}
                  onValueChange={setUnitPrice}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                />
              </label>
                  </>
                )}

                {txType === 'expense' && (
                  <label className="block text-xs">
                    <span className="font-medium text-slate-700">
                      {bn(language, 'Expense amount')} ({business.currency})
                    </span>
                    <LocalizedNumberInput
                      required
                      min="0.01"
                      step="0.01"
                      value={expenseAmount}
                      onValueChange={setExpenseAmount}
                      className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                    />
                  </label>
                )}
              </div>

              <div className="cp-ledger-entry-settlement">
                <div className="cp-ledger-entry-settlement-mark" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="9" cy="12" r="6.5" />
                    <circle cx="15" cy="12" r="6.5" />
                    <path d="M9 9.5v5m-1.6-3.8H10m-1 2.6h1.7" />
                  </svg>
                </div>
                <div className="cp-ledger-entry-settlement-title">
                  <span className="cp-ledger-entry-section-label">
                    <span>02</span>
                    <span>{bn(language, 'Settlement', 'পরিশোধ')}</span>
                  </span>
                  <strong>{bn(language, 'Payment & schedule', 'পরিশোধ ও সময়সূচি')}</strong>
                </div>
                <div className={`cp-ledger-entry-settlement-fields${txType !== 'expense' ? ' cp-ledger-entry-settlement-fields--credit' : ''}`}>
                  <label className="block text-xs">
                    <span className="font-medium text-slate-700">{bn(language, 'Paid now')} ({business.currency})</span>
                    <LocalizedNumberInput
                      required
                      min="0"
                      step="0.01"
                      value={paidAmount}
                      onValueChange={setPaidAmount}
                      className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                    />
                  </label>

                  {txType !== 'expense' && (
                    <label className="block text-xs">
                      <span className="font-medium text-slate-700">{bn(language, 'Discount')} ({business.currency})</span>
                      <LocalizedNumberInput
                        min="0"
                        step="0.01"
                        value={discount}
                        onValueChange={setDiscount}
                        className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                      />
                    </label>
                  )}

                  <label className="block text-xs">
                    <span className="font-medium text-slate-700">{bn(language, 'Date')}</span>
                    <LocalizedDateInput
                      required
                      min={todayIso}
                      value={txDate}
                      onValueChange={setTxDate}
                      className="cp-input w-full rounded-xl px-3 py-2 text-sm"
                    />
                  </label>

                  {txType !== 'expense' && (
                    <label className="block text-xs">
                      <span className="font-medium text-slate-700">{bn(language, 'Due date', 'নির্ধারিত তারিখ')}</span>
                      <LocalizedDateInput
                        min={todayIso}
                        value={dueDate}
                        onValueChange={setDueDate}
                        className="cp-input w-full rounded-xl px-3 py-2 text-sm"
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="cp-ledger-entry-notes-submit">
                <label className="block min-w-0 text-xs">
                  <span className="font-medium text-slate-700">{bn(language, 'Notes')}</span>
                  <input
                    type="text"
                    placeholder={bn(language, 'Optional description')}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </label>

                <button
                  type="submit"
                  disabled={createTxMutation.isPending}
                  className="cp-btn cp-ledger-entry-submit"
                >
                  <span>{createTxMutation.isPending ? bn(language, 'Posting...') : bn(language, `Post ${txType}`)}</span>
                  <span className="cp-ledger-entry-submit-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m21 3-7.2 18-3.7-7.1L3 10.2 21 3Z" />
                      <path d="M10.1 13.9 15 9" />
                    </svg>
                  </span>
                </button>
              </div>
            </div>
          </form>

          {createTxMutation.isError && (
            <p className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5">
              {bn(language, createTxMutation.error.message)}
            </p>
          )}
          {createTxMutation.isSuccess && <p role="status" className="mt-3 text-xs text-emerald-700">{bn(language, `${txType === 'expense' ? 'Expense' : txType === 'purchase' ? 'Purchase' : 'Sale'} posted successfully.`)}</p>}
        </div>
      </section>

      {/* Transactions Table */}
      <section className="cp-ledger-history-panel glass-panel rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">{bn(language, 'Posted transactions')}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="cp-input rounded-xl px-3 py-1.5 text-xs"
            >
              <option value="">{bn(language, 'All types')}</option>
              <option value="sale">{bn(language, 'Sales')}</option>
              <option value="purchase">{bn(language, 'Purchases')}</option>
              <option value="expense">{bn(language, 'Expenses')}</option>
              <option value="sale_return">{bn(language, 'Sale returns')}</option>
              <option value="purchase_return">{bn(language, 'Purchase returns')}</option>
            </select>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 px-2">
              <input
                type="checkbox"
                checked={unpaidOnly}
                onChange={(e) => setUnpaidOnly(e.target.checked)}
                className="rounded border-slate-300"
              />
              {bn(language, 'Unpaid only')}
            </label>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-900/10 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2.5 pr-4">{bn(language, 'Date')}</th>
                <th className="py-2.5 pr-4">{bn(language, 'Type')}</th>
                <th className="py-2.5 pr-4">{bn(language, 'Notes / Items')}</th>
                <th className="py-2.5 pr-4 text-right">{bn(language, 'Total')}</th>
                <th className="py-2.5 pr-4 text-right">{bn(language, 'Paid')}</th>
                <th className="py-2.5 pr-4 text-right">{bn(language, 'Balance due')}</th>
                <th className="py-2.5 pr-4">{bn(language, 'Due date')}</th>
                <th className="py-2.5 text-right">{bn(language, 'Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/8">
              {txQuery.data?.map((tx) => {
                const unpaid = Number(tx.balance_due) > 0
                const canPay =
                  unpaid && (tx.type === 'sale' || tx.type === 'purchase' || tx.type === 'expense')
                return (
                  <tr key={tx.id} className="hover:bg-white/40">
                    <td className="py-3 pr-4 tabular-nums text-xs text-slate-600">{formatDate(tx.date, language, { day: '2-digit', month: '2-digit', year: 'numeric' })}</td>
                    <td className="py-3 pr-4">
                      <span className="inline-block px-2 py-0.5 rounded-md text-xs font-medium capitalize bg-slate-900/[0.06] text-slate-800">
                        {bn(language, tx.type.replace('_', ' '))}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-700 max-w-xs truncate">
                      {tx.notes ? localizeUnitText(language, localizeDigits(tx.notes, language)) : `${formatNumber(tx.items.length, language)} ${bn(language, 'item(s)')} · ${formatQty(tx.items[0]?.qty ?? '0', language)}`}
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums font-medium">
                      {formatMoney(tx.total, business.currency, language)}
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums text-slate-600">
                      {formatMoney(tx.amount_paid, business.currency, language)}
                    </td>
                    <td
                      className={`py-3 pr-4 text-right tabular-nums font-medium ${
                        unpaid ? 'text-amber-700' : 'text-slate-400'
                      }`}
                    >
                      {formatMoney(tx.balance_due, business.currency, language)}
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-500 tabular-nums">
                      {tx.due_date ? formatDate(tx.due_date, language, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'}
                    </td>
                    <td className="py-3 text-right">
                      {canPay && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayingTx(tx)
                            setPaymentAmount(String(Number(tx.balance_due)))
                          }}
                          className="cp-btn px-3 py-1 rounded-lg bg-[#0d7480] text-white text-xs font-medium hover:bg-[#0a5c66]"
                        >
                          {bn(language, 'Record payment')}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
              {txQuery.data?.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-sm text-slate-500">
                    No transactions recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Opening Cash Modal */}
      {showOpeningCash && <>
        <ContentAreaBackdrop variant="opening-cash" />
        {createPortal((
        <div
          className="cp-app-shell fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-transparent p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="opening-cash-title"
        >
          <div className="glass-panel cp-enter my-auto max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-2xl bg-white/90 p-6">
            <h3 id="opening-cash-title" className="text-base font-semibold text-slate-900">{bn(language, 'Set Opening Cash')}</h3>
            <p className="text-xs text-slate-500 mt-1">
              {bn(language, 'Upserts your business opening cash balance without double-counting.')}
            </p>
            <form
              className="mt-4 space-y-3"
              onInput={() => openingCashMutation.reset()}
              onSubmit={(e) => {
                e.preventDefault()
                openingCashMutation.mutate()
              }}
            >
              <label className="block text-xs">
                <span className="font-medium text-slate-700">{bn(language, 'Amount')} ({business.currency})</span>
                <LocalizedNumberInput
                  required
                  min="0"
                  step="0.01"
                  value={openingCashAmount}
                  onValueChange={setOpeningCashAmount}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">{bn(language, 'As of date')}</span>
                <LocalizedDateInput
                  required
                  min={todayIso}
                  value={openingCashDate}
                  onValueChange={setOpeningCashDate}
                  className="cp-input w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOpeningCash(false)}
                  className="cp-btn px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  {bn(language, 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={openingCashMutation.isPending}
                  className="cp-btn px-4 py-1.5 rounded-xl bg-[#0d7480] text-white text-xs font-medium"
                >
                  {bn(language, 'Save opening cash')}
                </button>
              </div>
            </form>
            {openingCashMutation.isError && <p role="alert" className="mt-3 text-xs text-red-700">{bn(language, openingCashMutation.error.message)}</p>}
          </div>
        </div>
        ), document.body)}
      </>}

      {/* Record Payment Modal */}
      {payingTx && <>
        <ContentAreaBackdrop />
        {createPortal((
        <div
          className="cp-app-shell pointer-events-none fixed inset-0 z-[2000] flex min-h-screen min-h-[100dvh] items-center justify-center overflow-y-auto p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="glass-panel cp-enter pointer-events-auto w-full max-w-sm rounded-2xl p-6 bg-white/90">
            <h3 className="text-base font-semibold text-slate-900">{bn(language, 'Record Payment')}</h3>
            <p className="text-xs text-slate-500 mt-1">
              {bn(language, 'Remaining balance')}: {formatMoney(payingTx.balance_due, business.currency, language)}
            </p>
            <form
              className="mt-4 space-y-3"
              onInput={() => paymentMutation.reset()}
              onSubmit={(e) => {
                e.preventDefault()
                paymentMutation.mutate()
              }}
            >
              <label className="block text-xs">
                <span className="font-medium text-slate-700">{bn(language, 'Amount')} ({business.currency})</span>
                <LocalizedNumberInput
                  required
                  min="0.01"
                  step="0.01"
                  value={paymentAmount}
                  onValueChange={setPaymentAmount}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">{bn(language, 'Payment date')}</span>
                <LocalizedDateInput
                  required
                  min={todayIso}
                  value={paymentDate}
                  onValueChange={setPaymentDate}
                  className="cp-input w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">{bn(language, 'Note')}</span>
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              {paymentMutation.isError && (
                <p className="text-xs text-red-700">{bn(language, paymentMutation.error.message)}</p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingTx(null)}
                  className="cp-btn px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  {bn(language, 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={paymentMutation.isPending}
                  className="cp-btn px-4 py-1.5 rounded-xl bg-[#0d7480] text-white text-xs font-medium"
                >
                  {paymentMutation.isPending ? bn(language, 'Recording...') : bn(language, 'Confirm payment')}
                </button>
              </div>
            </form>
          </div>
        </div>
      ), document.body)}
      </>}
    </div>
  )
}
