import { useEffect, useState, type ReactNode } from 'react'
import { RevealOnScroll } from './RevealOnScroll'
import { CursorSpotlight } from './CursorSpotlight'
import { GlobalSearch } from './GlobalSearch'
import type { BusinessOut } from '../types'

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
    () => window.localStorage.getItem('cashpilot-theme') !== 'light',
  )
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

  return (
    <div className="cp-app-shell min-h-screen flex flex-col">
      <CursorSpotlight />
      <header className="cp-app-header sticky top-0 z-30 px-4 sm:px-6 pt-3">
        <div className="cp-header-inner mx-auto max-w-[1720px] glass-panel rounded-2xl px-4 sm:px-6 py-3">
          <a href="#/dashboard" aria-label="Go to CashPilot Dashboard" title="Dashboard" className="cp-header-brand cp-btn flex min-w-0 cursor-pointer items-center gap-3 rounded-xl text-left no-underline hover:opacity-85">
            <span className="cp-brand-mark flex h-9 w-9 items-center justify-center rounded-xl bg-[#087E8B] text-sm font-semibold text-white shadow-sm">CP</span>
            <span className="truncate text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">CashPilot</span>
          </a>

          <div className="cp-business-summary min-w-0">
            <p className="truncate text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
              {business.name}
            </p>
            <p className="cp-business-meta text-xs text-slate-500">
              <span>{business.vertical}</span>
              <span aria-hidden="true">·</span>
              <span>{business.currency}</span>
              <span aria-hidden="true">·</span>
              <span>
                Reserve <span className="tabular-nums font-semibold">{Number(business.min_cash_reserve).toLocaleString()}</span>
              </span>
            </p>
          </div>

          <div className="cp-header-actions flex items-center gap-2">
            <GlobalSearch business={business} />
            <button
              type="button"
              onClick={() => setIsDarkTheme((current) => !current)}
              aria-pressed={isDarkTheme}
              aria-label={isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
              className="cp-btn flex h-10 w-10 items-center justify-center rounded-xl glass-panel-soft text-slate-700 hover:text-[#0d7480]"
            >
              {isDarkTheme ? (
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><circle cx="12" cy="12" r="4"/><path strokeLinecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
              ) : (
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><path strokeLinecap="round" strokeLinejoin="round" d="M20.5 15.2A8.7 8.7 0 0 1 8.8 3.5 8.8 8.8 0 1 0 20.5 15.2Z"/></svg>
              )}
            </button>
            <a
              href="#/profile"
              aria-label="Open Business Profile"
              title="Business Profile"
              className="cp-btn flex h-10 w-10 items-center justify-center rounded-xl border border-transparent text-slate-700 no-underline hover:bg-slate-900/[0.06] hover:text-slate-900"
            >
              <WorkspaceIcon name="profile" className="h-5 w-5" />
            </a>
          </div>
        </div>
      </header>

      <div className="cp-workspace mx-auto flex w-full max-w-[1720px] flex-1 gap-4 px-4 sm:px-6">
        <aside
          className={`cp-sidebar glass-panel sticky top-24 mt-4 flex h-[calc(100vh-7rem)] shrink-0 flex-col self-start overflow-y-auto rounded-2xl p-2.5 ${
            isSidebarCollapsed ? 'cp-sidebar-collapsed' : ''
          }`}
        >
          <div className="cp-sidebar-heading flex min-h-10 items-center justify-between gap-2 px-2.5 py-2">
            {!isSidebarCollapsed && (
              <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.13em] text-slate-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden="true" />Navigation
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed((current) => !current)}
              aria-label={isSidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
              aria-expanded={!isSidebarCollapsed}
              title={isSidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
              className="cp-btn cp-sidebar-collapse ml-auto flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-slate-600 hover:bg-slate-900/[0.06] hover:text-slate-900"
            >
              {isSidebarCollapsed ? '›' : '‹'}
            </button>
          </div>
          <nav aria-label="Primary navigation" className="cp-sidebar-nav mt-1 flex flex-1 flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id
              return (
              <a
                  key={item.id}
                  href={`#/${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  aria-label={item.label}
                  title={isSidebarCollapsed ? item.label : undefined}
                  className={`cp-btn cp-sidebar-link flex min-h-[42px] items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 text-left text-sm font-medium no-underline ${
                    active
                      ? 'cp-sidebar-link-active'
                      : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                  }`}
                >
                  <span className="cp-sidebar-mark flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]">
                    <WorkspaceIcon name={item.icon} />
                  </span>
                  <span className="cp-nav-label min-w-0 flex-1 truncate">{item.label}</span>
                  {item.soon && !isSidebarCollapsed && (
                    <span className="rounded-md bg-slate-900/8 px-1.5 py-0.5 text-[10px] text-slate-500">
                      Next
                    </span>
                  )}
              </a>
              )
            })}
          </nav>
          <div className="cp-sidebar-footer mt-auto border-t border-slate-900/10 pt-3">
            <a href="#/profile" aria-current={activeTab === 'profile' ? 'page' : undefined} aria-label="Open Business Profile" title={isSidebarCollapsed ? 'Profile' : undefined} className={`cp-btn cp-sidebar-link flex min-h-[42px] w-full items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 text-left text-sm font-medium no-underline ${activeTab === 'profile' ? 'cp-sidebar-link-active' : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'}`}>
              <span className="cp-sidebar-mark flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"><WorkspaceIcon name="profile" /></span>
              <span className="cp-nav-label min-w-0 flex-1 truncate">Profile</span>
            </a>
            <button type="button" onClick={onSignOut} aria-label="Sign out" title={isSidebarCollapsed ? 'Sign out' : undefined} className="cp-btn cp-sidebar-link mt-1 flex min-h-[42px] w-full items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 text-left text-sm font-medium text-slate-600 hover:bg-red-500/10 hover:text-red-700">
              <span className="cp-sidebar-mark flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]" aria-hidden="true">
                <WorkspaceIcon name="signout" />
              </span>
              <span className="cp-nav-label min-w-0 flex-1 truncate">Sign Out</span>
            </button>
          </div>
        </aside>

        <main className="cp-workspace-main min-w-0 flex-1 py-6">
          <RevealOnScroll key={activeTab}>{children}</RevealOnScroll>
        </main>
      </div>
    </div>
  )
}
