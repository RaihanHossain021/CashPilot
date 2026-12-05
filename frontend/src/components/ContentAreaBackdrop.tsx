import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'

interface ContentAreaBackdropProps {
  onMouseDown?: () => void
  variant?: 'default' | 'signout' | 'opening-cash'
}

interface BackdropBounds {
  top: number
  left: number
  right: number
}

function readBounds(): BackdropBounds | null {
  const main = document.querySelector('.cp-workspace-main')
  if (!main) return null

  const mainRect = main.getBoundingClientRect()
  const headerRect = document.querySelector('.cp-app-header')?.getBoundingClientRect()
  return {
    top: Math.max(0, mainRect.top, headerRect?.bottom ?? 0),
    left: Math.max(0, mainRect.left),
    right: Math.max(0, window.innerWidth - mainRect.right),
  }
}

export function ContentAreaBackdrop({ onMouseDown, variant = 'default' }: ContentAreaBackdropProps) {
  const [bounds, setBounds] = useState<BackdropBounds | null>(readBounds)

  useLayoutEffect(() => {
    if (variant !== 'opening-cash') return
    const main = document.querySelector('.cp-workspace-main')
    if (!main) return
    main.classList.add('cp-opening-cash-blurred')
    return () => main.classList.remove('cp-opening-cash-blurred')
  }, [variant])

  useLayoutEffect(() => {
    const main = document.querySelector('.cp-workspace-main')
    const header = document.querySelector('.cp-app-header')
    if (!main) return

    const updateBounds = () => {
      const next = readBounds()
      if (!next) return
      setBounds((current) => current && current.top === next.top && current.left === next.left && current.right === next.right ? current : next)
    }
    const observer = new ResizeObserver(updateBounds)
    observer.observe(main)
    if (header) observer.observe(header)
    window.addEventListener('resize', updateBounds)
    window.addEventListener('scroll', updateBounds, { passive: true })
    updateBounds()

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updateBounds)
      window.removeEventListener('scroll', updateBounds)
    }
  }, [])

  if (!bounds) return null
  const portalHost = document.querySelector('.cp-workspace-main')?.closest('.cp-app-shell') ?? document.body

  return createPortal(
    <div
      className={`cp-content-area-backdrop${variant === 'signout' ? ' cp-content-area-backdrop-signout' : variant === 'opening-cash' ? ' cp-content-area-backdrop-opening-cash' : ''}`}
      style={{ top: bounds.top, left: bounds.left, right: bounds.right }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onMouseDown?.()
      }}
    />,
    portalHost,
  )
}
