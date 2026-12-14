import { gsap } from 'gsap'
import { Menu } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useApi, type Status } from '../api/client'

export const TABS = [['/', 'Overview'], ['/method', 'How it works'], ['/demo', 'Live demo'], ['/explore', 'Explore'], ['/results', 'Results']] as const

/* Mark: three nodes, one of them the bot. */
export const Logo = () => (
  <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
    <path d="M5 16 L11 5 L17 15 Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <circle cx="5" cy="16" r="3" fill="#F4F3EE" stroke="currentColor" strokeWidth="1.6" />
    <circle cx="11" cy="5" r="3" fill="#F4F3EE" stroke="currentColor" strokeWidth="1.6" />
    <circle cx="17" cy="15" r="3.4" fill="#D94F3D" />
  </svg>
)

export default function Nav() {
  const [open, setOpen] = useState(false)
  const st = useApi<Status>('/status', { refetchInterval: 4000, staleTime: 0 })
  const loc = useLocation()
  const links = useRef<HTMLElement>(null)
  const ind = useRef<HTMLSpanElement>(null)
  const state = st.data?.state ?? (st.isError ? 'unreachable' : 'starting')
  const cls = state === 'ready' ? 'ok' : state === 'error' || state === 'unreachable' ? 'err' : 'warn'

  useLayoutEffect(() => {   // underline slides to the active tab (GSAP)
    const move = (animate: boolean) => {
      const a = links.current?.querySelector<HTMLAnchorElement>('a.active')
      if (!ind.current) return
      gsap.killTweensOf(ind.current)
      if (!a) { gsap.set(ind.current, { opacity: 0 }); return }
      const p = { x: a.offsetLeft + 14, width: a.offsetWidth - 28, opacity: 1 }
      animate ? gsap.to(ind.current, { ...p, duration: 0.45, ease: 'power3.out' }) : gsap.set(ind.current, p)
    }
    move(true)
    const ro = new ResizeObserver(() => move(false))
    links.current?.querySelectorAll('a').forEach(a => ro.observe(a))
    return () => ro.disconnect()
  }, [loc.pathname])

  return (
    <header className="nav">
      <Link className="brand" to="/"><Logo />C2-TRACE</Link>
      <nav ref={links} className={`nav-links ${open ? 'open' : ''}`} onClick={() => setOpen(false)}>
        <span ref={ind} className="nav-ind" style={{ left: 0, opacity: 0 }} />
        {TABS.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
      </nav>
      <div className="nav-right">{cls === 'err' && <span className="ready">Backend offline</span>}</div>
      <button className="nav-toggle btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(o => !o)}><Menu size={16} /></button>
    </header>
  )
}
