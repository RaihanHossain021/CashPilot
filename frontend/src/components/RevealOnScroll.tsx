import { useEffect, useRef, type ReactNode } from 'react'

interface RevealOnScrollProps {
  children: ReactNode
  className?: string
}

export function RevealOnScroll({ children, className = '' }: RevealOnScrollProps) {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root || !('IntersectionObserver' in window)) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const targets = root.querySelectorAll<HTMLElement>(
      '[data-reveal], [data-reveal-stagger] > *, .cp-enter:not(.cp-dashboard) > section, .cp-enter:not(.cp-dashboard) > .glass-panel',
    )
    let observer: IntersectionObserver | undefined
    try {
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('cp-revealed')
              observer?.unobserve(entry.target)
            }
          })
        },
        { threshold: 0.06, rootMargin: '0px 0px -40px 0px' },
      )
    } catch {
      // The reveal is only an enhancement; targets remain visible without an observer.
      return
    }

    targets.forEach((target) => {
      // Reobserve unrevealed nodes if React replaces content and this effect reruns.
      if (target.classList.contains('cp-revealed')) return
      if (!target.classList.contains('cp-reveal')) target.classList.add('cp-reveal')
      const parent = target.parentElement
      if (parent?.hasAttribute('data-reveal-stagger')) {
        const siblings = Array.from(parent.children)
        const index = siblings.indexOf(target)
        const interval = Number(parent.getAttribute('data-reveal-stagger-ms')) || 90
        target.style.setProperty('--cp-reveal-delay', `${Math.min(index, 5) * interval}ms`)
      } else {
        target.style.setProperty('--cp-reveal-delay', '0ms')
      }
      try {
        observer.observe(target)
      } catch {
        // No hidden state is applied, so an observation failure cannot hide content.
      }
    })

    return () => observer.disconnect()
  }, [children])

  return (
    <div ref={rootRef} className={`cp-reveal-root ${className}`}>
      {children}
    </div>
  )
}
