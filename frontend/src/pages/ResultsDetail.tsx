/* eslint-disable @typescript-eslint/no-explicit-any */
import { Download } from 'lucide-react'
import { useState } from 'react'
import { fmtDur, fmtN, fmtP, fmt3, MODEL_LABEL, MODEL_ORDER, useApi } from '../api/client'
import { BarH, CurveChart, DelayDots } from '../charts/Charts'
import { ErrorBox, Loading, Panel, Seg, Stat } from '../components/common'

export const COLORS: Record<string, string> = { tgn: 'var(--accent)', sage_lstm: 'var(--baseline-1)', sage_static: 'var(--baseline-2)', rf: 'var(--baseline-rf)', mlp_flow: 'var(--baseline-3)' }
const SPLIT_LABEL: Record<string, string> = { config_a: 'Config A', config_b: 'Config B (reversed)' }

function csvDownload(name: string, rows: (string | number | null | undefined)[][]) {
  const blob = new Blob([rows.map(r => r.map(v => v == null ? '' : `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click()
}

export default function Results() {
  const res = useApi<any>('/results')
  const curves = useApi<any>('/results/curves')
  const lofo = useApi<any>('/results/lofo')
  const abl = useApi<any>('/results/ablations')
  const hosts = useApi<any>('/results/hosts')
  const [split, setSplit] = useState('config_a')
  const [level, setLevel] = useState<'host' | 'checkpoint'>('host')
  const [cm, setCm] = useState('tgn')
  const [curveKind, setCurveKind] = useState<'pr' | 'roc'>('pr')
  if (res.isLoading) return <div className="page"><Loading h={400} /></div>
  if (res.error) return <div className="page"><ErrorBox error={res.error} what="No results yet" /></div>
  const S = res.data.splits[split] ?? {}
  const models = MODEL_ORDER.filter(m => S[m])
  const t = S.tgn?.status === 'ok' ? S.tgn.test : null
  const sel = S[cm]?.status === 'ok' ? S[cm].test : null
  const conf = sel ? (level === 'host' ? sel.host : sel.checkpoint.malicious) : null
  const allRows = () => {
    const rows: any[][] = [['split', 'model', 'status', 'host_detected', 'host_fp', 'host_precision', 'host_recall', 'host_f1', 'host_fpr', 'host_pr_auc_ap', 'host_roc_auc', 'ckpt_precision', 'ckpt_recall', 'ckpt_f1', 'ckpt_fpr', 'ckpt_pr_auc_ap', 'ckpt_roc_auc', 'median_delay_suspicious_s', 'median_delay_malicious_s', 'lower_logit', 'upper_logit', 'test_scenarios']]
    for (const [sp, ms] of Object.entries<any>(res.data.splits)) for (const m of MODEL_ORDER) {
      const r = ms[m]; if (!r) continue
      if (r.status !== 'ok') { rows.push([sp, m, r.status]); continue }
      const h = r.test.host, c = r.test.checkpoint.malicious
      rows.push([sp, m, 'ok', h.detected, h.false_positive_hosts, h.precision, h.recall, h.f1, h.fpr, h.pr_auc_ap, h.roc_auc, c.precision, c.recall, c.f1, c.fpr, c.pr_auc_ap, c.roc_auc,
        r.test.timing.delay_suspicious_s.median, r.test.timing.delay_malicious_s.median, r.thresholds.lower_logit, r.thresholds.upper_logit, r.split_def.test.join(' ')])
    }
    return rows
  }
  return (
    <div className="page">
      <div className="page-head"><div><div className="caps">Evaluation</div><h1>Results</h1>
        <p>Measured on held-out capture scenarios. Host-level numbers are the primary operational result; checkpoint numbers are reported separately because checkpoints of the same host are correlated.</p></div>
        <div className="row"><Seg value={split} onChange={setSplit} options={Object.keys(SPLIT_LABEL).map(v => ({ v, l: SPLIT_LABEL[v] }))} label="Split" />
          <button className="btn" onClick={() => csvDownload('c2trace_results.csv', allRows())}><Download size={14} /> All results CSV</button></div>
      </div>

      <section><h2>Results at a glance · TGN + MLP · {SPLIT_LABEL[split]}</h2>
        <p className="lede muted small">Test scenarios: {S.tgn?.split_def?.test?.join(', ') ?? '—'}. Thresholds from validation scenarios {S.tgn?.split_def?.val?.join(', ') ?? '—'}.</p>
        {t ? <div className="grid stats5">
          <Stat value={`${t.host.tp} of ${t.host.positives}`} label={`infected hosts detected (95% CI ${fmtP(t.host.detection_rate_ci95?.[0], 0)}–${fmtP(t.host.detection_rate_ci95?.[1], 0)})`} />
          <Stat value={`${t.host.fp} of ${t.host.negatives}`} label={`normal workstations falsely flagged (CI ${fmtP(t.host.normal_fpr_ci95?.[0], 0)}–${fmtP(t.host.normal_fpr_ci95?.[1], 0)})`} />
          <Stat value={fmt3(t.host.precision)} label="host precision" />
          <Stat value={fmt3(t.host.pr_auc_ap)} label="host PR-AUC (average precision)" />
          <Stat value={fmtDur(t.timing.delay_malicious_s.median)} denom={`${t.timing.delay_malicious_s.n} hosts`} label="median onset → Malicious" />
        </div> : <div className="empty">TGN not evaluated on this split.</div>}
      </section>

      <div className="grid g2 section">
        <Panel title="Confusion matrix" right={<div className="row"><Seg value={level} onChange={setLevel} options={[{ v: 'host', l: 'Hosts' }, { v: 'checkpoint', l: 'Checkpoints' }]} label="Level" />
          <select value={cm} onChange={e => setCm(e.target.value)} aria-label="Model">{models.map(m => <option key={m} value={m}>{MODEL_LABEL[m]}</option>)}</select></div>}>
          {conf ? <><table className="t" style={{ maxWidth: 420 }}><thead><tr><th /><th className="num">Flagged Malicious</th><th className="num">Not flagged</th></tr></thead><tbody>
            <tr><td>Infected {level === 'host' ? 'hosts' : 'checkpoints'}</td><td className="num"><b>{fmtN(conf.tp)}</b> detected</td><td className="num">{fmtN(conf.fn)} missed</td></tr>
            <tr><td>Normal {level === 'host' ? 'workstations' : 'checkpoints'}</td><td className="num">{fmtN(conf.fp)} false alarms</td><td className="num">{fmtN(conf.tn)} correctly clear</td></tr></tbody></table>
            <p className="small muted" style={{ marginTop: 8 }}>{level === 'host' ? 'A host counts as flagged if any of its eligible checkpoints reaches the Malicious threshold.' : `A checkpoint is one host score every 120 s. Prevalence ${fmtP(conf.prevalence)}; P ${fmt3(conf.precision)}, R ${fmt3(conf.recall)}, F1 ${fmt3(conf.f1)}, FPR ${fmtP(conf.fpr, 2)}.`}</p></>
            : <div className="empty">Not evaluated.</div>}
        </Panel>
        <Panel title="Model comparison (test)">
          {(['recall', 'precision', 'pr_auc_ap', 'fpr'] as const).map(k => <div key={k} style={{ marginBottom: 8 }}>
            <div className="caps">{{ recall: 'Host detection rate', precision: 'Host precision', pr_auc_ap: 'Host PR-AUC (AP)', fpr: 'Normal-host false-positive rate (lower is better)' }[k]}</div>
            <BarH rows={models.map(m => ({ label: MODEL_LABEL[m], value: S[m].status === 'ok' ? S[m].test.host[k] : null, color: COLORS[m],
              note: S[m].status === 'ok' && (k === 'recall' || k === 'fpr') ? `${k === 'recall' ? S[m].test.host.detected : S[m].test.host.false_positive_hosts}` : undefined }))} />
          </div>)}
          <div className="caps">Checkpoint F1 (Malicious tier)</div>
          <BarH rows={models.map(m => ({ label: MODEL_LABEL[m], value: S[m].status === 'ok' ? S[m].test.checkpoint.malicious.f1 : null, color: COLORS[m] }))} />
        </Panel>
      </div>

      <section className="section"><div className="row"><h2>ROC and precision–recall curves (checkpoints, Config A test)</h2><span className="spacer" />
        <Seg value={curveKind} onChange={setCurveKind} options={[{ v: 'pr', l: 'Precision–recall' }, { v: 'roc', l: 'ROC' }]} label="Curve" /></div>
        <p className="lede small">Only about {fmtP(res.data.splits.config_a?.tgn?.test?.checkpoint?.malicious?.prevalence)} of test checkpoints are infected, so ROC-AUC can look high while many alerts are false; precision–recall shows that trade-off directly. PR-AUC is average precision.</p>
        <Panel>{curves.data ? <div className="grid g2"><CurveChart kind={curveKind} series={MODEL_ORDER.filter(m => curves.data[m]?.roc).map(m => {
          const c = curves.data[m]; return curveKind === 'roc' ? { name: MODEL_LABEL[m], color: COLORS[m], x: c.roc.fpr, y: c.roc.tpr, thr: c.roc.threshold, width: m === 'tgn' ? 2.4 : 1.3 } : { name: MODEL_LABEL[m], color: COLORS[m], x: c.pr.recall, y: c.pr.precision, thr: c.pr.threshold, width: m === 'tgn' ? 2.4 : 1.3 } })} />
          <table className="t small"><thead><tr><th>Model</th><th className="num">Checkpoint PR-AUC</th><th className="num">ROC-AUC</th><th className="num">Host PR-AUC</th><th className="num">Host ROC-AUC</th></tr></thead><tbody>
            {MODEL_ORDER.filter(m => res.data.splits.config_a[m]?.status === 'ok').map(m => { const r = res.data.splits.config_a[m].test; return <tr key={m}><td><span className="dot" style={{ background: COLORS[m], marginRight: 6 }} />{MODEL_LABEL[m]}</td>
              <td className="num mono">{fmt3(r.checkpoint.malicious.pr_auc_ap)}</td><td className="num mono">{fmt3(r.checkpoint.malicious.roc_auc)}</td><td className="num mono">{fmt3(r.host.pr_auc_ap)}</td><td className="num mono">{fmt3(r.host.roc_auc)}</td></tr> })}</tbody></table></div> : <Loading />}</Panel>
      </section>

      <section className="section"><h2>Detection timing (TGN, Config A test)</h2>
        <p className="lede small">For each infected host: time from its first labelled malicious flow (reference onset, not infection time) to its first Suspicious (amber) and first Malicious (red) checkpoint. Intervals are paired per host.</p>
        <Panel>{hosts.data?.tgn ? <>
          <DelayDots rows={hosts.data.tgn.filter((h: any) => h.y_host === 1).map((h: any) => ({ label: h.pseudonym, sus: h.delay_suspicious_s, mal: h.delay_malicious_s }))} />
          {t && <p className="small">Median onset → Suspicious {fmtDur(t.timing.delay_suspicious_s.median)} (n={t.timing.delay_suspicious_s.n}, range {fmtDur(t.timing.delay_suspicious_s.min)}–{fmtDur(t.timing.delay_suspicious_s.max)}); onset → Malicious {fmtDur(t.timing.delay_malicious_s.median)} (n={t.timing.delay_malicious_s.n}); median paired Suspicious → Malicious interval {fmtDur(t.timing.warning_to_detection_s.median)}. Never Suspicious: {t.timing.never_suspicious}; never Malicious: {t.timing.never_malicious}.</p>}
        </> : <Loading />}</Panel>
      </section>

      <section className="section"><h2>Unseen malware families (leave-one-family-out)</h2>
        <p className="lede small">Each fold removes one whole family from training, validation and threshold selection, then tests on it. Mean and standard deviation are across folds; families contribute very few hosts, so per-fold results are noisy.</p>
        {lofo.data ? <Panel bodyClass=""><div className="table-wrap"><table className="t"><thead><tr><th>Held-out family</th><th>Test scenarios</th>{MODEL_ORDER.map(m => <th key={m} className="num">{MODEL_LABEL[m].replace(' (proposed)', '')}<br /><span className="muted">detected · FP · ckpt AP · delay</span></th>)}</tr></thead>
          <tbody>{Object.keys(lofo.data.tgn?.folds ?? lofo.data.rf?.folds ?? {}).map(f => <tr key={f}><td>{f}</td><td className="mono small">{(lofo.data.rf?.folds[f]?.test_scenarios ?? lofo.data.tgn?.folds[f]?.test_scenarios ?? []).join(', ')}</td>
            {MODEL_ORDER.map(m => { const r = lofo.data[m]?.folds[f]; return <td key={m} className="num mono small">{r?.status === 'ok' ? <>{r.detected} · {r.false_positive_hosts} · {fmt3(r.ckpt_ap)} · {fmtDur(r.median_delay_malicious_s)}</> : <span className="muted">not evaluated</span>}</td> })}</tr>)}
            <tr><td><b>Mean ± sd</b></td><td className="small muted">across folds</td>{MODEL_ORDER.map(m => { const L = lofo.data[m]; return <td key={m} className="num mono small">{L?.detection_rate ? <>det {fmtP(L.detection_rate.mean, 0)}±{fmtP(L.detection_rate.std, 0)} · FPR {fmtP(L.normal_fpr?.mean, 0)} · AP {fmt3(L.ckpt_ap?.mean)}</> : '—'}</td> })}</tr>
            <tr><td>S07 Sogou (auxiliary stress test)</td><td className="mono small">S07</td>{MODEL_ORDER.map(m => { const a = lofo.data[m]?.s07_auxiliary; return <td key={m} className="num mono small">{a ? <>{a.host.detected} · {a.host.false_positive_hosts} · {fmt3(a.checkpoint.malicious.pr_auc_ap)}</> : '—'}</td> })}</tr>
          </tbody></table></div></Panel> : <Loading />}
      </section>

      <section className="section"><h2>Efficiency (Config A, measured)</h2>
        <Panel bodyClass=""><table className="t"><thead><tr><th>Model</th><th className="num">Training time</th><th className="num">Test inference</th><th className="num">Parameters</th><th className="num">Peak process RSS</th><th className="num">Peak GPU memory</th></tr></thead>
          <tbody>{MODEL_ORDER.map(m => { const e = res.data.efficiency?.[m]; return <tr key={m}><td>{MODEL_LABEL[m]}</td>{e ? <><td className="num mono">{fmtDur(e.train_seconds)}</td><td className="num mono">{fmtDur(e.test_infer_seconds)}</td>
            <td className="num mono">{fmtN(e.parameters)}</td><td className="num mono">{e.peak_rss_mb ? `${fmtN(e.peak_rss_mb)} MB` : '—'}</td><td className="num mono">{e.cuda_peak_mb ? `${fmtN(e.cuda_peak_mb)} MB` : '—'}</td></> : <td colSpan={5} className="muted">not evaluated</td>}</tr> })}</tbody></table>
          <p className="small muted" style={{ padding: '8px 12px' }}>Hardware: {res.data.efficiency?.tgn?.hardware?.gpu ?? '—'}, {res.data.efficiency?.tgn?.hardware?.platform ?? ''}. Random Forest trains on CPU; neural models on GPU. TGN inference time includes replaying every event of the test captures.</p></Panel>
      </section>

      <section className="section"><h2>Ablation studies (TGN variants, Config A)</h2>
        {abl.data ? <Panel bodyClass=""><table className="t"><thead><tr><th>Variant</th><th className="num">Host PR-AUC</th><th className="num">Detected</th><th className="num">Normal FP</th><th className="num">Checkpoint F1</th><th className="num">Median delay</th><th className="num">Training time</th><th className="num">Test inference</th><th className="num">Peak GPU</th></tr></thead>
          <tbody>{['full', 'no_time', 'no_edge', 'no_memory', 'no_beacon', 'no_hostfeat', 'k5', 'k30', 'focal'].filter(k => abl.data[k]).map(k => { const a = abl.data[k]; return <tr key={k}><td>{a.label}</td>
            {a.status === 'ok' ? <><td className="num mono">{fmt3(a.test.host.pr_auc_ap)}</td><td className="num mono">{a.test.host.detected}</td><td className="num mono">{a.test.host.false_positive_hosts}</td><td className="num mono">{fmt3(a.test.checkpoint.malicious.f1)}</td>
              <td className="num mono">{fmtDur(a.test.timing.delay_malicious_s.median)}</td><td className="num mono">{fmtDur(a.efficiency?.train_seconds)}</td><td className="num mono">{fmtDur(a.efficiency?.test_infer_seconds)}</td><td className="num mono">{a.efficiency?.cuda_peak_mb ? `${fmtN(a.efficiency.cuda_peak_mb)} MB` : '—'}</td></>
              : <td colSpan={8} className="muted">Not evaluated</td>}</tr> })}</tbody></table></Panel> : <Loading />}
        <p className="small muted" style={{ marginTop: 6 }}>Static vs temporal and snapshot vs continuous-time comparisons are the Static GraphSAGE and Snapshot GraphSAGE + LSTM rows of the model comparison above.</p>
      </section>
    </div>
  )
}
