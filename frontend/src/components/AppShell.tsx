import { useEffect, useState, type ReactNode } from 'react'
import { RevealOnScroll } from './RevealOnScroll'
import { CursorSpotlight } from './CursorSpotlight'
import { GlobalSearch } from './GlobalSearch'
import { VoiceAssistant } from './VoiceAssistant'
import { formatNumber } from '../api'
import type { BusinessOut } from '../types'
import { bn, localizeDigits, useAppLanguage } from './LanguageContext'

export type NavTab = 'dashboard' | 'ledger' | 'parties' | 'inventory' | 'advisor' | 'scenarios' | 'profile'

interface AppShellProps {
  business: BusinessOut
  activeTab: NavTab
  onSignOut: () => void
  children: ReactNode
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: 'dashboard' | 'ledger' | 'parties' | 'inventory' | 'advisor' | 'scenarios'; soon?: boolean }> = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'inventory', label: 'Inventory', icon: 'inventory' },
  { id: 'ledger', label: 'Transactions', icon: 'ledger' },
  { id: 'parties', label: 'Parties', icon: 'parties' },
  { id: 'advisor', label: 'Advisor', icon: 'advisor' },
  { id: 'scenarios', label: 'Scenario Lab', icon: 'scenarios' },
]

function WorkspaceIcon({ name, className = 'h-[18px] w-[18px]' }: { name: 'dashboard' | 'ledger' | 'parties' | 'inventory' | 'advisor' | 'scenarios' | 'profile' | 'signout'; className?: string }) {
  const shared = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className, 'aria-hidden': true as const }
  switch (name) {
    case 'dashboard': return <svg {...shared}><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>
    case 'ledger': return <svg {...shared}><path d="M7 3.5h8l3 3v14H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M15 3.5v4h4M9 12h6m-6 4h6"/></svg>
    case 'parties': return <svg {...shared}><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0m1-11a3 3 0 0 1 0 5.8M17 15a4.5 4.5 0 0 1 3.5 4"/></svg>
    case 'inventory': return <svg {...shared}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.5 7.5 7.5 4 7.5-4M12 12v8.5M8 5.2l8 4.5"/></svg>
    case 'advisor': return <svg {...shared}><path d="M12 3.5a6 6 0 0 0-3.8 10.6c.8.7 1.3 1.5 1.3 2.4h5c0-.9.5-1.7 1.3-2.4A6 6 0 0 0 12 3.5Z"/><path d="M9.5 19h5m-4 2h3M12 1v1"/></svg>
    case 'scenarios': return <svg {...shared}><path d="M4 18.5 9 13l3 2 7-8"/><path d="M14.5 7H19v4.5M4 4v16h16"/></svg>
    case 'profile': return <svg {...shared}><circle cx="12" cy="8" r="3.2"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>
    case 'signout': return <svg {...shared}><path d="M10 17l5-5-5-5m5 5H3m9-9h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg>
  }
}

export function AppShell({
  business,
  activeTab,
  onSignOut,
  children,
}: AppShellProps) {
  const [isDarkTheme, setIsDarkTheme] = useState(
    () => window.localStorage.getItem('cashpilot-theme') === 'dark',
  )
  const { language, toggleLanguage } = useAppLanguage()
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
    () => window.localStorage.getItem('cashpilot-sidebar') === 'collapsed',
  )

  useEffect(() => {
    document.documentElement.classList.toggle('cp-dark-theme', isDarkTheme)
    document.documentElement.classList.toggle('cp-light-theme', !isDarkTheme)
    window.localStorage.setItem('cashpilot-theme', isDarkTheme ? 'dark' : 'light')
  }, [isDarkTheme])

  useEffect(() => {
    window.localStorage.setItem('cashpilot-sidebar', isSidebarCollapsed ? 'collapsed' : 'expanded')
  }, [isSidebarCollapsed])

  const shellColors = isDarkTheme
    ? {
        bg: '#0E1A11',
        card: '#152418',
        border: '#263B2A',
        ink: '#F2F6EE',
        muted: '#99AA9B',
        accent: '#8BD763',
        accentSoft: 'rgba(139, 215, 99, 0.14)',
      }
    : {
        bg: '#EEF3E4',
        card: '#F7FAF0',
        border: '#D5DFC6',
        ink: '#162319',
        muted: '#526356',
        accent: '#266D3E',
        accentSoft: '#DDE9D2',
      }

  return (
    <VoiceAssistant
      business={business}
      showFloatingLauncher={!['dashboard', 'scenarios', 'advisor'].includes(activeTab)}
      isAssistantHidden={activeTab === 'dashboard' || activeTab === 'scenarios'}
    >
      <div
        style={{ backgroundColor: shellColors.bg, color: shellColors.ink }}
        className="cp-app-shell min-h-screen flex flex-col transition-colors duration-200"
      >
      <CursorSpotlight />
      <header className="cp-app-header sticky top-0 z-30 px-4 sm:px-6 pt-2.5">
        <div
          style={{ backgroundColor: shellColors.card, borderColor: shellColors.border }}
          className="cp-header-inner mx-auto max-w-[1720px] rounded-2xl border px-4 py-2"
        >
          <a href="#/dashboard" aria-label={bn(language, 'Go to CashPilot Dashboard', 'ক্যাশপাইলট ড্যাশবোর্ডে যান')} title={bn(language, 'Dashboard')} className="cp-header-brand cp-btn flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl text-left no-underline hover:opacity-85">
            <span
              style={{ backgroundColor: shellColors.accentSoft, color: shellColors.accent }}
              className="cp-brand-mark flex h-8 w-8 items-center justify-center rounded-lg"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                <rect x="4" y="13" width="4" height="7" rx="1" opacity="0.65" />
                <rect x="10" y="8" width="4" height="12" rx="1" opacity="0.85" />
                <rect x="16" y="4" width="4" height="16" rx="1" />
              </svg>
            </span>
            <span style={{ color: shellColors.ink }} className="truncate text-lg font-bold tracking-tight sm:text-xl">CashPilot</span>
          </a>

          <div className="cp-business-summary min-w-0">
            <p style={{ color: shellColors.ink }} className="truncate text-sm font-semibold tracking-tight">
              {localizeDigits(business.name, language)}
            </p>
            <p style={{ color: shellColors.muted }} className="cp-business-meta text-[11px]">
              <span>{bn(language, business.vertical)}</span>
              <span aria-hidden="true">·</span>
              <span>{business.currency}</span>
              <span aria-hidden="true">·</span>
              <span>
                {bn(language, 'Reserve')} <span className="tabular-nums font-semibold">{formatNumber(business.min_cash_reserve, language, { maximumFractionDigits: 2 })}</span>
              </span>
            </p>
          </div>

          <div className="cp-header-actions flex items-center gap-1.5">
            <GlobalSearch business={business} />
            <button type="button" onClick={toggleLanguage} aria-label={bn(language, language === 'en' ? 'Switch language to Bangla' : 'Switch language to English')} aria-pressed={language === 'bn'} style={{ backgroundColor: shellColors.bg, borderColor: shellColors.border, color: shellColors.ink }} className="cp-btn h-8 rounded-lg border px-2.5 text-xs font-semibold">
              {language === 'en' ? 'বাংলা' : 'English'}
            </button>
            <button
              type="button"
              onClick={() => setIsDarkTheme((current) => !current)}
              aria-pressed={isDarkTheme}
              aria-label={bn(language, isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode')}
              title={bn(language, isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode')}
              style={{ backgroundColor: shellColors.bg, borderColor: shellColors.border, color: shellColors.ink }}
              className="cp-btn flex h-8 w-8 items-center justify-center rounded-lg border"
            >
              {isDarkTheme ? (
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4"><circle cx="12" cy="12" r="4"/><path strokeLinecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
              ) : (
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4"><path strokeLinecap="round" strokeLinejoin="round" d="M20.5 15.2A8.7 8.7 0 0 1 8.8 3.5 8.8 8.8 0 1 0 20.5 15.2Z"/></svg>
              )}
            </button>
            <a
              href="#/profile"
              aria-label={bn(language, 'Open Business Profile')}
              title={bn(language, 'Business Profile')}
              style={{ borderColor: shellColors.border, color: shellColors.ink }}
              className="cp-btn flex h-8 w-8 items-center justify-center rounded-lg border no-underline hover:opacity-80"
            >
              <WorkspaceIcon name="profile" className="h-4 w-4" />
            </a>
          </div>
        </div>
      </header>

      <div className="cp-workspace mx-auto flex w-full max-w-[1720px] flex-1 gap-4 px-4 sm:px-6">
        <aside
          style={{ backgroundColor: shellColors.card, borderColor: shellColors.border }}
          className={`cp-sidebar sticky top-20 mt-3 flex h-[calc(100vh-6rem)] shrink-0 flex-col self-start overflow-y-auto rounded-2xl border p-2 ${
            isSidebarCollapsed ? 'cp-sidebar-collapsed' : ''
          }`}
        >
          <div className="cp-sidebar-heading flex min-h-8 items-center justify-between gap-2 px-2 py-1.5">
            {!isSidebarCollapsed && (
              <span style={{ color: shellColors.muted }} className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.13em]">
              <span style={{ backgroundColor: shellColors.accent }} className="h-1.5 w-1.5 rounded-full" aria-hidden="true" />{bn(language, 'Navigation')}
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed((current) => !current)}
              aria-label={bn(language, isSidebarCollapsed ? 'Expand navigation' : 'Collapse navigation')}
              aria-expanded={!isSidebarCollapsed}
              title={bn(language, isSidebarCollapsed ? 'Expand navigation' : 'Collapse navigation')}
              style={{ color: shellColors.muted }}
              className="cp-btn cp-sidebar-collapse ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-transparent hover:opacity-100"
            >
              {isSidebarCollapsed ? '›' : '‹'}
            </button>
          </div>
          <nav aria-label={bn(language, 'Primary navigation')} className="cp-sidebar-nav mt-1 flex flex-1 flex-col gap-0.5">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id
              return (
              <a
                  key={item.id}
                  href={`#/${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  aria-label={bn(language, item.label)}
                  title={isSidebarCollapsed ? bn(language, item.label) : undefined}
                  className={`cp-btn cp-sidebar-link flex min-h-[36px] items-center gap-2.5 rounded-xl border border-transparent px-2.5 py-1.5 text-left text-[13px] font-medium no-underline ${
                    active ? 'cp-sidebar-link-active' : ''
                  }`}
                >
                  <span className="cp-sidebar-mark flex h-6 w-6 shrink-0 items-center justify-center rounded-lg">
                    <WorkspaceIcon name={item.icon} className="h-4 w-4" />
                  </span>
                  <span className="cp-nav-label min-w-0 flex-1 truncate">{bn(language, item.label)}</span>
              </a>
              )
            })}
          </nav>
          <div style={{ borderColor: shellColors.border }} className="cp-sidebar-footer mt-auto border-t pt-2">
            <a href="#/profile" aria-current={activeTab === 'profile' ? 'page' : undefined} aria-label={bn(language, 'Open Business Profile')} title={isSidebarCollapsed ? bn(language, 'Profile') : undefined} className={`cp-btn cp-sidebar-link flex min-h-[36px] w-full items-center gap-2.5 rounded-xl border border-transparent px-2.5 py-1.5 text-left text-[13px] font-medium no-underline ${activeTab === 'profile' ? 'cp-sidebar-link-active' : ''}`}>
              <span className="cp-sidebar-mark flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"><WorkspaceIcon name="profile" className="h-4 w-4" /></span>
              <span className="cp-nav-label min-w-0 flex-1 truncate">{bn(language, 'Profile')}</span>
            </a>
            <button type="button" onClick={onSignOut} aria-label={bn(language, 'Sign out')} title={isSidebarCollapsed ? bn(language, 'Sign out') : undefined} className="cp-btn cp-sidebar-link mt-0.5 flex min-h-[36px] w-full items-center gap-2.5 rounded-xl border border-transparent px-2.5 py-1.5 text-left text-[13px] font-medium hover:bg-red-500/10 hover:text-red-500">
              <span className="cp-sidebar-mark flex h-6 w-6 shrink-0 items-center justify-center rounded-lg" aria-hidden="true">
                <WorkspaceIcon name="signout" className="h-4 w-4" />
              </span>
              <span className="cp-nav-label min-w-0 flex-1 truncate">{bn(language, 'Sign Out')}</span>
            </button>
          </div>
        </aside>

        <main className="cp-workspace-main min-w-0 flex-1 py-6">
          <RevealOnScroll key={activeTab}>{children}</RevealOnScroll>
        </main>
      </div>
      </div>
    </VoiceAssistant>
  )
}
