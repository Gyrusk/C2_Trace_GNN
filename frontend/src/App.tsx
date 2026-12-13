import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import { UiCtx } from './components/common'
import Nav from './components/Nav'
import Demo from './pages/Demo'
import Explorer from './pages/Explorer'
import HowItWorks from './pages/HowItWorks'
import Model from './pages/Model'
import Overview from './pages/Overview'
import Research from './pages/Research'
import Results from './pages/Results'

export default function App() {
  const [scenario, setScenarioRaw] = useState(() => localStorage.getItem('c2trace.scenario') ?? 'S11')
  const [showTruth, setShowTruth] = useState(false)
  const setScenario = (s: string) => { setScenarioRaw(s); localStorage.setItem('c2trace.scenario', s) }
  return (
    <UiCtx.Provider value={{ scenario, setScenario, showTruth, setShowTruth }}>
      <Nav />
      <main>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/demo" element={<Demo />} />
          <Route path="/how" element={<HowItWorks />} />
          <Route path="/explorer" element={<Explorer />} />
          <Route path="/model" element={<Model />} />
          <Route path="/results" element={<Results />} />
          <Route path="/research" element={<Research />} />
          <Route path="*" element={<div className="page"><h1>Not found</h1><p className="muted">This page does not exist.</p></div>} />
        </Routes>
      </main>
    </UiCtx.Provider>
  )
}
