import { Component, Suspense, lazy, useEffect, useState } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'

const loadCanvas = async () => {
  const module = await import('@designcodeio/threeui/components/PredictiveArcCanvas')
  return { default: module.PredictiveArcCanvas }
}

const PredictiveArcCanvas = lazy(loadCanvas)

const loadLumen = async () => {
  const module = await import('@designcodeio/threeui/components/LumenCta')
  return { default: module.LumenCta }
}

const LumenCta = lazy(loadLumen)

let activeCanvasOwner = null
const waitingCanvasOwners = new Set()

function grantNextCanvas() {
  if (activeCanvasOwner) return
  const next = [...waitingCanvasOwners].find((owner) => owner.eligible && !owner.disposed)
  if (!next) return
  waitingCanvasOwners.delete(next)
  activeCanvasOwner = next
  next.setAllowed(true)
}

function requestCanvas(owner) {
  if (activeCanvasOwner === owner || owner.disposed || !owner.eligible) return
  if (activeCanvasOwner) {
    waitingCanvasOwners.add(owner)
    return
  }
  activeCanvasOwner = owner
  owner.setAllowed(true)
}

function releaseCanvas(owner) {
  waitingCanvasOwners.delete(owner)
  if (activeCanvasOwner !== owner) return
  activeCanvasOwner = null
  if (!owner.disposed) owner.setAllowed(false)
  grantNextCanvas()
}

class VisualErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    // Keep the CSS fallback visible when WebGL is unavailable.
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export function ThreeUIVisual({ variant = 'predictive', className = '', active = true, decorative = true, mode }) {
  const reducedMotion = useReducedMotion()
  const [host, setHost] = useState(null)
  const [allowed, setAllowed] = useState(false)

  useEffect(() => {
    if (!host || !active || reducedMotion) return undefined

    const mobileQuery = window.matchMedia('(max-width: 700px)')
    const owner = { eligible: false, disposed: false, setAllowed }
    let inView = false
    let observer
    let firstFrame = 0
    const sync = () => {
      owner.eligible = inView && !document.hidden && !mobileQuery.matches
      if (owner.eligible) requestCanvas(owner)
      else releaseCanvas(owner)
    }
    const onVisibility = () => sync()
    const onMedia = () => sync()

    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(([entry]) => {
        inView = Boolean(entry?.isIntersecting)
        sync()
      }, { rootMargin: '80px' })
      observer.observe(host)
    } else {
      inView = true
      firstFrame = window.requestAnimationFrame(sync)
    }

    document.addEventListener('visibilitychange', onVisibility)
    mobileQuery.addEventListener?.('change', onMedia)
    sync()

    return () => {
      if (firstFrame) window.cancelAnimationFrame(firstFrame)
      observer?.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      mobileQuery.removeEventListener?.('change', onMedia)
      owner.disposed = true
      owner.eligible = false
      releaseCanvas(owner)
    }
  }, [active, host, reducedMotion])

  const canvasMode = mode || (variant === 'data-pixel' ? 'light' : 'dark')
  const visualProps = variant === 'predictive'
    ? { mode: canvasMode, hue: 132, saturation: 0.58, brightness: 0.7, speed: 0.32, spacing: 17, dotSize: 2, archHeight: 0.34, thickness: 0.12 }
    : variant === 'data-pixel'
      ? { mode: canvasMode, hue: 132, saturation: 0.58, brightness: 0.7, speed: 0.32, pixelSize: 3, arcCenter: 0.55, arcDrop: 0.38, thickness: 0.12 }
      : { mode: canvasMode, hue: 142, saturation: 0.58, brightness: 0.7, speed: 0.32, size: 0.72, gap: 3, length: 0.72, density: 0.62, strokeWidth: 0.8, opacity: 0.62 }

  const fallback = <div className="cc-three-fallback" aria-hidden="true" />
  const shouldRender = active && !reducedMotion && allowed

  return <div ref={setHost} className={`cc-three-visual ${className}`} aria-hidden={decorative ? 'true' : undefined}>
    {shouldRender ? <VisualErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <PredictiveArcCanvas
          variant={variant}
          className="cc-three-canvas"
          {...visualProps}
        />
      </Suspense>
    </VisualErrorBoundary> : fallback}
  </div>
}

export function ThreeUIAction({ label, onClick, disabled = false, className = '', type = 'button' }) {
  const reducedMotion = useReducedMotion()
  return <VisualErrorBoundary fallback={<button className={`button button-primary ${className}`} type={type} disabled={disabled} onClick={onClick}>{label}</button>}>
    <Suspense fallback={<button className={`button button-primary ${className}`} type={type} disabled={disabled} onClick={onClick}>{label}</button>}>
      <LumenCta
        label={label}
        onClick={onClick}
        disabled={disabled}
        type={type}
        mode="dark"
        hue={132}
        saturation={0.62}
        brightness={0.88}
        ring={!reducedMotion}
        className={`cc-lumen-cta ${className}`}
      />
    </Suspense>
  </VisualErrorBoundary>
}
