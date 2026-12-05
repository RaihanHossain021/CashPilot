import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatDate } from '../api'
import { bn, localizeDigits, useAppLanguage } from './LanguageContext'

interface LocalizedDateInputProps {
  value: string
  onValueChange: (value: string) => void
  min?: string
  max?: string
  required?: boolean
  className?: string
  id?: string
  'aria-label'?: string
}

interface PopupPosition {
  top: number
  left: number
  width: number
}

const BENGALI_MONTHS = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
]
const BENGALI_FULL_WEEKDAYS = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার']
const ENGLISH_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const BENGALI_WEEKDAYS = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহস্পতি', 'শুক্র', 'শনি']
const ENGLISH_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return date.getFullYear() === Number(match[1])
    && date.getMonth() === Number(match[2]) - 1
    && date.getDate() === Number(match[3])
    ? date
    : null
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatLocalizedDate(date: Date, language: 'en' | 'bn', includeWeekday = false): string {
  if (language === 'en') {
    return formatDate(toIsoDate(date), language, {
      ...(includeWeekday ? { weekday: 'long' } : {}),
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })
  }
  const formatted = `${localizeDigits(date.getDate(), language)} ${BENGALI_MONTHS[date.getMonth()]} ${localizeDigits(date.getFullYear(), language)}`
  return includeWeekday ? `${BENGALI_FULL_WEEKDAYS[date.getDay()]}, ${formatted}` : formatted
}

export function LocalizedDateInput({
  value,
  onValueChange,
  min,
  max,
  required = false,
  className,
  id,
  'aria-label': ariaLabel,
}: LocalizedDateInputProps) {
  const { language } = useAppLanguage()
  const [isOpen, setIsOpen] = useState(false)
  const [calendarView, setCalendarView] = useState(() => {
    const initialDate = parseIsoDate(value) ?? new Date()
    return {
      forValue: value,
      month: new Date(initialDate.getFullYear(), initialDate.getMonth(), 1),
    }
  })
  const rootRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<HTMLInputElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [popupPosition, setPopupPosition] = useState<PopupPosition | null>(null)
  const selectedDate = useMemo(() => parseIsoDate(value), [value])
  const viewMonth = useMemo(
    () => calendarView.forValue === value
      ? calendarView.month
      : selectedDate
        ? new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
        : calendarView.month,
    [calendarView, selectedDate, value],
  )
  const [todayIso] = useState(() => toIsoDate(new Date()))

  useEffect(() => {
    if (!isOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node
      if (!rootRef.current?.contains(target) && !popupRef.current?.contains(target)) setIsOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [isOpen])

  useLayoutEffect(() => {
    if (!isOpen) return
    const updatePosition = () => {
      const anchor = anchorRef.current?.getBoundingClientRect()
      const popup = popupRef.current?.getBoundingClientRect()
      if (!anchor || !popup) return

      const viewportWidth = document.documentElement.clientWidth
      const viewportHeight = document.documentElement.clientHeight
      const width = Math.min(320, viewportWidth - 16)
      const below = viewportHeight - anchor.bottom
      const above = anchor.top
      const placeAbove = below < popup.height + 8 && above > below
      const top = Math.max(
        8,
        Math.min(
          placeAbove ? anchor.top - popup.height - 8 : anchor.bottom + 8,
          viewportHeight - popup.height - 8,
        ),
      )
      const left = Math.max(8, Math.min(anchor.left, viewportWidth - width - 8))
      setPopupPosition((current) =>
        current?.top === top && current.left === left && current.width === width
          ? current
          : { top, left, width },
      )
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isOpen, language, required, viewMonth])

  const calendarDays = useMemo(() => {
    const firstWeekday = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1).getDay()
    const dayCount = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate()
    return [
      ...Array.from({ length: firstWeekday }, () => null),
      ...Array.from({ length: dayCount }, (_, index) => index + 1),
    ]
  }, [viewMonth])

  const monthNames = language === 'bn' ? BENGALI_MONTHS : ENGLISH_MONTHS
  const weekdayNames = language === 'bn' ? BENGALI_WEEKDAYS : ENGLISH_WEEKDAYS
  const monthTitle = `${monthNames[viewMonth.getMonth()]} ${localizeDigits(viewMonth.getFullYear(), language)}`
  const isTodayOutOfRange = (min !== undefined && todayIso < min) || (max !== undefined && todayIso > max)

  const shiftMonth = (amount: number) => {
    setCalendarView({
      forValue: value,
      month: new Date(viewMonth.getFullYear(), viewMonth.getMonth() + amount, 1),
    })
  }

  return (
    <>
      <div ref={rootRef} className="relative mt-1 w-full">
        <input
          ref={anchorRef}
          id={id}
          type="text"
          readOnly
          required={required}
          value={selectedDate ? formatLocalizedDate(selectedDate, language) : ''}
          placeholder={bn(language, 'Select date')}
          aria-label={ariaLabel ?? bn(language, 'Select date')}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          className={`${className ?? ''} pr-10`}
          style={{ paddingRight: '2.5rem' }}
          onClick={() => setIsOpen((open) => !open)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              setIsOpen((open) => !open)
            }
          }}
        />
        <button
          type="button"
          aria-label={bn(language, 'Open calendar')}
          aria-expanded={isOpen}
          onClick={() => setIsOpen((open) => !open)}
          className="cp-btn absolute right-2 top-1/2 z-[1] inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-slate-100"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4">
            <rect x="2.75" y="4.25" width="14.5" height="13" rx="2" />
            <path d="M6.5 2.75v3m7-3v3M3 8h14" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {isOpen && (
        createPortal(<div
          ref={popupRef}
          role="dialog"
          aria-label={bn(language, 'Calendar')}
          className="fixed z-[5000] max-h-[calc(100vh-1rem)] overflow-y-auto rounded-2xl border p-3 shadow-xl"
          style={{
            top: popupPosition?.top ?? 8,
            left: popupPosition?.left ?? 8,
            width: popupPosition?.width ?? 320,
            visibility: popupPosition ? 'visible' : 'hidden',
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--ink)',
          }}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label={bn(language, 'Previous month')}
              onClick={() => shiftMonth(-1)}
              className="cp-btn h-8 w-8 rounded-lg border border-[var(--border-hairline)] text-lg hover:bg-slate-100"
            >
              ‹
            </button>
            <h2 className="text-sm font-semibold" aria-live="polite">{monthTitle}</h2>
            <button
              type="button"
              aria-label={bn(language, 'Next month')}
              onClick={() => shiftMonth(1)}
              className="cp-btn h-8 w-8 rounded-lg border border-[var(--border-hairline)] text-lg hover:bg-slate-100"
            >
              ›
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdayNames.map((day) => (
              <span key={day} className="py-1 text-[11px] font-semibold text-[var(--ink-muted)]">{day}</span>
            ))}
            {calendarDays.map((day, index) => {
              if (day === null) return <span key={`empty-${index}`} aria-hidden="true" />
              const date = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), day)
              const isoDate = toIsoDate(date)
              const isSelected = isoDate === value
              const isOutsideRange = (min !== undefined && isoDate < min) || (max !== undefined && isoDate > max)
              return (
                <button
                  key={isoDate}
                  type="button"
                  disabled={isOutsideRange}
                  aria-label={formatLocalizedDate(date, language, true)}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onValueChange(isoDate)
                    setIsOpen(false)
                  }}
                  className={`cp-btn h-9 rounded-lg text-sm tabular-nums hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-30 ${
                    isSelected ? 'bg-[#0d7480] font-semibold text-white hover:bg-[#0a5c66]' : ''
                  }`}
                >
                  {localizeDigits(day, language)}
                </button>
              )
            })}
          </div>
          <div className="mt-2 flex justify-between border-t border-[var(--border-hairline)] pt-2">
            {!required && (
              <button type="button" onClick={() => { onValueChange(''); setIsOpen(false) }} className="cp-btn rounded-lg px-2 py-1 text-xs text-[var(--ink-muted)] hover:bg-slate-100">
                {bn(language, 'Clear')}
              </button>
            )}
            <button
              type="button"
              disabled={isTodayOutOfRange}
              onClick={() => {
                const today = new Date()
                const isoDate = toIsoDate(today)
                if ((!min || isoDate >= min) && (!max || isoDate <= max)) {
                  onValueChange(isoDate)
                  setCalendarView({
                    forValue: value,
                    month: new Date(today.getFullYear(), today.getMonth(), 1),
                  })
                  setIsOpen(false)
                }
              }}
              className="cp-btn ml-auto rounded-lg px-2 py-1 text-xs font-medium text-[#0d7480] hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {bn(language, 'Today')}
            </button>
          </div>
        </div>, document.body)
      )}
    </>
  )
}
