import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api'
import type { StoredOwnerProfile } from '../api'
import type { BusinessOut } from '../types'
import { normalizeText, REQUIRED_TEXT_PATTERN, REQUIRED_TEXT_TITLE } from '../validation'
import { bn, localizeDigits, useAppLanguage } from '../components/LanguageContext'
import { LocalizedNumberInput } from '../components/LocalizedNumberInput'

interface BusinessProfilePageProps {
  business: BusinessOut
  owner: StoredOwnerProfile | null
  onSignOut: () => void
  onUpdated: (biz: BusinessOut) => void
}

const sectionClass = 'cp-profile-section glass-panel rounded-3xl p-5 sm:p-6'
const fieldClass = 'cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm'

export function BusinessProfilePage({ business, owner, onSignOut, onUpdated }: BusinessProfilePageProps) {
  const { language } = useAppLanguage()
  const queryClient = useQueryClient()
  const [name, setName] = useState(business.name)
  const [currency, setCurrency] = useState(business.currency)
  const [reserve, setReserve] = useState(String(Number(business.min_cash_reserve)))
  const [slowDays, setSlowDays] = useState(String(business.slow_stock_days_threshold))
  const [saved, setSaved] = useState(false)
  const alertEmailKey = ['alert-email', business.id]
  const emailPreference = useQuery({ queryKey: alertEmailKey, queryFn: api.getAlertEmail })
  const saveEmailPreference = useMutation({
    mutationFn: api.updateAlertEmail,
    onSuccess: (updated) => queryClient.setQueryData(alertEmailKey, updated),
  })

  const mutation = useMutation({
    mutationFn: () => api.updateBusiness({
      name: normalizeText(name),
      currency: normalizeText(currency).toUpperCase(),
      min_cash_reserve: reserve,
      slow_stock_days_threshold: Number(slowDays),
    }),
    onSuccess: (updated) => {
      onUpdated(updated)
      setName(updated.name)
      setCurrency(updated.currency)
      setReserve(String(Number(updated.min_cash_reserve)))
      setSlowDays(String(updated.slow_stock_days_threshold))
      setSaved(true)
      void queryClient.invalidateQueries()
    },
  })

  return (
    <div className="cp-business-profile space-y-5 sm:space-y-6">
      <header className="px-1">
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{bn(language, 'Business Profile')}</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">{bn(language, 'Manage your business information and the financial preferences CashPilot uses across your workspace.')}</p>
      </header>

      <form className="space-y-5 sm:space-y-6" onInput={() => { mutation.reset(); setSaved(false) }} onSubmit={(event) => { event.preventDefault(); setSaved(false); mutation.mutate() }}>
        <section className={`${sectionClass} cp-business-info-panel`} aria-labelledby="business-info-title">
          <div className="mb-5 border-b border-slate-900/8 pb-4">
            <h2 id="business-info-title" className="text-lg font-semibold text-slate-900">{bn(language, 'Business Information')}</h2>
            <p className="mt-1 text-sm text-slate-500">{bn(language, 'Core details for your CashPilot workspace.')}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm sm:col-span-2"><span className="font-medium text-slate-700">{bn(language, 'Business name')}</span><input type="text" required pattern={REQUIRED_TEXT_PATTERN} title={bn(language, REQUIRED_TEXT_TITLE)} value={name} onChange={(event) => setName(event.target.value)} className={fieldClass} /></label>
            <div className="text-sm"><span className="font-medium text-slate-700">{bn(language, 'Business type')}</span><p className="mt-1 rounded-xl border border-slate-900/10 px-3 py-2.5 capitalize text-slate-600">{bn(language, business.vertical)}</p></div>
            <label className="block text-sm"><span className="font-medium text-slate-700">{bn(language, 'Currency')}</span><input type="text" required pattern={REQUIRED_TEXT_PATTERN} title={bn(language, REQUIRED_TEXT_TITLE)} maxLength={12} value={currency} onChange={(event) => setCurrency(event.target.value)} className={`${fieldClass} uppercase`} /></label>
          </div>
        </section>

        <section className={sectionClass} aria-labelledby="financial-preferences-title">
          <div className="mb-5 border-b border-slate-900/8 pb-4">
            <h2 id="financial-preferences-title" className="text-lg font-semibold text-slate-900">{bn(language, 'Financial Preferences')}</h2>
            <p className="mt-1 text-sm text-slate-500">{bn(language, 'Set the thresholds used in stock insights and cash planning.')}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm"><span className="font-medium text-slate-700">{bn(language, 'Slow-stock threshold (days)')}</span><LocalizedNumberInput required min={1} max={365} step={1} value={slowDays} onValueChange={setSlowDays} className={`${fieldClass} tabular-nums`} /><span className="mt-1.5 block text-xs leading-relaxed text-slate-500">{bn(language, 'Determines when products are considered slow-moving.')}</span></label>
            <label className="block text-sm"><span className="font-medium text-slate-700">{bn(language, 'Minimum cash reserve')}</span><LocalizedNumberInput required min={0} step="0.01" value={reserve} onValueChange={setReserve} className={`${fieldClass} tabular-nums`} /><span className="mt-1.5 block text-xs leading-relaxed text-slate-500">{bn(language, 'The minimum cash amount your business aims to maintain.')}</span></label>
          </div>
          {mutation.isError && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{bn(language, mutation.error.message)}</p>}
          {saved && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{bn(language, 'Business profile saved.')}</p>}
          <div className="mt-5 flex justify-end">
            <button type="submit" disabled={mutation.isPending} className="cp-btn min-h-[42px] rounded-xl bg-[#0d7480] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0a5c66] disabled:opacity-60">{mutation.isPending ? bn(language, 'Saving...') : bn(language, 'Save changes')}</button>
          </div>
        </section>
      </form>

      <section className={sectionClass} aria-labelledby="alert-email-title">
        <h2 id="alert-email-title" className="text-lg font-semibold text-slate-900">{bn(language, 'Email alerts', 'ইমেইল সতর্কতা')}</h2>
        <label className="mt-3 flex items-center gap-3 text-sm font-medium">
          <input type="checkbox" checked={emailPreference.data?.enabled ?? false}
            disabled={!emailPreference.data || saveEmailPreference.isPending}
            onChange={(event) => saveEmailPreference.mutate(event.target.checked)} />
          {bn(language, 'Email me when my business becomes Critical', 'ব্যবসার অবস্থা সংকটজনক হলে ইমেইল পাঠান')}
        </label>
        <p className="mt-2 text-sm text-slate-500">{bn(language, 'Alerts go to your registered email address.', 'সতর্কতা আপনার নিবন্ধিত ইমেইল ঠিকানায় পাঠানো হবে.')}</p>
        {(emailPreference.isError || saveEmailPreference.isError) &&
          <p role="alert" className="mt-2 text-sm text-red-700">{bn(language, 'Could not update email alerts. Please try again.', 'ইমেইল সতর্কতার সেটিংস হালনাগাদ করা যায়নি। আবার চেষ্টা করুন।')}</p>}
      </section>

      <section className={sectionClass} aria-labelledby="account-session-title">
        <div className="mb-4 border-b border-slate-900/8 pb-4">
          <h2 id="account-session-title" className="text-lg font-semibold text-slate-900">{bn(language, 'Account & Session')}</h2>
          <p className="mt-1 text-sm text-slate-500">{bn(language, 'Signing out ends your current CashPilot session on this device.')}</p>
        </div>
        <div className="mb-4 rounded-2xl border border-slate-900/8 bg-slate-900/[0.025] p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-slate-800">{bn(language, 'Business Owner')}</h3>
          {owner ? (
            <dl className="mt-3 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-xs font-medium text-slate-500">{bn(language, 'Full name')}</dt><dd className="mt-1 break-words text-sm font-medium text-slate-800">{localizeDigits(owner.name, language)}</dd></div>
              <div><dt className="text-xs font-medium text-slate-500">{bn(language, 'Email address')}</dt><dd className="mt-1 break-words text-sm font-medium text-slate-800">{owner.email}</dd></div>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-slate-500">{bn(language, 'Owner details aren’t available for this session.')}</p>
          )}
        </div>
        <button type="button" onClick={onSignOut} className="cp-btn min-h-[42px] rounded-xl border border-red-700/20 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-500/10">{bn(language, 'Sign Out')}</button>
      </section>
    </div>
  )
}
