import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, api, formatNumber, localizeDigits, newIdempotencyKey } from '../api'
import type {
  BusinessOut,
  CustomerOut,
  ProductCreatePayload,
  ProductOut,
  ProductWithInitialStockPayload,
  SupplierOut,
  TransactionCreatePayload,
  VoiceCommandDraft,
} from '../types'
import { bn, localizeUnit, localizeUnitText, normalizeDigits, useAppLanguage } from './LanguageContext'
import { parseSpokenNumber } from '../voiceNumbers'

interface SpeechRecognitionEventLike extends Event {
  results: ArrayLike<ArrayLike<{ transcript: string }>>
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: new () => SpeechRecognitionLike
  webkitSpeechRecognition?: new () => SpeechRecognitionLike
}

type CreateAction =
  | { kind: 'createProduct'; label: string; payload: ProductCreatePayload }
  | { kind: 'createProductWithStock'; label: string; payload: ProductWithInitialStockPayload }
  | { kind: 'createCustomer'; label: string; payload: { name: string; phone?: string | null } }
  | { kind: 'createSupplier'; label: string; payload: { name: string; phone?: string | null } }
  | {
      kind: 'createTransaction'
      label: string
      payload: TransactionCreatePayload
    }
  | {
      kind: 'createStock'
      label: string
      payload: { product_id: string; qty: string; unit_cost: string; date: string }
    }

type DeleteAction =
  | { kind: 'deleteProduct'; label: string; id: string }
  | { kind: 'deleteCustomer'; label: string; id: string }
  | { kind: 'deleteSupplier'; label: string; id: string }
  | { kind: 'voidTransaction'; label: string; id: string }

type PendingAction = CreateAction | DeleteAction

interface VoiceAssistantProps {
  business: BusinessOut
  children: ReactNode
  showFloatingLauncher: boolean
  isAssistantHidden: boolean
}

interface OpenAssistantOptions {
  playGreeting?: boolean
}

const VoiceAssistantOpenContext = createContext<((options?: OpenAssistantOptions) => void) | null>(null)

export function VoiceAssistantLauncher({ className = '' }: { className?: string }) {
  const { language } = useAppLanguage()
  const openAssistant = useContext(VoiceAssistantOpenContext)
  if (!openAssistant) return null

  return (
    <button
      type="button"
      onClick={() => openAssistant({ playGreeting: false })}
      aria-label={bn(language, 'Open voice assistant', 'ভয়েস সহায়ক খুলুন')}
      title={bn(language, 'Voice assistant', 'ভয়েস সহায়ক')}
      className={className}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <rect x="9" y="3" width="6" height="12" rx="3" />
        <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21m-3 0h6" strokeLinecap="round" />
      </svg>
    </button>
  )
}

function localDate(): string {
  const date = new Date()
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function normalizeKey(value: string): string {
  return value.trim().normalize('NFC').toLocaleLowerCase()
}

function decimalText(value: string | null | undefined, fallback = '0'): string {
  return (value ?? fallback).replace(/,/g, '').trim()
}

function missingProductFields(command: VoiceCommandDraft, name: string | null, withStock: boolean): string[] {
  return [
    ...(!name ? ['name'] : []),
    ...(!command.sku ? ['new_sku'] : []),
    ...(!withStock && !command.product_kind ? ['product_kind'] : []),
    ...(!command.unit ? ['unit'] : []),
    ...(command.reorder_level == null ? ['reorder_level'] : []),
    ...(command.sale_price == null ? ['sale_price'] : []),
    ...(command.avg_cost == null ? ['avg_cost'] : []),
  ]
}

function createVoiceSku(): string {
  const suffix = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 8)
    : Math.random().toString(36).slice(2, 10)
  return `VOICE-${suffix.toUpperCase()}`
}

function findProductMatches(products: ProductOut[], productName: string): ProductOut[] {
  const target = normalizeKey(productName)
  const nameWithoutQuantity = target.replace(/\s+\p{N}+(?:[.,]\p{N}+)?\s*[\p{L}]+$/u, '').trim()
  return products.filter((product) =>
    normalizeKey(product.name) === target
    || normalizeKey(product.sku) === target
    || (nameWithoutQuantity !== target && normalizeKey(product.name) === nameWithoutQuantity),
  )
}

function parseNumericAnswer(value: string): string | null {
  const asciiDigits = value.replace(/[০-৯]/g, (digit) =>
    String(digit.charCodeAt(0) - '০'.charCodeAt(0)),
  )
  const cleaned = asciiDigits.trim().toLocaleLowerCase()
  if (/^(zero|none|nothing|not paid|unpaid|শূন্য|কিছুই না|কিছু না|দেইনি|দেওয়া হয়নি)$/.test(cleaned)) {
    return '0'
  }
  const matches = asciiDigits.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []
  if (!matches.length) return parseSpokenNumber(cleaned)
  if (matches.length !== 1) return null
  const numericValue = Number(matches[0].replace(/,/g, ''))
  return Number.isFinite(numericValue) && numericValue >= 0 ? String(numericValue) : null
}

function cleanTextAnswer(value: string): string {
  return value
    .trim()
    .replace(/^(?:(?:the|a|an)\s+)?(?:name|unit|price|cost|quantity|amount|supplier|customer|product)\s+(?:is|:|=)\s*/i, '')
    .replace(/^[“"'`]+|[”"'`]+$/g, '')
    .trim()
}

function mergePendingAnswer(
  draft: VoiceCommandDraft,
  field: string,
  answer: string,
): VoiceCommandDraft | null {
  const [baseField, itemIndexValue] = field.split(':')
  const itemIndex = itemIndexValue === undefined ? 0 : Number(itemIndexValue)
  if (!Number.isInteger(itemIndex) || itemIndex < 0) return null
  const text = cleanTextAnswer(answer)
  if (!text) return null
  const value = normalizeDigits(text).trim().replace(/[.!?।]+$/, '').toLowerCase()
  const skip = /^(skip|none|no|no thanks|বাদ|এড়িয়ে যান|নেই|না)$/.test(value)

  const updateItem = (
    updates: Partial<VoiceCommandDraft['items'][number]>,
  ): VoiceCommandDraft => {
    const items = draft.items.length ? draft.items.map((item) => ({ ...item })) : [{}]
    while (items.length <= itemIndex) items.push({})
    items[itemIndex] = { ...items[itemIndex], ...updates }
    return { ...draft, items }
  }

  if (['sale_price', 'avg_cost', 'item_quantity', 'item_unit_cost', 'item_unit_price', 'paid_amount', 'expense_amount', 'discount', 'target_amount', 'reorder_level', 'opening_quantity'].includes(baseField)) {
    const numericValue = parseNumericAnswer(text)
    if (numericValue === null) return null
    switch (baseField) {
      case 'opening_quantity':
        return Number(numericValue) > 0 ? updateItem({ product_name: draft.name, qty: numericValue }) : { ...draft, no_opening_stock: true }
      case 'reorder_level':
        return { ...draft, reorder_level: numericValue }
      case 'sale_price':
        return { ...draft, sale_price: numericValue }
      case 'avg_cost':
        return { ...draft, avg_cost: numericValue }
      case 'item_quantity':
        return Number(numericValue) > 0 ? updateItem({ qty: numericValue }) : null
      case 'item_unit_cost':
        return draft.entity === 'transaction' && draft.transaction_type === 'purchase'
          ? updateItem({ unit_price: numericValue })
          : updateItem({ unit_cost: numericValue })
      case 'item_unit_price':
        return updateItem({ unit_price: numericValue })
      case 'paid_amount':
        return { ...draft, paid_amount: numericValue }
      case 'expense_amount':
        return { ...draft, expense_amount: numericValue }
      case 'discount':
        return { ...draft, discount: numericValue }
      case 'target_amount':
        return { ...draft, target_amount: numericValue }
    }
  }

  switch (baseField) {
    case 'phone': {
      if (skip) return { ...draft, phone: '' }
      const phone = value.replace(/[\s()-]/g, '')
      return /^\+?\d+$/.test(phone) && phone.length <= 50 ? { ...draft, phone } : null
    }
    case 'notes':
      return { ...draft, notes: skip ? '' : text }
    case 'optional_party':
      return { ...draft, party_name: skip ? '' : text }
    case 'product_kind':
      if (/^(goods?|product|পণ্য)$/.test(value)) return { ...draft, product_kind: 'goods' }
      if (/^(services?|সেবা|সার্ভিস)$/.test(value)) return { ...draft, product_kind: 'service' }
      return null
    case 'date':
    case 'due_date': {
      if (baseField === 'due_date' && skip) return { ...draft, due_date: '' }
      const iso = /^(today|আজ|আজকে)$/.test(value) ? localDate() : value
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
      const date = new Date(iso + 'T00:00:00Z')
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null
      if (baseField === 'due_date' && draft.date && iso < draft.date) return null
      return { ...draft, [baseField]: iso }
    }
    case 'new_sku':
      return { ...draft, sku: skip ? createVoiceSku() : text }
    case 'name':
      return { ...draft, name: text }
    case 'target_name':
      return { ...draft, target_name: text }
    case 'party_name':
      return { ...draft, party_name: text }
    case 'unit': {
      const units: Record<string, string> = {
        kg: 'kg',
        kilogram: 'kg',
        kilograms: 'kg',
        কেজি: 'kg',
        কিলোগ্রাম: 'kg',
        g: 'g',
        gram: 'g',
        grams: 'g',
        litre: 'l',
        litres: 'l',
        liter: 'l',
        liters: 'l',
        l: 'l',
        লিটার: 'l',
        piece: 'pcs',
        pieces: 'pcs',
        pcs: 'pcs',
        পিস: 'pcs',
      }
      return { ...draft, unit: units[normalizeKey(text)] ?? text }
    }
    case 'sku':
      return { ...draft, sku: text }
    case 'item_product_name':
      return updateItem({ product_name: text })
    case 'transaction_type': {
      const typeText = normalizeKey(text)
      const transactionType = /sale|sell|sold|বিক্রয়|বিক্রি|বেচা/.test(typeText)
        ? 'sale'
        : /purchase|buy|bought|ক্রয়|কেনা/.test(typeText)
          ? 'purchase'
          : /expense|spent|খরচ/.test(typeText)
            ? 'expense'
            : null
      return transactionType ? { ...draft, transaction_type: transactionType } : null
    }
    default:
      return null
  }
}

function commandErrorText(error: unknown, language: 'en' | 'bn'): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return bn(language, 'Something went wrong. Please try again.', 'সমস্যা হয়েছে। আবার চেষ্টা করুন।')
}

function looksLikeNewVoiceCommand(message: string): boolean {
  return /^(?:(?:i (?:want|need) to|please)\s+)?(?:add\b|create\b|remove\b|delete\b|record\b|log\b|enter\b|start\b|void\b|update\b|change\b|যোগ|নতুন|তৈরি|মুছ|রেকর্ড|বাতিল)/i.test(message.trim())
}

function hasLabeledProductDetails(message: string): boolean {
  return /\b(?:sku|(?:customer )?selling price|(?:default )?supplier cost|low[- ]stock(?: alert)?(?: limit)?|reorder level|(?:starting|opening) stock)\b|\b(?:name|unit|price|cost|category|quantity)\s*(?:is\b|[:=])|বিক্রয়মূল্য|বিক্রির দাম|ক্রয়মূল্য|সরবরাহকারী খরচ|সতর্কসীমা|প্রারম্ভিক মজুত/u.test(normalizeKey(message))
}

export function VoiceAssistant({
  business,
  children,
  showFloatingLauncher,
  isAssistantHidden,
}: VoiceAssistantProps) {
  const { language } = useAppLanguage()
  const queryClient = useQueryClient()
  const [isOpen, setIsOpen] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [question, setQuestion] = useState('')
  const [retryCommand, setRetryCommand] = useState(false)
  const sessionRef = useRef(0)
  const [voiceError, setVoiceError] = useState('')
  const [assistantResponse, setAssistantResponse] = useState('')
  const [draft, setDraft] = useState<VoiceCommandDraft | null>(null)
  const [pendingField, setPendingField] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [deleteChoices, setDeleteChoices] = useState<DeleteAction[]>([])
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const greetingRef = useRef<HTMLAudioElement | null>(null)
  const speechWindow = typeof window === 'undefined' ? null : window as SpeechRecognitionWindow
  const speechRecognitionAvailable = Boolean(speechWindow?.SpeechRecognition ?? speechWindow?.webkitSpeechRecognition)

  const speakAssistantResponse = useCallback((text: string) => {
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return

    const synthesis = window.speechSynthesis
    const locale = language === 'bn' ? 'bn-BD' : 'en-US'
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = locale
    const voices = synthesis.getVoices()
    const voice = voices.find((candidate) => candidate.lang.toLowerCase() === locale.toLowerCase())
      ?? voices.find((candidate) => candidate.lang.toLowerCase().startsWith(language))
    if (voice) utterance.voice = voice
    utterance.onerror = (event) => {
      if (event.error === 'canceled' || event.error === 'interrupted') return
      setVoiceError(bn(language, 'Spoken reply failed. The text is still shown.', 'কথা শোনানো যায়নি। লেখাটি স্ক্রিনে আছে।'))
    }

    synthesis.cancel()
    synthesis.speak(utterance)
  }, [language])

  useEffect(() => {
    if (pendingAction && isOpen) {
      speakAssistantResponse(bn(language, 'Review the details and confirm or cancel.', 'বিবরণ দেখে নিশ্চিত করুন অথবা বাতিল করুন।'))
    }
  }, [isOpen, language, pendingAction, speakAssistantResponse])

  const appendMessage = useCallback((role: 'user' | 'assistant', text: string) => {
    if (role === 'assistant') {
      setAssistantResponse(text)
      speakAssistantResponse(text)
    }
  }, [speakAssistantResponse])

  const closeAssistant = useCallback(() => {
    sessionRef.current++
    setRetryCommand(false)
    setVoiceError('')
    const recognition = recognitionRef.current
    recognitionRef.current = null
    greetingRef.current?.pause()
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel()
    if (recognition) {
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      recognition.abort()
    }
    setIsListening(false)
    setIsOpen(false)
    setPendingAction(null)
    setPendingField(null)
    setDeleteChoices([])
    setDraft(null)
    setAssistantResponse('')
    setQuestion('')
  }, [])

  useEffect(() => {
    return () => {
      const recognition = recognitionRef.current
      recognitionRef.current = null
      if (recognition) {
        recognition.onresult = null
        recognition.onerror = null
        recognition.onend = null
        recognition.abort()
      }
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAssistant()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [closeAssistant, isOpen])

  useEffect(() => {
    const closeOnRestrictedRoute = () => {
      const tab = window.location.hash.split('/')[1]?.split('?')[0]
      if (tab === 'dashboard' || tab === 'scenarios') closeAssistant()
    }
    window.addEventListener('hashchange', closeOnRestrictedRoute)
    return () => window.removeEventListener('hashchange', closeOnRestrictedRoute)
  }, [closeAssistant])

  const invalidateBusinessRecords = async () => {
    const queryKeys = [
      'products',
      'inventory',
      'transactions',
      'parties-balances',
      'customers',
      'suppliers',
      'dashboard',
      'forecast',
      'readiness',
      'scenario-options',
    ]
    await Promise.all(queryKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey: [queryKey] }),
    ))
  }

  const questionForMissingFields = (fields: string[]): string => {
    const prompts: Record<string, string> = {
      name: bn(language, 'What is the name?', 'নামটি কী?'),
      phone: bn(language, 'What is the phone number? Say or type the digits, or say “skip”.', 'ফোন নম্বরটি কত? নম্বরটি বলুন বা লিখুন, অথবা “বাদ” বলুন।'),
      new_sku: bn(language, 'What SKU should I use? Say “skip” to generate one.', 'পণ্যের SKU কী? স্বয়ংক্রিয় কোডের জন্য “বাদ” বলুন।'),
      product_kind: bn(language, 'Is this goods or a service?', 'এটি পণ্য নাকি সেবা?'),
      reorder_level: bn(language, 'What is the low-stock alert limit?', 'কম মজুতের সতর্কসীমা কত?'),
      opening_quantity: bn(language, 'How much opening stock should I add? Say zero for none.', 'শুরুতে কত মজুত যোগ করব? না থাকলে শূন্য বলুন।'),
      date: bn(language, 'What is the record date? Say “today” or enter YYYY-MM-DD.', 'কোন তারিখে নথিভুক্ত করব? “আজ” বলুন বা YYYY-MM-DD লিখুন।'),
      due_date: bn(language, 'When is the balance due? Enter YYYY-MM-DD or say “skip” for the standard due date.', 'বাকি টাকা পরিশোধের তারিখ YYYY-MM-DD লিখুন। স্বাভাবিক সময়সীমার জন্য “বাদ” বলুন।'),
      notes: bn(language, 'Any notes for this transaction? Say “skip” if there are none.', 'লেনদেনের কোনো নোট আছে? না থাকলে “বাদ” বলুন।'),
      optional_party: bn(language, 'What is the customer or supplier name? Say “skip” for an unnamed cash transaction.', 'গ্রাহক বা সরবরাহকারীর নাম কী? নাম ছাড়া নগদ লেনদেন হলে “বাদ” বলুন।'),
      unit: bn(language, 'What unit do you sell or count it in, such as kg, litre, or piece?', 'পণ্যটি কোন এককে বিক্রি বা গণনা করেন—কেজি, লিটার, নাকি পিস?'),
      sale_price: bn(language, 'What is the customer selling price per unit?', 'গ্রাহকের জন্য প্রতি এককের বিক্রয়মূল্য কত?'),
      avg_cost: bn(language, 'What is the default supplier cost per unit for this product?', 'এই পণ্যের ডিফল্ট সরবরাহকারী খরচ প্রতি এককে কত?'),
      sku: bn(language, 'What is the product SKU?', 'পণ্যের SKU কোডটি কী?'),
      target_name: bn(language, 'What is the exact name of the record?', 'রেকর্ডটির সঠিক নাম কী?'),
      transaction_details: bn(language, 'Which transaction do you mean? Tell me its date, amount, type, or related name.', 'কোন লেনদেনটি বোঝাচ্ছেন? তারিখ, পরিমাণ, ধরন অথবা সংশ্লিষ্ট নাম বলুন।'),
      transaction_type: bn(language, 'Is this a sale, a purchase, or an expense?', 'এটি বিক্রয়, ক্রয়, নাকি খরচ?'),
      unsupported_transaction_type: bn(language, 'Voice entry for returns is not supported yet. I can still find and void an existing return transaction.', 'ফেরত লেনদেন কণ্ঠে যোগ করা এখনো সমর্থিত নয়। তবে আগের ফেরত লেনদেন খুঁজে বাতিল করা যাবে।'),
      item_product_name: bn(language, 'Which product is this for?', 'কোন পণ্যের জন্য?'),
      item_quantity: bn(language, 'What quantity should I record?', 'কত পরিমাণ নথিভুক্ত করব?'),
      item_unit_cost: bn(language, 'What is the supplier purchase cost per unit for this stock?', 'এই মজুতের প্রতি এককের সরবরাহকারী ক্রয়মূল্য কত?'),
      item_unit_price: bn(language, 'What is the customer selling price per unit for this sale?', 'এই বিক্রয়ে গ্রাহকের জন্য প্রতি এককের মূল্য কত?'),
      paid_amount: bn(language, 'How much was paid now? Say the amount, including zero if it was not paid.', 'এখন কত টাকা পরিশোধ হয়েছে? পরিশোধ না হলে শূন্য বলুন।'),
      expense_amount: bn(language, 'What is the expense amount?', 'খরচের পরিমাণ কত?'),
      discount: bn(language, 'What discount should I record? Say zero if there was no discount.', 'কত টাকা ছাড় নথিভুক্ত করব? ছাড় না থাকলে শূন্য বলুন।'),
      one_stock_item: bn(language, 'Please add opening stock for one product at a time.', 'একবারে একটি পণ্যের প্রারম্ভিক মজুত যোগ করুন।'),
      party_name: bn(language, 'Who was the customer or supplier?', 'গ্রাহক বা সরবরাহকারীর নাম কী?'),
    }
    const questions = fields.map((field) => prompts[field.split(':')[0]]).filter(Boolean)
    return questions.length
      ? questions.join(' ')
      : bn(language, 'Please tell me a little more about the command.', 'কমান্ডটি সম্পর্কে আরেকটু বলুন।')
  }

  const requestMissingFields = (fields: string[]): false => {
    const field = fields[0]
    if (!field) {
      appendMessage('assistant', questionForMissingFields(fields))
      return false
    }
    const answerableFields = new Set([
      'phone', 'new_sku', 'product_kind', 'reorder_level', 'opening_quantity',
      'date', 'due_date', 'notes', 'optional_party',
      'name',
      'unit',
      'sale_price',
      'avg_cost',
      'sku',
      'target_name',
      'transaction_details',
      'transaction_type',
      'item_product_name',
      'item_quantity',
      'item_unit_cost',
      'item_unit_price',
      'paid_amount',
      'expense_amount',
      'discount',
      'party_name',
      'target_amount',
    ])
    setPendingField(answerableFields.has(field.split(':')[0]) ? field : null)
    appendMessage('assistant', questionForMissingFields([field]))
    return false
  }

  const showError = (error: unknown) => {
    setVoiceError(commandErrorText(error, language))
  }

  const exactPartyMatch = async (
    type: 'customer' | 'supplier',
    name: string,
    phone?: string | null,
  ): Promise<{ party: CustomerOut | SupplierOut | null; ambiguous: boolean }> => {
    const parties = type === 'customer' ? await api.listCustomers() : await api.listSuppliers()
    let matches = parties.filter((party) => normalizeKey(party.name) === normalizeKey(name))
    if (!matches.length) matches = parties.filter((party) => party.phone && normalizeDigits(party.phone) === normalizeDigits(name))
    if (phone) {
      const byPhone = parties.filter((party) => normalizeKey(party.phone ?? '') === normalizeKey(phone))
      const refined = matches.filter((party) => normalizeKey(party.phone ?? '') === normalizeKey(phone))
      matches = refined.length ? refined : byPhone
    }
    if (matches.length > 1) {
      setPendingField('party_name')
      appendMessage('assistant', bn(
        language,
        `More than one ${type} has that name. Please use the full name or phone number so I can identify the right record.`,
        `এই নামে একাধিক ${type === 'customer' ? 'গ্রাহক' : 'সরবরাহকারী'} আছে। সঠিক রেকর্ডটি শনাক্ত করতে পুরো নাম বা ফোন নম্বর বলুন।`,
      ))
      return { party: null, ambiguous: true }
    }
    return { party: matches[0] ?? null, ambiguous: false }
  }

  const nextTransactionDetail = (command: VoiceCommandDraft, balance: number): string | null => {
    if (!command.date) return 'date'
    if (command.discount == null) return 'discount'
    if (command.paid_amount == null) return 'paid_amount'
    if (command.transaction_type !== 'expense') {
      if (balance > 0 && !command.party_name) return 'party_name'
      if (command.party_name == null) return 'optional_party'
    }
    if (balance > 0 && command.due_date == null) return 'due_date'
    if (command.notes == null) return 'notes'
    return null
  }

  const stageExistingStock = async (
    command: VoiceCommandDraft,
    product: ProductOut,
  ): Promise<boolean> => {
    const item = command.items[0]
    if (command.items.length > 1) {
      return requestMissingFields(['one_stock_item'])
    }

    const unitCost = item?.unit_cost ?? (command.transaction_type === 'purchase' ? item?.unit_price : null)
    if (!item?.qty || unitCost === null || unitCost === undefined) {
      const missing = [
        ...(!item?.qty ? ['item_quantity'] : []),
        ...(unitCost === null || unitCost === undefined ? ['item_unit_cost'] : []),
      ]
      return requestMissingFields(missing)
    }
    if (!product.track_inventory) {
      appendMessage('assistant', bn(language, 'This product does not track inventory, so stock cannot be added.', 'এই পণ্যের মজুত হিসাব রাখা হয় না, তাই মজুত যোগ করা যাবে না।'))
      return false
    }

    const recordAsPurchase = command.transaction_type === 'purchase' || Boolean(command.party_name)
    if (!command.date) return requestMissingFields(['date'])
    if (!recordAsPurchase) {
      setPendingAction({
        kind: 'createStock',
        label: `${item.qty} ${localizeUnit(language, product.unit)} · ${product.name} · ${unitCost} ${business.currency} / ${localizeUnit(language, product.unit)}`,
        payload: {
          product_id: product.id,
          qty: decimalText(String(item.qty)),
          unit_cost: decimalText(String(unitCost)),
          date: command.date || localDate(),
        },
      })
      return true
    }

    if (command.discount == null) return requestMissingFields(['discount'])
    if (command.paid_amount === null || command.paid_amount === undefined) {
      return requestMissingFields(['paid_amount'])
    }
    const gross = Number(item.qty) * Number(unitCost)
    const discount = Number(decimalText(command.discount))
    const total = Math.round((gross - discount) * 10000) / 10000
    const paidAmount = Number(command.paid_amount)
    if (discount > gross) return requestMissingFields(['discount'])
    if (paidAmount > total) return requestMissingFields(['paid_amount'])
    const detail = nextTransactionDetail(command, total - paidAmount)
    if (detail) return requestMissingFields([detail])

    let supplierId: string | undefined
    if (command.party_name) {
      const supplier = await exactPartyMatch('supplier', command.party_name, command.phone)
      if (!supplier.party) {
        if (!supplier.ambiguous) {
          setPendingField(null)
          setDraft(null)
          appendMessage('assistant', bn(
            language,
            `I could not find supplier “${command.party_name}”. Add that supplier in Parties first, then repeat the stock command.`,
            `“${command.party_name}” নামে সরবরাহকারী খুঁজে পাইনি। আগে পক্ষসমূহ পাতায় সরবরাহকারী যোগ করে, তারপর মজুতের কমান্ডটি আবার দিন।`,
          ))
        }
        return false
      }
      supplierId = supplier.party.id
    } else if (paidAmount < total) {
      return requestMissingFields(['party_name'])
    }

    const payload: TransactionCreatePayload = {
      type: 'purchase',
      date: command.date || localDate(),
      due_date: command.due_date || undefined,
      notes: command.notes || undefined,
      discount: decimalText(command.discount),
      paid_amount: decimalText(command.paid_amount),
      idempotency_key: newIdempotencyKey('voice'),
      items: [{
        product_id: product.id,
        qty: decimalText(String(item.qty)),
        unit_price: decimalText(String(unitCost)),
      }],
    }
    if (supplierId) payload.supplier_id = supplierId
    setPendingAction({
      kind: 'createTransaction',
      label: `${bn(language, 'purchase')} · ${item.qty} × ${product.name} @ ${unitCost} · ${bn(language, 'total', 'মোট')} ${formatNumber(total, language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${business.currency} · ${bn(language, 'paid', 'পরিশোধ')} ${payload.paid_amount}${command.party_name ? ` · ${command.party_name}` : ''} · ${payload.date}`,
      payload,
    })
    return true
  }

  const stageNewProductWithStock = async (
    command: VoiceCommandDraft,
    requestedName?: string | null,
  ): Promise<boolean> => {
    const item = command.items[0]
    if (command.items.length > 1) {
      return requestMissingFields(['one_stock_item'])
    }
    const name = (requestedName ?? item?.product_name ?? command.name ?? '').trim()
    const unitCost = item?.unit_cost ?? item?.unit_price
    const productKind = command.product_kind ?? 'goods'
    if (productKind !== 'goods' || command.track_inventory === false) {
      appendMessage('assistant', bn(language, 'Stock can only be added to a goods product with inventory tracking enabled.', 'শুধু মজুত-হিসাব চালু থাকা পণ্যের স্টক যোগ করা যায়।'))
      return false
    }

    const recordAsPurchase = command.transaction_type === 'purchase' || Boolean(command.party_name)
    const missing = [
      ...missingProductFields(command, name, true),
      ...(!item?.qty ? ['item_quantity'] : []),
      ...(unitCost === null || unitCost === undefined ? ['item_unit_cost'] : []),
      ...(!command.date ? ['date'] : []),
      ...(recordAsPurchase && command.discount == null ? ['discount'] : []),
      ...(recordAsPurchase && (command.paid_amount === null || command.paid_amount === undefined) ? ['paid_amount'] : []),
    ]
    if (missing.length) {
      return requestMissingFields(missing)
    }

    const qty = decimalText(String(item!.qty))
    const cost = decimalText(String(unitCost))
    const gross = Number(qty) * Number(cost)
    const discount = Number(decimalText(command.discount))
    const total = Math.round((gross - discount) * 10000) / 10000
    const paidAmount = recordAsPurchase ? Number(command.paid_amount) : undefined
    if (discount > gross) return requestMissingFields(['discount'])
    if (paidAmount !== undefined && paidAmount > total) return requestMissingFields(['paid_amount'])
    if (recordAsPurchase) {
      const detail = nextTransactionDetail(command, total - Number(paidAmount))
      if (detail) return requestMissingFields([detail])
    }
    let supplierId: string | undefined
    if (command.party_name) {
      const supplier = await exactPartyMatch('supplier', command.party_name, command.phone)
      if (!supplier.party) {
        if (!supplier.ambiguous) {
          setPendingField(null)
          setDraft(null)
          appendMessage('assistant', bn(
            language,
            `I could not find supplier “${command.party_name}”. Add that supplier in Parties first, then repeat the command.`,
            `“${command.party_name}” নামে সরবরাহকারী খুঁজে পাইনি। আগে পক্ষসমূহ পাতায় সরবরাহকারী যোগ করে, তারপর কমান্ডটি আবার দিন।`,
          ))
        }
        return false
      }
      supplierId = supplier.party.id
    }

    const product: ProductCreatePayload = {
      name,
      sku: command.sku || createVoiceSku(),
      kind: 'goods',
      unit: command.unit!,
      track_inventory: true,
      reorder_level: decimalText(command.reorder_level),
      sale_price: decimalText(command.sale_price),
      avg_cost: decimalText(command.avg_cost),
    }
    const payload: ProductWithInitialStockPayload = {
      product,
      qty,
      unit_cost: cost,
      date: command.date || localDate(),
      record_as_purchase: recordAsPurchase,
      discount: decimalText(command.discount),
    }
    if (recordAsPurchase) {
      payload.paid_amount = decimalText(command.paid_amount)
      payload.notes = command.notes || undefined
      payload.idempotency_key = newIdempotencyKey('voice')
      if (command.due_date) payload.due_date = command.due_date
    }
    if (supplierId) payload.supplier_id = supplierId
    setPendingAction({
      kind: 'createProductWithStock',
      label: `${name} · ${qty} ${localizeUnit(language, product.unit)} @ ${cost} · ${bn(language, 'selling', 'বিক্রয়')} ${product.sale_price} ${business.currency}/${localizeUnit(language, product.unit)}${command.party_name ? ` · ${command.party_name}` : ''}`,
      payload,
    })
    return true
  }

  const stageProductCommand = async (command: VoiceCommandDraft): Promise<boolean> => {
    const name = command.name ?? command.items[0]?.product_name ?? null
    if (!name && !command.sku) return requestMissingFields(['name'])
    const products = await api.listProducts()
    let matches = name ? findProductMatches(products, name) : []
    if (!name && command.sku) matches = products.filter(product => normalizeKey(product.sku) === normalizeKey(command.sku!))
    if (matches.length > 1 && command.sku) {
      const skuMatches = matches.filter(product => normalizeKey(product.sku) === normalizeKey(command.sku!))
      if (skuMatches.length) matches = skuMatches
    }
    if (matches.length > 1) {
      setPendingField('sku')
      appendMessage('assistant', bn(language, 'Several products match that name. Say the exact product code (SKU) so I do not change the wrong item.', 'এই নামে একাধিক পণ্য আছে। ভুল পণ্যে পরিবর্তন এড়াতে পণ্যের সঠিক কোড (SKU) বলুন।'))
      return false
    }
    if (matches.length === 1) {
      const product = matches[0]
      if (!command.items.length) {
        setPendingField('name')
        appendMessage('assistant', bn(language, 'That product already exists. What is the new product name?', 'এই পণ্যটি আগে থেকেই আছে। নতুন পণ্যটির নাম কী?'))
        return false
      }
      if (command.items.length > 1) return requestMissingFields(['one_stock_item'])
      const stockDraft: VoiceCommandDraft = {
        ...command,
        entity: 'stock',
        items: [{ ...command.items[0], product_name: product.name }],
      }
      setDraft(stockDraft)
      return stageExistingStock(stockDraft, product)
    }

    if (command.items.length) return stageNewProductWithStock(command, name)
    const missing = [
      ...missingProductFields(command, name, false),
      ...(command.product_kind === 'goods' && command.track_inventory !== false && !command.no_opening_stock ? ['opening_quantity'] : []),
    ]
    if (missing.length) {
      return requestMissingFields(missing)
    }

    const productKind = command.product_kind ?? 'goods'
    const payload: ProductCreatePayload = {
      name: name!,
      sku: command.sku || createVoiceSku(),
      kind: productKind,
      unit: command.unit!,
      track_inventory: command.track_inventory ?? productKind === 'goods',
      reorder_level: decimalText(command.reorder_level),
      sale_price: decimalText(command.sale_price),
      avg_cost: decimalText(command.avg_cost),
    }
    setPendingAction({
      kind: 'createProduct',
      label: `${payload.name} · ${payload.sku} · ${bn(language, payload.kind)} · ${payload.sale_price} ${business.currency}/${localizeUnit(language, payload.unit)} · ${payload.avg_cost} ${business.currency} ${bn(language, 'cost')} · ${bn(language, payload.track_inventory ? 'stock tracked' : 'no stock tracking')}`,
      payload,
    })
    return true
  }

  const stageStockCommand = async (command: VoiceCommandDraft): Promise<boolean> => {
    if (command.items.length > 1) {
      return requestMissingFields(['one_stock_item'])
    }
    const itemName = command.items[0]?.product_name ?? command.name ?? command.sku ?? null
    if (!itemName) {
      return requestMissingFields(['item_product_name'])
    }
    const products = await api.listProducts()
    let matches = findProductMatches(products, itemName)
    if (matches.length > 1 && command.sku) {
      const bySku = matches.filter(product => normalizeKey(product.sku) === normalizeKey(command.sku!))
      if (bySku.length) matches = bySku
    }
    if (matches.length > 1) {
      setPendingField('sku')
      appendMessage('assistant', bn(language, 'Several products match that name. Say the exact product code (SKU) to identify one.', 'এই নামে একাধিক পণ্য আছে। সঠিকটি বাছতে পণ্যের কোড (SKU) বলুন।'))
      return false
    }
    if (matches.length === 1) return stageExistingStock(command, matches[0])
    return stageNewProductWithStock(command, itemName)
  }

  const stageCreate = async (command: VoiceCommandDraft): Promise<boolean> => {
    if (command.entity === 'customer' || command.entity === 'supplier') {
      if (!command.name) return requestMissingFields(['name'])
      if (command.phone == null) return requestMissingFields(['phone'])
      const existing = command.entity === 'customer'
        ? await api.listCustomers()
        : await api.listSuppliers()
      if (existing.some((party) => normalizeKey(party.name) === normalizeKey(command.name!))) {
        appendMessage('assistant', bn(
          language,
          `A ${command.entity} named “${command.name}” already exists. I did not add a duplicate.`,
          `“${command.name}” নামে ${command.entity === 'customer' ? 'গ্রাহক' : 'সরবরাহকারী'} আগে থেকেই আছে। একই রেকর্ড আবার যোগ করা হয়নি।`,
        ))
        return false
      }
      const payload = { name: command.name, phone: command.phone || null }
      setPendingAction(command.entity === 'customer'
        ? { kind: 'createCustomer', label: `${command.name}${command.phone ? ` · ${command.phone}` : ''}`, payload }
        : { kind: 'createSupplier', label: `${command.name}${command.phone ? ` · ${command.phone}` : ''}`, payload })
      return true
    }

    if (command.entity === 'product') return stageProductCommand(command)
    if (command.entity === 'stock') return stageStockCommand(command)

    if (command.entity === 'transaction') {
      if (command.transaction_type === 'expense') {
        if (command.expense_amount === null || command.expense_amount === undefined) {
          return requestMissingFields(['expense_amount'])
        }
        if (!command.date) return requestMissingFields(['date'])
        if (command.discount == null) return requestMissingFields(['discount'])
        if (command.paid_amount === null || command.paid_amount === undefined) {
          return requestMissingFields(['paid_amount'])
        }
        const expenseAmount = Math.round(Number(command.expense_amount) * 10000) / 10000
        const expenseDiscount = Math.round(Number(decimalText(command.discount)) * 10000) / 10000
        const paidAmount = Math.round(Number(command.paid_amount) * 10000) / 10000
        if (expenseDiscount > expenseAmount) return requestMissingFields(['discount'])
        if (paidAmount > expenseAmount - expenseDiscount) return requestMissingFields(['paid_amount'])
        const netExpense = expenseAmount - expenseDiscount
        const detail = nextTransactionDetail(command, netExpense - paidAmount)
        if (detail) return requestMissingFields([detail])
        const payload: TransactionCreatePayload = {
          type: 'expense',
          notes: command.notes || undefined,
          due_date: command.due_date || undefined,
          date: command.date || localDate(),
          expense_amount: decimalText(command.expense_amount),
          paid_amount: decimalText(command.paid_amount),
          discount: decimalText(command.discount),
        }
        setPendingAction({
          kind: 'createTransaction',
          label: `${bn(language, 'Expense', 'খরচ')} · ${formatNumber(netExpense, language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${business.currency}${expenseDiscount ? ` (${bn(language, 'discount', 'ছাড়')} ${formatNumber(expenseDiscount, language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : ''} · ${bn(language, 'paid', 'পরিশোধ')} ${payload.paid_amount} · ${payload.date}`,
          payload,
        })
        return true
      }

      if (command.transaction_type === 'unknown') return requestMissingFields(['transaction_type'])
      if (command.transaction_type === 'sale_return' || command.transaction_type === 'purchase_return') {
        appendMessage('assistant', questionForMissingFields(['unsupported_transaction_type']))
        return false
      }
      if (command.transaction_type !== 'sale' && command.transaction_type !== 'purchase') return false
      if (!command.items.length) return requestMissingFields(['item_product_name'])
      const products = await api.listProducts()
      const resolvedItems: NonNullable<TransactionCreatePayload['items']> = []
      const resolvedLabels: string[] = []
      let total = 0
      for (const [itemIndex, item] of command.items.entries()) {
        if (!item.product_name || !item.qty) {
          return requestMissingFields(!item.product_name
            ? [`item_product_name:${itemIndex}`]
            : [`item_quantity:${itemIndex}`])
        }
        const matches = findProductMatches(products, item.product_name)
        if (matches.length !== 1) {
          if (
            matches.length === 0
            && command.transaction_type === 'purchase'
            && command.items.length === 1
          ) {
            const productDraft: VoiceCommandDraft = {
              ...command,
              action: 'create',
              entity: 'product',
              name: item.product_name,
              items: [{ ...item, unit_cost: item.unit_price ?? item.unit_cost }],
            }
            setDraft(productDraft)
            return stageNewProductWithStock(productDraft, item.product_name)
          }
          if (matches.length) {
            setPendingField(`item_product_name:${itemIndex}`)
            appendMessage('assistant', bn(language, `Several products match “${item.product_name}”. Say the exact product code (SKU).`, `“${item.product_name}” নামে একাধিক পণ্য আছে। পণ্যের সঠিক কোড (SKU) বলুন।`))
          } else {
            setPendingField(null)
            setDraft(null)
            appendMessage('assistant', bn(language, `I could not find “${item.product_name}”. Add it in Inventory first, then start this sale again.`, `“${item.product_name}” পণ্যটি খুঁজে পাইনি। আগে মজুত পাতায় পণ্যটি যোগ করে, তারপর বিক্রয়ের কমান্ডটি আবার দিন।`))
          }
          return false
        }
        const product = matches[0]
        const explicitPrice = command.transaction_type === 'purchase'
          ? item.unit_price ?? item.unit_cost
          : item.unit_price
        if (explicitPrice == null) return requestMissingFields([
          `${command.transaction_type === 'purchase' ? 'item_unit_cost' : 'item_unit_price'}:${itemIndex}`,
        ])
        const unitPrice = decimalText(String(explicitPrice))
        resolvedItems.push({
          product_id: product.id,
          qty: decimalText(String(item.qty)),
          unit_price: unitPrice,
        })
        resolvedLabels.push(`${item.qty} × ${product.name} @ ${unitPrice}`)
        total = Math.round((total + Number(item.qty) * Number(unitPrice)) * 10000) / 10000
      }

      if (!command.date) return requestMissingFields(['date'])
      if (command.discount == null) return requestMissingFields(['discount'])
      if (command.paid_amount === null || command.paid_amount === undefined) {
        return requestMissingFields(['paid_amount'])
      }
      const discount = Math.round(Number(decimalText(command.discount)) * 10000) / 10000
      if (discount > total) {
        return requestMissingFields(['discount'])
      }
      total = Math.round((total - discount) * 10000) / 10000
      const paidAmount = Math.round(Number(command.paid_amount) * 10000) / 10000
      if (paidAmount > total) {
        return requestMissingFields(['paid_amount'])
      }
      const detail = nextTransactionDetail(command, total - paidAmount)
      if (detail) return requestMissingFields([detail])

      let partyId: string | undefined
      if (command.party_name || paidAmount < total) {
        if (!command.party_name) {
          return requestMissingFields(['party_name'])
        }
        const partyType = command.transaction_type === 'sale' ? 'customer' : 'supplier'
        const match = await exactPartyMatch(partyType, command.party_name, command.phone)
        if (!match.party) {
          if (!match.ambiguous) {
            setPendingField('party_name')
            appendMessage('assistant', bn(
              language,
              `I could not find ${partyType} “${command.party_name}”. Add the ${partyType} first, then repeat the transaction.`,
              `“${command.party_name}” নামে ${partyType === 'customer' ? 'গ্রাহক' : 'সরবরাহকারী'} খুঁজে পাইনি। আগে ${partyType === 'customer' ? 'গ্রাহক' : 'সরবরাহকারী'} যোগ করে, তারপর লেনদেনটি আবার দিন।`,
            ))
          }
          return false
        }
        partyId = match.party.id
      }

      const payload: TransactionCreatePayload = {
        type: command.transaction_type,
        date: command.date || localDate(),
        due_date: command.due_date || undefined,
        notes: command.notes || undefined,
        discount: decimalText(command.discount),
        paid_amount: decimalText(command.paid_amount),
        idempotency_key: newIdempotencyKey('voice'),
        items: resolvedItems,
      }
      if (command.transaction_type === 'sale' && partyId) payload.customer_id = partyId
      if (command.transaction_type === 'purchase' && partyId) payload.supplier_id = partyId

      setPendingAction({
        kind: 'createTransaction',
        label: `${bn(language, command.transaction_type)} · ${resolvedLabels.join('; ')} · ${bn(language, 'total', 'মোট')} ${formatNumber(total, language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${business.currency} · ${bn(language, 'paid', 'পরিশোধ')} ${payload.paid_amount}${command.party_name ? ` · ${command.party_name}` : ''} · ${payload.date}`,
        payload,
      })
      return true
    }
    return false
  }

  const stageDelete = async (command: VoiceCommandDraft): Promise<boolean> => {
    const actions: DeleteAction[] = []
    if (command.entity === 'product' && command.target_name) {
      const products = await api.listProducts()
      const matches = findProductMatches(products, command.target_name)
      for (const product of matches) {
        actions.push({
          kind: 'deleteProduct',
          id: product.id,
          label: `${product.name} · ${product.sku}`,
        })
      }
    } else if (command.entity === 'customer' && command.target_name) {
      const customers = await api.listCustomers()
      for (const customer of customers.filter((party) => normalizeKey(party.name) === normalizeKey(command.target_name!))) {
        actions.push({
          kind: 'deleteCustomer',
          id: customer.id,
          label: `${customer.name}${customer.phone ? ` · ${customer.phone}` : ''}`,
        })
      }
    } else if (command.entity === 'supplier' && command.target_name) {
      const suppliers = await api.listSuppliers()
      for (const supplier of suppliers.filter((party) => normalizeKey(party.name) === normalizeKey(command.target_name!))) {
        actions.push({
          kind: 'deleteSupplier',
          id: supplier.id,
          label: `${supplier.name}${supplier.phone ? ` · ${supplier.phone}` : ''}`,
        })
      }
    } else if (command.entity === 'transaction') {
      const [transactions, products, customers, suppliers] = await Promise.all([
        api.listTransactions({
          type: command.transaction_type === 'unknown' ? undefined : command.transaction_type,
          dateFrom: command.target_date ?? undefined,
          dateTo: command.target_date ?? undefined,
          limit: 200,
        }),
        api.listProducts(),
        api.listCustomers(),
        api.listSuppliers(),
      ])
      const productNames = new Map(products.map((product) => [product.id, product.name]))
      const partyNames = new Map([
        ...customers.map((party) => [party.id, party.name] as const),
        ...suppliers.map((party) => [party.id, party.name] as const),
      ])
      const target = command.target_name ? normalizeKey(command.target_name) : ''
      for (const transaction of transactions) {
        if (transaction.status !== 'posted') continue
        if (command.target_amount && Number(transaction.total) !== Number(command.target_amount)) continue
        if (command.target_date && transaction.date !== command.target_date) continue
        if (command.transaction_type !== 'unknown' && transaction.type !== command.transaction_type) continue
        const relatedNames = [
          transaction.customer_id ? partyNames.get(transaction.customer_id) : '',
          transaction.supplier_id ? partyNames.get(transaction.supplier_id) : '',
          ...transaction.items.map((item) => item.product_id ? productNames.get(item.product_id) : ''),
          transaction.notes ?? '',
        ].filter((value): value is string => Boolean(value))
        if (target && !relatedNames.some((name) => normalizeKey(name).includes(target))) continue
        const details = relatedNames.slice(0, 2).join(', ')
        actions.push({
          kind: 'voidTransaction',
          id: transaction.id,
          label: `${transaction.date} · ${transaction.type} · ${transaction.total} ${business.currency}${details ? ` · ${details}` : ''}`,
        })
      }
    }

    if (!actions.length) {
      if (command.entity === 'transaction') {
        setPendingField('transaction_details')
        appendMessage('assistant', bn(language, 'I could not find a matching posted transaction in the latest 200 records. Tell me a more exact date, amount, or related name.', 'সাম্প্রতিক ২০০টি রেকর্ডে মিলে এমন লেনদেন পাইনি। আরও নির্দিষ্ট তারিখ, পরিমাণ অথবা সংশ্লিষ্ট নাম বলুন।'))
      } else {
        requestMissingFields(['target_name'])
      }
      return false
    }
    if (actions.length === 1) {
      setPendingAction(actions[0])
      return true
    }
    setDeleteChoices(actions)
    appendMessage('assistant', bn(language, 'I found a few matching records. Choose the exact one; I will ask you to confirm before changing anything.', 'কয়েকটি মিলে যাওয়া রেকর্ড পেয়েছি। সঠিকটি বেছে নিন; পরিবর্তনের আগে আবার নিশ্চিত হতে বলব।'))
    return true
  }

  const stageCommand = async (command: VoiceCommandDraft): Promise<boolean> => {
    if (command.action === 'create') {
      return stageCreate(command)
    }
    if (command.action === 'delete') {
      return stageDelete(command)
    }
    appendMessage('assistant', bn(
      language,
      'I can add or remove a product, customer, supplier, transaction, or record opening stock. Please say which action and record you mean.',
      'আমি পণ্য, গ্রাহক, সরবরাহকারী, লেনদেন যোগ বা মুছতে এবং প্রারম্ভিক মজুত নথিভুক্ত করতে পারি। কোন কাজটি এবং কোন রেকর্ডটি চান তা বলুন।',
    ))
    return false
  }

  const processCommand = async (rawMessage: string) => {
    const message = rawMessage.trim()
    if (!message || isProcessing) return
    const session = sessionRef.current
    setRetryCommand(false)
    const isProductDraft = draft?.entity === 'product' || draft?.entity === 'stock'
    const isIndependentCommand = Boolean(pendingField && pendingField !== 'notes'
      && looksLikeNewVoiceCommand(message) && !/^(বাতিল|বাতিল করুন)$/i.test(message)
      && !/^(?:add|change|update) (?:the )?(?:sku|selling price|supplier cost|low[- ]stock|reorder level)\b/i.test(message))
    let parserDraft: VoiceCommandDraft | null = null
    let parserField: string | null = null

    if (pendingField && draft && !isIndependentCommand) {
      if (/^(cancel|never mind|stop|বাতিল|বাতিল করুন|থাক)$/i.test(message)) {
        setPendingField(null)
        setDraft(null)
        appendMessage('assistant', bn(language, 'Canceled. No changes were made.', 'বাতিল করা হয়েছে। কোনো পরিবর্তন করা হয়নি।'))
        setQuestion('')
        return
      }

      const updatedDraft = pendingField === 'transaction_details' ? null : mergePendingAnswer(draft, pendingField, message)
      const useContext = pendingField === 'transaction_details' || (isProductDraft && (
        hasLabeledProductDetails(message) || /[,;](?=\s|\p{L})/u.test(message)
        || (/\b(?:and|with)\b| এবং | আর /iu.test(message) && /\p{N}/u.test(message))
        || !updatedDraft
      ))
      if (useContext) {
        parserDraft = draft
        parserField = pendingField
      } else {
        setQuestion('')
        setVoiceError('')
        setPendingAction(null)
        setDeleteChoices([])
        setAssistantResponse('')
        setIsProcessing(true)
        try {
          if (!updatedDraft) {
            appendMessage('assistant', bn(
              language,
              `I couldn't read that value. Please reply with just this: ${questionForMissingFields([pendingField])}`,
              `তথ্যটি বুঝতে পারিনি। শুধু এই উত্তরটি দিন: ${questionForMissingFields([pendingField])}`,
            ))
            return
          }
          setDraft(updatedDraft)
          setPendingField(null)
          const staged = await stageCommand(updatedDraft)
          if (staged) setPendingField(null)
        } catch (error) {
          if (sessionRef.current !== session) return
          setDraft(draft)
          setPendingField(pendingField)
          setQuestion(message)
          setRetryCommand(true)
          showError(error)
        } finally {
          setIsProcessing(false)
        }
        return
      }
    } else if (isIndependentCommand) {
      setPendingField(null)
      setDraft(null)
    }

    setVoiceError('')
    setPendingAction(null)
    setDeleteChoices([])
    setAssistantResponse('')
    setIsProcessing(true)
    try {
      const result = await api.parseVoiceCommand({
        message,
        language,
        today: localDate(),
        draft: parserDraft,
        pending_field: parserField,
      })
      if (sessionRef.current !== session) return
      setQuestion('')
      const parsedDraft = result.draft
      setPendingField(null)
      setDraft(parsedDraft)
      if (result.draft.action === 'unknown' || result.draft.entity === 'unknown') {
        setDraft(null)
        setPendingField(null)
        appendMessage('assistant', bn(
          language,
          'I could not identify an add or delete command. Try a short request such as “add customer Rahim” or “record a purchase of 5 rice”.',
          'যোগ বা মুছে ফেলার কমান্ডটি বুঝতে পারিনি। সংক্ষেপে বলুন, যেমন “রহিম নামে গ্রাহক যোগ করুন” বা “৫ কেজি চালের ক্রয় নথিভুক্ত করুন”।',
        ))
      } else if (result.draft.action === 'create') {
        const staged = await stageCommand(parsedDraft)
        if (staged) setPendingField(null)
      } else if (result.missing_fields.length) {
        requestMissingFields(result.missing_fields)
      } else {
        const staged = await stageCommand(parsedDraft)
        if (staged) setPendingField(null)
      }
    } catch (error) {
      if (sessionRef.current !== session) return
      setQuestion(message)
      setDraft(parserDraft)
      setPendingField(parserField)
      setRetryCommand(true)
      showError(error)
    } finally {
      setIsProcessing(false)
    }
  }

  const startListening = () => {
    const Recognition = speechWindow?.SpeechRecognition ?? speechWindow?.webkitSpeechRecognition
    if (!Recognition) {
      setVoiceError(bn(language, 'Voice input is not supported in this browser. You can type instead.', 'এই ব্রাউজারে কথা থেকে লেখা সুবিধাটি নেই। চাইলে লিখে দিন।'))
      return
    }

    setVoiceError('')
    greetingRef.current?.pause()
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel()
    const recognition = new Recognition()
    recognition.lang = language === 'bn' ? 'bn-BD' : 'en-US'
    recognition.continuous = false
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript.trim() ?? ''
      if (!transcript) {
        setVoiceError(bn(language, 'I did not catch that. Please try again.', 'কথাটি বুঝতে পারিনি। আবার বলুন।'))
        return
      }
      setQuestion(transcript)
      setRetryCommand(false)
    }
    recognition.onerror = (event) => {
      const message = event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? bn(language, 'Microphone access was denied. Check your browser permissions.', 'মাইক্রোফোন ব্যবহারের অনুমতি নেই। ব্রাউজারের অনুমতি পরীক্ষা করুন।')
        : event.error === 'no-speech'
          ? bn(language, 'I did not hear speech. Please try again.', 'কোনো কথা শোনা যায়নি। আবার চেষ্টা করুন।')
          : bn(language, 'Voice recognition failed. Please try again or type your command.', 'কথা শনাক্ত করা যায়নি। আবার চেষ্টা করুন অথবা লিখে দিন।')
      setVoiceError(message)
      setIsListening(false)
    }
    recognition.onend = () => {
      setIsListening(false)
      if (recognitionRef.current === recognition) recognitionRef.current = null
    }
    recognitionRef.current = recognition
    setIsListening(true)
    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      setIsListening(false)
      setVoiceError(bn(language, 'Could not start the microphone. Please try again.', 'মাইক্রোফোন চালু করা যায়নি। আবার চেষ্টা করুন।'))
    }
  }

  const stopListening = () => recognitionRef.current?.stop()

  const submitCommand = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void processCommand(question)
  }

  const chooseDeleteCandidate = (choice: DeleteAction) => {
    setDeleteChoices([])
    setPendingAction(choice)
  }

  const reviewDetails = (action: PendingAction): string[] => {
    const lines: string[] = []
    const product = action.kind === 'createProductWithStock' ? action.payload.product
      : action.kind === 'createProduct' ? action.payload : null
    if (product?.track_inventory) {
      lines.push(`${bn(language, 'Low-stock alert', 'মজুত সতর্কতা')} · ${product.reorder_level} ${localizeUnit(language, product.unit)}`)
    }
    if (action.kind === 'createProductWithStock') {
      lines.push(`${action.payload.product.sku} · ${action.payload.date}`)
      if (action.payload.record_as_purchase) lines.push(`${bn(language, 'Paid', 'পরিশোধ')} · ${action.payload.paid_amount}`)
    }
    if (action.kind === 'createStock') lines.push(action.payload.date)
    if (action.kind === 'createTransaction' || (action.kind === 'createProductWithStock' && action.payload.record_as_purchase)) {
      const { discount, due_date, notes } = action.payload
      lines.push(`${bn(language, 'Discount', 'ছাড়')} · ${discount ?? '0'}`)
      if (due_date) lines.push(`${bn(language, 'Due date', 'পরিশোধের তারিখ')} · ${due_date}`)
      if (notes) lines.push(`${bn(language, 'Notes', 'নোট')} · ${notes}`)
    }
    return lines
  }

  const confirmPendingAction = async () => {
    if (!pendingAction || isProcessing) return
    setIsProcessing(true)
    setVoiceError('')
    try {
      switch (pendingAction.kind) {
        case 'createProduct':
          await api.createProduct(pendingAction.payload)
          break
        case 'createProductWithStock':
          await api.createProductWithInitialStock(pendingAction.payload)
          break
        case 'createCustomer':
          await api.createCustomer(pendingAction.payload)
          break
        case 'createSupplier':
          await api.createSupplier(pendingAction.payload)
          break
        case 'createTransaction':
          await api.createTransaction(pendingAction.payload)
          break
        case 'createStock':
          await api.setOpeningStock(pendingAction.payload)
          break
        case 'deleteProduct':
          await api.deleteProduct(pendingAction.id)
          break
        case 'deleteCustomer':
          await api.deleteCustomer(pendingAction.id)
          break
        case 'deleteSupplier':
          await api.deleteSupplier(pendingAction.id)
          break
        case 'voidTransaction':
          await api.voidTransaction(pendingAction.id)
          break
      }
      const completedAction = pendingAction
      await invalidateBusinessRecords()
      setPendingAction(null)
      setDeleteChoices([])
      setDraft(null)
      appendMessage('assistant', completedAction.kind === 'voidTransaction'
        ? bn(language, 'Transaction voided. Its financial record remains in the history.', 'লেনদেনটি বাতিল করা হয়েছে। আর্থিক রেকর্ডটি ইতিহাসে থাকবে।')
        : completedAction.kind === 'createProductWithStock'
          ? bn(language, 'Product and initial stock added.', 'পণ্য ও প্রারম্ভিক মজুত যোগ করা হয়েছে।')
        : completedAction.kind.startsWith('delete')
          ? bn(language, 'Record deleted.', 'রেকর্ড মুছে ফেলা হয়েছে।')
          : bn(language, 'Record added.', 'রেকর্ড যোগ করা হয়েছে।'))
    } catch (error) {
      showError(error)
    } finally {
      setIsProcessing(false)
    }
  }

  const openAssistant = (options: OpenAssistantOptions = {}) => {
    setIsOpen(true)
    if (options.playGreeting === false) return
    const audio = greetingRef.current
    if (!audio) return
    audio.currentTime = 0
    void audio.play().catch(showError)
  }

  return (
    <VoiceAssistantOpenContext.Provider value={isAssistantHidden ? null : openAssistant}>
      {children}
      <div className="fixed bottom-[5.25rem] right-4 z-[70] sm:bottom-6 sm:right-6">
        <audio
          ref={greetingRef}
          src={language === 'bn' ? '/assets/voice_bangla.mp3' : '/assets/voice_english.mp3'}
          preload="none"
        />
        {isOpen && !isAssistantHidden && (
        <section
          id="voice-assistant-panel"
          role="dialog"
          aria-labelledby="voice-assistant-title"
          aria-modal="false"
          className="glass-panel mb-3 flex max-h-[72dvh] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-[var(--border-glass)] shadow-2xl"
        >
          <header className="flex items-center justify-between gap-3 border-b border-[var(--border-glass)] px-4 py-3">
            <div className="min-w-0">
              <h2 id="voice-assistant-title" className="text-sm font-semibold text-[var(--ink)]">
                {bn(language, 'CashPilot Voice Assistant', 'ক্যাশপাইলট ভয়েস সহায়ক')}
              </h2>
            </div>
            <button
              type="button"
              onClick={closeAssistant}
              aria-label={bn(language, 'Close', 'বন্ধ করুন')}
              className="cp-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-highlight)]"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
              </svg>
            </button>
          </header>

          <div className="space-y-3 overflow-y-auto p-4">
            {assistantResponse && (
              <p role="status" aria-live="polite" className="text-sm leading-relaxed text-[var(--ink)]">
                {localizeUnitText(language, localizeDigits(assistantResponse, language))}
              </p>
            )}

            {deleteChoices.length > 0 && (
              <div className="space-y-2" aria-label={bn(language, 'Matching records', 'মিলে যাওয়া রেকর্ড')}>
                <p className="text-xs font-semibold text-[var(--ink)]">{bn(language, 'Choose the record', 'রেকর্ডটি বেছে নিন')}</p>
                {deleteChoices.map((choice) => (
                  <button
                    key={`${choice.kind}-${choice.id}`}
                    type="button"
                    onClick={() => chooseDeleteCandidate(choice)}
                    className="cp-btn min-h-11 w-full rounded-xl border border-[var(--border-glass)] bg-[var(--bg-surface)] px-3 py-2 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-highlight)]"
                  >
                    {localizeUnitText(language, localizeDigits(choice.label, language))}
                  </button>
                ))}
              </div>
            )}

            {pendingAction && (
              <div className="space-y-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--surface-secondary)] p-3">
                <p className="text-xs font-semibold text-[var(--ink)]">
                  {pendingAction.kind === 'voidTransaction'
                    ? bn(language, 'Void this transaction?', 'এই লেনদেনটি বাতিল করবেন?')
                    : pendingAction.kind.startsWith('delete')
                      ? bn(language, 'Delete this record?', 'এই রেকর্ডটি মুছবেন?')
                      : bn(language, 'Add this record?', 'এই রেকর্ডটি যোগ করবেন?')}
                </p>
                <p className="text-sm text-[var(--ink)]">{localizeUnitText(language, localizeDigits(pendingAction.label, language))}</p>
                {reviewDetails(pendingAction).map((line) => (
                  <p key={line} className="text-xs text-[var(--ink-muted)]">{localizeDigits(line, language)}</p>
                ))}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void confirmPendingAction()}
                    disabled={isProcessing}
                    className="cp-btn cp-advisor-primary min-h-11 flex-1 rounded-xl px-3 text-sm font-semibold disabled:opacity-50"
                  >
                    {isProcessing
                      ? bn(language, 'Working…', 'কাজ হচ্ছে…')
                      : pendingAction.kind === 'voidTransaction'
                        ? bn(language, 'Confirm void', 'বাতিল নিশ্চিত করুন')
                        : pendingAction.kind.startsWith('delete')
                          ? bn(language, 'Confirm delete', 'মোছা নিশ্চিত করুন')
                          : bn(language, 'Confirm and save', 'নিশ্চিত করে সংরক্ষণ')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingAction(null)
                      setDraft(null)
                      appendMessage('assistant', bn(language, 'Canceled. No changes were made.', 'বাতিল করা হয়েছে। কোনো পরিবর্তন করা হয়নি।'))
                    }}
                    disabled={isProcessing}
                    className="cp-btn min-h-11 rounded-xl border border-[var(--border-glass)] px-3 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-highlight)] disabled:opacity-50"
                  >
                    {bn(language, 'Cancel', 'বাতিল')}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={isListening ? stopListening : startListening}
                disabled={!speechRecognitionAvailable || isProcessing || Boolean(pendingAction) || deleteChoices.length > 0}
                aria-label={bn(language, isListening ? 'Stop listening' : 'Start voice input', isListening ? 'শোনা বন্ধ করুন' : 'কথা বলা শুরু করুন')}
                className={`cp-btn inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${isListening ? 'bg-red-700 hover:bg-red-800' : 'cp-advisor-primary'}`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
                  <rect x="9" y="3" width="6" height="12" rx="3" />
                  <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21m-3 0h6" strokeLinecap="round" />
                </svg>
                {isListening ? bn(language, 'Stop', 'থামুন') : bn(language, 'Speak', 'বলুন')}
              </button>
              <span role="status" aria-live="polite" className="min-w-0 text-xs text-[var(--ink-muted)]">
                {isListening
                  ? bn(language, 'Listening…', 'শুনছি…')
                  : speechRecognitionAvailable
                    ? bn(language, 'Speak in English, then press Send command.', 'বাংলায় বলুন, তারপর কমান্ড পাঠান চাপুন।')
                    : bn(language, 'Voice input is unavailable; type below.', 'কথা থেকে লেখা সুবিধাটি নেই; নিচে লিখুন।')}
              </span>
            </div>

            <form onSubmit={submitCommand} className="space-y-2">
              <label htmlFor="voice-assistant-command" className="block text-xs font-medium text-[var(--ink-muted)]">
                {bn(language, 'Command or answer', 'কমান্ড বা উত্তর')}
              </label>
              <textarea
                id="voice-assistant-command"
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value)
                  setRetryCommand(false)
                }}
                maxLength={500}
                rows={2}
                disabled={isProcessing || Boolean(pendingAction) || deleteChoices.length > 0}
                placeholder={bn(language, 'Type or edit command…', 'কমান্ড লিখুন বা সম্পাদনা করুন…')}
                className="w-full resize-y rounded-xl border border-[var(--border-glass)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!question.trim() || question.length > 500 || isListening || isProcessing || Boolean(pendingAction) || deleteChoices.length > 0}
                className="cp-btn cp-advisor-primary min-h-11 w-full rounded-xl px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isProcessing
                  ? bn(language, 'Checking the command…', 'কমান্ডটি যাচাই হচ্ছে…')
                  : retryCommand
                    ? bn(language, 'Retry command', 'কমান্ড আবার পাঠান')
                    : bn(language, 'Send command', 'কমান্ড পাঠান')}
              </button>
            </form>

            {voiceError && <p role="alert" className="break-words text-xs text-red-500">{bn(language, voiceError)}</p>}
          </div>
        </section>
        )}

        {showFloatingLauncher && (
          <button
            type="button"
            onClick={() => isOpen ? closeAssistant() : openAssistant()}
            aria-expanded={isOpen}
            aria-controls="voice-assistant-panel"
            aria-label={bn(language, isOpen ? 'Close voice assistant' : 'Open voice assistant', isOpen ? 'ভয়েস সহায়ক বন্ধ করুন' : 'ভয়েস সহায়ক খুলুন')}
            title={bn(language, 'Voice assistant', 'ভয়েস সহায়ক')}
            className="cp-btn cp-advisor-primary ml-auto flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
          >
            {isOpen ? (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
                <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
                <rect x="9" y="3" width="6" height="12" rx="3" />
                <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21m-3 0h6" strokeLinecap="round" />
              </svg>
            )}
          </button>
        )}
      </div>
    </VoiceAssistantOpenContext.Provider>
  )
}
