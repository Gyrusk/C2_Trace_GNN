import { gsap } from 'gsap'
import { Menu } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useApi, type Status } from '../api/client'

/* Four tabs only. Pill navigation with a sliding gradient indicator (idea from React Bits PillNav / GooeyNav). */
export const TABS = [['/', 'Story'], ['/demo', 'Live Demo'], ['/explore', 'Explore'], ['/results', 'Results']] as const

export default function Nav() {
  const [open, setOpen] = useState(false)
  const st = useApi<Status>('/status', { refetchInterval: 4000, staleTime: 0 })
  const loc = useLocation()
  const links = useRef<HTMLElement>(null)
  const ind = useRef<HTMLSpanElement>(null)
  const state = st.data?.state ?? (st.isError ? 'unreachable' : 'starting')
  const cls = state === 'ready' ? 'ok' : state === 'error' || state === 'unreachable' ? 'err' : 'warn'

  useLayoutEffect(() => {
    const move = (animate: boolean) => {
      const a = links.current?.querySelector<HTMLAnchorElement>('a.active')
      if (!a || !ind.current) { if (ind.current) ind.current.style.opacity = '0'; return }
      const props = { x: a.offsetLeft, width: a.offsetWidth, opacity: 1 }
      gsap.killTweensOf(ind.current)
      if (animate) gsap.to(ind.current, { ...props, duration: 0.5, ease: 'elastic.out(1, 0.75)' })
      else gsap.set(ind.current, props)
    }
    move(true)
    const ro = new ResizeObserver(() => move(false))   // fonts loading / window resize change link widths
    links.current?.querySelectorAll('a').forEach(a => ro.observe(a))
    return () => ro.disconnect()
  }, [loc.pathname])

  return (
    <header className="nav">
      <a className="brand" href="/"><span className="brand-mark" />C2-TRACE</a>
      <button className="nav-toggle" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(o => !o)}><Menu size={16} /></button>
      <nav ref={links} className={`nav-links ${open ? 'open' : ''}`} onClick={() => setOpen(false)}>
        <span ref={ind} className="pill-ind" style={{ left: 0, opacity: 0 }} />
        {TABS.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
      </nav>
      <span className="ready" title={st.data?.detail || state}><span className={`dot ${cls}`} /><span className="lbl">{state === 'ready' ? 'Model ready' : state}</span></span>
    </header>
  )
}
