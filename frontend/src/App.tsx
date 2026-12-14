import { useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { UiCtx } from './components/common'
import Nav from './components/Nav'
import { SmoothScroll } from './fx/motion'
import Demo from './pages/Demo'
import Explorer from './pages/Explorer'
import Method from './pages/Method'
import Results from './pages/Results'
import Story from './pages/Story'

export default function App() {
  const [scenario, setScenarioRaw] = useState(() => localStorage.getItem('c2trace.scenario') ?? 'S11')
  const [showTruth, setShowTruth] = useState(false)
  const setScenario = (s: string) => { setScenarioRaw(s); localStorage.setItem('c2trace.scenario', s) }
  const loc = useLocation()
  return (
    <UiCtx.Provider value={{ scenario, setScenario, showTruth, setShowTruth }}>
      <SmoothScroll />
      <Nav />
      <main>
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
      </main>
    </UiCtx.Provider>
  )
}
