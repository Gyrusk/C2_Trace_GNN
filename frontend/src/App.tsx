import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { UiCtx } from './components/common'
import Nav from './components/Nav'
import { ScrollReset } from './fx/motion'
import Home from './pages/Home'

// Pages load on demand: the graph (Sigma/graphology) and chart (D3) code is fetched only for the pages that use it.
const load = {
  how: () => import('./pages/How'),
  demo: () => import('./pages/Demo'),
  results: () => import('./pages/Results'),
}
const How = lazy(load.how), Demo = lazy(load.demo), Results = lazy(load.results)

export default function App() {
  const [scenario, setScenarioRaw] = useState(() => localStorage.getItem('c2trace.scenario') ?? 'S11')
  const [showTruth, setShowTruth] = useState(false)
  const setScenario = (s: string) => { setScenarioRaw(s); localStorage.setItem('c2trace.scenario', s) }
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
            <Route path="/" element={<Home />} />
            <Route path="/how" element={<How />} />
            <Route path="/demo" element={<Demo />} />
            <Route path="/results" element={<Results />} />
            {/* earlier versions had more tabs; their links land on the tab that now holds that content */}
            <Route path="/method" element={<Navigate to="/how" replace />} />
            <Route path="/model" element={<Navigate to="/how" replace />} />
            <Route path="/explore" element={<Navigate to="/demo" replace />} />
            <Route path="/explorer" element={<Navigate to="/demo" replace />} />
            <Route path="/research" element={<Navigate to="/results" replace />} />
            <Route path="*" element={<div className="page"><h1>Not found</h1><p className="muted">This page does not exist.</p></div>} />
          </Routes>
        </Suspense>
      </main>
    </UiCtx.Provider>
  )
}
