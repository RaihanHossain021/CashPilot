import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api, formatDate, formatNumber, localizeDigits } from '../api'
import { VoiceAssistantLauncher } from '../components/VoiceAssistant'
import type {
  AdvisorAskResponse,
  BusinessOut,
  ScenarioRequestPayload,
} from '../types'
import { bn, localizeUnitText, useAppLanguage } from '../components/LanguageContext'
import './Advisor.css'

interface AdvisorPageProps {
  business: BusinessOut
  onOpenScenario?: (scenario: ScenarioRequestPayload) => void
}

interface ThemePrompt {
  prompt: string
}

const THEME_PROMPTS: ThemePrompt[] = [
  { prompt: 'Why could I run short next week?' },
  { prompt: 'Can I afford a 15,000 purchase?' },
  { prompt: "What's tied up in slow stock and dues?" },
  { prompt: 'What hurts my readiness score?' },
  { prompt: 'What is my groceries quantity in stock?' },
  { prompt: 'Should I take a loan?' },
]

const SUPPORTED_TOPICS = [
  { label: 'Cash flow', prompt: 'What is my 14-day cash flow outlook?' },
  { label: 'Cash gaps', prompt: 'Why could I run short next week?' },
  { label: 'Affordability', prompt: 'Can I afford a 15,000 purchase?' },
  { label: 'Slow stock', prompt: "What's tied up in slow stock and dues?" },
  { label: 'Customer dues', prompt: 'Who owes me overdue dues?' },
  { label: 'Margins', prompt: 'What are my profit margins?' },
  { label: 'Financial readiness', prompt: 'What hurts my readiness score?' },
]

const LOADING_MESSAGES = ['Checking your records…', 'Running the numbers…']

interface ExchangeItem {
  id: string
  question: string
  response: AdvisorAskResponse
}

interface ChatSession {
  id: string
  title: string
  createdAt: string
  exchanges: ExchangeItem[]
}

function loadSessions(businessId: string): ChatSession[] {
  try {
    const raw = window.localStorage.getItem(`cashpilot_advisor_sessions_${businessId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as ChatSession[]) : []
  } catch {
    return []
  }
}

function saveSessions(businessId: string, sessions: ChatSession[]): void {
  try {
    window.localStorage.setItem(
      `cashpilot_advisor_sessions_${businessId}`,
      JSON.stringify(sessions.slice(0, 30)),
    )
  } catch {
    // ignore storage quota errors
  }
}

function formatWholeMoney(raw: string | number, currency: string, language: 'en' | 'bn'): string {
  const num = Number(raw)
  if (!Number.isFinite(num)) return localizeDigits(raw, language)
  const rounded = Math.round(num)
  const sym =
    currency.toUpperCase() === 'BDT' ? '৳' : currency.toUpperCase() === 'USD' ? '$' : `${currency} `
  const formatted = formatNumber(Math.abs(rounded), language)
  return rounded < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`
}

function formatSmartQty(raw: string | number, language: 'en' | 'bn'): string {
  const num = Number(raw)
  if (!Number.isFinite(num)) return localizeDigits(raw, language)
  if (Math.abs(num - Math.round(num)) < 1e-6) {
    return formatNumber(Math.round(num), language)
  }
  return formatNumber(num, language, { maximumFractionDigits: 2 })
}

export function AdvisorPage({ business, onOpenScenario }: AdvisorPageProps) {
  const { language } = useAppLanguage()
  const queryClient = useQueryClient()
  const [question, setQuestion] = useState('')
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions(business.id))
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    () => loadSessions(business.id)[0]?.id ?? null,
  )
  const [showSidebarMobile, setShowSidebarMobile] = useState(false)
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null)
  const [loadingIdx, setLoadingIdx] = useState(0)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  const [showAllRows, setShowAllRows] = useState<Record<string, boolean>>({})

  const threadEndRef = useRef<HTMLDivElement | null>(null)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null
  const exchanges = activeSession?.exchanges ?? []

  const historyQuery = useQuery({
    queryKey: ['advisor-history'],
    queryFn: api.getAdvisorHistory,
  })

  const askMutation = useMutation({
    mutationFn: (q: string) => api.askAdvisor(q, language),
    onMutate: (q) => {
      setPendingQuestion(q)
      setLoadingIdx(0)
    },
    onSuccess: (response, submittedQuestion) => {
      const nextItem: ExchangeItem = {
        id: response.log_id,
        question: submittedQuestion,
        response,
      }
      setSessions((prev) => {
        let next: ChatSession[]
        if (activeSessionId && prev.some((s) => s.id === activeSessionId)) {
          next = prev.map((s) =>
            s.id === activeSessionId
              ? {
                  ...s,
                  title: s.exchanges.length === 0 ? submittedQuestion.slice(0, 48) : s.title,
                  exchanges: [...s.exchanges, nextItem],
                }
              : s,
          )
        } else {
          const newId = `sess-${Date.now()}`
          const created: ChatSession = {
            id: newId,
            title: submittedQuestion.slice(0, 48),
            createdAt: new Date().toISOString(),
            exchanges: [nextItem],
          }
          next = [created, ...prev]
          setActiveSessionId(newId)
        }
        saveSessions(business.id, next)
        return next
      })
      setPendingQuestion(null)
      setQuestion('')
      void queryClient.invalidateQueries({ queryKey: ['advisor-history'] })
      window.requestAnimationFrame(() => composerRef.current?.focus())
    },
    onError: () => {
      setPendingQuestion(null)
      window.requestAnimationFrame(() => composerRef.current?.focus())
    },
  })

  const handleNewChat = () => {
    setActiveSessionId(null)
    setShowSidebarMobile(false)
    window.requestAnimationFrame(() => composerRef.current?.focus())
  }

  const handleDeleteSession = (sessionId: string) => {
    const target = sessions.find((s) => s.id === sessionId)
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessionId)
      saveSessions(business.id, next)
      if (activeSessionId === sessionId) {
        setActiveSessionId(next[0]?.id ?? null)
      }
      return next
    })
    if (target) {
      void Promise.allSettled(
        target.exchanges.map((ex) => api.deleteAdvisorHistoryItem(ex.id)),
      ).then(() => {
        void queryClient.invalidateQueries({ queryKey: ['advisor-history'] })
      })
    }
  }

  const handleClearAllChats = () => {
    setSessions([])
    setActiveSessionId(null)
    saveSessions(business.id, [])
    void api.clearAdvisorHistory().then(() => {
      void queryClient.invalidateQueries({ queryKey: ['advisor-history'] })
    })
  }

  useEffect(() => {
    if (!askMutation.isPending) return
    const timer = window.setInterval(() => {
      setLoadingIdx((i) => (i + 1) % LOADING_MESSAGES.length)
    }, 2200)
    return () => window.clearInterval(timer)
  }, [askMutation.isPending])

  useEffect(() => {
    if (exchanges.length > 0 || askMutation.isPending) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [exchanges.length, askMutation.isPending])

  const submitQuestion = (rawQ: string) => {
    const trimmed = rawQ.trim()
    if (!trimmed || trimmed.length > 500 || askMutation.isPending) return
    askMutation.mutate(trimmed)
  }

  const toggleSection = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const overLimit = question.length > 500
  const showCounter = question.length > 400
  const hasThread = exchanges.length > 0 || askMutation.isPending

  return (
    <div className="cp-advisor-page cp-enter">
      {/* Chat Sessions Sidebar */}
      <aside
        className={`${
          showSidebarMobile ? 'flex' : 'hidden'
        } cp-advisor-sidebar md:flex h-full w-full shrink-0 flex-col overflow-hidden border-b md:border-b-0 md:border-r border-[var(--border-hairline)] bg-[var(--surface-secondary)]`}
      >
        <div className="cp-advisor-sidebar-top flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] p-3">
          <button
            type="button"
            onClick={handleNewChat}
            className="cp-btn cp-advisor-primary flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
          >
            <span>+</span>
            <span>{bn(language, 'New chat')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSidebarMobile(false)}
            className="md:hidden rounded-lg px-2 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            {bn(language, 'Close')}
          </button>
        </div>

        <div className="cp-advisor-sidebar-content flex-1 overflow-y-auto p-2.5 space-y-4">
          <div className="cp-advisor-sessions-panel">
            <div className="cp-advisor-section-heading flex items-center justify-between px-2">
              <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M12 7v5l3 2m5-2a8 8 0 1 1-2.34-5.66M20 4v5h-5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {bn(language, 'Chat sessions')}
              </p>
              {sessions.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllChats}
                  className="text-[11px] font-medium text-[var(--ink-muted)] hover:text-red-500"
                >
                  {bn(language, 'Clear all')}
                </button>
              )}
            </div>
            {sessions.length === 0 ? (
              <div className="cp-advisor-empty-sessions">
                <svg viewBox="0 0 120 90" fill="none" aria-hidden="true">
                  <path d="M17 25a15 15 0 0 1 15-15h46a15 15 0 0 1 15 15v20a15 15 0 0 1-15 15H54L36 73V60h-4a15 15 0 0 1-15-15V25Z" fill="currentColor" opacity=".1" />
                  <path d="M20 24a13 13 0 0 1 13-13h44a13 13 0 0 1 13 13v17a13 13 0 0 1-13 13H52L37 67V54h-4a13 13 0 0 1-13-13V24Z" stroke="currentColor" strokeWidth="2" />
                  <circle cx="42" cy="33" r="4" fill="currentColor" />
                  <circle cx="57" cy="33" r="4" fill="currentColor" />
                  <circle cx="72" cy="33" r="4" fill="currentColor" />
                  <path d="M60 49a12 12 0 0 1 12-12h25a12 12 0 0 1 12 12v12a12 12 0 0 1-12 12h-8l-11 9V73a12 12 0 0 1-18-10V49Z" fill="currentColor" opacity=".22" />
                  <path d="M12 14l3 5m-6-2 5-1m83 1 2-5m2 8 5-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                <p className="font-semibold">{bn(language, 'No saved chats yet')}</p>
                <p>{bn(language, 'Start a conversation with CashPilot for smart financial insights.')}</p>
              </div>
            ) : (
              <div className="mt-1.5 space-y-1">
                {sessions.map((s) => {
                  const isActive = s.id === activeSession?.id
                  return (
                    <div
                      key={s.id}
                      className={`group flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                        isActive
                          ? 'bg-[var(--surface-highlight)] text-[var(--ink)] border border-[var(--accent)]/40'
                          : 'text-[var(--ink-muted)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] hover:text-[var(--ink)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSessionId(s.id)
                          setShowSidebarMobile(false)
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="font-medium truncate">{s.title}</p>
                        <p className="text-[10px] opacity-75">
                          {s.exchanges.length} {bn(language, s.exchanges.length === 1 ? 'turn' : 'turns')}
                        </p>
                      </button>
                      <button
                        type="button"
                        title={bn(language, 'Delete chat session')}
                        aria-label={`${bn(language, 'Delete chat')} ${s.title}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleDeleteSession(s.id)
                        }}
                        className="shrink-0 rounded-md p-1.5 text-[var(--ink-muted)] opacity-75 transition-colors hover:bg-red-500/15 hover:text-red-500 hover:opacity-100"
                      >
                        <svg
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          className="h-3.5 w-3.5"
                        >
                          <path d="M2.5 4h11M6 4V2.5h4V4M4.5 4l.6 9h5.8l.6-9" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {historyQuery.data && historyQuery.data.length > 0 && (
            <div className="cp-advisor-audit-panel">
              <div className="cp-advisor-section-heading flex items-center justify-between px-2">
                <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M6 3.5h8l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20v-16.5Z" strokeLinejoin="round" />
                    <path d="M14 3.5v4h4M9 15l2-2 2 1 3-4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {bn(language, 'Recent audit log')}
                </p>
                <button
                  type="button"
                  onClick={handleClearAllChats}
                  className="text-[11px] font-medium text-[var(--ink-muted)] hover:text-red-500"
                >
                  {bn(language, 'Clear')}
                </button>
              </div>
              <div className="mt-1.5 space-y-1">
                {historyQuery.data
                  .filter(
                    (log, idx, arr) =>
                      arr.findIndex((other) => other.question === log.question) === idx,
                  )
                  .slice(0, 6)
                  .map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-1 rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink-muted)] hover:bg-white/[0.04] hover:text-[var(--ink)]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowSidebarMobile(false)
                          submitQuestion(log.question)
                        }}
                        className="min-w-0 flex-1 text-left truncate"
                        title={log.question}
                      >
                        {log.question}
                      </button>
                      <button
                        type="button"
                        title={bn(language, 'Delete log entry')}
                        aria-label={`${bn(language, 'Delete log')} ${log.question}`}
                        onClick={() => {
                          void api.deleteAdvisorHistoryItem(log.id).then(() => {
                            void queryClient.invalidateQueries({ queryKey: ['advisor-history'] })
                          })
                        }}
                        className="shrink-0 rounded p-1 opacity-70 hover:text-red-500 hover:opacity-100"
                      >
                        ×
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Conversation Column */}
      <div className={`cp-advisor-chat-main ${showSidebarMobile ? 'hidden md:flex' : 'flex'} min-h-0 min-w-0 flex-1 flex-col`}>
        {/* Slim Header */}
        <header className="cp-advisor-chat-header flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowSidebarMobile(true)}
              className="md:hidden rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
            >
              {bn(language, 'Chats')} ({sessions.length})
            </button>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--surface-highlight)] text-[var(--accent)]">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                <path d="M10 3v2M10 15v2M3 10h2M15 10h2M5.2 5.2l1.4 1.4M13.4 13.4l1.4 1.4M14.8 5.2l-1.4 1.4M6.6 13.4l-1.4 1.4" strokeLinecap="round" />
              </svg>
            </span>
            <h1 className="text-base font-semibold tracking-tight text-[var(--ink)]">{bn(language, 'AI Advisor')}</h1>
          </div>
          <span className="cp-advisor-readonly inline-flex items-center gap-1.5 rounded-full border border-[var(--border-glass)] bg-[var(--surface-highlight)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            {bn(language, 'Read-only · grounded in records')}
          </span>
        </header>

      {/* Conversation Thread */}
      <div className={`cp-advisor-thread min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 ${hasThread ? 'space-y-5' : ''}`}>
        {!hasThread && (
          <section className="cp-advisor-welcome" aria-label={bn(language, 'AI Advisor welcome')}>
            <svg className="cp-advisor-waves" viewBox="0 0 1200 360" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 112C134 68 208 145 338 185c126 39 230-18 352-47 151-37 267 37 510-52v274H0V112Z" fill="#E0F5E7" />
              <path d="M0 170c137-65 227 24 366 68 121 39 231 7 367-27 160-40 286-3 467-67v216H0V170Z" fill="#C5EED2" opacity=".92" />
              <path d="M0 226c142-45 232 19 374 58 133 36 246 10 384-24 151-37 267-9 442-37v137H0V226Z" fill="#78D29A" opacity=".82" />
              <path d="M0 277c133-32 233 13 365 43 159 36 287 3 425-23 157-30 262-4 410-15v78H0v-83Z" fill="#31B873" opacity=".7" />
            </svg>
            <div className="cp-advisor-welcome-copy">
              <h2>
                <span>{bn(language, 'Welcome to')}</span>
                <strong>CashPilot!</strong>
              </h2>
              <p>{bn(language, 'Your AI Financial Advisor for smarter business decisions.')}</p>
              <div className="cp-advisor-benefits">
                <span>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M4 19V11m5 8V6m5 13v-5m5 5V3" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                  </svg>
                  <span>{bn(language, 'Get insights')}<small>{bn(language, 'from your data')}</small></span>
                </span>
                <span>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M12 3v2m0 14v2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42M3 12h2m14 0h2M5.64 18.36l1.42-1.42m9.88-9.88 1.42-1.42" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    <circle cx="12" cy="12" r="4" fill="currentColor" />
                  </svg>
                  <span>{bn(language, 'Plan ahead')}<small>{bn(language, 'with confidence')}</small></span>
                </span>
                <span>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M12 2.8 20 6v5.2c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-3.2Z" fill="currentColor" />
                    <path d="m8.5 11.8 2.2 2.2 4.8-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>{bn(language, 'Grow your')}<small>{bn(language, 'business smarter')}</small></span>
                </span>
              </div>
            </div>
            <div className="cp-advisor-welcome-art" aria-hidden="true">
              <svg viewBox="0 0 500 430" fill="none">
                <defs>
                  <linearGradient id="advisor-robot-shell" x1="227" y1="63" x2="397" y2="247" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#fff" />
                    <stop offset="1" stopColor="#CFE9DB" />
                  </linearGradient>
                  <linearGradient id="advisor-robot-body" x1="252" y1="222" x2="370" y2="365" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#fff" />
                    <stop offset="1" stopColor="#D8F0E2" />
                  </linearGradient>
                  <linearGradient id="advisor-robot-screen" x1="248" y1="91" x2="363" y2="187" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#0B4935" />
                    <stop offset="1" stopColor="#082F28" />
                  </linearGradient>
                  <linearGradient id="advisor-chart" x1="52" y1="91" x2="176" y2="216" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#fff" stopOpacity=".96" />
                    <stop offset="1" stopColor="#D9F3E2" stopOpacity=".92" />
                  </linearGradient>
                  <filter id="advisor-art-shadow" x="0" y="0" width="510" height="430" colorInterpolationFilters="sRGB">
                    <feGaussianBlur stdDeviation="9" />
                  </filter>
                </defs>
                <ellipse cx="302" cy="376" rx="129" ry="17" fill="#148B57" opacity=".16" filter="url(#advisor-art-shadow)" />
                <g transform="rotate(-5 112 153)">
                  <rect x="38" y="82" width="137" height="125" rx="22" fill="url(#advisor-chart)" stroke="#B9E6CC" strokeWidth="2" />
                  <path d="M56 178h101M61 164l22-22 20 9 35-39" stroke="#77C99A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M128 112h10v10" stroke="#77C99A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  <rect x="65" y="152" width="10" height="18" rx="3" fill="#B1E4C4" />
                  <rect x="91" y="138" width="10" height="32" rx="3" fill="#7ED39F" />
                  <rect x="117" y="126" width="10" height="44" rx="3" fill="#4DC17E" />
                </g>
                <path d="M311 35v24" stroke="#168D58" strokeWidth="9" strokeLinecap="round" />
                <circle cx="311" cy="29" r="16" fill="#20A667" stroke="#07864E" strokeWidth="3" />
                <path d="M222 105c0-34 34-58 87-58s88 24 88 60v62c0 36-32 58-88 58s-87-22-87-58v-64Z" fill="url(#advisor-robot-shell)" stroke="#A8D9BC" strokeWidth="3" />
                <rect x="240" y="92" width="139" height="100" rx="32" fill="url(#advisor-robot-screen)" />
                <path d="M269 130c5-14 19-14 24 0m31 0c5-14 19-14 24 0" stroke="#D8FFF0" strokeWidth="7" strokeLinecap="round" />
                <path d="M285 158c13 14 31 14 44 0" stroke="#8FE6B5" strokeWidth="5" strokeLinecap="round" />
                <circle cx="399" cy="143" r="25" fill="#27A96B" stroke="#D7F1E1" strokeWidth="7" />
                <path d="M246 230c0-16 13-29 29-29h70c16 0 29 13 29 29v107c0 15-12 27-27 27h-74c-15 0-27-12-27-27V230Z" fill="url(#advisor-robot-body)" stroke="#A8D9BC" strokeWidth="3" />
                <rect x="269" y="234" width="83" height="69" rx="17" fill="#0C5B3D" />
                <rect x="285" y="269" width="9" height="20" rx="3" fill="#78D89A" />
                <rect x="301" y="256" width="9" height="33" rx="3" fill="#55CB83" />
                <rect x="317" y="246" width="9" height="43" rx="3" fill="#35B970" />
                <path d="M250 247l-29-8-20 23 36 30m133-44 24 8 19 29-39 18" stroke="#DDF2E5" strokeWidth="19" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M201 262c-8 4-9 13-2 18l12 8c8 5 17 2 19-5l-29-21Zm203 10c8 0 12 8 8 15l-9 14c-5 8-15 7-19 1l20-30Z" fill="#fff" stroke="#A8D9BC" strokeWidth="3" />
                <path d="M272 360v27m62-27v27" stroke="#8DCDA5" strokeWidth="14" strokeLinecap="round" />
                <path d="M251 390h42m21 0h42" stroke="#168D58" strokeWidth="13" strokeLinecap="round" />
                <path d="m437 100 5 12 12 5-12 5-5 12-5-12-12-5 12-5 5-12Z" fill="#54C985" />
                <circle cx="195" cy="80" r="5" fill="#77D59A" />
                <circle cx="421" cy="205" r="4" fill="#9DE2B4" />
              </svg>
            </div>
          </section>
        )}

        {/* Chronological Exchanges */}
        {exchanges.map((item) => {
          const r = item.response
          const headline = bn(language, r.headline || r.summary)
          const showVerified =
            r.figures.length > 0 && r.number_check_passed && !r.fallback_used && !r.off_topic
          const showFallbackBadge = r.fallback_used && !r.off_topic
          const howOpen = Boolean(openSections[`${item.id}-how`])
          const expandedTable = Boolean(showAllRows[item.id])
          const visibleRows = expandedTable ? r.table_rows : r.table_rows.slice(0, 5)

          const followUps: Array<{ label: string; prompt?: string; scenario?: ScenarioRequestPayload }> =
            []
          if (r.suggested_scenario && onOpenScenario) {
            followUps.push({ label: bn(language, 'Test in Scenario Lab →'), scenario: r.suggested_scenario })
          }
          if (r.tools_called.some((t) => t.tool === 'run_scenario')) {
            followUps.push({ label: bn(language, 'What about 20,000?'), prompt: 'Can I afford a 20,000 purchase?' })
          }
          if (!r.off_topic && r.table_rows.length === 0) {
            followUps.push({
              label: bn(language, 'Which stock is tied up?'),
              prompt: "What's tied up in slow stock and dues?",
            })
          }
          if (!r.off_topic && !r.tools_called.some((t) => t.tool === 'get_financial_readiness')) {
            followUps.push({
              label: bn(language, 'What hurts my readiness?'),
              prompt: 'What hurts my readiness score?',
            })
          }

          return (
            <div key={item.id} className="cp-enter space-y-3">
              {/* User Bubble (Right) */}
              <div className="flex justify-end">
                <div className="max-w-[82%] rounded-2xl rounded-br-sm border border-[var(--border-glass)] bg-[var(--bg-surface-strong)] px-4 py-2.5 text-sm font-medium text-[var(--ink)]">
                  {bn(language, item.question)}
                </div>
              </div>

              {/* Answer Card (Left, flat lightly bordered) */}
              <article className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-secondary)] p-4 sm:p-5 space-y-4">
                {/* Headline + Single Trust Badge */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-[20px] font-semibold leading-snug text-[var(--ink)] flex-1 min-w-[220px]">
                    {headline}
                  </h2>

                  {showVerified && (
                    <span
                      title={bn(language, 'Every figure in this answer came directly from a backend calculation.')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400"
                    >
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-3.5 w-3.5">
                        <path d="M8 2l4.5 1.8v3.5c0 2.8-1.9 5.1-4.5 5.8C5.4 12.4 3.5 10.1 3.5 7.3V3.8L8 2z" />
                        <path d="M6 8l1.4 1.4L10.3 6.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      {bn(language, 'Checked against your records')}
                    </span>
                  )}

                  {showFallbackBadge && (
                    <span className="inline-flex items-center rounded-full border border-[var(--border-glass)] bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-[var(--ink-muted)]">
                      {bn(language, 'Direct from your data')}
                    </span>
                  )}
                </div>

                {/* Key-Figure Tiles (2–4 stat tiles, 2 per row on mobile) */}
                {(r.figures.length > 0 || r.status_label) && !r.off_topic && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {r.figures.slice(0, r.status_label ? 3 : 4).map((fig) => (
                      <div
                        key={`${fig.tool}-${fig.field}`}
                        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3"
                      >
                        <p className="text-xs text-[var(--ink-muted)] truncate">{bn(language, fig.label)}</p>
                        <p className="mt-1 text-lg font-semibold tabular-nums text-[var(--ink)]">
                          {fig.unit === '%'
                            ? `${formatNumber(Number(fig.value), language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
                            : fig.unit === 'units' || fig.unit === 'days'
                              ? `${formatSmartQty(fig.value, language)} ${bn(language, fig.unit)}`
                              : formatWholeMoney(fig.value, business.currency, language)}
                        </p>
                      </div>
                    ))}
                    {r.status_label && (
                      <div
                        className={`rounded-xl border px-3.5 py-3 ${
                          r.status_tone === 'green'
                            ? 'border-emerald-500/30 bg-emerald-500/10'
                            : r.status_tone === 'red'
                              ? 'border-red-500/30 bg-red-500/10'
                              : r.status_tone === 'amber'
                                ? 'border-amber-500/30 bg-amber-500/10'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                        }`}
                      >
                        <p className="text-xs text-[var(--ink-muted)]">{bn(language, 'Status')}</p>
                        <p
                          className={`mt-1 text-base font-semibold ${
                            r.status_tone === 'green'
                              ? 'text-emerald-400'
                              : r.status_tone === 'red'
                                ? 'text-red-400'
                                : r.status_tone === 'amber'
                                  ? 'text-amber-300'
                                  : 'text-[var(--ink)]'
                          }`}
                        >
                          {bn(language, r.status_label)}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Compact Table for Stock / Dues */}
                {r.table_rows.length > 0 && (
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-hairline)] text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">
                        <tr>
                          <th className="px-3.5 py-2">{bn(language, 'Item / Party')}</th>
                          <th className="px-3.5 py-2 text-right">{bn(language, 'Qty / Due')}</th>
                          <th className="px-3.5 py-2 text-right">{bn(language, 'Value')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {visibleRows.map((row, idx) => (
                          <tr key={`${row.name}-${idx}`}>
                            <td className="px-3.5 py-2 font-medium text-[var(--ink)]">
                              <span>{localizeUnitText(language, localizeDigits(row.name, language))}</span>
                              {row.status && row.status !== 'Healthy' && (
                                <span
                                  className={`ml-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                    row.status === 'Slow' || row.status === 'Overdue'
                                      ? 'bg-amber-500/15 text-amber-300'
                                      : 'bg-red-500/15 text-red-300'
                                  }`}
                                >
                                  {bn(language, row.status)}
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-2 text-right tabular-nums text-[var(--ink-muted)]">
                              {localizeUnitText(language, localizeDigits(row.qty_label, language))}
                            </td>
                            <td className="px-3.5 py-2 text-right tabular-nums font-medium text-[var(--ink)]">
                              {formatWholeMoney(row.value, business.currency, language)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {r.table_rows.length > 5 && (
                      <div className="border-t border-[var(--border-hairline)] px-3.5 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setShowAllRows((prev) => ({ ...prev, [item.id]: !expandedTable }))
                          }
                          className="text-xs font-medium text-[var(--accent)] hover:underline"
                        >
                          {expandedTable ? bn(language, 'Show top 5') : `${bn(language, 'Show all')} (${r.table_rows.length})`}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Mini Chart (Forecast / Scenario only) */}
                {r.chart_series.length > 1 && (
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                    <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--ink-muted)]">
                      <span>{bn(language, 'Projected closing cash')}</span>
                      <span className="tabular-nums">
                        {bn(language, 'Reserve')}: {formatWholeMoney(r.chart_series[0].reserve, business.currency, language)}
                      </span>
                    </div>
                    <div className="h-36 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={r.chart_series.map((pt) => ({
                            date: formatDate(pt.date, language, { day: 'numeric', month: 'short' }),
                            baseline: Number(pt.baseline),
                            simulated: pt.simulated !== null ? Number(pt.simulated) : undefined,
                          }))}
                          margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(137, 189, 171, 0.12)" />
                          <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#9AB8AC' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#9AB8AC' }} width={54} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#101B1B',
                              borderRadius: '10px',
                              border: '1px solid rgba(137, 189, 171, 0.25)',
                              fontSize: '12px',
                              color: '#E7F4EF',
                            }}
                            formatter={(v, name) => [
                              formatWholeMoney(String(v ?? 0), business.currency, language),
                              String(name ?? ''),
                            ]}
                          />
                          <ReferenceLine
                            y={Number(r.chart_series[0].reserve)}
                            stroke="#f87171"
                            strokeDasharray="4 4"
                          />
                          <Line
                            type="monotone"
                            dataKey="baseline"
                            name={bn(language, 'Baseline')}
                            stroke="#9AB8AC"
                            strokeWidth={1.8}
                            dot={false}
                          />
                          {r.chart_series.some((pt) => pt.simulated !== null) && (
                            <Line
                              type="monotone"
                              dataKey="simulated"
                              name={bn(language, 'Simulated')}
                              stroke="var(--accent)"
                              strokeWidth={2.4}
                              dot={false}
                            />
                          )}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Off-Topic Clickable Topic Chips */}
                {r.off_topic && (
                  <div className="flex flex-wrap gap-2">
                    {SUPPORTED_TOPICS.map((t) => (
                      <button
                        key={t.label}
                        type="button"
                        disabled={askMutation.isPending}
                        onClick={() => submitQuestion(t.prompt)}
                        className="cp-btn rounded-full border border-[var(--border-glass)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        {bn(language, t.label)}
                      </button>
                    ))}
                  </div>
                )}

                {/* Collapsed Detail Section: How I got this */}
                {!r.off_topic && r.tools_called.length > 0 && (
                  <div className="border-t border-[var(--border-hairline)] text-xs">
                    <button
                      type="button"
                      onClick={() => toggleSection(`${item.id}-how`)}
                      className="flex w-full items-center justify-between py-2 text-left text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      <span>{howOpen ? '▾' : '▸'} {bn(language, 'How I got this')}</span>
                      <span className="tabular-nums">{r.tools_called.length} {bn(language, 'checks')}</span>
                    </button>
                    {howOpen && (
                      <div className="pb-2.5 space-y-2">
                        {r.tools_called.map((tc, i) => (
                          <div
                            key={`${tc.tool}-${i}`}
                            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 flex flex-wrap justify-between gap-2 font-mono text-[11px]"
                          >
                            <span className="text-[var(--ink)]">{tc.tool}</span>
                            <span className="text-[var(--ink-muted)] truncate max-w-md">
                              {JSON.stringify(tc.args)} → {bn(language, tc.summary)}
                            </span>
                          </div>
                        ))}
                        {r.evidence.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {r.evidence.map((ev) => (
                              <span
                                key={ev}
                                className="rounded bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-muted)]"
                              >
                                {ev}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Follow-up Chips */}
                {followUps.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {followUps.map((f) =>
                      f.scenario && onOpenScenario ? (
                        <button
                          key={f.label}
                          type="button"
                          onClick={() => onOpenScenario(f.scenario!)}
                          className="cp-btn cp-advisor-primary rounded-lg px-3 py-1.5 text-xs font-semibold"
                        >
                          {bn(language, f.label)}
                        </button>
                      ) : (
                        <button
                          key={f.label}
                          type="button"
                          disabled={askMutation.isPending}
                          onClick={() => f.prompt && submitQuestion(f.prompt)}
                          className="cp-btn rounded-lg border border-[var(--border-glass)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
                        >
                          {bn(language, f.label)}
                        </button>
                      ),
                    )}
                  </div>
                )}
              </article>
            </div>
          )
        })}

        {/* Pending Question + Rotating Skeleton Loader */}
        {askMutation.isPending && pendingQuestion && (
          <div className="space-y-3">
            <div className="flex justify-end">
              <div className="max-w-[82%] rounded-2xl rounded-br-sm border border-[var(--border-glass)] bg-[var(--bg-surface-strong)] px-4 py-2.5 text-sm font-medium text-[var(--ink)]">
                {pendingQuestion}
              </div>
            </div>
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-secondary)] p-5 space-y-3">
              <p className="text-sm font-medium text-[var(--accent)]">
                {bn(language, LOADING_MESSAGES[loadingIdx])}
              </p>
              <div className="h-5 w-3/4 rounded bg-white/[0.06] animate-pulse" />
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-16 rounded-xl bg-white/[0.04] animate-pulse" />
                ))}
              </div>
            </div>
          </div>
        )}

        <div ref={threadEndRef} />
      </div>

      {/* Pinned Composer */}
      <div className="cp-advisor-composer-dock sticky bottom-0 z-20 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 sm:px-6 rounded-b-2xl">
        {hasThread && (
          <div className="mb-2.5 flex gap-2 overflow-x-auto pb-1">
            {THEME_PROMPTS.slice(0, 4).map((item) => (
              <button
                key={item.prompt}
                type="button"
                disabled={askMutation.isPending}
                onClick={() => submitQuestion(item.prompt)}
                className="cp-btn shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-secondary)] px-3 py-1 text-xs text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)] disabled:opacity-50"
              >
                {bn(language, item.prompt)}
              </button>
            ))}
          </div>
        )}

        {(askMutation.isError || overLimit) && (
          <p className="mb-2 text-xs text-red-400">
            {overLimit
              ? bn(language, 'Question exceeds the 500-character limit.')
              : bn(language, askMutation.error?.message ?? '')}
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            submitQuestion(question)
          }}
          className={`cp-advisor-composer flex items-end gap-2 rounded-full border bg-[var(--surface-secondary)] px-4 py-2 transition-colors ${
            overLimit || askMutation.isError
              ? 'border-red-500/70'
              : 'border-[var(--border-glass)] focus-within:border-[var(--accent)] focus-within:ring-1 focus-within:ring-[var(--accent)]/40'
          }`}
        >
          <textarea
            ref={composerRef}
            rows={1}
            disabled={askMutation.isPending}
            placeholder={bn(language, 'Ask about cash, stock, dues, or readiness…')}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submitQuestion(question)
              }
            }}
            style={{ background: 'transparent', border: 'none', boxShadow: 'none' }}
            className="cp-advisor-message-input max-h-28 flex-1 resize-none !bg-transparent !border-0 !shadow-none py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none disabled:opacity-60"
          />
          {showCounter && (
            <span
              className={`pb-1.5 text-xs tabular-nums ${
                overLimit ? 'text-red-400' : 'text-[var(--ink-muted)]'
              }`}
            >
              {question.length}/500
            </span>
          )}
          <VoiceAssistantLauncher className="cp-advisor-microphone cp-btn inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-glass)] bg-[var(--surface-secondary)] text-[var(--ink-muted)] hover:text-[var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]" />
          <button
            type="submit"
            disabled={askMutation.isPending || !question.trim() || overLimit}
            aria-label={bn(language, 'Send question')}
            className="cp-advisor-send cp-btn cp-advisor-primary inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-semibold disabled:opacity-40"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4">
              <path d="m3 10 14-7-5 15-3.2-6.1L3 10Z" fill="currentColor" stroke="none" />
              <path d="m8.8 11.9 4.1-4.1" stroke="white" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
        </form>
        <p className="mt-1.5 text-center text-xs text-[var(--ink-muted)]">
          {bn(language, 'Estimates from your records, not financial advice')}
        </p>
      </div>
      </div>
    </div>
  )
}
