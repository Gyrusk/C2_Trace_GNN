import { useMutation } from '@tanstack/react-query'
import { Download, FileText, X } from 'lucide-react'
import { useEffect } from 'react'
import { fmtBytes, fmtClock, fmtDur, fmtTs, post, type Incident } from '../api/client'
import { ScoreChart } from '../charts/Charts'
import { ErrorBox, Loading, TierTag, useUi } from './common'

export function InvestigationView({ inc }: { inc: Incident }) {
  const { showTruth } = useUi()
  const ov = inc.evaluation_overlay
  const top = [...inc.relevant_destinations].sort((a, b) => b.contacts - a.contacts).slice(0, 3)
  const flagged = inc.related_hosts.filter(r => r.independently_flagged).length
  return (
    <div className="grid" style={{ gap: 22 }}>
      <div>
        <div className="row" style={{ marginBottom: 8 }}><TierTag tier={inc.risk_tier} /><span className="mono">{inc.host}</span></div>
        <p style={{ fontSize: 15.5, margin: 0 }}>{inc.summary}</p>
      </div>
      <div className="inv-facts">
        <div><span className="caps">Alert raised</span><b className="mono">{fmtClock(inc.detection_ts)}</b></div>
        <div><span className="caps">Behaviour began (est.)</span><b className="mono">{fmtClock(inc.estimated_onset_ts)}</b></div>
        <div><span className="caps">Kept contacting</span><b>{inc.relevant_destinations.length} server{inc.relevant_destinations.length === 1 ? '' : 's'}</b></div>
        <div><span className="caps">Other flagged computers</span><b>{flagged}</b></div>
      </div>
      <div>
        <h3 style={{ marginBottom: 6 }}>Threat score over time</h3>
        <ScoreChart points={inc.score_trajectory} lower={inc.thresholds.lower_logit} upper={inc.thresholds.upper_logit}
          onset={showTruth ? ov.reference_onset_ts : null} markT={inc.detection_ts} height={170} />
        <p className="muted small">Red band = malicious, amber = suspicious.{showTruth ? ' Dashed line: when the infection really started.' : ''}</p>
      </div>
      {top.length > 0 && <div>
        <h3 style={{ marginBottom: 8 }}>Servers it kept returning to</h3>
        {top.map(d => <div key={d.node_id} className="prow"><span className="mono">{d.pseudonym}</span><span>{d.contacts} contacts</span>
          <span className="muted">every {fmtDur(d.median_interval_s)}</span>{d.regular && <span className="tag accent">regular</span>}</div>)}
      </div>}
      <details className="more inv-more"><summary>Full investigation details</summary><div className="more-body grid" style={{ gap: 20 }}>
      <div className="small muted">Recording {inc.scenario_id} · model fold {inc.model_fold} · incident {inc.incident_id} · threat logit {inc.threat_logit.toFixed(2)} (p {inc.threat_probability.toFixed(3)}). {inc.estimated_onset_method}.</div>
      <div>
        <h3 style={{ marginBottom: 6 }}>Incident timeline</h3>
        <ul className="tl">
          {inc.timeline.map((e, i) => <li key={i} className={e.type}><span className="mono muted">{e.wallclock ? 'now' : fmtTs(e.ts)}</span><br />{e.text}</li>)}
        </ul>
      </div>
      <div>
        <h3 style={{ marginBottom: 6 }}>Relevant destinations <span className="muted small">(≥ 3 contacts in the look-back window)</span></h3>
        {inc.relevant_destinations.length === 0 ? <p className="muted small">No repeated destinations in the look-back window.</p> :
          <div className="table-wrap"><table className="t"><thead><tr><th>Destination</th><th className="num">Contacts</th><th className="num">Bytes</th><th>Ports</th><th>First contact</th><th className="num">Median interval</th><th className="num">Interval CV</th><th>New</th></tr></thead>
            <tbody>{inc.relevant_destinations.map(d => <tr key={d.node_id}><td className="mono">{d.pseudonym}</td><td className="num">{d.contacts}</td><td className="num">{fmtBytes(d.bytes)}</td>
              <td className="mono">{d.ports.join(', ')}</td><td className="mono">{fmtClock(d.first_contact_ts)}</td><td className="num">{fmtDur(d.median_interval_s)}</td>
              <td className="num">{d.interval_cv == null ? '—' : d.interval_cv.toFixed(2)}{d.regular && <span className="tag accent" style={{ marginLeft: 4 }}>regular</span>}</td><td>{d.new_since_onset ? 'yes' : ''}</td></tr>)}</tbody></table></div>}
      </div>
      <div>
        <h3 style={{ marginBottom: 6 }}>Related hosts</h3>
        <p className="muted small">Hosts that contacted the same destinations before detection. A shared destination alone does not establish compromise.</p>
        {inc.related_hosts.length === 0 ? <p className="muted small">None observed.</p> :
          <div className="table-wrap"><table className="t"><thead><tr><th>Host</th><th>Relationship</th><th className="num">Contacts</th><th className="num">Shared dest.</th><th>First contact</th></tr></thead>
            <tbody>{inc.related_hosts.slice(0, 12).map(r => <tr key={r.pseudonym}><td className="mono">{r.pseudonym}</td>
              <td>{r.independently_flagged ? <span className="tag malicious">flagged by model</span> : <span className="tag outline">shares destination only</span>}</td>
              <td className="num">{r.contacts}</td><td className="num">{r.shared_destinations}</td><td className="mono">{fmtClock(r.first_contact_ts)}</td></tr>)}</tbody></table></div>}
      </div>
      {showTruth && <div className="note"><b>Evaluation overlay (ground truth).</b> Host label: {ov.role}. Reference onset: {fmtTs(ov.reference_onset_ts)}.
        Flow labels to relevant destinations: {Object.entries(ov.relevant_destination_flow_labels).map(([k, v]) => `${k} ${v}`).join(', ') || '—'}.</div>}
      <div>
        <h3 style={{ marginBottom: 6 }}>Limitations</h3>
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{inc.limitations.map(l => <li key={l}>{l}</li>)}</ul>
      </div>
      </div></details>
    </div>
  )
}

export function InvestigationDrawer({ host, model, onClose }: { host: string; model?: string; onClose: () => void }) {
  const m = useMutation({ mutationFn: () => post<Incident>('/incidents/investigate', { host, model }) })
  useEffect(() => { m.mutate() }, [host, model]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  const inc = m.data
  return (
    <>
    <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
    <aside className="drawer" data-lenis-prevent role="dialog" aria-label={`Investigation of ${host}`}>
      <div className="drawer-head">
        <h2 style={{ fontSize: 17 }}>Investigation · <span className="mono">{host}</span></h2>
        <span className="spacer" />
        {inc && <>
          <a className="btn sm" href={`/api/incidents/${inc.incident_id}/report?format=html`} target="_blank" rel="noreferrer"><FileText size={14} /> Print / PDF</a>
          <a className="btn sm" href={`/api/incidents/${inc.incident_id}/report?format=json`} download={`incident_${inc.incident_id}.json`}><Download size={14} /> JSON</a>
          <a className="btn sm" href={`/api/incidents/${inc.incident_id}/report?format=csv`}><Download size={14} /> CSV</a>
        </>}
        <button className="btn sm" onClick={onClose} aria-label="Close investigation"><X size={14} /></button>
      </div>
      <div style={{ padding: 16 }}>
        {m.isPending && <Loading h={300} label="Reconstructing history" />}
        <ErrorBox error={m.error} what="Investigation unavailable" />
        {inc && <InvestigationView inc={inc} />}
      </div>
    </aside>
    </>
  )
}
