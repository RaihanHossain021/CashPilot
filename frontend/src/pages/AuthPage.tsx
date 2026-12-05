import { useMutation } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ApiError, api, setStoredToken } from '../api'
import { CursorSpotlight } from '../components/CursorSpotlight'
import { GoogleSignInButton } from '../components/GoogleSignInButton'
import { RevealOnScroll } from '../components/RevealOnScroll'
import { bn, localizeDigits, normalizeDigits, useAppLanguage } from '../components/LanguageContext'
import { LocalizedNumberInput } from '../components/LocalizedNumberInput'
import type { BusinessOut, TokenResponse, UserOut } from '../types'
import {
  normalizeEmail,
  normalizeText,
  REQUIRED_TEXT_PATTERN,
  REQUIRED_TEXT_TITLE,
} from '../validation'

interface AuthPageProps {
  needsBusinessSetup: boolean
  onAuthenticated: (user: UserOut) => void
  onBusinessCreated: (biz: BusinessOut) => void
  onSignOut: () => void
}

type ScenarioPreviewKey = 'collect_dues' | 'delay_payment' | 'reorder_less' | 'planned_purchase'
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? ''

const SCENARIO_PREVIEWS: Array<{
  key: ScenarioPreviewKey
  title: string
  desc: string
  path: string
}> = [
  {
    key: 'collect_dues',
    title: 'Collect dues',
    desc: 'Part of the overdue customer dues arrives earlier.',
    path: 'M 10 38 C 70 40, 120 46, 175 62 C 225 76, 280 80, 340 60 C 395 44, 440 36, 480 34',
  },
  {
    key: 'delay_payment',
    title: 'Delay a payment',
    desc: 'A supplier payment moves back a set number of days.',
    path: 'M 10 38 C 80 42, 130 50, 190 54 C 245 58, 295 66, 350 56 C 405 46, 445 38, 480 35',
  },
  {
    key: 'reorder_less',
    title: 'Reorder less',
    desc: 'The next planned reorder gets smaller.',
    path: 'M 10 38 C 75 44, 125 56, 185 68 C 235 78, 290 72, 345 54 C 400 40, 445 35, 480 33',
  },
  {
    key: 'planned_purchase',
    title: 'Planned purchase',
    desc: 'Test whether a new purchase keeps cash above your reserve.',
    path: 'M 10 38 C 65 48, 120 82, 180 102 C 235 118, 290 108, 345 86 C 400 66, 445 54, 480 48',
  },
]

export function AuthPage({
  needsBusinessSetup,
  onAuthenticated,
  onBusinessCreated,
  onSignOut,
}: AuthPageProps) {
  const { language, toggleLanguage } = useAppLanguage()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fullName, setFullName] = useState('')
  const [awaitingEmailVerification, setAwaitingEmailVerification] = useState(false)
  const [verificationCode, setVerificationCode] = useState('')
  const [verificationNotice, setVerificationNotice] = useState('')
  const [googleAuthError, setGoogleAuthError] = useState('')
  const [showRecovery, setShowRecovery] = useState(false)
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [recoveryStep, setRecoveryStep] = useState<'request' | 'reset' | 'complete'>('request')
  const [recoveryNotice, setRecoveryNotice] = useState('')
  const [activeScenario, setActiveScenario] = useState<ScenarioPreviewKey>('collect_dues')
  const [isDark, setIsDark] = useState<boolean>(
    () => window.localStorage.getItem('cashpilot-theme') === 'dark',
  )

  const recoveryInputRef = useRef<HTMLInputElement>(null)
  const emailInputRef = useRef<HTMLInputElement>(null)

  // Onboarding state
  const [bizName, setBizName] = useState('')
  const [vertical, setVertical] = useState<'grocery' | 'service' | 'other'>('grocery')
  const [currency, setCurrency] = useState('BDT')
  const [reserve, setReserve] = useState('15000')

  const completeAuthentication = (res: TokenResponse) => {
    setStoredToken(res.access_token)
    onAuthenticated(res.user)
  }

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('cp-dark-theme', isDark)
    document.documentElement.classList.toggle('cp-light-theme', !isDark)
    window.localStorage.setItem('cashpilot-theme', isDark ? 'dark' : 'light')
  }, [isDark])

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
      if ('access_token' in res) {
        completeAuthentication(res)
      } else {
        setAwaitingEmailVerification(true)
        setVerificationCode('')
        setVerificationNotice(res.message)
      }
    },
  })

  const verificationMutation = useMutation({
    mutationFn: () =>
      api.verifyEmail({
        email: normalizeEmail(email),
        code: verificationCode.trim(),
      }),
    onSuccess: completeAuthentication,
  })

  const resendVerificationMutation = useMutation({
    mutationFn: () => api.resendVerificationCode({ email: normalizeEmail(email) }),
    onSuccess: (res) => setVerificationNotice(res.message),
  })

  const googleAuthMutation = useMutation({
    mutationFn: api.googleSignIn,
    onSuccess: completeAuthentication,
  })

  const requestRecoveryMutation = useMutation({
    mutationFn: () => api.requestPasswordReset({ email: normalizeEmail(recoveryEmail) }),
    onSuccess: (res) => {
      setRecoveryStep('reset')
      setRecoveryNotice(res.message)
    },
  })

  const confirmRecoveryMutation = useMutation({
    mutationFn: () =>
      api.confirmPasswordReset({
        email: normalizeEmail(recoveryEmail),
        code: recoveryCode.trim(),
        new_password: newPassword,
      }),
    onSuccess: (res) => {
      setRecoveryStep('complete')
      setRecoveryNotice(res.message)
    },
  })

  const demoMutation = useMutation({
    mutationFn: async () => {
      const seed = await api.seedDemo()
      return api.login({ email: seed.demo_email, password: seed.demo_password })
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

  const authErrorMessage =
    authMutation.error instanceof ApiError && authMutation.error.status === 401 && mode === 'login'
      ? bn(language, 'Invalid credentials.')
      : authMutation.error?.message ? bn(language, authMutation.error.message) : undefined

  if (needsBusinessSetup) {
    return (
      <main className="cp-auth-page flex items-center justify-center p-4 sm:p-6">
        <CursorSpotlight />
        <RevealOnScroll className="contents">
          <div data-reveal className="glass-panel cp-enter w-full max-w-lg rounded-3xl p-7 sm:p-8">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#0d7480]">
                {bn(language, 'Step 2 of 2 · Business Profile')}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={toggleLanguage} aria-label={bn(language, language === 'en' ? 'Switch language to Bangla' : 'Switch language to English')} className="cp-btn rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold">
                  {language === 'en' ? 'বাংলা' : 'English'}
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="cp-btn text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  {bn(language, 'Sign out')}
                </button>
              </div>
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
              {bn(language, 'Set up your business ledger')}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {bn(language, 'Tell CashPilot your currency and safety reserve so forecasts flag cash gaps accurately.')}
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
                <span className="font-medium text-slate-700">{bn(language, 'Business name')}</span>
                <input
                  type="text"
                  required
                  pattern={REQUIRED_TEXT_PATTERN}
                  title={bn(language, REQUIRED_TEXT_TITLE)}
                  placeholder={bn(language, 'e.g. Green Valley Grocery')}
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  className="cp-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-sm">
                  <span className="font-medium text-slate-700">{bn(language, 'Vertical')}</span>
                  <select
                    value={vertical}
                    onChange={(e) => setVertical(e.target.value as 'grocery' | 'service' | 'other')}
                    className="cp-input mt-1 w-full rounded-xl px-3 py-2.5 text-sm"
                  >
                    <option value="grocery">{bn(language, 'Grocery')}</option>
                    <option value="service">{bn(language, 'Service')}</option>
                    <option value="other">{bn(language, 'Other')}</option>
                  </select>
                </label>

                <label className="block text-sm">
                  <span className="font-medium text-slate-700">{bn(language, 'Currency')}</span>
                  <input
                    type="text"
                    required
                    pattern={REQUIRED_TEXT_PATTERN}
                    title={bn(language, REQUIRED_TEXT_TITLE)}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="cp-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm uppercase"
                  />
                </label>

                <label className="block text-sm">
                  <span className="font-medium text-slate-700">{bn(language, 'Min cash reserve')}</span>
                  <LocalizedNumberInput
                    required
                    min={0}
                    step="0.01"
                    value={reserve}
                    onValueChange={setReserve}
                    className="cp-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
                  />
                </label>
              </div>

              {businessMutation.isError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                  {bn(language, businessMutation.error.message)}
                </p>
              )}

              <button
                type="submit"
                disabled={businessMutation.isPending}
                className="cp-btn w-full min-h-[44px] rounded-xl bg-[#0d7480] text-white text-sm font-medium hover:bg-[#0a5c66] disabled:opacity-60"
              >
                {businessMutation.isPending ? bn(language, 'Creating business...') : bn(language, 'Create business workspace')}
              </button>
            </form>
          </div>
        </RevealOnScroll>
      </main>
    )
  }

  // Theme tokens matching the Figma Make Light & Dark screenshots
  const t = isDark
    ? {
        bg: '#0E1A11',
        card: '#152418',
        cardAlt: '#192B1D',
        border: '#263B2A',
        ink: '#F2F6EE',
        muted: '#99AA9B',
        accent: '#8BD763',
        accentInk: '#0F1B12',
        accentSoft: 'rgba(139, 215, 99, 0.14)',
        indigo: '#8EA2F6',
        amber: '#E4894D',
        periwinkle: '#8F96D8',
        sageBar: '#5C8F50',
        inputBg: '#101D13',
        pillBg: '#0E1A11',
        navBg: 'rgba(14, 26, 17, 0.88)',
      }
    : {
        bg: '#EEF3E4',
        card: '#F7FAF0',
        cardAlt: '#E6EDD9',
        border: '#D5DFC6',
        ink: '#162319',
        muted: '#526356',
        accent: '#266D3E',
        accentInk: '#FFFFFF',
        accentSoft: '#DDE9D2',
        indigo: '#3A549C',
        amber: '#B85A21',
        periwinkle: '#B7BCEE',
        sageBar: '#BBDCA0',
        inputBg: '#F9FBF5',
        pillBg: '#E6EDD9',
        navBg: 'rgba(238, 243, 228, 0.9)',
      }

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const activeScenarioObj =
    SCENARIO_PREVIEWS.find((s) => s.key === activeScenario) ?? SCENARIO_PREVIEWS[0]

  return (
    <div
      style={{ backgroundColor: t.bg, color: t.ink }}
      className="min-h-screen transition-colors duration-200"
    >
      {/* Top Navbar */}
      <header
        style={{ backgroundColor: t.navBg, borderColor: t.border }}
        className="sticky top-0 z-30 border-b backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <a href="#access" className="flex items-center gap-2.5">
            <span
              style={{ backgroundColor: t.accentSoft, color: t.accent }}
              className="flex h-8 w-8 items-center justify-center rounded-lg"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                <rect x="4" y="13" width="4" height="7" rx="1" opacity="0.65" />
                <rect x="10" y="8" width="4" height="12" rx="1" opacity="0.85" />
                <rect x="16" y="4" width="4" height="16" rx="1" />
              </svg>
            </span>
            <span className="text-base font-bold tracking-tight">CashPilot</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-xs font-medium">
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              style={{ color: t.muted }}
              className="hover:opacity-100 opacity-90 transition-opacity"
            >
              {bn(language, 'How it works')}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('cash-picture')}
              style={{ color: t.muted }}
              className="hover:opacity-100 opacity-90 transition-opacity"
            >
              {bn(language, 'Cash picture')}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('scenarios')}
              style={{ color: t.muted }}
              className="hover:opacity-100 opacity-90 transition-opacity"
            >
              {bn(language, 'Scenarios')}
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleLanguage}
              aria-label={bn(language, language === 'en' ? 'Switch language to Bangla' : 'Switch language to English')}
              style={{ borderColor: t.border, backgroundColor: t.card, color: t.ink }}
              className="rounded-lg border px-3 py-2 text-xs font-semibold"
            >
              {language === 'en' ? 'বাংলা' : 'English'}
            </button>
            <button
              type="button"
              aria-label={bn(language, isDark ? 'Switch to light mode' : 'Switch to dark mode')}
              onClick={() => setIsDark((d) => !d)}
              style={{ borderColor: t.border, backgroundColor: t.card, color: t.ink }}
              className="flex h-9 w-9 items-center justify-center rounded-lg border transition-colors"
            >
              {isDark ? (
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                  <circle cx="10" cy="10" r="3.5" />
                  <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                  <path d="M16.5 12.2A6.5 6.5 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z" strokeLinejoin="round" />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login')
                scrollToSection('access')
                window.setTimeout(() => emailInputRef.current?.focus(), 250)
              }}
              style={{ backgroundColor: t.accent, color: t.accentInk }}
              className="rounded-lg px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
            >
              {bn(language, 'Sign in')}
            </button>
          </div>
        </div>
      </header>

      {/* Hero + Access Section */}
      <section id="access" className="mx-auto max-w-6xl px-5 py-10 lg:py-14">
        <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
          {/* Left Hero Column */}
          <div className="lg:col-span-7 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-medium" style={{ color: t.accent }}>
                <span style={{ backgroundColor: t.accent }} className="inline-block h-[1.5px] w-4" />
                <span>{bn(language, 'The cash-flow workspace')}</span>
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[52px] font-bold tracking-tight leading-[1.06]">
                {bn(language, 'Know where your')} <br />
                <span style={{ color: t.accent }}>{bn(language, 'cash is going.')}</span>
              </h1>

              <p style={{ color: t.muted }} className="max-w-lg text-sm sm:text-base leading-relaxed">
                {bn(language, 'Track what comes in and goes out, see cash gaps early, and find money tied up in stock before you borrow.')}
              </p>
            </div>

            {/* Illustrative Forecast Card (Previous Cash-flow overview style) */}
            <div
              style={{ backgroundColor: t.card, borderColor: t.border }}
              className="rounded-2xl border p-5 sm:p-6"
              role="img"
              aria-label={bn(language, 'Illustrative cash-flow analytics overview')}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p
                    style={{ color: t.accent }}
                    className="text-[11px] font-semibold uppercase tracking-[0.14em]"
                  >
                    {bn(language, 'Cash-flow overview')}
                  </p>
                  <p style={{ color: t.muted }} className="mt-0.5 text-xs">
                    {bn(language, 'Illustrative analytics view')}
                  </p>
                </div>
                <span
                  style={{ borderColor: t.border, backgroundColor: t.accentSoft, color: t.accent }}
                  className="rounded-full border px-3 py-1 text-[11px] font-medium"
                >
                  {bn(language, '14–30 day outlook')}
                </span>
              </div>

              <div className="mt-4">
                <svg
                  viewBox="0 0 680 150"
                  preserveAspectRatio="none"
                  className="w-full h-28 sm:h-32 overflow-visible"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="authOverviewArea" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor={t.accent} stopOpacity="0.28" />
                      <stop offset="100%" stopColor={t.accent} stopOpacity="0" />
                    </linearGradient>
                    <linearGradient id="authOverviewBar" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor={t.accent} stopOpacity="0.88" />
                      <stop offset="100%" stopColor={t.accent} stopOpacity="0.25" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 35H680M0 75H680M0 115H680"
                    stroke={t.border}
                    strokeWidth="1"
                    fill="none"
                  />
                  <path
                    d="M0 112 C42 109 55 82 92 91 S145 117 184 86 S237 94 274 68 S333 85 369 62 S426 77 466 48 S520 58 555 36 S621 53 680 18 V150 H0Z"
                    fill="url(#authOverviewArea)"
                  />
                  <path
                    d="M0 112 C42 109 55 82 92 91 S145 117 184 86 S237 94 274 68 S333 85 369 62 S426 77 466 48 S520 58 555 36 S621 53 680 18"
                    fill="none"
                    stroke={t.accent}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                  <rect x="596" y="91" width="17" height="59" rx="5" fill="url(#authOverviewBar)" />
                  <rect x="623" y="68" width="17" height="82" rx="5" fill="url(#authOverviewBar)" />
                  <rect x="650" y="43" width="17" height="107" rx="5" fill="url(#authOverviewBar)" />
                </svg>
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div
                  style={{ backgroundColor: t.inputBg, borderColor: t.border }}
                  className="rounded-xl border px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span
                      style={{ backgroundColor: t.accent }}
                      className="inline-block h-2 w-2 rounded-full"
                    />
                    <span className="text-xs font-semibold">{bn(language, 'Available cash')}</span>
                  </div>
                  <p style={{ color: t.muted }} className="mt-1 pl-4 text-[11px]">
                    Current balance overview
                  </p>
                </div>
                <div
                  style={{ backgroundColor: t.inputBg, borderColor: t.border }}
                  className="rounded-xl border px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span
                      style={{ backgroundColor: t.indigo }}
                      className="inline-block h-2 w-2 rounded-full"
                    />
                    <span className="text-xs font-semibold">{bn(language, 'Upcoming cash gaps')}</span>
                  </div>
                  <p style={{ color: t.muted }} className="mt-1 pl-4 text-[11px]">
                    Forecast from your records
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Sign-in / Create Account Card */}
          <div className="lg:col-span-5 flex flex-col">
            <div
              style={{ backgroundColor: t.card, borderColor: t.border }}
              className="flex flex-1 flex-col justify-between rounded-2xl border p-6 sm:p-7"
            >
              <div
                style={{ backgroundColor: t.accentSoft, color: t.accent }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-4 w-4">
                  <rect x="4.5" y="9" width="11" height="8" rx="2" />
                  <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
                </svg>
              </div>

              <h2 className="mt-4 text-xl font-bold tracking-tight">
                {bn(language, mode === 'login' ? 'Welcome back' : 'Create your account')}
              </h2>
              <p style={{ color: t.muted }} className="mt-1 text-xs">
                {mode === 'login'
                  ? bn(language, 'Sign in to your CashPilot workspace.')
                  : bn(language, 'Start tracking cash, stock, and supplier dues.')}
              </p>

              {/* Segmented Toggle */}
              <div
                style={{ backgroundColor: t.pillBg }}
                className="mt-5 grid grid-cols-2 rounded-xl p-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMode('login')
                    setAwaitingEmailVerification(false)
                    authMutation.reset()
                    verificationMutation.reset()
                  }}
                  style={
                    mode === 'login'
                      ? { backgroundColor: t.card, color: t.ink }
                      : { color: t.muted }
                  }
                  className="rounded-lg py-2 text-xs font-semibold transition-colors shadow-xs"
                >
                  {bn(language, 'Sign in')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register')
                    setAwaitingEmailVerification(false)
                    authMutation.reset()
                    verificationMutation.reset()
                  }}
                  style={
                    mode === 'register'
                      ? { backgroundColor: t.card, color: t.ink }
                      : { color: t.muted }
                  }
                  className="rounded-lg py-2 text-xs font-semibold transition-colors shadow-xs"
                >
                  {bn(language, 'Create account')}
                </button>
              </div>

              <form
                className="mt-5 space-y-4"
                onInput={() => {
                  authMutation.reset()
                  verificationMutation.reset()
                  resendVerificationMutation.reset()
                }}
                onSubmit={(e) => {
                  e.preventDefault()
                  if (awaitingEmailVerification) {
                    verificationMutation.mutate()
                  } else {
                    authMutation.mutate()
                  }
                }}
              >
                {!awaitingEmailVerification && mode === 'register' && (
                  <label className="block text-xs font-medium">
                    <span>{bn(language, 'Your name')}</span>
                    <input
                      type="text"
                      required
                      placeholder={bn(language, 'Tariq Rahman')}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      style={{
                        backgroundColor: t.inputBg,
                        borderColor: t.border,
                        color: t.ink,
                      }}
                      className="mt-1.5 w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                    />
                  </label>
                )}

                <label className="block text-xs font-medium">
                  <span>{bn(language, 'Email address')}</span>
                  <input
                    ref={emailInputRef}
                    type="email"
                    required
                    readOnly={awaitingEmailVerification}
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={{
                      backgroundColor: t.inputBg,
                      borderColor: t.border,
                      color: t.ink,
                    }}
                    className="mt-1.5 w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                  />
                </label>

                {awaitingEmailVerification && (
                  <>
                    <p className="text-xs leading-relaxed text-slate-500">
                      {bn(language, 'A 6-digit code was sent to')} {normalizeEmail(email)}. {bn(language, 'It expires in 10 minutes.')}
                    </p>
                    <label className="block text-xs font-medium">
                      <span>{bn(language, 'Verification code')}</span>
                      <input
                        type="text"
                        required
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9০-৯]{6}"
                        maxLength={6}
                        value={localizeDigits(verificationCode, language)}
                        onChange={(e) => setVerificationCode(normalizeDigits(e.target.value).replace(/\D/g, ''))}
                        style={{
                          backgroundColor: t.inputBg,
                          borderColor: t.border,
                          color: t.ink,
                        }}
                        className="mt-1.5 w-full rounded-xl border px-3.5 py-2.5 text-sm tracking-[0.3em] focus:outline-none"
                      />
                    </label>
                    {verificationNotice && (
                      <p role="status" className="text-xs text-emerald-600">
                        {bn(language, verificationNotice)}
                      </p>
                    )}
                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => resendVerificationMutation.mutate()}
                        disabled={resendVerificationMutation.isPending}
                        style={{ color: t.accent }}
                        className="font-medium hover:underline disabled:opacity-50"
                      >
                        {resendVerificationMutation.isPending
                          ? bn(language, 'Sending...')
                          : bn(language, 'Resend code')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAwaitingEmailVerification(false)
                          setVerificationCode('')
                          verificationMutation.reset()
                        }}
                        style={{ color: t.muted }}
                        className="font-medium hover:underline"
                      >
                        {bn(language, 'Change details')}
                      </button>
                    </div>
                  </>
                )}

                {!awaitingEmailVerification && (
                  <label className="block text-xs font-medium">
                  <span>{bn(language, 'Password')}</span>
                  <div
                    style={{
                      backgroundColor: t.inputBg,
                      borderColor: t.border,
                    }}
                    className="mt-1.5 flex items-center rounded-xl border px-3.5"
                  >
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      placeholder={bn(language, 'Enter your password')}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      style={{ color: t.ink }}
                      className="w-full bg-transparent py-2.5 text-sm focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      style={{ color: t.muted }}
                      className="ml-2 shrink-0 text-xs font-medium hover:opacity-100"
                    >
                      {bn(language, showPassword ? 'Hide' : 'Show')}
                    </button>
                  </div>
                  </label>
                )}

                {!awaitingEmailVerification && mode === 'login' && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setRecoveryEmail(email)
                        setRecoveryCode('')
                        setNewPassword('')
                        setRecoveryStep('request')
                        setRecoveryNotice('')
                        requestRecoveryMutation.reset()
                        confirmRecoveryMutation.reset()
                        setShowRecovery(true)
                      }}
                      style={{ color: t.accent }}
                      className="text-xs font-medium hover:underline"
                    >
                      {bn(language, 'Forgot password?')}
                    </button>
                  </div>
                )}

                {authMutation.isError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500"
                  >
                    {authErrorMessage}
                  </p>
                )}

                {verificationMutation.isError && (
                  <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
                    {bn(language, verificationMutation.error.message)}
                  </p>
                )}
                {resendVerificationMutation.isError && (
                  <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
                    {bn(language, resendVerificationMutation.error.message)}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authMutation.isPending || verificationMutation.isPending}
                  style={{ backgroundColor: t.accent, color: t.accentInk }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  <span>
                    {authMutation.isPending || verificationMutation.isPending
                      ? bn(language, 'Please wait...')
                      : awaitingEmailVerification
                        ? bn(language, 'Verify email')
                        : mode === 'login'
                          ? bn(language, 'Sign in')
                          : bn(language, 'Create account')}
                  </span>
                  <span aria-hidden="true">→</span>
                </button>
              </form>

              <div className="mt-5">
                <div className="mb-4 flex items-center gap-3 text-[10px] uppercase tracking-[0.16em]" style={{ color: t.muted }}>
                  <span className="h-px flex-1" style={{ backgroundColor: t.border }} />
                  {bn(language, 'or continue with')}
                  <span className="h-px flex-1" style={{ backgroundColor: t.border }} />
                </div>
                <GoogleSignInButton
                  clientId={GOOGLE_CLIENT_ID}
                  language={language}
                  mode={mode}
                  disabled={googleAuthMutation.isPending || authMutation.isPending || verificationMutation.isPending}
                  onCredential={(credential) => {
                    setGoogleAuthError('')
                    googleAuthMutation.reset()
                    googleAuthMutation.mutate(credential)
                  }}
                  onError={setGoogleAuthError}
                />
                {(googleAuthError || googleAuthMutation.isError) && (
                  <p role="alert" className="mt-2 text-center text-xs text-red-500">
                    {bn(language, googleAuthError || googleAuthMutation.error?.message || 'Google sign-in failed. Please try again.')}
                  </p>
                )}
              </div>

              <div style={{ borderColor: t.border }} className="mt-5 border-t pt-4">
                <button
                  type="button"
                  onClick={() => demoMutation.mutate()}
                  disabled={demoMutation.isPending}
                  style={{ borderColor: t.border, color: t.muted }}
                  className="w-full rounded-xl border py-2.5 text-xs font-medium transition-colors hover:opacity-100 disabled:opacity-50"
                >
                  {demoMutation.isPending
                    ? bn(language, 'Loading FreshBasket Mart demo...')
                    : bn(language, 'Load FreshBasket Mart Demo')}
                </button>
                {demoMutation.isError && (
                  <p className="mt-2 text-xs text-red-500">{bn(language, demoMutation.error.message)}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: How it works */}
      <section
        id="how-it-works"
        style={{ borderColor: t.border }}
        className="mx-auto max-w-6xl border-t px-5 py-16"
      >
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2 text-xs font-medium" style={{ color: t.accent }}>
              <span style={{ backgroundColor: t.accent }} className="inline-block h-[1.5px] w-4" />
              <span>{bn(language, 'How it works')}</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
              {bn(language, 'From your daily records to a decision.')}
            </h2>
            <p style={{ color: t.muted }} className="text-sm leading-relaxed">
              {bn(language, 'Three steps, all based on the records you enter. Nothing is guessed.')}
            </p>
          </div>

          <div style={{ borderColor: t.border }} className="lg:col-span-7 divide-y border-t border-b">
            <div style={{ borderColor: t.border }} className="grid grid-cols-12 gap-4 py-6">
              <div className="col-span-2 text-2xl font-bold tabular-nums" style={{ color: t.accent }}>
                01
              </div>
              <div className="col-span-10 space-y-1.5">
                <h3 className="text-base font-semibold">{bn(language, 'Record')}</h3>
                <p className="text-sm">
                  {bn(language, 'Log sales, purchases, expenses, returns and partial payments as they happen.')}
                </p>
                <p style={{ color: t.muted }} className="text-xs">
                  {bn(language, 'Credit sales stay as money customers owe until they are paid.')}
                </p>
              </div>
            </div>

            <div style={{ borderColor: t.border }} className="grid grid-cols-12 gap-4 py-6">
              <div className="col-span-2 text-2xl font-bold tabular-nums" style={{ color: t.indigo }}>
                02
              </div>
              <div className="col-span-10 space-y-1.5">
                <h3 className="text-base font-semibold">{bn(language, 'Forecast')}</h3>
                <p className="text-sm">{bn(language, 'See cash day by day for the next 7, 14 or 30 days.')}</p>
                <p style={{ color: t.muted }} className="text-xs">
                  {bn(language, 'Supplier dues, scheduled expenses and expected collections each stay labeled by source.')}
                </p>
              </div>
            </div>

            <div style={{ borderColor: t.border }} className="grid grid-cols-12 gap-4 py-6">
              <div className="col-span-2 text-2xl font-bold tabular-nums" style={{ color: t.amber }}>
                03
              </div>
              <div className="col-span-10 space-y-1.5">
                <h3 className="text-base font-semibold">{bn(language, 'Decide')}</h3>
                <p className="text-sm">
                  {bn(language, 'Find out when cash falls below your reserve, why, and what can close the gap.')}
                </p>
                <p style={{ color: t.muted }} className="text-xs">
                  {bn(language, 'Cash already inside the business, such as overdue dues and slow stock, is checked before any borrowing.')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Cash picture */}
      <section
        id="cash-picture"
        style={{ borderColor: t.border }}
        className="mx-auto max-w-6xl border-t px-5 py-16"
      >
        <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium" style={{ color: t.accent }}>
              <span style={{ backgroundColor: t.accent }} className="inline-block h-[1.5px] w-4" />
              <span>{bn(language, 'Cash picture')}</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
              {bn(language, 'A profitable shop can still run out of cash.')}
            </h2>
          </div>
          <p style={{ color: t.muted }} className="lg:col-span-5 text-sm leading-relaxed">
            {bn(language, 'CashPilot separates the money you have from the money that is promised, owed or sitting on a shelf.')}
          </p>
        </div>

        {/* Proportional 4-segment bar */}
        <div className="mt-10 space-y-2">
          <div className="grid grid-cols-12 gap-1.5 h-16">
            <div
              style={{ backgroundColor: t.accent }}
              className="col-span-4 rounded-lg"
              title={bn(language, 'Cash on hand')}
            />
            <div
              style={{ backgroundColor: t.sageBar }}
              className="col-span-3 rounded-lg"
              title={bn(language, 'Customers owe you')}
            />
            <div
              style={{
                backgroundImage: `repeating-linear-gradient(-45deg, ${t.amber}55, ${t.amber}55 6px, ${t.amber}22 6px, ${t.amber}22 12px)`,
              }}
              className="col-span-3 rounded-lg"
              title={bn(language, 'Tied up in slow stock')}
            />
            <div
              style={{ backgroundColor: t.periwinkle }}
              className="col-span-2 rounded-lg"
              title={bn(language, 'You owe suppliers')}
            />
          </div>
          <p style={{ color: t.muted }} className="text-right text-[11px]">
            {bn(language, 'Illustrative proportions')}
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <div style={{ backgroundColor: t.accent }} className="h-[2px] w-full" />
            <h3 className="pt-2 text-sm font-semibold">{bn(language, 'Cash on hand')}</h3>
            <p style={{ color: t.muted }} className="text-xs">
              {bn(language, 'Money you can spend today.')}
            </p>
          </div>
          <div className="space-y-1.5">
            <div style={{ backgroundColor: t.sageBar }} className="h-[2px] w-full" />
            <h3 className="pt-2 text-sm font-semibold">{bn(language, 'Customers owe you')}</h3>
            <p style={{ color: t.muted }} className="text-xs">
              {bn(language, 'Revenue that is not cash until it is collected.')}
            </p>
          </div>
          <div className="space-y-1.5">
            <div style={{ backgroundColor: t.amber }} className="h-[2px] w-full" />
            <h3 className="pt-2 text-sm font-semibold">{bn(language, 'Tied up in slow stock')}</h3>
            <p style={{ color: t.muted }} className="text-xs">
              {bn(language, 'Capital you can release by reordering less.')}
            </p>
          </div>
          <div className="space-y-1.5">
            <div style={{ backgroundColor: t.indigo }} className="h-[2px] w-full" />
            <h3 className="pt-2 text-sm font-semibold">{bn(language, 'You owe suppliers')}</h3>
            <p style={{ color: t.muted }} className="text-xs">
              {bn(language, 'Payments already committed, with due dates.')}
            </p>
          </div>
        </div>
      </section>

      {/* Section 4: Scenario lab */}
      <section
        id="scenarios"
        style={{ borderColor: t.border }}
        className="mx-auto max-w-6xl border-t px-5 py-16"
      >
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-5">
            <div className="flex items-center gap-2 text-xs font-medium" style={{ color: t.accent }}>
              <span style={{ backgroundColor: t.accent }} className="inline-block h-[1.5px] w-4" />
              <span>{bn(language, 'Scenario Lab')}</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
              {bn(language, 'Test a decision before you make it.')}
            </h2>
            <p style={{ color: t.muted }} className="text-sm leading-relaxed">
              {bn(language, 'Each scenario changes one thing, reruns the same forecast, and shows how much the cash gap shrinks.')}
            </p>

            <div style={{ borderColor: t.border }} className="divide-y border-t border-b">
              {SCENARIO_PREVIEWS.map((sc) => {
                const selected = sc.key === activeScenario
                return (
                  <button
                    key={sc.key}
                    type="button"
                    onClick={() => setActiveScenario(sc.key)}
                    style={{
                      borderColor: t.border,
                      backgroundColor: selected ? t.accentSoft : 'transparent',
                    }}
                    className="grid w-full grid-cols-12 gap-3 px-2 py-3.5 text-left transition-colors"
                  >
                    <span className="col-span-5 text-xs font-semibold">{bn(language, sc.title)}</span>
                    <span style={{ color: t.muted }} className="col-span-7 text-xs">
                      {bn(language, sc.desc)}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <div
              style={{ backgroundColor: t.card, borderColor: t.border }}
              className="rounded-2xl border p-6"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">{bn(language, activeScenarioObj.title)}</h3>
                  <p style={{ color: t.muted }} className="text-xs">
                    {bn(language, 'Baseline compared with the scenario')}
                  </p>
                </div>
                <span
                  style={{ borderColor: t.border, color: t.muted }}
                  className="rounded-md border px-2.5 py-1 text-[11px] font-medium"
                >
                  {bn(language, 'Illustrative')}
                </span>
              </div>

              <div className="mt-5">
                <svg viewBox="0 0 490 130" className="w-full h-36 overflow-visible">
                  {[25, 55, 85, 115].map((y) => (
                    <line
                      key={y}
                      x1="10"
                      y1={y}
                      x2="480"
                      y2={y}
                      stroke={t.border}
                      strokeWidth="1"
                    />
                  ))}
                  {/* Minimum reserve */}
                  <line
                    x1="10"
                    y1="78"
                    x2="480"
                    y2="78"
                    stroke={t.amber}
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                  {/* Baseline curve */}
                  <path
                    d="M 10 38 C 80 46, 130 58, 175 74 C 225 94, 275 114, 330 100 C 390 86, 435 72, 480 68"
                    fill="none"
                    stroke={t.indigo}
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  {/* Active scenario curve */}
                  <path
                    d={activeScenarioObj.path}
                    fill="none"
                    stroke={t.accent}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-5 text-[11px]">
                <span className="flex items-center gap-2" style={{ color: t.muted }}>
                  <span style={{ backgroundColor: t.accent }} className="inline-block h-[2px] w-3.5" />
                  {bn(language, 'With scenario')}
                </span>
                <span className="flex items-center gap-2" style={{ color: t.muted }}>
                  <span
                    style={{ borderColor: t.amber }}
                    className="inline-block w-3.5 border-t-2 border-dashed"
                  />
                  {bn(language, 'Minimum reserve')}
                </span>
                <span className="flex items-center gap-2" style={{ color: t.muted }}>
                  <span style={{ backgroundColor: t.indigo }} className="inline-block h-[2px] w-3.5" />
                  {bn(language, 'Baseline')}
                </span>
              </div>
            </div>

            <blockquote
              style={{ borderColor: t.amber }}
              className="border-l-2 pl-4 text-sm sm:text-base font-medium leading-relaxed"
            >
              {bn(language, 'The system calculates every number. The AI advisor only explains the results and cites where they come from.')}
            </blockquote>
          </div>
        </div>
      </section>

      {/* Password Recovery Modal */}
      {showRecovery &&
        createPortal(
          <div
            className="cp-recovery-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setShowRecovery(false)
            }}
          >
            <section
              className="cp-recovery-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="cp-recovery-title"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="cp-recovery-mark" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M4 11a8 8 0 1 1 2.4 5.7M4 16v-5h5m3-7v6l4 2" />
                    </svg>
                  </span>
                  <h2 id="cp-recovery-title" className="mt-4 text-xl font-semibold">
                    {bn(language, 'Reset your password')}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500">
                    {bn(language, 'Enter the email address associated with your CashPilot account.')}
                  </p>
                </div>
                <button
                  type="button"
                  className="cp-recovery-close"
                  aria-label={bn(language, 'Close password recovery')}
                  onClick={() => setShowRecovery(false)}
                >
                  ×
                </button>
              </div>
              <form
                className="mt-5 space-y-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (recoveryStep === 'request') requestRecoveryMutation.mutate()
                  if (recoveryStep === 'reset') confirmRecoveryMutation.mutate()
                }}
              >
                <label className="block text-xs font-medium">
                  <span>{bn(language, 'Email address')}</span>
                  <input
                    ref={recoveryInputRef}
                    type="email"
                    required
                    readOnly={recoveryStep !== 'request'}
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={recoveryEmail}
                    onChange={(event) => {
                      setRecoveryEmail(normalizeEmail(event.target.value))
                    }}
                    className="cp-input mt-1.5 w-full rounded-xl px-3.5 py-3 text-sm"
                  />
                </label>
                {recoveryStep === 'reset' && (
                  <>
                    <label className="block text-xs font-medium">
                      <span>{bn(language, '6-digit reset code')}</span>
                      <input
                        type="text"
                        required
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9০-৯]{6}"
                        maxLength={6}
                        value={localizeDigits(recoveryCode, language)}
                        onChange={(event) => setRecoveryCode(normalizeDigits(event.target.value).replace(/\D/g, ''))}
                        className="cp-input mt-1.5 w-full rounded-xl px-3.5 py-3 text-sm tracking-[0.3em]"
                      />
                    </label>
                    <label className="block text-xs font-medium">
                      <span>{bn(language, 'New password')}</span>
                      <input
                        type="password"
                        required
                        minLength={8}
                        maxLength={128}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        className="cp-input mt-1.5 w-full rounded-xl px-3.5 py-3 text-sm"
                      />
                    </label>
                    <button
                      type="button"
                      className="cp-recovery-back w-full py-1 text-sm font-semibold"
                      onClick={() => requestRecoveryMutation.mutate()}
                      disabled={requestRecoveryMutation.isPending}
                    >
                      {bn(language, 'Resend code')}
                    </button>
                  </>
                )}

                {recoveryNotice && (
                  <p role="status" className="cp-recovery-demo-note rounded-xl p-3 text-sm">
                    {bn(language, recoveryNotice)}
                  </p>
                )}
                {(requestRecoveryMutation.isError || confirmRecoveryMutation.isError) && (
                  <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600">
                    {bn(language, requestRecoveryMutation.error?.message || confirmRecoveryMutation.error?.message || '')}
                  </p>
                )}
                {recoveryStep === 'complete' && (
                  <button
                    type="button"
                    className="cp-btn cp-auth-submit w-full rounded-xl py-3 text-sm font-semibold"
                    onClick={() => setShowRecovery(false)}
                  >
                    {bn(language, 'Return to Sign In')}
                  </button>
                )}
                {recoveryStep !== 'complete' && (
                  <button
                    type="submit"
                    disabled={requestRecoveryMutation.isPending || confirmRecoveryMutation.isPending}
                    className="cp-btn cp-auth-submit w-full rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
                  >
                    {requestRecoveryMutation.isPending || confirmRecoveryMutation.isPending
                      ? bn(language, 'Please wait...')
                      : recoveryStep === 'request'
                        ? bn(language, 'Send verification code')
                        : bn(language, 'Reset password')}
                  </button>
                )}
                <button
                  type="button"
                  className="cp-recovery-back w-full py-1 text-sm font-semibold"
                  onClick={() => {
                    if (recoveryStep === 'reset') {
                      setRecoveryStep('request')
                      setRecoveryCode('')
                      setNewPassword('')
                      requestRecoveryMutation.reset()
                      confirmRecoveryMutation.reset()
                      return
                    }
                    setShowRecovery(false)
                  }}
                >
                  {recoveryStep === 'reset'
                    ? bn(language, 'Use a different email')
                    : bn(language, 'Return to Sign In')}
                </button>
              </form>
            </section>
          </div>,
          document.body,
        )}
    </div>
  )
}
