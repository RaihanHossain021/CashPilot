import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ApiError, api, getStoredOwner, getStoredToken, setStoredOwner, setStoredToken } from './api'
import { AppShell, type NavTab } from './components/AppShell'
import { ContentAreaBackdrop } from './components/ContentAreaBackdrop'
import { AuthPage } from './pages/AuthPage'
import { AdvisorPage } from './pages/Advisor'
import { DashboardPage } from './pages/Dashboard'
import { InventoryPage } from './pages/Inventory'
import { LedgerPage } from './pages/Ledger'
import { PartiesPage } from './pages/Parties'
import { ScenarioLabPage } from './pages/ScenarioLab'
import { BusinessProfilePage } from './pages/BusinessProfile'
import type { ScenarioRequestPayload } from './types'
import { bn, useAppLanguage } from './components/LanguageContext'

function App() {
  const { language } = useAppLanguage()
  const queryClient = useQueryClient()
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getStoredToken()))
  const [activeTab, setActiveTab] = useState<NavTab>(getTabFromLocation)
  const [owner, setOwner] = useState(() => getStoredOwner())
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [scenarioPrefill, setScenarioPrefill] = useState<ScenarioRequestPayload | null>(null)
  const [scenarioLaunchKey, setScenarioLaunchKey] = useState(0)

  const businessQuery = useQuery({
    queryKey: ['business'],
    queryFn: api.getBusiness,
    enabled: hasToken,
    retry: false,
  })

  useEffect(() => {
    const syncNavigation = () => setActiveTab(getTabFromLocation())
    window.addEventListener('hashchange', syncNavigation)
    window.addEventListener('popstate', syncNavigation)
    return () => {
      window.removeEventListener('hashchange', syncNavigation)
      window.removeEventListener('popstate', syncNavigation)
    }
  }, [])

  const navigateToTab = (tab: NavTab) => {
    if (getTabFromLocation() !== tab) window.location.hash = `/${tab}`
  }

  const handleSignOut = () => {
    setShowSignOutConfirm(false)
    setIsSigningOut(false)
    setOwner(null)
    setStoredOwner(null)
    setStoredToken(null)
    setHasToken(false)
    queryClient.clear()
  }

  const confirmSignOut = () => {
    if (isSigningOut) return
    setIsSigningOut(true)
    handleSignOut()
  }

  if (
    hasToken &&
    businessQuery.isError &&
    businessQuery.error instanceof ApiError &&
    businessQuery.error.status === 401
  ) {
    handleSignOut()
  }

  const needsBusinessSetup =
    hasToken &&
    businessQuery.isError &&
    businessQuery.error instanceof ApiError &&
    businessQuery.error.status === 404

  if (!hasToken || needsBusinessSetup) {
    return (
      <AuthPage
        needsBusinessSetup={needsBusinessSetup}
        onAuthenticated={(user) => {
          setOwner({ name: user.name, email: user.email })
          setStoredOwner(user)
          setShowSignOutConfirm(false)
          setIsSigningOut(false)
          setHasToken(true)
          void queryClient.invalidateQueries({ queryKey: ['business'] })
        }}
        onBusinessCreated={(biz) => {
          queryClient.setQueryData(['business'], biz)
        }}
        onSignOut={handleSignOut}
      />
    )
  }

  if (businessQuery.isLoading || !businessQuery.data) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <div className="glass-panel rounded-2xl px-6 py-4 text-sm text-slate-600">
          {bn(language, 'Loading your CashPilot workspace...')}
        </div>
      </main>
    )
  }

  const business = businessQuery.data

  return (
    <AppShell
      business={business}
      activeTab={activeTab}
      onSignOut={() => setShowSignOutConfirm(true)}
    >
      {activeTab === 'dashboard' && (
        <DashboardPage
          onOpenScenario={(sc) => {
            setScenarioPrefill(sc)
            setScenarioLaunchKey((k) => k + 1)
            navigateToTab('scenarios')
          }}
        />
      )}
      {activeTab === 'ledger' && <LedgerPage business={business} />}
      {activeTab === 'parties' && <PartiesPage />}
      {activeTab === 'inventory' && <InventoryPage />}
      {activeTab === 'advisor' && (
        <AdvisorPage
          business={business}
          onOpenScenario={(sc) => {
            setScenarioPrefill(sc)
            setScenarioLaunchKey((k) => k + 1)
            navigateToTab('scenarios')
          }}
        />
      )}
      {activeTab === 'scenarios' && (
        <ScenarioLabPage
          key={scenarioLaunchKey}
          business={business}
          prefill={scenarioPrefill}
        />
      )}
      {activeTab === 'profile' && (
        <BusinessProfilePage
          business={business}
          owner={owner}
          onSignOut={() => setShowSignOutConfirm(true)}
          onUpdated={(updated) => queryClient.setQueryData(['business'], updated)}
        />
      )}
      {showSignOutConfirm && (
        <SignOutConfirmation
          isSigningOut={isSigningOut}
          onCancel={() => setShowSignOutConfirm(false)}
          onConfirm={confirmSignOut}
        />
      )}
    </AppShell>
  )
}

function getTabFromLocation(): NavTab {
  const path = window.location.hash.replace(/^#\/?/, '').split('?')[0]
  const tabs: NavTab[] = ['dashboard', 'ledger', 'parties', 'inventory', 'advisor', 'scenarios', 'profile']
  return tabs.includes(path as NavTab) ? path as NavTab : 'dashboard'
}

function SignOutConfirmation({
  isSigningOut,
  onCancel,
  onConfirm,
}: {
  isSigningOut: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const { language } = useAppLanguage()
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSigningOut) onCancel()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isSigningOut, onCancel])

  return <>
    <ContentAreaBackdrop variant="signout" onMouseDown={() => { if (!isSigningOut) onCancel() }} />
    {createPortal(
    <div
      className="pointer-events-none fixed inset-0 z-[2000] flex items-center justify-center p-4"
    >
      <section role="dialog" aria-modal="true" aria-labelledby="signout-title" className="glass-panel cp-enter pointer-events-auto w-full max-w-md rounded-2xl p-6">
        <h2 id="signout-title" className="text-lg font-semibold text-slate-900">{bn(language, 'Sign out of CashPilot?')}</h2>
        <p className="mt-2 text-sm text-slate-600">{bn(language, 'Are you sure you want to sign out of your account? You will need to sign in again to access your business workspace.')}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" disabled={isSigningOut} onClick={onCancel} className="cp-btn rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">{bn(language, 'Cancel')}</button>
          <button type="button" disabled={isSigningOut} onClick={onConfirm} className="cp-btn rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60">{isSigningOut ? bn(language, 'Signing out…') : bn(language, 'Sign Out')}</button>
        </div>
      </section>
    </div>,
    document.body,
    )}
  </>
}

export default App
