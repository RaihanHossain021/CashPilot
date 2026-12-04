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
import { api } from '../api'
import type {
  AdvisorAskResponse,
  BusinessOut,
  ScenarioRequestPayload,
} from '../types'
import { bn, useAppLanguage } from '../components/LanguageContext'

interface AdvisorPageProps {
  business: BusinessOut
  onOpenScenario?: (scenario: ScenarioRequestPayload) => void
}

interface ThemePrompt {
  theme: string
  prompt: string
  icon: 'cash' | 'afford' | 'stock' | 'readiness' | 'inventory' | 'loan'
}

const THEME_PROMPTS: ThemePrompt[] = [
  { theme: 'Cash', prompt: 'Why could I run short next week?', icon: 'cash' },
  { theme: 'Affordability', prompt: 'Can I afford a 15,000 purchase?', icon: 'afford' },
  { theme: 'Stock', prompt: "What's tied up in slow stock and dues?", icon: 'stock' },
  { theme: 'Readiness', prompt: 'What hurts my readiness score?', icon: 'readiness' },
  { theme: 'Inventory', prompt: 'What is my groceries quantity in stock?', icon: 'inventory' },
  { theme: 'Borrowing', prompt: 'Should I take a loan?', icon: 'loan' },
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

function formatWholeMoney(raw: string | number, currency: string): string {
  const num = Number(raw)
  if (!Number.isFinite(num)) return String(raw)
  const rounded = Math.round(num)
  const sym =
    currency.toUpperCase() === 'BDT' ? '৳' : currency.toUpperCase() === 'USD' ? '$' : `${currency} `
  const formatted = Math.abs(rounded).toLocaleString('en-US')
  return rounded < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`
}

function formatSmartQty(raw: string | number): string {
  const num = Number(raw)
  if (!Number.isFinite(num)) return String(raw)
  if (Math.abs(num - Math.round(num)) < 1e-6) {
    return Math.round(num).toLocaleString('en-US')
  }
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

function PromptIcon({ kind }: { kind: ThemePrompt['icon'] }) {
  const common = 'h-4 w-4 text-[var(--accent)] shrink-0'
  switch (kind) {
    case 'cash':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={common}>
          <path d="M3 14l4-4 3 3 7-7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13 6h4v4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'afford':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={common}>
          <rect x="3" y="5" width="14" height="10" rx="2" />
          <path d="M3 9h14" />
        </svg>
      )
    case 'stock':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={common}>
          <path d="M4 7l6-3 6 3v6l-6 3-6-3V7z" strokeLinejoin="round" />
          <path d="M10 10v6M4 7l6 3 6-3" strokeLinejoin="round" />
        </svg>
      )
    case 'readiness':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={common}>
          <path d="M10 3l6 2.5v4.5c0 3.7-2.6 6.7-6 7.5-3.4-.8-6-3.8-6-7.5V5.5L10 3z" />
          <path d="M7.5 10l1.8 1.8L13 8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'inventory':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={common}>
          <path d="M4 6h12M4 10h12M4 14h8" strokeLinecap="round" />
        </svg>
      )
    case 'loan':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={common}>
          <circle cx="10" cy="10" r="7" />
          <path d="M10 6.5v7M7.8 8.5c0-1 .9-1.5 2.2-1.5s2.2.5 2.2 1.5-1 1.4-2.2 1.5-2.2.5-2.2 1.5.9 1.5 2.2 1.5 2.2-.5 2.2-1.5" strokeLinecap="round" />
        </svg>
      )
  }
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
    <div className="cp-enter mx-auto flex h-[calc(100dvh-7.5rem)] max-w-6xl overflow-hidden rounded-2xl border border-[var(--border-glass)] bg-[var(--bg-surface)]">
      {/* Chat Sessions Sidebar */}
      <aside
        className={`${
          showSidebarMobile ? 'flex' : 'hidden'
        } md:flex h-full w-full md:w-64 shrink-0 flex-col overflow-hidden border-b md:border-b-0 md:border-r border-[var(--border-hairline)] bg-[var(--surface-secondary)]`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] p-3">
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

        <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
          <div>
            <div className="flex items-center justify-between px-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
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
              <p className="mt-2 px-2 text-xs text-[var(--ink-muted)]">
                {bn(language, 'No saved chats yet. Ask a question to start.')}
              </p>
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
            <div className="border-t border-[var(--border-hairline)] pt-3">
              <div className="flex items-center justify-between px-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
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
      <div className={`${showSidebarMobile ? 'hidden md:flex' : 'flex'} min-h-0 min-w-0 flex-1 flex-col`}>
        {/* Slim Header */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-3.5">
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
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-glass)] bg-[var(--surface-highlight)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            {bn(language, 'Read-only · grounded in records')}
          </span>
        </header>

      {/* Conversation Thread / Empty State */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
        {!hasThread && (
          <div className="space-y-5 py-4">
            <div className="space-y-1">
              <h2 className="text-[20px] font-semibold tracking-tight text-[var(--ink)]">
                {bn(language, 'Ask about your business finances')}
              </h2>
              <p className="text-sm text-[var(--ink-muted)]">
                {bn(language, 'Every figure is calculated from your live ledger, inventory, and forecast—never guessed.')}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {THEME_PROMPTS.map((item) => (
                <button
                  key={item.prompt}
                  type="button"
                  disabled={askMutation.isPending}
                  onClick={() => submitQuestion(item.prompt)}
                  className="cp-btn flex flex-col items-start gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-secondary)] p-3.5 text-left transition-colors hover:border-[var(--accent)]"
                >
                  <div className="flex items-center gap-2">
                    <PromptIcon kind={item.icon} />
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      {bn(language, item.theme)}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-[var(--ink)]">{bn(language, item.prompt)}</p>
                </button>
              ))}
            </div>

            {historyQuery.data && historyQuery.data.length > 0 && (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-secondary)] p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  {bn(language, 'Recent questions')}
                </p>
                <div className="mt-2.5 divide-y divide-[var(--border-hairline)]">
                  {historyQuery.data.slice(0, 4).map((log) => (
                    <button
                      key={log.id}
                      type="button"
                      onClick={() => submitQuestion(log.question)}
                      className="block w-full py-2 text-left text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      {log.question}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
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
                            ? `${Number(fig.value).toFixed(1)}%`
                            : fig.unit === 'units' || fig.unit === 'days'
                              ? `${formatSmartQty(fig.value)} ${bn(language, fig.unit)}`
                              : formatWholeMoney(fig.value, business.currency)}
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
                              <span>{row.name}</span>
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
                              {row.qty_label}
                            </td>
                            <td className="px-3.5 py-2 text-right tabular-nums font-medium text-[var(--ink)]">
                              {formatWholeMoney(row.value, business.currency)}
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
                        {bn(language, 'Reserve')}: {formatWholeMoney(r.chart_series[0].reserve, business.currency)}
                      </span>
                    </div>
                    <div className="h-36 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={r.chart_series.map((pt) => ({
                            date: pt.date.slice(5),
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
                              formatWholeMoney(String(v ?? 0), business.currency),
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
      <div className="sticky bottom-0 z-20 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 sm:px-6 rounded-b-2xl">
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
              : askMutation.error?.message}
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            submitQuestion(question)
          }}
          className={`flex items-end gap-2 rounded-full border bg-[var(--surface-secondary)] px-4 py-2 transition-colors ${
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
            className="max-h-28 flex-1 resize-none !bg-transparent !border-0 !shadow-none py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none disabled:opacity-60"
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
          <button
            type="submit"
            disabled={askMutation.isPending || !question.trim() || overLimit}
            aria-label={bn(language, 'Send question')}
            className="cp-btn cp-advisor-primary inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-semibold disabled:opacity-40"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4">
              <path d="M10 15V5M5.5 9.5L10 5l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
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
