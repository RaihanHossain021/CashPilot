import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { ContentAreaBackdrop } from '../components/ContentAreaBackdrop'
import { api, formatMoney } from '../api'
import type { PartyBalanceOut, PartyUpdatePayload } from '../types'
import { normalizeText, REQUIRED_TEXT_PATTERN, REQUIRED_TEXT_TITLE } from '../validation'
import { bn, useAppLanguage } from '../components/LanguageContext'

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
      setPartyFeedback(bn(language, 'Party details updated.'))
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
      setPartyFeedback(bn(language, `${party.kind === 'customer' ? 'Customer' : 'Supplier'} deleted.`))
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
        <div className="flex rounded-xl bg-slate-900/[0.05] p-1">
          <button
            type="button"
            onClick={() => setKind('customer')}
            className={`cp-btn px-4 py-1.5 rounded-lg text-sm font-medium ${
              kind === 'customer' ? 'bg-[#13252f] text-white' : 'text-slate-600'
            }`}
          >
            {bn(language, 'Customers')} ({data?.customers.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setKind('supplier')}
            className={`cp-btn px-4 py-1.5 rounded-lg text-sm font-medium ${
              kind === 'supplier' ? 'bg-[#13252f] text-white' : 'text-slate-600'
            }`}
          >
            {bn(language, 'Suppliers')} ({data?.suppliers.length ?? 0})
          </button>
        </div>
      </div>
      {partyFeedback && <p role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">{partyFeedback}</p>}

      {/* Add Party */}
      <section className="cp-parties-form-panel glass-panel rounded-3xl p-6">
        <h2 className="text-base font-semibold text-slate-900">
          {bn(language, `Add ${kind}`)}
        </h2>
        <form
          className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3"
          onInput={() => { createMutation.reset(); setPartyFeedback('') }}
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate()
          }}
        >
          <input
            type="text"
            required
            pattern={REQUIRED_TEXT_PATTERN}
            title={bn(language, REQUIRED_TEXT_TITLE)}
            placeholder={bn(language, kind === 'customer' ? 'Customer name' : 'Supplier name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="cp-input rounded-xl px-3.5 py-2.5 text-sm"
          />
          <input
            type="tel"
            inputMode="tel"
            placeholder={bn(language, 'Phone (optional)')}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="cp-input rounded-xl px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="cp-btn min-h-[42px] rounded-xl bg-[#0d7480] text-white text-sm font-medium hover:bg-[#0a5c66]"
          >
            {createMutation.isPending ? bn(language, 'Adding...') : bn(language, `Add ${kind}`)}
          </button>
        </form>
        {createMutation.isSuccess && <p role="status" className="mt-3 text-xs text-emerald-700">{bn(language, `${kind === 'customer' ? 'Customer' : 'Supplier'} added successfully.`)}</p>}
        {createMutation.isError && <p role="alert" className="mt-3 text-xs text-red-700">{createMutation.error.message}</p>}
      </section>

      {/* Party List */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {activeList.map((party) => {
          const hasOverdue = Number(party.overdue_amount) > 0
          return (
            <article key={party.id} className="cp-party-info-card glass-panel cp-card-lift rounded-2xl p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col">
                  <h3 className="font-semibold text-slate-900">{party.name}</h3>
                  <p className="text-xs text-slate-500">{party.phone ?? bn(language, 'No phone on file')}</p>
                </div>
                {hasOverdue && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-500/12 text-red-700 border border-red-500/25">
                    {bn(language, 'Overdue')}
                  </span>
                )}
                <div className="flex shrink-0 gap-1">
                <button type="button" onClick={() => openPartyEditor(party)} className="cp-btn inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#0d7480] hover:bg-emerald-500/10" aria-label={`${bn(language, 'Edit')} ${party.name}`}><PartyActionIcon name="edit" />{bn(language, 'Edit')}</button>
                <button type="button" onClick={() => { setPartyFeedback(''); setDeletingParty(party); deleteMutation.reset() }} className="cp-btn inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-500/10" aria-label={`${bn(language, 'Delete')} ${party.name}`}><PartyActionIcon name="delete" />{bn(language, 'Delete')}</button>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-900/8 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-slate-500">
                    {bn(language, kind === 'customer' ? 'Owes you' : 'You owe')}
                  </p>
                  <p className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
                    {formatMoney(party.balance_due, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">{bn(language, 'Overdue')}</p>
                  <p
                    className={`mt-0.5 text-base font-semibold tabular-nums ${
                      hasOverdue ? 'text-red-700' : 'text-slate-400'
                    }`}
                  >
                    {formatMoney(party.overdue_amount, currency)}
                  </p>
                </div>
              </div>
              {party.earliest_due_date && (
                <p className="mt-2 text-[11px] text-slate-500">
                  {bn(language, 'Earliest due date')}: {party.earliest_due_date}
                </p>
              )}
            </article>
          )
        })}
      </section>

      {editingParty && editPartyForm && <>
        <ContentAreaBackdrop onMouseDown={closePartyEditor} />
        {createPortal(<div className="cp-app-shell pointer-events-none fixed inset-0 z-[2000] flex min-h-screen min-h-[100dvh] items-center justify-center overflow-y-auto p-4">
          <section className="glass-panel pointer-events-auto my-auto w-full max-w-lg rounded-3xl p-6" role="dialog" aria-modal="true" aria-labelledby="edit-party-title">
            <h2 id="edit-party-title" className="text-lg font-semibold text-slate-900">{bn(language, `Edit ${editingParty.kind}`)}</h2>
            <p className="mt-1 text-xs text-slate-500">{bn(language, 'Party balances are calculated from linked ledger transactions and cannot be edited here.')}</p>
            <form className="mt-5 space-y-3" onInput={() => editMutation.reset()} onSubmit={(event) => { event.preventDefault(); if (editPartyForm) editMutation.mutate({ party: editingParty, payload: { name: normalizeText(editPartyForm.name), phone: normalizeText(editPartyForm.phone ?? '') || null } }) }}>
              <label className="block text-xs"><span className="font-medium text-slate-700">{bn(language, `${editingParty.kind === 'customer' ? 'Customer' : 'Supplier'} name`)}</span><input required pattern={REQUIRED_TEXT_PATTERN} title={bn(language, REQUIRED_TEXT_TITLE)} value={editPartyForm.name} onChange={(event) => setEditPartyForm({ ...editPartyForm, name: event.target.value })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm" /></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">{bn(language, 'Phone number (optional)')}</span><input type="tel" inputMode="tel" value={editPartyForm.phone ?? ''} onChange={(event) => setEditPartyForm({ ...editPartyForm, phone: event.target.value || null })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm" /></label>
              {editMutation.isError && <p role="alert" className="text-xs text-red-700">{editMutation.error.message}</p>}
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
            <p id="delete-party-description" className="mt-2 text-sm text-slate-600">{bn(language, 'Delete')} <strong>{deletingParty.name}</strong>? {bn(language, 'Linked ledger history prevents deletion and will remain intact.')}</p>
            {deleteMutation.isError && <p role="alert" className="mt-3 text-xs text-red-700">{deleteMutation.error.message}</p>}
            <div className="mt-5 flex justify-end gap-2"><button type="button" disabled={deleteMutation.isPending} onClick={() => setDeletingParty(null)} className="cp-btn rounded-xl px-4 py-2 text-sm text-slate-600">{bn(language, 'Cancel')}</button><button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(deletingParty)} className="cp-btn rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{deleteMutation.isPending ? bn(language, 'Deleting…') : `${bn(language, 'Delete')} ${bn(language, deletingParty.kind)}`}</button></div>
          </section>
        </div>, document.body)}
      </>}
    </div>
  )
}
