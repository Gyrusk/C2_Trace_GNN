import { useMutation } from '@tanstack/react-query'
import { Check, Eye, Search, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, fmtDur, fmtN, post, useApi, V2_NAME, type GraphResp, type Tier } from '../api/client'
import { ErrorBox, Loading, useUi } from '../components/common'
import { InvestigationDrawer } from '../components/Investigation'
import NetworkGraph from '../graph/NetworkGraph'

interface Case { id: string; scenario: string; family: string; auxiliary: boolean; start: number; duration_s: number; scored_hosts: number; events: number; behaviours: string[] }
interface CaseIndex { cases: Case[] }
interface DemoHost { id: string; tier: Tier; max_logit: number; ground_truth: string; outcome: string; checkpoints: { t: number; logit: number }[]; first_malicious_t: number | null }
interface DemoModel { status: string; hosts?: DemoHost[]; caught?: number; missed?: number; false_alarms?: number; thresholds?: { lower: number; upper: number } }
interface DemoResp { scenario: string; start: number; end: number; events_in_window: number; hosts_active: number; results: Record<string, DemoModel> }

const PAIR = ['tgn', 'sage_lstm']   // ours vs the snapshot GNN (the base paper's method)
const STAGES = ['Reading the connections', 'Updating each computer’s memory', 'Scoring every computer every 2 minutes']

/* Tab 3. The question: on traffic neither model trained on, which computers does each one call a bot, and is it right? */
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
  const sel = PAIR.filter(m => avail.includes(m))
  const run = useMutation({ mutationFn: (body: object) => post<DemoResp>('/demo/run', body) })

  // start on the app's selected recording (S11 by default), so the first run has bots in it
  useEffect(() => { if (!caseId && cases.length) setCaseId((cases.find(c => c.scenario === scenario) ?? cases[0]).id) }, [cases, caseId, scenario])

  const reset = () => { setStage(-1); setRevealed(false); run.reset(); setShowTruth(false) }
  const pickRandom = async () => { const c = await api<Case>('/demo/random'); setCaseId(c.id); reset() }
  const start = async () => {
    if (!cur || !sel.length) return
    reset()
    const p = run.mutateAsync({ scenario: cur.scenario, start: cur.start, duration_s: Math.min(3600, cur.duration_s), models: sel, mode: 'replay' })
    for (let i = 0; i < STAGES.length; i++) { setStage(i); await new Promise(r => setTimeout(r, 450)) }
    await p.catch(() => null)
    setStage(STAGES.length)
  }
  const busy = stage >= 0 && stage < STAGES.length
  const shown = stage === STAGES.length ? run.data ?? null : null
  const ours = shown?.results.tgn, base = shown?.results.sage_lstm
  const byId = (r?: DemoModel) => new Map((r?.hosts ?? []).map(h => [h.id, h]))
  const oMap = byId(ours), bMap = byId(base)
  const ids = (ours?.hosts ?? []).slice().sort((a, b) => b.max_logit - a.max_logit).map(h => h.id)

  return (
    <div className="wrap v2">
      <section className="v2-hero tight">
        <h1 className="poster">Can it find the{' '}<br />infected computer?</h1>
        <div className="v2-hero-side">
          <p>Up to an hour of real recorded traffic that neither model trained on. Both judge every computer every 2 minutes. Then reveal which ones really were infected.</p>
        </div>
      </section>
      <ErrorBox error={idx.error} what="Demo cases unavailable" />

      <div className="demo-bar v2-bar">
        <div className="demo-case">
          <span className="caps">Recording</span>
          {cur ? <b>{cur.scenario} · {cur.family}</b> : <b>…</b>}
          {cur && <span className="small muted mono">{fmtN(cur.events)} connections · {cur.scored_hosts} computers · {fmtDur(Math.min(3600, cur.duration_s))}</span>}
        </div>
        <button className="btn" onClick={pickRandom} disabled={busy}><Shuffle size={15} /> Random case</button>
        <button className="btn primary" onClick={start} disabled={!cur || !sel.length || busy}><Search size={15} /> Run detection</button>
      </div>

      {busy && <div className="stages">{STAGES.map((s, i) =>
        <div key={s} className={`stage ${i <= stage ? '' : 'muted'}`}><span className="tick">{i < stage ? <Check size={14} /> : i === stage ? '…' : ''}</span>{s}</div>)}</div>}
      <ErrorBox error={run.error} what="Detection failed" />

      {shown && ours?.status === 'ok' && (
        <>
          <div className="verdicts">
            <div className="verdict-head">
              <span>Computer</span><span>{V2_NAME.tgn}</span><span>{V2_NAME.sage_lstm}</span>
              <span>{revealed ? 'Truth' : <button className="btn primary sm" onClick={() => { setRevealed(true); setShowTruth(true) }}><Eye size={14} /> Reveal the truth</button>}</span>
            </div>
            {ids.map(id => { const o = oMap.get(id)!, b = bMap.get(id); const inf = o.ground_truth === 'infected'; return (
              <div key={id} className={`verdict-row ${revealed ? (inf ? 'is-bot' : 'is-normal') : ''}`}>
                <button className="host-id mono" onClick={() => setInv(id)} title="Investigate this computer">{id.slice(4)}</button>
                <Strip h={o} th={ours.thresholds!} start={shown.start} end={shown.end} />
                {b && base?.thresholds ? <Strip h={b} th={base.thresholds} start={shown.start} end={shown.end} /> : <span className="muted small">—</span>}
                <span className="truth">{revealed ? <><b>{inf ? 'Infected' : 'Normal'}</b><Mark ok={(o.tier === 'malicious') === inf} who="ours" />{b && <Mark ok={(b.tier === 'malicious') === inf} who="base" />}</> : ''}</span>
              </div>) })}
            <div className="verdict-foot small muted">Each cell is one 2-minute check: <i className="cell c-l" /> clear <i className="cell c-s" /> suspicious <i className="cell c-m" /> malicious. Click a computer to investigate it.</div>
          </div>
          {revealed && <div className="score-line">{sel.map(m => { const r = shown.results[m]; return r?.status === 'ok' &&
            <div key={m} className={m === 'tgn' ? 'ours' : ''}><span>{V2_NAME[m]}</span><b>{r.caught}/{(r.caught ?? 0) + (r.missed ?? 0)}</b> infected caught · <b>{r.false_alarms}</b> false alarm{r.false_alarms === 1 ? '' : 's'}</div> })}</div>}
          <DemoGraph scenario={shown.scenario} start={shown.start} end={shown.end} />
        </>)}

      {inv && <InvestigationDrawer host={inv} model="tgn" onClose={() => setInv(null)} />}
    </div>
  )
}

function Mark({ ok, who }: { ok: boolean; who: string }) {
  return <span className={`mark ${ok ? 'ok' : 'bad'}`} title={`${who === 'ours' ? 'Ours' : 'Snapshot GNN'} ${ok ? 'right' : 'wrong'}`}>{who === 'ours' ? 'ours' : 'snapshot'} {ok ? '✓' : '✗'}</span>
}

/* One computer's 2-minute checks across the hour, each coloured by the highest tier reached in that slot. */
function Strip({ h, th, start, end }: { h: DemoHost; th: { lower: number; upper: number }; start: number; end: number }) {
  const n = Math.max(1, Math.round((end - start) / 120))
  const rank: Record<string, number> = { l: 0, s: 1, m: 2 }
  const cells: (string | null)[] = Array.from({ length: n }, () => null)
  for (const c of h.checkpoints) {
    const i = Math.min(n - 1, Math.max(0, Math.floor((c.t - start) / 120)))
    const tier = c.logit >= th.upper ? 'm' : c.logit >= th.lower ? 's' : 'l'
    const prev = cells[i]
    if (prev == null || rank[tier] > rank[prev]) cells[i] = tier
  }
  return <span className="strip" aria-label={h.tier}>{cells.map((c, i) => <i key={i} className={`cell ${c ? `c-${c}` : 'c-n'}`} />)}</span>
}

function DemoGraph({ scenario, start, end }: { scenario: string; start: number; end: number }) {
  const g = useApi<GraphResp>(`/graph?scenario=${scenario}&t_from=${start}&t_to=${end}&max_nodes=80`)
  const { showTruth } = useUi()
  const [sel, setSel] = useState<string | null>(null)
  return <div className="v2-graph">
    <div className="v2-graph-head"><h3>Who talked to whom in this hour</h3><span className="small muted">red = flagged by our model</span></div>
    <div style={{ position: 'relative', height: 380 }}>
      {g.isLoading && <Loading h={380} />}
      {g.data && <NetworkGraph nodes={g.data.nodes} edges={g.data.edges} layoutKey={`demo-${scenario}-${start}`} showTruth={showTruth} selected={sel} onSelect={setSel} tFrom={start} tTo={end} />}
    </div>
  </div>
}
