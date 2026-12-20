import { useMutation } from '@tanstack/react-query'
import { Check, Eye, Search, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, fmtDur, fmtN, MODEL_LABEL, post, useApi, type GraphResp, type Tier } from '../api/client'
import { ErrorBox, Loading, TierTag, useUi } from '../components/common'
import { InvestigationDrawer } from '../components/Investigation'
import NetworkGraph from '../graph/NetworkGraph'

interface Case { id: string; scenario: string; family: string; auxiliary: boolean; start: number; duration_s: number; scored_hosts: number; events: number; behaviours: string[] }
interface CaseIndex { cases: Case[] }
interface DemoHost { id: string; tier: Tier; max_logit: number; ground_truth: string; outcome: string }
interface DemoModel { status: string; hosts?: DemoHost[]; caught?: number; missed?: number; false_alarms?: number; median_detection_s?: number | null }
interface DemoResp { scenario: string; start: number; end: number; events_in_window: number; hosts_active: number; results: Record<string, DemoModel> }

const MODELS = ['tgn', 'rf']   // ours, and the strongest baseline for comparison
const STAGES = ['Reading the connections', 'Updating each computer’s memory', 'Scoring every computer']
const OUTCOME: Record<string, [string, string]> = {
  'true positive': ['Infected · caught', 'accent'], 'correctly clear': ['Normal · correct', 'legitimate'], missed: ['Infected · missed', 'suspicious'], 'false alarm': ['Normal · false alarm', 'malicious'],
}

/* Tab 2: pick a slice of real traffic, let the model judge every computer, reveal the truth, investigate. */
export default function Demo() {
  const idx = useApi<CaseIndex>('/demo/cases')
  const models = useApi<{ models: { id: string; heldout_predictions: boolean }[] }>('/models')
  const { scenario, setShowTruth } = useUi()
  const [caseId, setCaseId] = useState<string | null>(null)
  const [stage, setStage] = useState(-1)
  const [revealed, setRevealed] = useState(false)
  const [inv, setInv] = useState<string | null>(null)
  const cases = useMemo(() => idx.data?.cases ?? [], [idx.data])
  const cur = cases.find(c => c.id === caseId) ?? null
  const avail = (models.data?.models ?? []).filter(m => m.heldout_predictions).map(m => m.id)
  const sel = MODELS.filter(m => avail.includes(m))
  const run = useMutation({ mutationFn: (body: object) => post<DemoResp>('/demo/run', body) })

  // start on the app's selected recording (S11 by default), so the first run has a bot in it
  useEffect(() => { if (!caseId && cases.length) setCaseId((cases.find(c => c.scenario === scenario) ?? cases[0]).id) }, [cases, caseId, scenario])

  const reset = () => { setStage(-1); setRevealed(false); run.reset(); setShowTruth(false) }
  const pickRandom = async () => { const c = await api<Case>('/demo/random'); setCaseId(c.id); reset() }
  const start = async () => {
    if (!cur || !sel.length) return
    reset()
    const p = run.mutateAsync({ scenario: cur.scenario, start: cur.start, duration_s: Math.min(3600, cur.duration_s), models: sel, mode: 'replay' })
    for (let i = 0; i < STAGES.length; i++) { setStage(i); await new Promise(r => setTimeout(r, 500)) }
    await p.catch(() => null)
    setStage(STAGES.length)
  }
  const busy = stage >= 0 && stage < STAGES.length
  const shown = stage === STAGES.length ? run.data ?? null : null
  const ours = shown?.results[sel[0]]
  const hosts = (ours?.hosts ?? []).slice().sort((a, b) => b.max_logit - a.max_logit).slice(0, 8)

  return (
    <div className="page">
      <div className="page-head">
        <h1>Can it find the infected computer?</h1>
        <p className="muted">Take an hour of real recorded traffic. The model judges every computer. Then reveal the truth.</p>
      </div>
      <ErrorBox error={idx.error} what="Demo cases unavailable" />

      <div className="demo-bar">
        <div className="demo-case">
          <span className="caps">Recording</span>
          {cur ? <b>{cur.scenario} · {cur.family}</b> : <b>…</b>}
          {cur && <span className="small muted">{fmtN(cur.events)} connections · {cur.scored_hosts} computers · {fmtDur(Math.min(3600, cur.duration_s))}</span>}
        </div>
        <button className="btn" onClick={pickRandom} disabled={busy}><Shuffle size={15} /> Random case</button>
        <button className="btn primary" onClick={start} disabled={!cur || !sel.length || busy}><Search size={15} /> Run detection</button>
      </div>

      {stage >= 0 && stage < STAGES.length && <div className="stages">{STAGES.map((s, i) =>
        <div key={s} className={`stage ${i <= stage ? '' : 'muted'}`}><span className="tick">{i < stage ? <Check size={14} /> : i === stage ? '…' : ''}</span>{s}</div>)}</div>}
      <ErrorBox error={run.error} what="Detection failed" />

      {shown && ours?.status === 'ok' && (
        <div className="demo-result">
          <div className="panel">
            <div className="panel-head"><h3>Most suspicious computers</h3>
              {!revealed && <button className="btn primary sm" onClick={() => { setRevealed(true); setShowTruth(true) }}><Eye size={14} /> Reveal the truth</button>}</div>
            <table className="t demo-hosts"><thead><tr><th>Computer</th><th>Model says</th>{revealed && <th>Truth</th>}<th /></tr></thead>
              <tbody>{hosts.map(h => { const o = OUTCOME[h.outcome] ?? [h.outcome, 'outline']; return (
                <tr key={h.id} className="click" onClick={() => setInv(h.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') setInv(h.id) }}>
                  <td className="mono">{h.id.slice(4)}</td><td><TierTag tier={h.tier} /></td>
                  {revealed && <td><span className={`tag ${o[1]}`}>{o[0]}</span></td>}
                  <td className="num"><button className="btn sm" onClick={e => { e.stopPropagation(); setInv(h.id) }}>Investigate</button></td></tr>) })}</tbody></table>
            {revealed && <div className="score-row">{sel.map(m => { const r = shown.results[m]; return r?.status === 'ok' &&
              <div key={m} className={m === 'tgn' ? 'ours' : ''}><span>{MODEL_LABEL[m].replace(' (proposed)', ' (ours)')}</span>
                <b>{r.caught}/{(r.caught ?? 0) + (r.missed ?? 0)}</b> caught · <b>{r.false_alarms}</b> false alarm{r.false_alarms === 1 ? '' : 's'}</div> })}</div>}
          </div>
          <DemoGraph scenario={shown.scenario} start={shown.start} end={shown.end} />
        </div>)}

      {inv && <InvestigationDrawer host={inv} model={sel[0]} onClose={() => setInv(null)} />}
    </div>
  )
}

function DemoGraph({ scenario, start, end }: { scenario: string; start: number; end: number }) {
  const g = useApi<GraphResp>(`/graph?scenario=${scenario}&t_from=${start}&t_to=${end}&max_nodes=80`)
  const { showTruth } = useUi()
  const [sel, setSel] = useState<string | null>(null)
  return <div className="panel">
    <div className="panel-head"><h3>Who talked to whom</h3><span className="small muted">red = flagged</span></div>
    <div style={{ position: 'relative', height: 380 }}>
      {g.isLoading && <Loading h={380} />}
      {g.data && <NetworkGraph nodes={g.data.nodes} edges={g.data.edges} layoutKey={`demo-${scenario}-${start}`} showTruth={showTruth} selected={sel} onSelect={setSel} tFrom={start} tTo={end} />}
    </div>
  </div>
}
