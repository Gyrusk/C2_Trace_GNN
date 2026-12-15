import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { UiCtx } from './components/common'
import Nav from './components/Nav'
import { ScrollReset } from './fx/motion'
import Story from './pages/Story'

// Pages load on demand: the graph (Sigma/graphology) and chart (D3) code is fetched only for the pages that use it.
const load = {
  method: () => import('./pages/Method'),
  demo: () => import('./pages/Demo'),
  explore: () => import('./pages/Explorer'),
  results: () => import('./pages/Results'),
}
const Method = lazy(load.method), Demo = lazy(load.demo), Explorer = lazy(load.explore), Results = lazy(load.results)

export default function App() {
  const [scenario, setScenarioRaw] = useState(() => localStorage.getItem('c2trace.scenario') ?? 'S11')
  const [showTruth, setShowTruth] = useState(false)
  const setScenario = (s: string) => { setScenarioRaw(s); localStorage.setItem('c2trace.scenario', s) }
  const loc = useLocation()
  useEffect(() => {   // warm the other pages in the background once the first one is up, so tab switches are instant
    const warm = () => Object.values(load).forEach(f => f())
    const ric = (window as unknown as { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback
    if (ric) ric(warm); else setTimeout(warm, 1200)
  }, [])
  return (
    <UiCtx.Provider value={{ scenario, setScenario, showTruth, setShowTruth }}>
      <ScrollReset />
      <Nav />
      <main>
        <Suspense fallback={<div className="page" style={{ minHeight: '60vh' }} />}>
          <Routes>
            <Route path="/" element={<Story />} />
            <Route path="/method" element={<Method />} />
            <Route path="/demo" element={<Demo />} />
            <Route path="/explore" element={<Explorer />} />
            <Route path="/results" element={<Results />} />
            {/* v1 routes */}
            <Route path="/how" element={<Navigate to="/method" replace />} />
            <Route path="/model" element={<Navigate to="/method" replace />} />
            <Route path="/research" element={<Navigate to="/results" replace />} />
            <Route path="/explorer" element={<Navigate to={`/explore${loc.search}`} replace />} />
            <Route path="*" element={<div className="page"><h1>Not found</h1><p className="muted">This page does not exist.</p></div>} />
          </Routes>
        </Suspense>
      </main>
    </UiCtx.Provider>
  )
}
