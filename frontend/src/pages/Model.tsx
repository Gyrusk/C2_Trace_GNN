/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react'
import { fmtBytes, fmtDur, fmtN, fmt3, MODEL_LABEL, useApi } from '../api/client'
import { LineChart, LogitHist, Reliability } from '../charts/Charts'
import { ErrorBox, Loading, Panel, Seg } from '../components/common'

export default function Model() {
  const res = useApi<any>('/results')
  const hist = useApi<Record<string, any[]>>('/training/history')
  const cal = useApi<Record<string, any>>('/results/calibration')
  const [cm, setCm] = useState('tgn')
  const tgn = res.data?.tgn_model
  const eff = res.data?.efficiency ?? {}
  const h = hist.data?.tgn ?? []
  const c = cal.data?.[cm]
  return (
    <div className="page">
      <div className="page-head"><div><div className="caps">Architecture & implementation</div><h1>Model</h1>
        <p>A temporal graph network with an MLP head, trained on chronologically replayed CTU-13 flows. All figures on this page come from the training logs and saved checkpoints.</p></div></div>
      <Panel title="Architecture">
        <svg viewBox="0 0 1000 210" className="arch" width="100%" role="img" aria-label="C2-TRACE architecture">
          <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 10 5 0 10z" fill="#59635D" /></marker></defs>
          <rect className="box" x={10} y={70} width={120} height={60} rx={4} /><text x={70} y={96} textAnchor="middle">Flow events</text><text x={70} y={114} textAnchor="middle" style={{ fontSize: 11 }}>src, dst, t, features</text>
          <rect className="box acc" x={170} y={20} width={300} height={170} rx={4} /><text x={320} y={42} textAnchor="middle" style={{ fontWeight: 600 }}>Temporal Graph Network</text>
          {[['Node memory', 'GRU per host, reset per capture', 60], ['Time encoding', 'cos(ω·log(1+Δt) + φ)', 105], ['Temporal neighbours', 'attention over K recent partners', 150]].map(([a, b, y]) =>
            <g key={a as string}><rect className="box" x={190} y={(y as number) - 4} width={260} height={36} rx={3} /><text x={200} y={(y as number) + 12}>{a}</text><text x={200} y={(y as number) + 26} style={{ fontSize: 10.5, fill: '#59635D' }}>{b}</text></g>)}
          <rect className="box" x={510} y={70} width={110} height={60} rx={4} /><text x={565} y={96} textAnchor="middle">Host</text><text x={565} y={114} textAnchor="middle">embedding</text>
          <rect className="box" x={650} y={70} width={90} height={60} rx={4} /><text x={695} y={96} textAnchor="middle">MLP</text><text x={695} y={114} textAnchor="middle" style={{ fontSize: 11 }}>+ host features</text>
          <rect className="box" x={770} y={70} width={100} height={60} rx={4} /><text x={820} y={96} textAnchor="middle">Threat score</text><text x={820} y={114} textAnchor="middle" style={{ fontSize: 11 }}>logit → 3 tiers</text>
          <rect className="box acc" x={895} y={70} width={95} height={60} rx={4} /><text x={942} y={104} textAnchor="middle">Investigation</text>
          <path className="arrow" d="M130 100 L168 100" /><path className="arrow" d="M470 100 L508 100" /><path className="arrow" d="M620 100 L648 100" /><path className="arrow" d="M740 100 L768 100" /><path className="arrow" d="M870 100 L893 100" />
        </svg>
      </Panel>
      <div className="grid g2 section">
        <Panel title="Model information (Config A checkpoint)">
          {!tgn ? (res.isLoading ? <Loading /> : <div className="empty">The TGN has not been trained yet.</div>) : <table className="t"><tbody>
            <tr><td>Trainable parameters</td><td className="num mono">{fmtN(tgn.parameters)}</td></tr>
            <tr><td>Memory / embedding / time dimension</td><td className="num mono">{tgn.config.memory_dim} / {tgn.config.embedding_dim} / {tgn.config.time_dim}</td></tr>
            <tr><td>Temporal neighbours</td><td className="num mono">{tgn.config.neighbours}</td></tr>
            <tr><td>Epochs run (best epoch)</td><td className="num mono">{h.length} ({tgn.best_epoch})</td></tr>
            <tr><td>Training device</td><td className="num mono">{tgn.device} {eff.tgn?.hardware?.gpu ? `· ${eff.tgn.hardware.gpu}` : ''}</td></tr>
            <tr><td>Training time</td><td className="num mono">{fmtDur(tgn.train_seconds)}</td></tr>
            <tr><td>Test replay throughput</td><td className="num mono">{fmtN(tgn.test_events_per_second)} events/s</td></tr>
            <tr><td>Checkpoint bundle size</td><td className="num mono">{tgn.bundle_bytes ? fmtBytes(tgn.bundle_bytes) : '—'}</td></tr>
            <tr><td>Loss / optimiser</td><td className="num mono">{tgn.config.loss === 'bce' ? 'weighted BCE' : 'focal'} · Adam lr {tgn.config.lr}</td></tr>
          </tbody></table>}
        </Panel>
        <Panel title="Training curves (TGN, Config A)">
          {h.length ? <>
            <LineChart series={[{ name: 'train loss', color: 'var(--baseline-1)', pts: h.map(x => [x.epoch, x.train_loss]) }, { name: 'validation loss', color: 'var(--danger)', pts: h.map(x => [x.epoch, x.val_loss]) }]} ylabel="loss" mark={tgn?.best_epoch} height={150} />
            <LineChart series={[{ name: 'validation PR-AUC', color: 'var(--accent)', pts: h.map(x => [x.epoch, x.val_ap]) }, { name: 'train PR-AUC', color: 'var(--baseline-2)', pts: h.map(x => [x.epoch, x.train_ap]) }]} ylabel="PR-AUC" mark={tgn?.best_epoch} height={150} />
            <p className="small muted">Grey: training, red: validation loss, green: validation PR-AUC. Dashed line: early-stopping checkpoint (best validation PR-AUC). Validation loss rising while training loss falls shows over-fitting on the three training captures.</p>
          </> : hist.isLoading ? <Loading /> : <div className="empty">No training log.</div>}
        </Panel>
      </div>
      <div className="section"><h2>Snapshot GraphSAGE + LSTM vs. TGN + MLP</h2>
        <div className="grid g2" style={{ marginTop: 12 }}>
          {[['sage_lstm', 'Fixed snapshots', 'The graph of each 120-second checkpoint window is a separate picture. GraphSAGE embeds each picture; an LSTM reads the host’s last 8 pictures. Order within a window and the exact gaps between contacts are lost.'],
            ['tgn', 'Timestamped events', 'Every flow updates the memory of both endpoints as it happens. Time since each host’s previous event and since each neighbour contact is encoded explicitly. No fixed window boundaries inside the model.']].map(([m, t, d]) =>
            <Panel key={m} title={`${MODEL_LABEL[m]} — ${t}`}><p className="small">{d}</p>
              {eff[m] ? <table className="t small"><tbody><tr><td>Parameters</td><td className="num mono">{fmtN(eff[m].parameters)}</td></tr><tr><td>Training time</td><td className="num mono">{fmtDur(eff[m].train_seconds)}</td></tr>
                <tr><td>Test inference time</td><td className="num mono">{fmtDur(eff[m].test_infer_seconds)}</td></tr><tr><td>Peak GPU memory</td><td className="num mono">{eff[m].cuda_peak_mb ? `${fmtN(eff[m].cuda_peak_mb)} MB` : '—'}</td></tr></tbody></table>
                : <p className="small muted">Not evaluated yet.</p>}</Panel>)}
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>Measured on the same machine and Config A split; accuracy comparisons are on the Results page. No claim of superiority is made beyond what those numbers show.</p>
      </div>
      <div className="section"><div className="row"><h2>Calibration and risk tiers</h2><span className="spacer" />
        <Seg value={cm} onChange={setCm} options={Object.keys(cal.data ?? {}).map(m => ({ v: m, l: MODEL_LABEL[m]?.replace(' (proposed)', '') ?? m }))} label="Model" /></div>
        <p className="lede">Thresholds are chosen in logit space on validation captures only. Malicious: above every validation normal workstation's highest score and 99.9% of normal checkpoints. Suspicious: above 98% of validation normal checkpoints. Temperature scaling is monotonic, so it changes probabilities but never which side of a threshold a checkpoint falls.</p>
        <ErrorBox error={cal.error} />
        {c ? <div className="grid g2">
          <Panel title="Validation logit distribution"><LogitHist {...c.val.logit_histogram} lower={c.thresholds.lower_logit} upper={c.thresholds.upper_logit} />
            <p className="small muted">Grey: normal-workstation checkpoints · red: infected checkpoints.</p></Panel>
          <Panel title="Test logit distribution (not used for calibration)"><LogitHist {...c.test.logit_histogram} lower={c.thresholds.lower_logit} upper={c.thresholds.upper_logit} /></Panel>
          <Panel title="Thresholds and warning band"><table className="t small"><tbody>
            <tr><td>Lower (Suspicious) logit</td><td className="num mono">{fmt3(c.thresholds.lower_logit)}</td></tr>
            <tr><td>Upper (Malicious) logit</td><td className="num mono">{fmt3(c.thresholds.upper_logit)}</td></tr>
            <tr><td>Warning-band width (logit)</td><td className="num mono">{fmt3(c.thresholds.warning_band_width_logit)}</td></tr>
            <tr><td>Temperature (validation fit)</td><td className="num mono">{fmt3(c.temperature)}</td></tr>
            {(['val', 'test'] as const).map(p => <tr key={p}><td>{p === 'val' ? 'Validation' : 'Test'} checkpoints L / S / M</td><td className="num mono">{c[p].tier_checkpoints.legitimate} / {c[p].tier_checkpoints.suspicious} / {c[p].tier_checkpoints.malicious}</td></tr>)}
            {(['val', 'test'] as const).map(p => <tr key={p + 'h'}><td>{p === 'val' ? 'Validation' : 'Test'} hosts entering S / M</td><td className="num mono">{c[p].hosts_entering.suspicious} / {c[p].hosts_entering.malicious}</td></tr>)}
            <tr><td>Test ECE (temperature-scaled)</td><td className="num mono">{fmt3(c.test.ece_temperature_scaled)}</td></tr>
          </tbody></table>
            <p className="small" style={{ marginTop: 8 }}>{c.val.tier_checkpoints.suspicious > 0 && c.test.tier_checkpoints.suspicious > 0
              ? `The warning band is not empty: ${c.val.tier_checkpoints.suspicious} validation and ${c.test.tier_checkpoints.suspicious} test checkpoints fall between the thresholds.`
              : 'The warning band is empty on validation or test: the early-warning tier is not effective for this model.'}</p></Panel>
          <Panel title="Reliability diagram (test, after temperature scaling)"><Reliability bins={c.test.reliability} /></Panel>
        </div> : cal.isLoading ? <Loading /> : <div className="empty">No calibration results yet.</div>}
      </div>
    </div>
  )
}
