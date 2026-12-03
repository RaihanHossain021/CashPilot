import { useMutation } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ApiError, api, setStoredToken } from '../api'
import { RevealOnScroll } from '../components/RevealOnScroll'
import { CursorSpotlight } from '../components/CursorSpotlight'
import type { BusinessOut, UserOut } from '../types'
import { normalizeEmail, normalizeText, REQUIRED_TEXT_PATTERN, REQUIRED_TEXT_TITLE } from '../validation'

interface AuthPageProps {
  needsBusinessSetup: boolean
  onAuthenticated: (user: UserOut) => void
  onBusinessCreated: (biz: BusinessOut) => void
  onSignOut: () => void
}

export function AuthPage({
  needsBusinessSetup,
  onAuthenticated,
  onBusinessCreated,
  onSignOut,
}: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fullName, setFullName] = useState('')
  const [showRecovery, setShowRecovery] = useState(false)
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoverySubmitted, setRecoverySubmitted] = useState(false)
  const recoveryInputRef = useRef<HTMLInputElement>(null)

  // Onboarding state
  const [bizName, setBizName] = useState('')
  const [vertical, setVertical] = useState<'grocery' | 'service' | 'other'>('grocery')
  const [currency, setCurrency] = useState('BDT')
  const [reserve, setReserve] = useState('15000')

  useLayoutEffect(() => {
    const prefersLight = window.localStorage.getItem('cashpilot-theme') === 'light'
    document.documentElement.classList.toggle('cp-light-theme', prefersLight)
    document.documentElement.classList.toggle('cp-dark-theme', !prefersLight)
  }, [])

  useEffect(() => {
    if (!showRecovery) return
    const frame = window.requestAnimationFrame(() => recoveryInputRef.current?.focus())
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowRecovery(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [showRecovery])

  const authMutation = useMutation({
    mutationFn: async () => {
      if (mode === 'login') {
        return api.login({ email: normalizeEmail(email), password })
      }
      return api.register({ email: normalizeEmail(email), password, name: normalizeText(fullName) })
    },
    onSuccess: (res) => {
      setStoredToken(res.access_token)
      onAuthenticated(res.user)
    },
  })

  const businessMutation = useMutation({
    mutationFn: () =>
      api.createBusiness({
        name: normalizeText(bizName),
        vertical,
        currency: normalizeText(currency).toUpperCase(),
        min_cash_reserve: reserve,
        slow_stock_days_threshold: 45,
      }),
    onSuccess: (biz) => {
      onBusinessCreated(biz)
    },
  })

  const authErrorMessage = authMutation.error instanceof ApiError && authMutation.error.status === 401 && mode === 'login'
    ? 'Invalid credentials.'
    : authMutation.error?.message

  if (needsBusinessSetup) {
    return (
      <main className="cp-auth-page flex items-center justify-center p-4 sm:p-6">
        <CursorSpotlight />
        <RevealOnScroll className="contents">
        <div data-reveal className="glass-panel cp-enter w-full max-w-lg rounded-3xl p-7 sm:p-8">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#0d7480]">
              Step 2 of 2 · Business Profile
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="cp-btn text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Sign out
            </button>
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
            Set up your business ledger
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tell CashPilot your currency and safety reserve so forecasts flag cash gaps accurately.
          </p>

          <form
            className="mt-6 space-y-4"
            onInput={() => businessMutation.reset()}
            onSubmit={(e) => {
              e.preventDefault()
              businessMutation.mutate()
            }}
          >
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Business name</span>
              <input
                type="text"
                required
                  pattern={REQUIRED_TEXT_PATTERN}
                  title={REQUIRED_TEXT_TITLE}
                placeholder="e.g. Green Valley Grocery"
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                className="cp-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-sm">
                <span className="font-medium text-slate-700">Vertical</span>
                <select
                  value={vertical}
                  onChange={(e) => setVertical(e.target.value as 'grocery' | 'service' | 'other')}
                  className="cp-input mt-1 w-full rounded-xl px-3 py-2.5 text-sm"
                >
                  <option value="grocery">Grocery</option>
                  <option value="service">Service</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="block text-sm">
                <span className="font-medium text-slate-700">Currency</span>
                <input
                  type="text"
                  required
                pattern={REQUIRED_TEXT_PATTERN}
                title={REQUIRED_TEXT_TITLE}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="cp-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm uppercase"
                />
              </label>

              <label className="block text-sm">
                <span className="font-medium text-slate-700">Min cash reserve</span>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  value={reserve}
                  onChange={(e) => setReserve(e.target.value)}
                  className="cp-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
                />
              </label>
            </div>

            {businessMutation.isError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                {businessMutation.error.message}
              </p>
            )}

            <button
              type="submit"
              disabled={businessMutation.isPending}
              className="cp-btn w-full min-h-[44px] rounded-xl bg-[#0d7480] text-white text-sm font-medium hover:bg-[#0a5c66] disabled:opacity-60"
            >
              {businessMutation.isPending ? 'Creating business...' : 'Create business workspace'}
            </button>
          </form>
        </div>
        </RevealOnScroll>
      </main>
    )
  }

  return (
    <main className="cp-auth-page flex items-center justify-center p-4 sm:p-6">
      <CursorSpotlight />
        <div className="cp-auth-layout mx-auto grid w-full max-w-[1440px] grid-cols-1 items-center gap-4 sm:gap-5 lg:grid-cols-12">
          <section className="cp-auth-hero cp-auth-panel-in order-2 flex flex-col rounded-[1.75rem] p-5 text-white sm:p-7 lg:order-1 lg:col-span-8 lg:p-7 xl:p-8">
            <div className="cp-auth-brand-row flex items-center gap-2.5">
              <span className="cp-auth-brand-mark flex h-9 w-9 items-center justify-center rounded-xl" aria-hidden="true">
                <svg viewBox="0 0 28 28" fill="none" className="h-6 w-6">
                  <path d="M5 18.5 11.5 12v10H5v-3.5Z" fill="currentColor" opacity=".7" />
                  <path d="M13 11.5 19.5 5v17H13v-10.5Z" fill="currentColor" />
                  <path d="M21 7.5 25 3.5V22h-4V7.5Z" fill="currentColor" opacity=".82" />
                </svg>
              </span>
              <span className="text-lg font-semibold tracking-tight">CashPilot</span>
            </div>

            <div className="cp-auth-hero-main mt-5">
            <div className="cp-auth-hero-copy">
              <span className="cp-auth-eyebrow inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.13em]">
                <span className="cp-auth-eyebrow-dot" /> CashPilot · Finance-First Copilot
              </span>
              <h1 className="mt-3 max-w-2xl text-[1.85rem] font-semibold leading-[1.08] tracking-tight sm:text-[2.25rem] xl:text-[2.65rem]">
                Take Control of Your Business <span>Cash Flow.</span>
              </h1>
              <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-[14px]">
                See real cash, catch gaps early, unlock trapped stock capital.
              </p>
            </div>

            <div className="cp-auth-visual" role="img" aria-label="Decorative illustrative cash-flow visualization">
              <div className="cp-auth-visual-head flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-100/75">Cash-flow overview</p>
                  <p className="mt-1 text-xs text-white/55">Illustrative analytics view</p>
                </div>
                <span className="cp-auth-range-chip rounded-full px-2.5 py-1 text-[10px]">14–30 day outlook</span>
              </div>
              <div className="cp-auth-chart mt-3">
                <svg viewBox="0 0 680 150" preserveAspectRatio="none" role="presentation" aria-hidden="true">
                  <defs>
                    <linearGradient id="authChartArea" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor="#00D69A" stopOpacity=".28" />
                      <stop offset="1" stopColor="#00D69A" stopOpacity="0" />
                    </linearGradient>
                    <linearGradient id="authBarFill" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor="#50E7C1" stopOpacity=".9" />
                      <stop offset="1" stopColor="#00A77E" stopOpacity=".25" />
                    </linearGradient>
                  </defs>
                  <path className="cp-auth-chart-grid" d="M0 35H680M0 75H680M0 115H680" />
                  <path className="cp-auth-chart-area" d="M0 112 C42 109 55 82 92 91 S145 117 184 86 S237 94 274 68 S333 85 369 62 S426 77 466 48 S520 58 555 36 S621 53 680 18 V150 H0Z" />
                  <path className="cp-auth-chart-line" d="M0 112 C42 109 55 82 92 91 S145 117 184 86 S237 94 274 68 S333 85 369 62 S426 77 466 48 S520 58 555 36 S621 53 680 18" />
                  <rect className="cp-auth-chart-bar" x="596" y="91" width="17" height="59" rx="5" />
                  <rect className="cp-auth-chart-bar cp-auth-chart-bar-delay" x="623" y="68" width="17" height="82" rx="5" />
                  <rect className="cp-auth-chart-bar cp-auth-chart-bar-delay-2" x="650" y="43" width="17" height="107" rx="5" />
                </svg>
              </div>
              <div className="cp-auth-visual-foot mt-3 grid grid-cols-2 gap-2.5 sm:gap-3">
                <div className="cp-auth-metric-chip rounded-xl px-3 py-2.5">
                  <span className="cp-auth-metric-dot" />
                  <span className="ml-2 text-xs font-medium text-white/85">Available cash</span>
                  <span className="mt-1 block pl-4 text-[10px] text-white/45">Current balance overview</span>
                </div>
                <div className="cp-auth-metric-chip rounded-xl px-3 py-2.5">
                  <span className="cp-auth-metric-dot cp-auth-metric-dot-cyan" />
                  <span className="ml-2 text-xs font-medium text-white/85">Upcoming cash gaps</span>
                  <span className="mt-1 block pl-4 text-[10px] text-white/45">Forecast from your records</span>
                </div>
              </div>
            </div>
            </div>

            <div className="cp-auth-features mt-5 grid grid-cols-1 gap-2.5 sm:mt-auto sm:grid-cols-3 sm:pt-5">
              <article className="cp-auth-feature rounded-2xl p-3.5">
                <span className="cp-auth-feature-icon" aria-hidden="true">↗</span>
                <h2 className="mt-2 text-xs font-semibold text-white">Cash-Flow Radar</h2>
                <p className="mt-1 text-[10px] leading-relaxed text-white/55">14 &amp; 30-day gap detection</p>
              </article>
              <article className="cp-auth-feature rounded-2xl p-3.5">
                <span className="cp-auth-feature-icon" aria-hidden="true">⌁</span>
                <h2 className="mt-2 text-xs font-semibold text-white">Smart Forecasting</h2>
                <p className="mt-1 text-[10px] leading-relaxed text-white/55">Flagged before borrowing</p>
              </article>
              <article className="cp-auth-feature rounded-2xl p-3.5">
                <span className="cp-auth-feature-icon" aria-hidden="true">◈</span>
                <h2 className="mt-2 text-xs font-semibold text-white">Readiness Profile</h2>
                <p className="mt-1 text-[10px] leading-relaxed text-white/55">Transparent green / amber / red</p>
              </article>
            </div>
          </section>

          <section className="cp-auth-card glass-panel cp-auth-panel-in cp-auth-panel-in-delay order-1 flex flex-col rounded-[1.75rem] p-6 sm:p-7 lg:order-2 lg:col-span-4">
            <div className="cp-auth-card-brand flex flex-col items-center text-center">
              <span className="cp-auth-brand-mark cp-auth-brand-mark-light flex h-10 w-10 items-center justify-center rounded-xl" aria-hidden="true">
                <svg viewBox="0 0 28 28" fill="none" className="h-6 w-6">
                  <path d="M5 18.5 11.5 12v10H5v-3.5Z" fill="currentColor" opacity=".7" />
                  <path d="M13 11.5 19.5 5v17H13v-10.5Z" fill="currentColor" />
                  <path d="M21 7.5 25 3.5V22h-4V7.5Z" fill="currentColor" opacity=".82" />
                </svg>
              </span>
              <span className="mt-2 text-lg font-semibold tracking-tight">CashPilot</span>
              <p className="mt-1 text-xs text-slate-500">Your cash flow, in focus.</p>
            </div>

            <div className="cp-auth-mode-switch mt-5 flex rounded-xl p-1" aria-label="Account access">
              <button
                type="button"
                aria-pressed={mode === 'login'}
                onClick={() => { authMutation.reset(); setMode('login') }}
                className={`cp-btn flex-1 rounded-lg py-2.5 text-xs font-semibold ${mode === 'login' ? 'cp-auth-mode-active' : ''}`}
              >
                Sign in
              </button>
              <button
                type="button"
                aria-pressed={mode === 'register'}
                onClick={() => { authMutation.reset(); setMode('register') }}
                className={`cp-btn flex-1 rounded-lg py-2.5 text-xs font-semibold ${mode === 'register' ? 'cp-auth-mode-active' : ''}`}
              >
                Create account
              </button>
            </div>

            <form
              key={mode}
              className="cp-auth-form mt-4 space-y-3.5"
              onInput={() => authMutation.reset()}
              onSubmit={(e) => {
                e.preventDefault()
                authMutation.mutate()
              }}
            >
              {mode === 'register' && (
                <label className="block text-xs font-medium">
                  <span>Your name</span>
                  <input
                    type="text"
                    required
                    pattern={REQUIRED_TEXT_PATTERN}
                    title={REQUIRED_TEXT_TITLE}
                    autoComplete="name"
                    placeholder="Your full name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="cp-input mt-1.5 w-full rounded-xl py-3 pl-3.5 pr-3 text-sm"
                  />
                </label>
              )}

              <label className="block text-xs font-medium">
                <span>Email</span>
                <span className="cp-auth-input-wrap mt-1.5">
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="2.5" y="4" width="15" height="12" rx="3"/><path d="m3.5 5.5 6.5 5 6.5-5"/></svg>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(normalizeEmail(e.target.value))}
                    className="cp-input w-full rounded-xl py-3 pl-10 pr-3 text-sm"
                  />
                </span>
              </label>

              <label className="block text-xs font-medium">
                <span>Password</span>
                <span className="cp-auth-input-wrap mt-1.5">
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="3.5" y="8.5" width="13" height="9" rx="2.5"/><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5m-3.5 3.5v2"/></svg>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="cp-input w-full rounded-xl py-3 pl-10 pr-12 text-sm"
                  />
                  <button
                    type="button"
                    className="cp-auth-password-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </span>
              </label>

              {mode === 'login' && (
                <div className="flex justify-end -mt-1">
                  <button
                    type="button"
                    className="cp-auth-recovery-link text-xs font-semibold"
                    onClick={() => {
                      setRecoveryEmail(email)
                      setRecoverySubmitted(false)
                      setShowRecovery(true)
                    }}
                  >
                    Forgot Password?
                  </button>
                </div>
              )}

              {authMutation.isError && (
                <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-700">
                  {authErrorMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={authMutation.isPending}
                className="cp-btn cp-auth-submit mt-1 w-full rounded-xl py-3.5 text-sm font-semibold disabled:cursor-wait disabled:opacity-60"
              >
                <span>
                  {authMutation.isPending
                    ? 'Please wait...'
                    : mode === 'login'
                      ? 'Sign in to CashPilot'
                      : 'Create your account'}
                </span>
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 10h12m-5-5 5 5-5 5"/></svg>
              </button>
            </form>

          </section>
        </div>
        {showRecovery && createPortal(
          <div className="cp-recovery-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowRecovery(false) }}>
            <section className="cp-recovery-dialog" role="dialog" aria-modal="true" aria-labelledby="cp-recovery-title">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="cp-recovery-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M4 11a8 8 0 1 1 2.4 5.7M4 16v-5h5m3-7v6l4 2"/></svg></span>
                  <h2 id="cp-recovery-title" className="mt-4 text-xl font-semibold">Reset your password</h2>
                  <p className="mt-1.5 text-sm text-slate-500">Enter the email address associated with your CashPilot account.</p>
                </div>
                <button type="button" className="cp-recovery-close" aria-label="Close password recovery" onClick={() => setShowRecovery(false)}>×</button>
              </div>
              <form className="mt-5 space-y-4" onSubmit={(event) => { event.preventDefault(); setRecoveryEmail(normalizeEmail(recoveryEmail)); setRecoverySubmitted(true) }}>
                <label className="block text-xs font-medium">
                  <span>Email address</span>
                  <input
                    ref={recoveryInputRef}
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={recoveryEmail}
                    onChange={(event) => { setRecoveryEmail(normalizeEmail(event.target.value)); setRecoverySubmitted(false) }}
                    className="cp-input mt-1.5 w-full rounded-xl px-3.5 py-3 text-sm"
                  />
                </label>
                {recoverySubmitted && (
                  <p role="status" className="cp-recovery-demo-note rounded-xl p-3 text-sm">
                    Password reset functionality is currently in demo mode. Email delivery is not configured yet.
                  </p>
                )}
                <button type="submit" className="cp-btn cp-auth-submit w-full rounded-xl py-3 text-sm font-semibold">Send Reset Link</button>
                <button type="button" className="cp-recovery-back w-full py-1 text-sm font-semibold" onClick={() => setShowRecovery(false)}>Return to Sign In</button>
              </form>
            </section>
          </div>,
          document.body,
        )}
    </main>
  )
}
