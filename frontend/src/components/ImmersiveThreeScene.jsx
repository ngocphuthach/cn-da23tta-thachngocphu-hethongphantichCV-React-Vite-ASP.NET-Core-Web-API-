import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'

let activeOwner = null
const queuedOwners = new Set()

function promoteOwner() {
  if (activeOwner) return
  const next = [...queuedOwners].find((owner) => owner.visible && !owner.disposed)
  if (!next) return
  queuedOwners.delete(next)
  activeOwner = next
  next.setGranted(true)
}

function claimCanvas(owner) {
  if (!owner.visible || owner.disposed || activeOwner === owner) return
  if (activeOwner) queuedOwners.add(owner)
  else {
    activeOwner = owner
    owner.setGranted(true)
  }
}

function releaseCanvas(owner) {
  queuedOwners.delete(owner)
  if (activeOwner !== owner) return
  activeOwner = null
  if (!owner.disposed) owner.setGranted(false)
  promoteOwner()
}

export function ImmersiveThreeScene({ variant = 'document', className = '', active = true, eager = false }) {
  const reducedMotion = useReducedMotion()
  const [host, setHost] = useState(null)
  const [granted, setGranted] = useState(false)
  const failureRef = useRef(false)
  const releaseOwnerRef = useRef(null)

  useEffect(() => {
    if (!host || !active || reducedMotion) return undefined
    failureRef.current = false
    const mobileQuery = window.matchMedia('(max-width: 700px)')
    const owner = { visible: false, disposed: false, setGranted }
    // Hero starts immediately; the observer still releases the WebGL lease
    // once it leaves the viewport.
    let inView = eager
    let observer
    let frame = 0

    const sync = () => {
      owner.visible = inView && !document.hidden && !mobileQuery.matches && !failureRef.current
      if (owner.visible) claimCanvas(owner)
      else releaseCanvas(owner)
    }
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(([entry]) => {
        inView = Boolean(entry?.isIntersecting)
        sync()
      }, { rootMargin: '120px' })
      observer.observe(host)
    } else {
      inView = true
      frame = window.requestAnimationFrame(sync)
    }
    document.addEventListener('visibilitychange', sync)
    mobileQuery.addEventListener?.('change', sync)

    const releaseOwner = () => {
      owner.visible = false
      releaseCanvas(owner)
    }
    releaseOwnerRef.current = releaseOwner
    sync()

    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      observer?.disconnect()
      document.removeEventListener('visibilitychange', sync)
      mobileQuery.removeEventListener?.('change', sync)
      owner.disposed = true
      owner.visible = false
      releaseCanvas(owner)
      if (releaseOwnerRef.current === releaseOwner) releaseOwnerRef.current = null
    }
  }, [active, eager, host, reducedMotion])

  useEffect(() => {
    if (!host || !granted || reducedMotion) return undefined
    let cancelled = false
    let cleanupScene = () => {}

    const initialize = async () => {
      try {
        const { mountThreeScene } = await import('./ThreeSceneRenderer.js')
        if (cancelled) return
        cleanupScene = mountThreeScene(host, variant)
        if (cancelled) cleanupScene()
      } catch {
        if (cancelled) return
        failureRef.current = true
        releaseOwnerRef.current?.()
      }
    }

    initialize()
    return () => {
      cancelled = true
      cleanupScene()
    }
  }, [granted, host, reducedMotion, variant])

  return (
    <div ref={setHost} className={`cc-immersive-scene ${className}`} aria-hidden="true">
      <div className="cc-immersive-fallback" />
    </div>
  )
}
