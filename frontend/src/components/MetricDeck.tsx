import { useCallback, useEffect, useState } from 'react'
import { bn, localizeUnitText, useAppLanguage } from './LanguageContext'
import { localizeDigits } from '../api'

const assetPathPrefix = '/assets'

const toneAssets = {
  light: {
    ring1: `${assetPathPrefix}/035d0.svg`,
    ring2: `${assetPathPrefix}/5518d.svg`,
    arrowButton: `${assetPathPrefix}/e6c59.svg`,
    arrow: `${assetPathPrefix}/7186e.svg`,
  },
  dark: {
    ring1: `${assetPathPrefix}/c3261.svg`,
    ring2: `${assetPathPrefix}/12560.svg`,
    arrowButton: `${assetPathPrefix}/e3afb.svg`,
    arrow: `${assetPathPrefix}/5a65f.svg`,
  },
} as const

export interface MetricCard {
  chip: string
  value: string
  caption: string
  gradient: string
  tone: 'light' | 'dark'
}

function stackStyle(offset: number, total: number) {
  if (offset === 0) return { transform: 'translateY(0) scale(1)', opacity: 1, tint: 0 }
  if (offset === total - 1) return { transform: 'translateY(6%) scale(1.04)', opacity: 0, tint: 0 }
  if (offset === 1) return { transform: 'translateY(-5%) scale(0.93)', opacity: 1, tint: 0.38 }
  if (offset === 2) return { transform: 'translateY(-10%) scale(0.86)', opacity: 0.58, tint: 0.55 }
  return { transform: 'translateY(-10%) scale(0.86)', opacity: 0, tint: 0.55 }
}

export default function MetricDeck({ cards }: { cards: MetricCard[] }) {
  const { language } = useAppLanguage()
  const [active, setActive] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains('cp-dark-theme'),
  )

  useEffect(() => {
    const obs = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('cp-dark-theme'))
    })
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])

  const total = cards.length
  const next = useCallback(() => setActive((i) => (i + 1) % total), [total])
  const prev = useCallback(() => setActive((i) => (i - 1 + total) % total), [total])

  useEffect(() => {
    if (isPaused || total <= 1) return
    const timer = window.setInterval(() => {
      setActive((i) => (i + 1) % total)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [isPaused, total])

  const activeDotColor = isDark ? '#8BD763' : '#266D3E'
  const inactiveDotColor = isDark ? 'rgba(242, 246, 238, 0.25)' : 'rgba(22, 35, 25, 0.2)'

  return (
    <div
      className="flex flex-col items-center outline-none"
      role="region"
      aria-roledescription="carousel"
      aria-label={bn(language, 'Inventory metrics')}
      tabIndex={0}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') next()
        if (e.key === 'ArrowLeft') prev()
      }}
    >
      <div className="relative mt-6 aspect-[4/5] w-full max-w-[340px]">
        {cards.map((card, i) => {
          const offset = (i - active + total) % total
          const s = stackStyle(offset, total)
          const assets = toneAssets[card.tone]
          const ink = card.tone === 'light' ? '#F7FAF0' : '#162319'
          const inkSoft = card.tone === 'light' ? 'rgba(247,250,240,0.82)' : 'rgba(22,35,25,0.8)'
          const isFront = offset === 0
          return (
            <article
              key={card.chip}
              aria-hidden={!isFront}
              aria-label={`${bn(language, card.caption)}: ${localizeUnitText(language, localizeDigits(card.value, language))}`}
              className="@container absolute inset-0 overflow-clip rounded-[28px] border border-white/15 shadow-[0_24px_60px_-24px_rgba(22,35,25,0.45)] transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                backgroundImage: card.gradient,
                transform: s.transform,
                opacity: s.opacity,
                zIndex: total - offset,
                transformOrigin: '50% 0%',
              }}
            >
              <div className="pointer-events-none absolute left-[44.17%] top-[39.78%] aspect-square w-[55.56%]">
                <img alt="" className="absolute inset-0 block size-full max-w-none" src={assets.ring1} />
              </div>
              <div className="pointer-events-none absolute left-[30.28%] top-[28.67%] aspect-square w-[83.33%]">
                <img alt="" className="absolute inset-0 block size-full max-w-none" src={assets.ring2} />
              </div>
              <div className="pointer-events-none absolute inset-x-0 top-0 h-[48%] bg-gradient-to-b from-white/25 to-transparent" />

              <p
                className="absolute left-[6.94%] top-[4.22%] whitespace-nowrap font-light text-[29.17cqw] leading-[normal] tracking-[-1.75cqw]"
                style={{ color: ink }}
              >
                {localizeDigits(String(i + 1).padStart(2, '0'), language)}
              </p>
              <div
                className="absolute right-[7.5%] top-[6%] flex h-[8.89cqw] w-[27.78cqw] items-center justify-center rounded-full border"
                style={{
                  backgroundColor: card.tone === 'light' ? 'rgba(247,250,240,0.18)' : 'rgba(22,35,25,0.14)',
                  borderColor: card.tone === 'light' ? 'rgba(247,250,240,0.42)' : 'rgba(22,35,25,0.35)',
                }}
              >
                <p className="whitespace-nowrap text-[4.44cqw] font-medium leading-[normal]" style={{ color: ink }}>
                  {bn(language, card.chip)}
                </p>
              </div>

              <p
                className="absolute left-[7.5%] right-[19%] top-[71.5%] truncate text-[clamp(1.25rem,9.2cqw,2.2rem)] font-semibold leading-tight tracking-[-0.02em] tabular-nums"
                style={{ color: ink }}
                title={localizeUnitText(language, localizeDigits(card.value, language))}
              >
                {localizeUnitText(language, localizeDigits(card.value, language))}
              </p>
              <p
                className="absolute left-[7.78%] right-[22%] top-[85.11%] truncate text-[5.56cqw] font-normal leading-[normal]"
                style={{ color: inkSoft }}
              >
                {bn(language, card.caption)}
              </p>

              <button
                type="button"
                tabIndex={isFront ? 0 : -1}
                onClick={next}
                aria-label={bn(language, 'Next metric')}
                className="absolute left-[81.94%] top-[82.44%] size-[10.56cqw] cursor-pointer rounded-full transition-transform duration-200 hover:scale-110 active:scale-95"
              >
                <img alt="" className="absolute inset-0 block size-full max-w-none" src={assets.arrowButton} />
                <span className="absolute left-[34.2%] top-[36.8%] h-[26.3%] w-[31.6%]">
                  <span className="absolute inset-[-12.5%_-10.42%]">
                    <img alt="" className="block size-full max-w-none" src={assets.arrow} />
                  </span>
                </span>
              </button>

              <div
                className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-500"
                style={{ opacity: s.tint }}
              />
            </article>
          )
        })}
      </div>

      <div className="mt-7 flex items-center gap-2.5" role="tablist" aria-label={bn(language, 'Choose metric')}>
        {cards.map((card, i) => (
          <button
            key={card.chip}
            type="button"
            role="tab"
            aria-selected={i === active}
            aria-label={bn(language, card.caption)}
            onClick={() => setActive(i)}
            style={{ backgroundColor: i === active ? activeDotColor : inactiveDotColor }}
            className="size-2.5 cursor-pointer rounded-full transition-colors duration-300"
          />
        ))}
      </div>
    </div>
  )
}
