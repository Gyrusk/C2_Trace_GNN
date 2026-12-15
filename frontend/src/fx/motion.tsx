/* Motion layer for the v2 design, tuned for high-refresh displays (60 / 144 / 200 Hz).
 * - Scrolling is the browser's own: it runs on the compositor thread, so it stays at the display's rate and adds
 *   no input lag. (Lenis smooth scrolling and the Vanta/three.js background were removed for that reason.)
 * - Reveal / CountUp: compact adaptations of React Bits (DavidHDev/react-bits: AnimatedContent, CountUp) on GSAP.
 *   They animate only transform and opacity, which the compositor handles without layout or paint.
 * Everything is skipped when the user prefers reduced motion. */
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

gsap.registerPlugin(ScrollTrigger, useGSAP)
gsap.config({ force3D: true })               // transforms on their own GPU layer while they animate
ScrollTrigger.config({ ignoreMobileResize: true })
// exposed for the frame-by-frame video recorder (brag-output/work); harmless in normal use
;(window as unknown as Record<string, unknown>).__gsap = gsap

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function ScrollReset() {
  const loc = useLocation()
  useEffect(() => {   // new page: start at top and recompute triggers once layout settles
    window.scrollTo(0, 0)
    const id = setTimeout(() => ScrollTrigger.refresh(), 400)
    return () => clearTimeout(id)
  }, [loc.pathname])
  return null
}

/* AnimatedContent: fade + slide in when scrolled into view. */
export function Reveal({ children, y = 40, delay = 0, className, style, stagger }:
  { children: ReactNode; y?: number; delay?: number; className?: string; style?: CSSProperties; stagger?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useGSAP(() => {
    if (!ref.current || reducedMotion()) return
    const targets = stagger ? Array.from(ref.current.children) : ref.current
    gsap.from(targets, { y, opacity: 0, duration: 0.9, ease: 'power3.out', delay, stagger: stagger ?? 0, clearProps: 'transform,opacity',
      scrollTrigger: { trigger: ref.current, start: 'top 85%', once: true } })
  }, { scope: ref })
  return <div ref={ref} className={className} style={style}>{children}</div>
}

/* CountUp: tween from 0 to a real value when visible. */
export function CountUp({ to, decimals = 0, suffix = '', duration = 1.8 }: { to: number; decimals?: number; suffix?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const fmt = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix
  useGSAP(() => {
    if (!ref.current) return
    if (reducedMotion()) { ref.current.textContent = fmt(to); return }
    const o = { v: 0 }; let shown = ''
    gsap.to(o, { v: to, duration, ease: 'power2.out',
      onUpdate: () => { const s = fmt(o.v); if (s !== shown && ref.current) { shown = s; ref.current.textContent = s } },   // touch the DOM only when the text changes
      scrollTrigger: { trigger: ref.current, start: 'top 90%', once: true } })
  }, { dependencies: [to], scope: ref })
  return <span ref={ref}>{fmt(0)}</span>
}

/* Tracks which of N steps is active while a pinned section scrolls. */
export function usePinnedSteps(n: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  useGSAP(() => {
    if (!ref.current) return
    const mm = gsap.matchMedia()
    mm.add('(min-width: 861px) and (prefers-reduced-motion: no-preference)', () => {
      let cur = -1
      ScrollTrigger.create({ trigger: ref.current, start: 'top top', end: `+=${n * 90}%`, pin: true, scrub: true,
        onUpdate: s => { const k = Math.min(n - 1, Math.floor(s.progress * n * 0.999)); if (k !== cur) { cur = k; setStep(k) } } })
    })
    mm.add('(max-width: 860px), (prefers-reduced-motion: reduce)', () => {
      const id = setInterval(() => setStep(s => (s + 1) % n), 3200)
      return () => clearInterval(id)
    })
    return () => mm.revert()
  }, { scope: ref })
  return { ref, step, setStep }
}
