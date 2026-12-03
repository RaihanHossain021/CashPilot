import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

/** A single pointer-transparent ambient glow, portaled above application surfaces. */
export function CursorSpotlight() {
  const spotlightRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const spotlight = spotlightRef.current
    if (
      !spotlight ||
      typeof window.matchMedia !== 'function' ||
      typeof window.requestAnimationFrame !== 'function'
    ) return

    const finePointer = window.matchMedia('(any-hover: hover) and (any-pointer: fine)')
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let currentX = 0
    let currentY = 0
    let targetX = 0
    let targetY = 0
    let animationFrame = 0
    let hasPointer = false

    const renderFrame = () => {
      currentX += (targetX - currentX) * 0.34
      currentY += (targetY - currentY) * 0.34
      spotlight.style.setProperty('--cp-spotlight-x', `${currentX}px`)
      spotlight.style.setProperty('--cp-spotlight-y', `${currentY}px`)

      if (Math.abs(targetX - currentX) + Math.abs(targetY - currentY) < 0.5) {
        currentX = targetX
        currentY = targetY
        spotlight.style.setProperty('--cp-spotlight-x', `${currentX}px`)
        spotlight.style.setProperty('--cp-spotlight-y', `${currentY}px`)
        animationFrame = 0
        return
      }
      animationFrame = window.requestAnimationFrame(renderFrame)
    }

    const hideSpotlight = () => {
      hasPointer = false
      spotlight.classList.remove('cp-cursor-spotlight-visible')
      if (animationFrame) window.cancelAnimationFrame(animationFrame)
      animationFrame = 0
    }

    const onPointerMove = (event: PointerEvent) => {
      if (
        !finePointer.matches ||
        reducedMotion.matches ||
        (event.pointerType !== 'mouse' && event.pointerType !== 'pen')
      ) return

      targetX = event.clientX
      targetY = event.clientY
      if (!hasPointer) {
        currentX = targetX
        currentY = targetY
        hasPointer = true
        spotlight.style.setProperty('--cp-spotlight-x', `${currentX}px`)
        spotlight.style.setProperty('--cp-spotlight-y', `${currentY}px`)
        spotlight.classList.add('cp-cursor-spotlight-visible')
      }
      if (!animationFrame) animationFrame = window.requestAnimationFrame(renderFrame)
    }

    const onPointerOut = (event: PointerEvent) => {
      if (!event.relatedTarget) hideSpotlight()
    }
    const onPreferenceChange = () => {
      if (!finePointer.matches || reducedMotion.matches) hideSpotlight()
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerout', onPointerOut)
    window.addEventListener('blur', hideSpotlight)
    finePointer.addEventListener('change', onPreferenceChange)
    reducedMotion.addEventListener('change', onPreferenceChange)

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerout', onPointerOut)
      window.removeEventListener('blur', hideSpotlight)
      finePointer.removeEventListener('change', onPreferenceChange)
      reducedMotion.removeEventListener('change', onPreferenceChange)
      if (animationFrame) window.cancelAnimationFrame(animationFrame)
    }
  }, [])

  return createPortal(
    <div className="cp-cursor-spotlight-layer" aria-hidden="true">
      <div ref={spotlightRef} className="cp-cursor-spotlight" />
    </div>,
    document.body,
  )
}
