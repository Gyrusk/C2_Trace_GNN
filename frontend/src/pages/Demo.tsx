import { useMutation } from '@tanstack/react-query'
import { Check, RotateCcw, Search, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, fmtClock, fmtDur, fmtN, MODEL_LABEL, MODEL_ORDER, post, useApi, type GraphResp, type Tier } from '../api/client'
import { ErrorBox, Loading, Panel, TierTag, useUi } from '../components/common'
import { InvestigationDrawer } from '../components/Investigation'
import NetworkGraph from '../graph/NetworkGraph'

interface Case { id: string; scenario: string; family: string; auxiliary: boolean; start: number; duration_s: number; scenario_start: number; scenario_end: number; scored_hosts: number; events: number; behaviours: string[] }
interface CaseIndex { cases: Case[]; behaviours: Record<string, string>; disabled_behaviours: Record<string, string>; observation: { min_s: number; options_s: number[]; min_reason: string }; selection_rule: string }
interface DemoHost { id: string; tier: Tier; max_logit: number; first_malicious_t: number | null; first_suspicious_t: number | null; ground_truth: string; outcome: string }
interface DemoModel { status: string; label?: string; source?: { mode: string; seconds?: number; events_replayed?: number; device?: string; cache?: string }; hosts?: DemoHost[]; caught?: number; missed?: number; false_alarms?: number; correct_clear?: number; median_detection_s?: number | null }
interface DemoResp { scenario: string; start: number; end: number; events_in_window: number; hosts_active: number; results: Record<string, DemoModel>; stages: { stage: string; ms: number }[]; elapsed_ms: number }

const STAGES = ['Loading recorded network events', 'Constructing communication history', 'Retrieving temporal host representations', 'Evaluating threat scores', 'Preparing investigation results']
const TALLY_KEY = 'c2trace.tally', LAST_KEY = 'c2trace.lastDemo'

export default function Demo() {
  const idx = useApi<CaseIndex>('/demo/cases')
  const models = useApi<{ models: { id: string; heldout_predictions: boolean }[] }>('/models')
  const { setShowTruth } = useUi()
  const [beh, setBeh] = useState<string>('mixed')
  const [caseId, setCaseId] = useState<string | null>(null)
  const [dur, setDur] = useState(3600)
  const [speed, setSpeed] = useState(1)
  const [limit, setLimit] = useState(20)
  const [mode, setMode] = useState<'replay' | 'fresh'>('replay')
  const [sel, setSel] = useState<string[]>(['tgn', 'rf'])
  const [stageIdx, setStageIdx] = useState(-1)
  const [revealed, setRevealed] = useState(false)
  const [inv, setInv] = useState<string | null>(null)
  const [tally, setTally] = useState<{ runs: number; caught: number; missed: number; fa: number }>(() => JSON.parse(sessionStorage.getItem(TALLY_KEY) ?? '{"runs":0,"caught":0,"missed":0,"fa":0}'))
  const [last, setLast] = useState<DemoResp | null>(() => JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null'))
  const cases = useMemo(() => (idx.data?.cases ?? []).filter(c => c.behaviours.includes(beh)), [idx.data, beh])
  const cur = cases.find(c => c.id === caseId) ?? null
  const avail = (models.data?.models ?? []).filter(m => m.heldout_predictions).map(m => m.id)
  const run = useMutation({ mutationFn: (body: object) => post<DemoResp>('/demo/run', body) })

  useEffect(() => { if (!caseId && cases.length) setCaseId(cases[0].id) }, [cases, caseId])
  useEffect(() => { if (avail.length) setSel(s => s.filter(m => avail.includes(m)).length ? s.filter(m => avail.includes(m)) : avail.slice(0, 2)) }, [avail.join()]) // eslint-disable-line react-hooks/exhaustive-deps

  const pickRandom = async () => {
    const c = await api<Case>(`/demo/random`)
    if (!c.behaviours.includes(beh)) setBeh('mixed')
    setCaseId(c.id); reset()
  }
  const reset = () => { setStageIdx(-1); setRevealed(false); run.reset(); setShowTruth(false) }
  const start = async () => {
    if (!cur) return
    reset()
    const body = { scenario: cur.scenario, start: cur.start, duration_s: Math.min(dur, cur.duration_s), models: sel, mode }
    const p = run.mutateAsync(body)
    for (let i = 0; i < STAGES.length; i++) { setStageIdx(i); await new Promise(r => setTimeout(r, 450 / speed)) }
    const r = await p.catch(() => null)
    setStageIdx(STAGES.length)
    if (r) {
      setLast(r); localStorage.setItem(LAST_KEY, JSON.stringify(r))
      const t = r.results[sel[0]]
      if (t?.status === 'ok') {
        const nt = { runs: tally.runs + 1, caught: tally.caught + (t.caught ?? 0), missed: tally.missed + (t.missed ?? 0), fa: tally.fa + (t.false_alarms ?? 0) }
        setTally(nt); sessionStorage.setItem(TALLY_KEY, JSON.stringify(nt))
      }
    }
  }
  const data = run.data ?? (stageIdx === -1 ? null : null)
  const shown = data ?? null
  const primary = shown ? shown.results[sel[0]] : null
  const durOpts = (idx.data?.observation.options_s ?? []).filter(o => !cur || o <= cur.duration_s + 1)

  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">Live demo · recorded traffic</span><h1>Can it find the infected computer?</h1>
          <p>1. Pick a random slice of real recorded traffic. 2. Let the models judge every computer in it. 3. Reveal the true answer and see who was right. Click any computer to investigate it.</p></div>
        <div className="row">
          {last && !shown && <button className="btn" onClick={() => run.mutate({ scenario: last.scenario, start: last.start, duration_s: last.end - last.start, models: Object.keys(last.results), mode: 'replay' })}>Restore last demo</button>}
          <button className="btn" onClick={reset}><RotateCcw size={14} /> Reset demo</button>
        </div>
      </div>
      <ErrorBox error={idx.error} what="Demo cases unavailable" />
      <div className="steps two">
        <Panel title={<><span className="step-n">1</span> Select a case</>}>
          <div className="grid" style={{ gap: 8 }}>
            <button className="btn" onClick={pickRandom}><Shuffle size={14} /> Pick a random case</button>
            <label className="field">Case ({cases.length} windows)
              <select value={caseId ?? ''} onChange={e => { setCaseId(e.target.value); reset() }}>
                {cases.map(c => <option key={c.id} value={c.id}>{c.scenario} · {c.family}{c.auxiliary ? ' (aux)' : ''} · {fmtClock(c.start)} +{fmtDur(c.duration_s)}</option>)}
              </select></label>
            {cur && <div className="small muted">{fmtN(cur.events)} flows in window · {cur.scored_hosts} labelled workstations scored · capture {fmtDur(cur.scenario_end - cur.scenario_start)}. Labels stay hidden until the reveal.</div>}
            <div className="small muted">{idx.data?.selection_rule}</div>
          </div>
        </Panel>
        <Panel title={<><span className="step-n">2</span> Run detection</>}>
          <div className="grid" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 6 }}>{MODEL_ORDER.map(m => <label key={m} className={`chip ${sel.includes(m) ? 'on' : ''} ${avail.includes(m) ? '' : 'disabled'}`}>
              <input type="checkbox" disabled={!avail.includes(m)} checked={sel.includes(m)} onChange={e => setSel(s => e.target.checked ? [...s, m] : s.filter(x => x !== m))} style={{ display: 'none' }} />{MODEL_LABEL[m].replace(' (proposed)', '')}</label>)}</div>
            <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={mode === 'fresh'} onChange={e => setMode(e.target.checked ? 'fresh' : 'replay')} disabled={!sel.includes('tgn')} />Fresh TGN inference (replays the capture from its start; slower)</label>
            <button className="btn primary" disabled={!cur || !sel.length || (stageIdx >= 0 && stageIdx < STAGES.length)} onClick={start}><Search size={14} /> Run detection</button>
            {stageIdx >= 0 && <div>{STAGES.map((s, i) => <div key={s} className="stage"><span className="tick">{i < stageIdx || stageIdx === STAGES.length ? <Check size={13} /> : i === stageIdx ? '…' : ''}</span>
              <span className={i <= stageIdx ? '' : 'muted'}>{i === 2 && mode === 'replay' ? 'Retrieving recorded model results' : s}</span></div>)}</div>}
          </div>
        </Panel>
      </div>
      <details className="more"><summary>Advanced settings: behaviour filter, observation length, playback</summary><div className="more-body"><div className="grid g2">
        <Panel title={<>Behaviour category</>}>
          <div className="row" style={{ gap: 6 }}>
            {Object.entries(idx.data?.behaviours ?? {}).map(([k, v]) => <button key={k} className={`chip ${beh === k ? 'on' : ''}`} title={v} onClick={() => { setBeh(k); setCaseId(null); reset() }}>{k.replace(/_/g, ' ')}</button>)}
            {Object.entries(idx.data?.disabled_behaviours ?? {}).map(([k, v]) => <span key={k} className="chip disabled" title={v}>{k.toUpperCase()} (unavailable)</span>)}
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>{idx.data?.behaviours[beh]}. Categories describe recorded traffic of the scored hosts; they never generate or modify traffic.</p>
        </Panel>
        <Panel title={<>Observation settings</>}>
          <div className="grid" style={{ gap: 8 }}>
            <label className="field">Observation duration
              <select value={dur} onChange={e => setDur(+e.target.value)}>{durOpts.map(o => <option key={o} value={o}>{fmtDur(o)}</option>)}{cur && <option value={cur.duration_s}>whole window ({fmtDur(cur.duration_s)})</option>}</select></label>
            <div className="row small"><label className="field" style={{ flex: 1 }}>Playback speed<select value={speed} onChange={e => setSpeed(+e.target.value)}><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={3}>3×</option></select></label>
              <label className="field" style={{ flex: 1 }}>Host display limit<input type="number" min={5} max={50} value={limit} onChange={e => setLimit(Math.max(5, Math.min(50, +e.target.value)))} /></label></div>
            <div className="small muted">{idx.data?.observation.min_reason}</div>
          </div>
        </Panel>
      </div></div></details>
      <ErrorBox error={run.error} what="Detection failed" />
      {shown && stageIdx === STAGES.length && primary?.status === 'ok' && (
        <div className="section">
          <div className="row" style={{ marginBottom: 12 }}>
            <h2>Result · {shown.scenario} · {fmtClock(shown.start)}–{fmtClock(shown.end)}</h2>
            <span className="muted small">{fmtN(shown.events_in_window)} flows, {fmtN(shown.hosts_active)} active hosts · server time {shown.elapsed_ms.toFixed(0)} ms ·
              {primary.source?.mode === 'fresh' ? ` fresh TGN replay of ${fmtN(primary.source.events_replayed)} events on ${primary.source.device} (${primary.source.seconds}s, cache ${primary.source.cache})` : ' recorded results from the held-out evaluation'}</span>
            <span className="spacer" />
            {!revealed ? <button className="btn primary" onClick={() => { setRevealed(true); setShowTruth(true) }}>Reveal ground truth</button> : <span className="tag accent">ground truth revealed</span>}
          </div>
          <div className="grid g2">
            <Panel title={`Hosts flagged by ${MODEL_LABEL[sel[0]]}`} bodyClass="">
              <div className="table-wrap"><table className="t"><thead><tr><th>Host</th><th>Model tier</th><th>First Malicious</th><th className="num">Max logit</th>{revealed && <th>Label</th>}{revealed && <th>Outcome</th>}<th /></tr></thead>
                <tbody>{(primary.hosts ?? []).slice().sort((a, b) => b.max_logit - a.max_logit).slice(0, limit).map(h => <tr key={h.id}>
                  <td className="mono">{h.id}</td><td><TierTag tier={h.tier} /></td><td className="mono">{fmtClock(h.first_malicious_t)}</td><td className="num mono">{h.max_logit.toFixed(2)}</td>
                  {revealed && <td>{h.ground_truth}</td>}
                  {revealed && <td><span className={`tag ${h.outcome === 'true positive' ? 'accent' : h.outcome === 'correctly clear' ? 'legitimate' : h.outcome === 'missed' ? 'suspicious' : 'malicious'}`}>{h.outcome}</span></td>}
                  <td><button className="btn sm" onClick={() => setInv(h.id)}>Investigate host</button></td></tr>)}</tbody></table></div>
            </Panel>
            <DemoGraph scenario={shown.scenario} start={shown.start} end={shown.end} />
          </div>
          {revealed && <Panel title="Model comparison on this case" className="section" bodyClass="">
            <table className="t"><thead><tr><th>Model</th><th className="num">Infected hosts caught</th><th className="num">Missed hosts</th><th className="num">False alarms</th><th className="num">Median detection time</th><th>Source</th></tr></thead>
              <tbody>{sel.map(m => { const r = shown.results[m]; return r?.status === 'ok' ? <tr key={m}><td>{MODEL_LABEL[m]}</td><td className="num">{r.caught}</td><td className="num">{r.missed}</td><td className="num">{r.false_alarms}</td><td className="num">{fmtDur(r.median_detection_s)}</td><td className="small muted">{r.source?.mode}</td></tr> : <tr key={m}><td>{MODEL_LABEL[m]}</td><td colSpan={5} className="muted">unavailable</td></tr> })}</tbody></table>
            <p className="small muted" style={{ padding: '8px 12px' }}>Detection time is measured from the later of the window start and the host's first labelled malicious flow. Infected hosts whose first labelled malicious flow lies after the window end are treated as not yet active. This is one case, not the official evaluation — see Results.</p>
          </Panel>}
        </div>)}
      <div className="note section small">Session tally for {MODEL_LABEL[sel[0]] ?? '—'} (this browser session only, not an official metric): {tally.runs} runs · {tally.caught} infected hosts caught · {tally.missed} missed · {tally.fa} false alarms.
        <button className="btn sm" style={{ marginLeft: 8 }} onClick={() => { const z = { runs: 0, caught: 0, missed: 0, fa: 0 }; setTally(z); sessionStorage.setItem(TALLY_KEY, JSON.stringify(z)) }}>Reset tally</button></div>
      {inv && <InvestigationDrawer host={inv} model={sel[0]} onClose={() => setInv(null)} />}
    </div>
  )
}

function DemoGraph({ scenario, start, end }: { scenario: string; start: number; end: number }) {
  const g = useApi<GraphResp>(`/graph?scenario=${scenario}&t_from=${start}&t_to=${end}&max_nodes=80`)
  const { showTruth } = useUi()
  const [sel, setSel] = useState<string | null>(null)
  return <Panel title="Communication in the observed window" bodyClass="">
    <div style={{ position: 'relative', height: 360 }}>
      {g.isLoading && <Loading h={360} />}
      {g.data && <NetworkGraph nodes={g.data.nodes} edges={g.data.edges} layoutKey={`demo-${scenario}-${start}`} showTruth={showTruth} selected={sel} onSelect={setSel} tFrom={start} tTo={end} />}
    </div>
  </Panel>
}
