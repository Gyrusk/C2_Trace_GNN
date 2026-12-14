import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fmtBytes, fmtClock, fmtDur, fmtN, fmtTs, useApi, type GEdge, type GraphResp, type HostDetail, type HostList, type HostTimeline, type Scenario } from '../api/client'
import { ActivityBars, ScoreChart } from '../charts/Charts'
import { ErrorBox, Loading, Panel, Seg, TierTag, TruthTag, useUi } from '../components/common'
import { InvestigationDrawer } from '../components/Investigation'
import NetworkGraph from '../graph/NetworkGraph'

export default function Explorer() {
  const { scenario, setScenario, showTruth, setShowTruth } = useUi()
  const [params, setParams] = useSearchParams()
  const [scope, setScope] = useState<'scored' | 'internal'>('scored')
  const [tier, setTier] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState<string | null>(params.get('host'))
  const [edge, setEdge] = useState<GEdge | null>(null)
  const [inv, setInv] = useState<string | null>(null)
  const [flowPage, setFlowPage] = useState(1)
  useEffect(() => { const h = params.get('host'); if (h && h.slice(0, 3) !== scenario) setScenario(h.slice(0, 3)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPage(1); if (sel && sel.slice(0, 3) !== scenario) setSel(null) }, [scenario]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setFlowPage(1); if (sel) setParams({ host: sel }, { replace: true }) }, [sel]) // eslint-disable-line react-hooks/exhaustive-deps
  const scs = useApi<Scenario[]>('/scenarios')
  const hosts = useApi<HostList>(`/hosts?scenario=${scenario}&scope=${scope}&page=${page}&page_size=40${tier ? `&tier=${tier}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`)
  const g = useApi<GraphResp>(`/graph?scenario=${scenario}&max_nodes=90`)
  const d = useApi<HostDetail>(sel ? `/hosts/${sel}` : null)
  const tl = useApi<HostTimeline>(sel ? `/hosts/${sel}/timeline?page=${flowPage}&page_size=50` : null)
  const nb = useApi<{ items: { id: string; shared_destinations: number; contacts: number; independently_flagged: boolean; relationship: string }[] }>(sel ? `/hosts/${sel}/neighbours?limit=15` : null)
  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">Explore a recording</span><h1>Who is talking to whom?</h1>
          <p>Pick a recording, click any computer in the list or the graph, and see its threat score over time. Red computers can be investigated: we trace back what they did before the alert.</p></div>
        <div className="row">
          <label className="field">Recording
            <select value={scenario} onChange={e => setScenario(e.target.value)} aria-label="Selected scenario">
              {(scs.data ?? []).filter(s => s.available).map(s => <option key={s.id} value={s.id}>{s.id} · {s.family}</option>)}
            </select></label>
          <label className="row small chip" style={{ alignSelf: 'flex-end' }}><input type="checkbox" checked={showTruth} onChange={e => setShowTruth(e.target.checked)} />Show true answer</label>
        </div>
      </div>
      <div className="explorer">
        <Panel title="Host directory" right={<Seg value={scope} onChange={v => { setScope(v); setPage(1) }} options={[{ v: 'scored', l: 'Scored' }, { v: 'internal', l: 'Internal' }]} label="Host scope" />} bodyClass="scroll">
          <div style={{ padding: 10, display: 'flex', gap: 6, borderBottom: '1px solid var(--border)' }}>
            <input type="search" placeholder="Search host id" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} style={{ flex: 1, minWidth: 0 }} aria-label="Search hosts" />
            <select value={tier} onChange={e => { setTier(e.target.value); setPage(1) }} aria-label="Risk tier filter"><option value="">All tiers</option><option value="malicious">Malicious</option><option value="suspicious">Suspicious</option><option value="legitimate">Legitimate</option></select>
          </div>
          {hosts.isLoading ? <div style={{ padding: 10 }}><Loading h={200} /></div> : <ErrorBox error={hosts.error} />}
          {hosts.data && <table className="t"><thead><tr><th>Host</th><th className="num">Conn.</th><th>Risk</th></tr></thead><tbody>
            {hosts.data.items.map(h => <tr key={h.id} className={`click ${sel === h.id ? 'sel' : ''}`} onClick={() => setSel(h.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') setSel(h.id) }}>
              <td className="mono">{h.id.slice(4)}{showTruth && h.ground_truth !== 'unlabelled' && <div><TruthTag gt={h.ground_truth} /></div>}</td><td className="num">{fmtN(h.connections)}</td><td><TierTag tier={h.tier} /></td></tr>)}
          </tbody></table>}
          {hosts.data && hosts.data.total > hosts.data.page_size && <div className="row small" style={{ padding: 8 }}>
            <button className="btn sm" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Prev</button><span className="muted">{page} / {Math.ceil(hosts.data.total / hosts.data.page_size)}</span>
            <button className="btn sm" disabled={page * hosts.data.page_size >= hosts.data.total} onClick={() => setPage(p => p + 1)}>Next</button></div>}
          {hosts.data && hosts.data.total === 0 && <div className="empty">No hosts match.</div>}
        </Panel>
        <Panel title="Communication graph" right={edge ? <span className="small mono">{edge.source.slice(4)} → {edge.target.slice(4)} · {fmtN(edge.flows)} flows · {fmtBytes(edge.bytes)}</span> : <span className="small muted">click a node or edge</span>} bodyClass="">
          <div style={{ position: 'relative', flex: 1, minHeight: 300, height: '100%' }}>
            {g.isLoading && <Loading h={400} />}
            {g.data && <NetworkGraph nodes={g.data.nodes} edges={g.data.edges} layoutKey={`ex-${scenario}`} showTruth={showTruth} selected={sel} onSelect={id => id && setSel(id)} onEdge={setEdge} tFrom={g.data.t_from} tTo={g.data.t_to} />}
          </div>
        </Panel>
        <Panel title="Host inspector" right={d.data?.score ? <TierTag tier={d.data.score.tier} /> : null} bodyClass="scroll panel-body">
          {!sel ? <div className="empty">Select a host from the directory or the graph.</div> : d.isLoading ? <Loading h={300} /> : d.data && <div className="grid" style={{ gap: 10 }}>
            <div className="mono">{d.data.id}{showTruth && <> <TruthTag gt={d.data.ground_truth} /></>}</div>
            {d.data.score ? <>
              <div className="small">Current score: <span className="mono">logit {d.data.score.last_logit.toFixed(2)}</span> · max <span className="mono">{d.data.score.max_logit.toFixed(2)}</span></div>
              <ScoreChart points={d.data.score.history} lower={d.data.score.thresholds.lower} upper={d.data.score.thresholds.upper} height={130} />
              <button className="btn primary sm" onClick={() => setInv(d.data!.id)}>Open investigation</button>
            </> : <div className="note small">This host is not scored: only labelled workstations have stored model checkpoints.</div>}
            <table className="t small"><tbody>
              <tr><td>First observed</td><td className="mono">{fmtTs(d.data.first_seen)}</td></tr>
              <tr><td>Outgoing / incoming flows</td><td className="mono">{fmtN(d.data.outgoing_flows)} / {fmtN(d.data.incoming_flows)}</td></tr>
              <tr><td>Bytes out / in</td><td className="mono">{fmtBytes(d.data.bytes_out)} / {fmtBytes(d.data.bytes_in)}</td></tr>
              <tr><td>Distinct destinations</td><td className="mono">{fmtN(d.data.distinct_destinations)}</td></tr>
              <tr><td>Outgoing rate</td><td className="mono">{d.data.flows_per_hour ? `${fmtN(d.data.flows_per_hour, 1)} /h` : '—'}</td></tr>
              <tr><td>Median inter-arrival</td><td className="mono">{fmtDur(d.data.timing.median_interarrival_s)} (CV {d.data.timing.interarrival_cv?.toFixed(2) ?? '—'})</td></tr>
            </tbody></table>
            <div><div className="caps" style={{ marginBottom: 4 }}>Evidence: most-contacted destinations</div>
              <table className="t small"><thead><tr><th>Destination</th><th className="num">Contacts</th><th className="num">Interval CV</th></tr></thead><tbody>
                {d.data.top_destinations.slice(0, 6).map(t => <tr key={t.id}><td className="mono">{t.id}</td><td className="num">{t.contacts}</td><td className="num">{t.interval_cv?.toFixed(2) ?? '—'}</td></tr>)}</tbody></table>
              <p className="small muted">Observations to support an investigation; not an attribution of the model's decision.</p></div>
            {nb.data && <div><div className="caps" style={{ marginBottom: 4 }}>Related hosts (shared destinations)</div>
              {nb.data.items.slice(0, 6).map(r => <div key={r.id} className="small row" style={{ gap: 6 }}><span className="mono">{r.id.slice(4)}</span><span className="muted">{r.shared_destinations} shared</span>{r.independently_flagged && <span className="tag malicious">flagged</span>}</div>)}</div>}
          </div>}
        </Panel>
      </div>
      {sel && <div className="section">
        <Panel title={<>Communication timeline and flows · <span className="mono">{sel}</span></>} bodyClass="">
          {tl.isLoading ? <Loading h={200} /> : <ErrorBox error={tl.error} />}
          {tl.data && <>
            <div style={{ padding: '8px 12px' }}><ActivityBars data={tl.data.activity} height={90} /></div>
            <div className="table-wrap"><table className="t"><thead><tr><th>Flow end (capture clock)</th><th>Source</th><th>Destination</th><th>Proto</th><th className="num">Ports</th><th className="num">Duration</th><th className="num">Packets</th><th className="num">Bytes</th><th className="num">Next checkpoint logit</th></tr></thead>
              <tbody>{tl.data.flows.map(f => <tr key={f.event_id}><td className="mono">{fmtTs(f.avail_ts)}</td><td className="mono">{f.src_host}</td><td className="mono">{f.dst_host}</td><td>{f.proto}</td>
                <td className="num mono">{f.sport ?? '—'} → {f.dport ?? '—'}</td><td className="num">{fmtDur(f.dur)}</td><td className="num">{fmtN(f.tot_pkts)}</td><td className="num">{fmtN(f.tot_bytes)}</td>
                <td className="num mono">{f.checkpoint_logit == null ? '—' : `${f.checkpoint_logit.toFixed(2)} @ ${fmtClock(f.checkpoint_t)}`}</td></tr>)}</tbody></table></div>
            <div className="row small" style={{ padding: 8 }}><button className="btn sm" disabled={flowPage === 1} onClick={() => setFlowPage(p => p - 1)}>Prev</button>
              <span className="muted">page {flowPage} of {Math.max(1, Math.ceil(tl.data.total / 50))} · {fmtN(tl.data.total)} flows</span>
              <button className="btn sm" disabled={flowPage * 50 >= tl.data.total} onClick={() => setFlowPage(p => p + 1)}>Next</button></div>
          </>}
        </Panel>
      </div>}
      {inv && <InvestigationDrawer host={inv} onClose={() => setInv(null)} />}
    </div>
  )
}
