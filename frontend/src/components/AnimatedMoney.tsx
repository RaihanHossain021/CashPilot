import { useEffect, useState } from 'react'
import { formatMoney } from '../api'
import { useAppLanguage } from './LanguageContext'

interface AnimatedMoneyProps {
  amount: string | number
  currency: string
  className?: string
}

export function AnimatedMoney({ amount, currency, className = '' }: AnimatedMoneyProps) {
  const { language } = useAppLanguage()
  const target = Number(amount)
  const [progress, setProgress] = useState(0)
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  useEffect(() => {
    if (!Number.isFinite(target) || prefersReducedMotion) return

    let frame = 0
    const startedAt = performance.now()
    const duration = 720
    const animate = (now: number) => {
      const progress = Math.min((now - startedAt) / duration, 1)
      setProgress(progress)
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [prefersReducedMotion, target])

  const easedProgress = 1 - (1 - progress) ** 3
  const displayValue =
    !Number.isFinite(target) || prefersReducedMotion
      ? formatMoney(amount, currency, language)
      : formatMoney(target * easedProgress, currency, language)

  return (
    <span className={className} aria-label={formatMoney(amount, currency, language)} aria-live="off">
      {displayValue}
    </span>
  )
}
