import type {
  AdvisorAskResponse,
  AdvisorLogOut,
  BusinessCreatePayload,
  BusinessOut,
  BusinessUpdatePayload,
  CustomerOut,
  DashboardResponse,
  ForecastResponse,
  InventoryResponse,
  MessageResponse,
  PartiesBalanceResponse,
  ProductCreatePayload,
  ProductOut,
  ProductWithInitialStockPayload,
  ProductUpdatePayload,
  PartyUpdatePayload,
  RegistrationCodeResponse,
  ReadinessResponse,
  ScenarioOptionsResponse,
  ScenarioRequestPayload,
  ScenarioResponse,
  SeedDemoResponse,
  StarterCatalogResponse,
  SupplierOut,
  TokenResponse,
  TransactionCreatePayload,
  TransactionOut,
  UserOut,
  VoiceCommandDraft,
  VoiceCommandParseResponse,
} from './types'
import { localizeDigits, type AppLanguage } from './components/LanguageContext'

export { localizeDigits } from './components/LanguageContext'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
const TOKEN_STORAGE_KEY = 'cashpilot_access_token'
const OWNER_STORAGE_KEY = 'cashpilot_owner_profile'

export type StoredOwnerProfile = Pick<UserOut, 'name' | 'email'>

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY)
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token)
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
  }
}

export function getStoredOwner(): StoredOwnerProfile | null {
  const value = localStorage.getItem(OWNER_STORAGE_KEY)
  if (!value) return null
  try {
    const owner = JSON.parse(value) as Partial<StoredOwnerProfile>
    if (typeof owner.name === 'string' && typeof owner.email === 'string') {
      return { name: owner.name, email: owner.email }
    }
  } catch {
    localStorage.removeItem(OWNER_STORAGE_KEY)
  }
  return null
}

export function setStoredOwner(owner: StoredOwnerProfile | null): void {
  if (owner) localStorage.setItem(OWNER_STORAGE_KEY, JSON.stringify(owner))
  else localStorage.removeItem(OWNER_STORAGE_KEY)
}

export function formatNumber(
  value: string | number,
  language: AppLanguage = 'en',
  options: Intl.NumberFormatOptions = {},
): string {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return localizeDigits(value, language)
  return num.toLocaleString(language === 'bn' ? 'bn-BD' : 'en-US', options)
}

export function formatMoney(
  decimalStr: string | number | null | undefined,
  currency: string,
  language: AppLanguage = 'en',
): string {
  if (decimalStr === null || decimalStr === undefined) return `${formatNumber(0, language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
  const num = typeof decimalStr === 'number' ? decimalStr : Number(decimalStr)
  if (!Number.isFinite(num)) return `${localizeDigits(decimalStr, language)} ${currency}`
  return `${formatNumber(num, language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
}

export function formatQty(decimalStr: string, language: AppLanguage = 'en'): string {
  const num = Number(decimalStr)
  if (!Number.isFinite(num)) return localizeDigits(decimalStr, language)
  return formatNumber(num, language, { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

export function formatDate(
  value: string,
  language: AppLanguage = 'en',
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return localizeDigits(value, language)
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', options).format(date)
}

export function newIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
  const headers = new Headers(options.headers)
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  })

  if (!res.ok) {
    let detail = `Request failed (${res.status})`
    try {
      const errBody = (await res.json()) as { detail?: unknown }
      if (typeof errBody.detail === 'string') {
        detail = errBody.detail
      } else if (Array.isArray(errBody.detail) && errBody.detail.length > 0) {
        detail = errBody.detail
          .map((e) => (typeof e === 'object' && e && 'msg' in e ? String(e.msg) : String(e)))
          .join('; ')
      }
    } catch {
      // ignore non-JSON errors
    }
    throw new ApiError(res.status, detail)
  }

  return (await res.json()) as T
}

export const api = {
  register(payload: { email: string; password: string; name: string }): Promise<RegistrationCodeResponse> {
    return request<RegistrationCodeResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  verifyEmail(payload: { email: string; code: string }): Promise<TokenResponse> {
    return request<TokenResponse>('/api/v1/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  resendVerificationCode(payload: { email: string }): Promise<MessageResponse> {
    return request<MessageResponse>('/api/v1/auth/register/resend-code', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  login(payload: { email: string; password: string }): Promise<TokenResponse> {
    return request<TokenResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  googleSignIn(credential: string): Promise<TokenResponse> {
    return request<TokenResponse>('/api/v1/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    })
  },
  requestPasswordReset(payload: { email: string }): Promise<MessageResponse> {
    return request<MessageResponse>('/api/v1/auth/password-reset/request', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  confirmPasswordReset(payload: {
    email: string
    code: string
    new_password: string
  }): Promise<MessageResponse> {
    return request<MessageResponse>('/api/v1/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  seedDemo(): Promise<SeedDemoResponse> {
    return request<SeedDemoResponse>('/api/v1/dev/seed', { method: 'POST' })
  },
  getBusiness(): Promise<BusinessOut> {
    return request<BusinessOut>('/api/v1/business')
  },
  createBusiness(payload: BusinessCreatePayload): Promise<BusinessOut> {
    return request<BusinessOut>('/api/v1/business', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateBusiness(payload: BusinessUpdatePayload): Promise<BusinessOut> {
    return request<BusinessOut>('/api/v1/business', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },
  seedStarterCatalog(): Promise<StarterCatalogResponse> {
    return request<StarterCatalogResponse>('/api/v1/business/starter-catalog', {
      method: 'POST',
    })
  },
  getDashboard(days: 14 | 30 = 14): Promise<DashboardResponse> {
    return request<DashboardResponse>(`/api/v1/dashboard?days=${days}`)
  },
  getAlertEmail(): Promise<{ enabled: boolean }> {
    return request('/api/v1/business/alert-email')
  },
  updateAlertEmail(enabled: boolean): Promise<{ enabled: boolean }> {
    return request('/api/v1/business/alert-email', {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    })
  },
  getReadiness(days: 14 | 30 = 14): Promise<ReadinessResponse> {
    return request<ReadinessResponse>(`/api/v1/readiness?days=${days}`)
  },
  getForecast(days: 7 | 14 | 30 = 14): Promise<ForecastResponse> {
    return request<ForecastResponse>(`/api/v1/cashflow/forecast?days=${days}`)
  },
  getInventory(): Promise<InventoryResponse> {
    return request<InventoryResponse>('/api/v1/inventory')
  },
  getPartiesBalances(): Promise<PartiesBalanceResponse> {
    return request<PartiesBalanceResponse>('/api/v1/parties/balances')
  },
  listCustomers(): Promise<CustomerOut[]> {
    return request<CustomerOut[]>('/api/v1/customers')
  },
  createCustomer(payload: { name: string; phone?: string | null }): Promise<CustomerOut> {
    return request<CustomerOut>('/api/v1/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateCustomer(customerId: string, payload: PartyUpdatePayload): Promise<CustomerOut> {
    return request<CustomerOut>(`/api/v1/customers/${customerId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },
  deleteCustomer(customerId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/v1/customers/${customerId}`, { method: 'DELETE' })
  },
  listSuppliers(): Promise<SupplierOut[]> {
    return request<SupplierOut[]>('/api/v1/suppliers')
  },
  createSupplier(payload: { name: string; phone?: string | null }): Promise<SupplierOut> {
    return request<SupplierOut>('/api/v1/suppliers', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateSupplier(supplierId: string, payload: PartyUpdatePayload): Promise<SupplierOut> {
    return request<SupplierOut>(`/api/v1/suppliers/${supplierId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },
  deleteSupplier(supplierId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/v1/suppliers/${supplierId}`, { method: 'DELETE' })
  },
  listProducts(): Promise<ProductOut[]> {
    return request<ProductOut[]>('/api/v1/products')
  },
  createProduct(payload: ProductCreatePayload): Promise<ProductOut> {
    return request<ProductOut>('/api/v1/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  createProductWithInitialStock(payload: ProductWithInitialStockPayload): Promise<ProductOut> {
    return request<ProductOut>('/api/v1/products/with-initial-stock', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateProduct(productId: string, payload: ProductUpdatePayload): Promise<ProductOut> {
    return request<ProductOut>(`/api/v1/products/${productId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },
  deleteProduct(productId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/v1/products/${productId}`, { method: 'DELETE' })
  },
  listTransactions(params?: {
    type?: string
    unpaidOnly?: boolean
    dateFrom?: string
    dateTo?: string
    limit?: number
  }): Promise<TransactionOut[]> {
    const query = new URLSearchParams()
    if (params?.type) query.set('type', params.type)
    if (params?.unpaidOnly) query.set('unpaid_only', 'true')
    if (params?.dateFrom) query.set('date_from', params.dateFrom)
    if (params?.dateTo) query.set('date_to', params.dateTo)
    if (params?.limit) query.set('limit', String(params.limit))
    const qs = query.toString()
    return request<TransactionOut[]>(`/api/v1/transactions${qs ? `?${qs}` : ''}`)
  },
  createTransaction(payload: TransactionCreatePayload): Promise<TransactionOut> {
    return request<TransactionOut>('/api/v1/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  voidTransaction(transactionId: string): Promise<TransactionOut> {
    return request<TransactionOut>(`/api/v1/transactions/${transactionId}/void`, {
      method: 'POST',
    })
  },
  recordPayment(
    transactionId: string,
    payload: { amount: string; date: string; idempotency_key: string; note?: string },
  ): Promise<unknown> {
    return request(`/api/v1/transactions/${transactionId}/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  setOpeningCash(payload: { amount: string; date: string; note?: string }): Promise<unknown> {
    return request('/api/v1/cash/opening', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  setOpeningStock(payload: {
    product_id: string
    qty: string
    unit_cost: string
    date?: string
  }): Promise<unknown> {
    return request('/api/v1/inventory/opening', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  parseVoiceCommand(payload: {
    message: string
    language: 'en' | 'bn'
    today: string
    draft?: VoiceCommandDraft | null
    pending_field?: string | null
  }): Promise<VoiceCommandParseResponse> {
    return request<VoiceCommandParseResponse>('/api/v1/voice/parse-command', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  askAdvisor(question: string, language: 'en' | 'bn' = 'en'): Promise<AdvisorAskResponse> {
    return request<AdvisorAskResponse>('/api/v1/advisor/ask', {
      method: 'POST',
      body: JSON.stringify({ question, language }),
    })
  },
  getAdvisorHistory(): Promise<AdvisorLogOut[]> {
    return request<AdvisorLogOut[]>('/api/v1/advisor/history')
  },
  deleteAdvisorHistoryItem(logId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/v1/advisor/history/${logId}`, {
      method: 'DELETE',
    })
  },
  clearAdvisorHistory(): Promise<{ deleted: number }> {
    return request<{ deleted: number }>('/api/v1/advisor/history', {
      method: 'DELETE',
    })
  },
  getScenarioOptions(): Promise<ScenarioOptionsResponse> {
    return request<ScenarioOptionsResponse>('/api/v1/scenarios/options')
  },
  runScenario(payload: ScenarioRequestPayload): Promise<ScenarioResponse> {
    return request<ScenarioResponse>('/api/v1/scenarios', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
}
