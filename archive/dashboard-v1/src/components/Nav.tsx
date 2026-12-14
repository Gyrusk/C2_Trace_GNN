import { Menu } from 'lucide-react'
import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useApi, type Scenario, type Status } from '../api/client'
import { useUi } from './common'

const LINKS = [
  ['/', 'Overview'], ['/demo', 'Live Demo'], ['/how', 'How It Works'], ['/explorer', 'Traffic Explorer'],
  ['/model', 'Model'], ['/results', 'Results'], ['/research', 'Research'],
] as const

export default function Nav() {
  const [open, setOpen] = useState(false)
  const st = useApi<Status>('/status', { refetchInterval: 4000, staleTime: 0 })
  const sc = useApi<Scenario[]>('/scenarios')
  const { scenario, setScenario } = useUi()
  const state = st.data?.state ?? (st.isError ? 'unreachable' : 'starting')
  const cls = state === 'ready' ? 'ok' : state === 'error' || state === 'unreachable' ? 'err' : 'warn'
  return (
    <header className="nav">
      <a className="brand" href="/">C2<span>-</span>TRACE</a>
      <button className="nav-toggle" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(o => !o)}><Menu size={16} /></button>
      <nav className={`nav-links ${open ? 'open' : ''}`} onClick={() => setOpen(false)}>
        {LINKS.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
      </nav>
      <div className="nav-right">
        <label className="scn row" style={{ gap: 6 }}>
          <span className="muted">Scenario</span>
          <select value={scenario} onChange={e => setScenario(e.target.value)} aria-label="Selected scenario">
            {(sc.data ?? []).filter(s => s.available).map(s => <option key={s.id} value={s.id}>{s.id} · {s.family}</option>)}
          </select>
        </label>
        <span className="ready" title={st.data?.detail || state}><span className={`dot ${cls}`} />{state === 'ready' ? 'Model ready' : state}</span>
      </div>
    </header>
  )
}
