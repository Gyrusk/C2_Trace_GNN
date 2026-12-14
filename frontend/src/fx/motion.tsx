/* Motion layer for the v2 design.
 * - SmoothScroll: Lenis (darkroomengineering/lenis) driven by the GSAP ticker, synced with ScrollTrigger.
 * - VantaNet: Vanta NET background (tengbao/vanta) on three r134 — a drifting web of nodes and links.
 * - SplitHeading / Reveal / CountUp / SpotlightCard / GradientText: compact adaptations of React Bits
 *   (DavidHDev/react-bits: SplitText, AnimatedContent, CountUp, SpotlightCard, GradientText) built on GSAP.
 * Everything is skipped when the user prefers reduced motion. */
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import Lenis from 'lenis'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import * as THREE from 'three'
import NET from 'vanta/dist/vanta.net.min'

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP)
// exposed for the frame-by-frame video recorder (brag-output/work); harmless in normal use
;(window as unknown as Record<string, unknown>).__gsap = gsap

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

let lenisRef: Lenis | null = null
export const getLenis = () => lenisRef

export function SmoothScroll() {
  const loc = useLocation()
  useEffect(() => {
    if (reducedMotion()) return
    const lenis = new Lenis({ lerp: 0.1, smoothWheel: true, anchors: true })
    lenisRef = lenis
    ;(window as unknown as Record<string, unknown>).__lenis = lenis
    lenis.on('scroll', ScrollTrigger.update)
    const tick = (t: number) => lenis.raf(t * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)
    return () => { gsap.ticker.remove(tick); lenis.destroy(); lenisRef = null }
  }, [])
  useEffect(() => {   // new page: start at top and recompute triggers once layout settles
    lenisRef ? lenisRef.scrollTo(0, { immediate: true }) : window.scrollTo(0, 0)
    const id = setTimeout(() => ScrollTrigger.refresh(), 400)
    return () => clearTimeout(id)
  }, [loc.pathname])
  return null
}

export function VantaNet({ className, style }: { className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ref.current || reducedMotion()) return
    let fx: { destroy: () => void } | null = null
    try {
      const net = ((NET as unknown as { default?: typeof NET }).default ?? NET)   // UMD build: CJS interop may nest default
      fx = net({
        el: ref.current, THREE, mouseControls: true, touchControls: true, gyroControls: false,
        minHeight: 200, minWidth: 200, scale: 1, scaleMobile: 1,
        color: 0x7fb0ea, backgroundColor: 0xf5f8fd, points: 11, maxDistance: 22, spacing: 17, showDots: true,
      })
    } catch (e) { console.warn('Vanta background unavailable', e) /* no WebGL: the static gradient stays */ }
    return () => fx?.destroy()
  }, [])
  return <div ref={ref} className={className} style={style} aria-hidden="true" />
}

/* SplitText reveal: words/chars rise and fade in (React Bits SplitText, GSAP SplitText plugin). */
export function SplitHeading({ children, as: Tag = 'h1', by = 'words', delay = 0, scroll = false, className }:
  { children: ReactNode; as?: 'h1' | 'h2' | 'h3' | 'p'; by?: 'words' | 'chars'; delay?: number; scroll?: boolean; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useGSAP(() => {
    if (!ref.current || reducedMotion()) return
    const split = SplitText.create(ref.current, { type: by === 'chars' ? 'words,chars' : 'words', mask: 'words', wordsClass: 'sw' })
    const targets = by === 'chars' ? split.chars : split.words
    gsap.from(targets, {
      yPercent: 110, opacity: 0, duration: 0.9, ease: 'power3.out', stagger: by === 'chars' ? 0.018 : 0.06, delay,
      scrollTrigger: scroll ? { trigger: ref.current, start: 'top 85%', once: true } : undefined,
    })
    return () => split.revert()
  }, { scope: ref })
  return <Tag ref={ref as never} className={className}>{children}</Tag>
}

/* AnimatedContent: fade + slide in when scrolled into view. */
export function Reveal({ children, y = 40, delay = 0, className, style, stagger }:
  { children: ReactNode; y?: number; delay?: number; className?: string; style?: CSSProperties; stagger?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useGSAP(() => {
    if (!ref.current || reducedMotion()) return
    const targets = stagger ? Array.from(ref.current.children) : ref.current
    gsap.from(targets, { y, opacity: 0, duration: 0.9, ease: 'power3.out', delay, stagger: stagger ?? 0,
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
    const o = { v: 0 }
    gsap.to(o, { v: to, duration, ease: 'power2.out', onUpdate: () => { if (ref.current) ref.current.textContent = fmt(o.v) },
      scrollTrigger: { trigger: ref.current, start: 'top 90%', once: true } })
  }, { dependencies: [to], scope: ref })
  return <span ref={ref}>{fmt(0)}</span>
}

/* SpotlightCard: a soft light follows the pointer. */
export function SpotlightCard({ children, color, className = '', style }: { children: ReactNode; color?: string; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null)
  const move = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    ref.current!.style.setProperty('--mx', `${e.clientX - r.left}px`); ref.current!.style.setProperty('--my', `${e.clientY - r.top}px`)
  }
  return <div ref={ref} className={`spot ${className}`} onPointerMove={move} style={{ ...(color ? { ['--spot-color' as string]: color } : {}), ...style }}>{children}</div>
}

export function GradientText({ children }: { children: ReactNode }) {
  return <span className="grad-text">{children}</span>
}

/* Tracks which of N steps is active while a pinned section scrolls. */
export function usePinnedSteps(n: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  useGSAP(() => {
    if (!ref.current) return
    const mm = gsap.matchMedia()
    mm.add('(min-width: 861px) and (prefers-reduced-motion: no-preference)', () => {
      ScrollTrigger.create({ trigger: ref.current, start: 'top top', end: `+=${n * 90}%`, pin: true, scrub: true,
        onUpdate: s => setStep(Math.min(n - 1, Math.floor(s.progress * n * 0.999))) })
    })
    mm.add('(max-width: 860px), (prefers-reduced-motion: reduce)', () => {
      const id = setInterval(() => setStep(s => (s + 1) % n), 3200)
      return () => clearInterval(id)
    })
    return () => mm.revert()
  }, { scope: ref })
  return { ref, step, setStep }
}
