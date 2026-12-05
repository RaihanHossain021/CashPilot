import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { ContentAreaBackdrop } from '../components/ContentAreaBackdrop'
import { api, formatDate, formatMoney, formatNumber, localizeDigits } from '../api'
import type { PartyBalanceOut, PartyUpdatePayload } from '../types'
import { normalizeText, REQUIRED_TEXT_PATTERN, REQUIRED_TEXT_TITLE } from '../validation'
import { bn, normalizeDigits, useAppLanguage } from '../components/LanguageContext'

function PartyActionIcon({ name }: { name: 'edit' | 'delete' }) {
  return name === 'edit'
    ? <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="m12.9 3.1 4 4M3 17l3.8-.8L16 7a1.8 1.8 0 0 0-2.6-2.6l-9.2 9.2L3 17Z" /></svg>
    : <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="M3.5 5.5h13m-11.5 0 .8 11h7.4l.8-11M7.5 5.5V3.7h5v1.8m-4 3v5m3-5v5" /></svg>
}

export function PartiesPage() {
  const { language } = useAppLanguage()
  const queryClient = useQueryClient()
  const [kind, setKind] = useState<'customer' | 'supplier'>('customer')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [editingParty, setEditingParty] = useState<PartyBalanceOut | null>(null)
  const [editPartyForm, setEditPartyForm] = useState<PartyUpdatePayload | null>(null)
  const [deletingParty, setDeletingParty] = useState<PartyBalanceOut | null>(null)
  const [partyFeedback, setPartyFeedback] = useState('')

  useEffect(() => {
    const applySearchAction = () => {
      const query = window.location.hash.split('?')[1]
      const requestedKind = new URLSearchParams(query).get('kind')
      if (requestedKind === 'customer' || requestedKind === 'supplier') {
        setKind(requestedKind)
        window.requestAnimationFrame(() => document.querySelector('.cp-parties-form-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      }
    }
    applySearchAction()
    window.addEventListener('hashchange', applySearchAction)
    return () => window.removeEventListener('hashchange', applySearchAction)
  }, [])

  const partiesQuery = useQuery({
    queryKey: ['parties-balances'],
    queryFn: api.getPartiesBalances,
  })

  const createMutation = useMutation({
    mutationFn: () => {
      const payload = { name: normalizeText(name), phone: normalizeText(phone) || null }
      return kind === 'customer' ? api.createCustomer(payload) : api.createSupplier(payload)
    },
    onSuccess: () => {
      setName('')
      setPhone('')
      void queryClient.invalidateQueries({ queryKey: ['parties-balances'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    },
  })

  const editMutation = useMutation({
    mutationFn: ({ party, payload }: { party: PartyBalanceOut; payload: PartyUpdatePayload }) =>
      party.kind === 'customer' ? api.updateCustomer(party.id, payload) : api.updateSupplier(party.id, payload),
    onSuccess: () => {
      setEditingParty(null)
      setEditPartyForm(null)
      setPartyFeedback('Party details updated.')
      void queryClient.invalidateQueries({ queryKey: ['parties-balances'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (party: PartyBalanceOut) => party.kind === 'customer'
      ? api.deleteCustomer(party.id)
      : api.deleteSupplier(party.id),
    onSuccess: (_result, party) => {
      setDeletingParty(null)
      setPartyFeedback(`${party.kind === 'customer' ? 'Customer' : 'Supplier'} deleted.`)
      void queryClient.invalidateQueries({ queryKey: ['parties-balances'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    },
  })

  const openPartyEditor = (party: PartyBalanceOut) => {
    setPartyFeedback('')
    setEditingParty(party)
    setEditPartyForm({ name: party.name, phone: party.phone })
    editMutation.reset()
  }

  const closePartyEditor = () => {
    setEditingParty(null)
    setEditPartyForm(null)
    editMutation.reset()
  }

  const data = partiesQuery.data
  const activeList = kind === 'customer' ? (data?.customers ?? []) : (data?.suppliers ?? [])
  const currency = data?.currency ?? ''
  const partyGroups = [
    { kind: 'customer' as const, label: 'Customers', parties: data?.customers ?? [], balanceLabel: 'Owes you' },
    { kind: 'supplier' as const, label: 'Suppliers', parties: data?.suppliers ?? [], balanceLabel: 'You owe' },
  ]
  const activePartyGroup = partyGroups[kind === 'customer' ? 0 : 1]
  const activePartyBalance = activePartyGroup.parties.reduce((total, party) => total + Number(party.balance_due), 0)

  return (
    <div className="cp-parties-page space-y-6 cp-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="cp-eyebrow-text flex items-center gap-2 text-xs font-medium">
            <span className="cp-eyebrow-line" />
            <span className="uppercase tracking-[0.18em]">{bn(language, 'Parties')}</span>
          </div>
          <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {bn(language, 'Parties')}
          </h1>
          <p className="text-sm text-slate-500">
            {bn(language, 'Customers who owe you and suppliers you owe, with backend-verified overdue balances.')}
          </p>
        </div>
        <div className="cp-parties-type-toggle" role="group" aria-label={bn(language, 'Choose party type')}>
          {partyGroups.map((group) => (
            <button
              key={group.kind}
              type="button"
              onClick={() => setKind(group.kind)}
              aria-pressed={kind === group.kind}
              className={`cp-btn ${kind === group.kind ? 'cp-parties-type-toggle-active' : ''}`}
            >
              {bn(language, group.label)}
            </button>
          ))}
        </div>
      </div>
      {partyFeedback && <p role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">{bn(language, partyFeedback)}</p>}

      <div className="cp-parties-workspace">
        <section className={`cp-parties-type-card cp-parties-type-card--${activePartyGroup.kind}`} aria-label={bn(language, activePartyGroup.label)}>
          <div className="cp-parties-type-card-heading">
            <span className="cp-parties-type-card-icon">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="8" r="3" />
                <path d="M3.5 19v-1.5a5.5 5.5 0 0 1 11 0V19m2-13.5a3 3 0 0 1 0 5.8m1 2a4.5 4.5 0 0 1 3 4.2V19" />
              </svg>
            </span>
            <span>{bn(language, 'Active party type')}</span>
          </div>
          <div className="cp-parties-type-card-details">
            <span className="cp-parties-type-card-name">{bn(language, activePartyGroup.label)}</span>
            <span className="cp-parties-type-card-count">{formatNumber(activePartyGroup.parties.length, language)} {bn(language, 'registered')}</span>
            <span className="cp-parties-type-card-balance">
              {bn(language, activePartyGroup.balanceLabel)}: {formatMoney(activePartyBalance, currency, language)}
            </span>
          </div>
        </section>

        <div className="cp-parties-right-panel">
          {/* Add Party */}
          <section className="cp-parties-form-panel rounded-2xl p-5 sm:p-6">
        <h2 className="text-base font-semibold text-slate-900">
          {bn(language, `Add ${kind}`)}
        </h2>
        <form
          className="cp-parties-add-form mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:items-end"
          onInput={() => { createMutation.reset(); setPartyFeedback('') }}
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate()
          }}
        >
          <label className="block min-w-0 text-xs font-medium text-slate-700">
            {bn(language, kind === 'customer' ? 'Customer name' : 'Supplier name')}
            <input
              type="text"
              required
              pattern={REQUIRED_TEXT_PATTERN}
              title={bn(language, REQUIRED_TEXT_TITLE)}
              placeholder={bn(language, kind === 'customer' ? 'Customer name' : 'Supplier name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="cp-input mt-1.5 w-full rounded-lg px-3.5 py-2.5 text-sm"
            />
          </label>
          <label className="block min-w-0 text-xs font-medium text-slate-700">
            {bn(language, 'Phone number (optional)')}
            <input
              type="tel"
              inputMode="tel"
              placeholder={bn(language, 'Phone (optional)')}
              value={localizeDigits(phone, language)}
              onChange={(e) => setPhone(normalizeDigits(e.target.value))}
              className="cp-input mt-1.5 w-full rounded-lg px-3.5 py-2.5 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="cp-btn min-h-[42px] rounded-lg bg-[#0d7480] px-5 text-white text-sm font-semibold hover:bg-[#0a5c66] disabled:opacity-60"
          >
            {createMutation.isPending ? bn(language, 'Adding...') : bn(language, `Add ${kind}`)}
          </button>
        </form>
        {createMutation.isSuccess && <p role="status" className="mt-3 text-xs text-emerald-700">{bn(language, `${kind === 'customer' ? 'Customer' : 'Supplier'} added successfully.`)}</p>}
        {createMutation.isError && <p role="alert" className="mt-3 text-xs text-red-700">{bn(language, createMutation.error.message)}</p>}
          </section>
        </div>
      </div>

      {/* Party List */}
      <section aria-live="polite">
        {partiesQuery.isLoading ? (
          <div className="cp-parties-message rounded-xl border px-4 py-8 text-center text-sm text-slate-600">
            {bn(language, 'Loading parties...', 'গ্রাহক ও সরবরাহকারীর তথ্য লোড হচ্ছে...')}
          </div>
        ) : partiesQuery.isError ? (
          <div className="cp-parties-message rounded-xl border px-4 py-6 text-center">
            <p role="alert" className="text-sm font-medium text-red-700">
              {bn(language, 'Unable to load parties', 'গ্রাহক ও সরবরাহকারীর তথ্য লোড করা যায়নি')}: {bn(language, partiesQuery.error.message)}
            </p>
            <button
              type="button"
              onClick={() => void partiesQuery.refetch()}
              className="cp-btn mt-3 rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              {bn(language, 'Try again', 'আবার চেষ্টা করুন')}
            </button>
          </div>
        ) : activeList.length === 0 ? (
          <div className="cp-parties-message rounded-xl border px-4 py-8 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {bn(
                language,
                kind === 'customer' ? 'No customers yet' : 'No suppliers yet',
                kind === 'customer' ? 'এখনও কোনো গ্রাহক নেই' : 'এখনও কোনো সরবরাহকারী নেই',
              )}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {bn(
                language,
                `Add your first ${kind} using the form above.`,
                kind === 'customer' ? 'উপরের ফর্মে প্রথম গ্রাহক যোগ করুন।' : 'উপরের ফর্মে প্রথম সরবরাহকারী যোগ করুন।',
              )}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {activeList.map((party) => {
              const hasOverdue = Number(party.overdue_amount) > 0
              return (
                <article key={party.id} className="cp-party-info-card min-w-0 rounded-xl border p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-1">
                      <h3 className="max-w-full truncate text-[15px] font-semibold text-slate-900">{localizeDigits(party.name, language)}</h3>
                      <p className="min-w-0 truncate text-sm text-slate-500">
                        {party.phone ? localizeDigits(party.phone, language) : bn(language, 'No phone on file')}
                      </p>
                      {hasOverdue && (
                        <span className="cp-party-overdue-badge rounded-full border px-2 py-0.5 text-xs font-semibold">
                          {bn(language, 'Overdue')}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button type="button" onClick={() => openPartyEditor(party)} className="cp-btn inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-[#0d7480] hover:bg-emerald-500/10" aria-label={`${bn(language, 'Edit')} ${localizeDigits(party.name, language)}`}><PartyActionIcon name="edit" />{bn(language, 'Edit')}</button>
                      <button type="button" onClick={() => { setPartyFeedback(''); setDeletingParty(party); deleteMutation.reset() }} className="cp-btn inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-red-700 hover:bg-red-500/10" aria-label={`${bn(language, 'Delete')} ${localizeDigits(party.name, language)}`}><PartyActionIcon name="delete" />{bn(language, 'Delete')}</button>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-900/10 pt-3 text-sm">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">
                        {bn(language, kind === 'customer' ? 'Owes you' : 'You owe')}
                      </p>
                      <p className="mt-1 truncate text-base font-semibold tabular-nums text-slate-900">
                        {formatMoney(party.balance_due, currency, language)}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">{bn(language, 'Overdue')}</p>
                      <p className={`mt-1 truncate text-base font-semibold tabular-nums ${hasOverdue ? 'text-red-700' : 'text-slate-500'}`}>
                        {formatMoney(party.overdue_amount, currency, language)}
                      </p>
                    </div>
                  </div>
                  {party.earliest_due_date && (
                    <p className="mt-3 text-xs text-slate-500">
                      {bn(language, 'Earliest due date')}: <span className="font-medium tabular-nums">{formatDate(party.earliest_due_date, language, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                    </p>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>

      {editingParty && editPartyForm && <>
        <ContentAreaBackdrop onMouseDown={closePartyEditor} />
        {createPortal(<div className="cp-app-shell pointer-events-none fixed inset-0 z-[2000] flex min-h-screen min-h-[100dvh] items-center justify-center overflow-y-auto p-4">
          <section className="glass-panel pointer-events-auto my-auto w-full max-w-lg rounded-3xl p-6" role="dialog" aria-modal="true" aria-labelledby="edit-party-title">
            <h2 id="edit-party-title" className="text-lg font-semibold text-slate-900">{bn(language, `Edit ${editingParty.kind}`)}</h2>
            <p className="mt-1 text-xs text-slate-500">{bn(language, 'Party balances are calculated from linked ledger transactions and cannot be edited here.')}</p>
            <form className="mt-5 space-y-3" onInput={() => editMutation.reset()} onSubmit={(event) => { event.preventDefault(); if (editPartyForm) editMutation.mutate({ party: editingParty, payload: { name: normalizeText(editPartyForm.name), phone: normalizeText(editPartyForm.phone ?? '') || null } }) }}>
              <label className="block text-xs"><span className="font-medium text-slate-700">{bn(language, `${editingParty.kind === 'customer' ? 'Customer' : 'Supplier'} name`)}</span><input required pattern={REQUIRED_TEXT_PATTERN} title={bn(language, REQUIRED_TEXT_TITLE)} value={editPartyForm.name} onChange={(event) => setEditPartyForm({ ...editPartyForm, name: event.target.value })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm" /></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">{bn(language, 'Phone number (optional)')}</span><input type="tel" inputMode="tel" value={localizeDigits(editPartyForm.phone ?? '', language)} onChange={(event) => setEditPartyForm({ ...editPartyForm, phone: normalizeDigits(event.target.value) || null })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm" /></label>
              {editMutation.isError && <p role="alert" className="text-xs text-red-700">{bn(language, editMutation.error.message)}</p>}
              <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={closePartyEditor} className="cp-btn rounded-xl px-4 py-2 text-sm text-slate-600">{bn(language, 'Cancel')}</button><button type="submit" disabled={editMutation.isPending} className="cp-btn rounded-xl bg-[#0d7480] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{editMutation.isPending ? bn(language, 'Saving…') : bn(language, 'Save changes')}</button></div>
            </form>
          </section>
        </div>, document.body)}
      </>}

      {deletingParty && <>
        <ContentAreaBackdrop onMouseDown={() => { if (!deleteMutation.isPending) setDeletingParty(null) }} />
        {createPortal(<div className="cp-app-shell pointer-events-none fixed inset-0 z-[2000] flex min-h-screen min-h-[100dvh] items-center justify-center overflow-y-auto p-4">
          <section className="glass-panel pointer-events-auto w-full max-w-md rounded-3xl p-6" role="alertdialog" aria-modal="true" aria-labelledby="delete-party-title" aria-describedby="delete-party-description">
            <h2 id="delete-party-title" className="text-lg font-semibold text-slate-900">{bn(language, `Delete ${deletingParty.kind}?`)}</h2>
            <p id="delete-party-description" className="mt-2 text-sm text-slate-600">{bn(language, 'Delete')} <strong>{localizeDigits(deletingParty.name, language)}</strong>? {bn(language, 'Linked ledger history prevents deletion and will remain intact.')}</p>
            {deleteMutation.isError && <p role="alert" className="mt-3 text-xs text-red-700">{bn(language, deleteMutation.error.message)}</p>}
            <div className="mt-5 flex justify-end gap-2"><button type="button" disabled={deleteMutation.isPending} onClick={() => setDeletingParty(null)} className="cp-btn rounded-xl px-4 py-2 text-sm text-slate-600">{bn(language, 'Cancel')}</button><button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(deletingParty)} className="cp-btn rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{deleteMutation.isPending ? bn(language, 'Deleting…') : `${bn(language, 'Delete')} ${bn(language, deletingParty.kind)}`}</button></div>
          </section>
        </div>, document.body)}
      </>}
    </div>
  )
}
