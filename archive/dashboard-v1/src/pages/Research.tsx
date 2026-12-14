/* eslint-disable @typescript-eslint/no-explicit-any */
import { Link } from 'react-router-dom'
import { fmtN, fmtP, fmt3, useApi } from '../api/client'
import { Panel } from '../components/common'

export default function Research() {
  const res = useApi<any>('/results')
  const lofo = useApi<any>('/results/lofo')
  const ds = useApi<any>('/dataset/summary')
  const A = res.data?.splits?.config_a ?? {}
  const ok = (m: string) => A[m]?.status === 'ok'
  const tot = ds.data?.profile?.totals
  return (
    <div className="page" style={{ maxWidth: 1000 }}>
      <div className="page-head"><div><div className="caps">Background</div><h1>Research</h1>
        <p>Why this project exists, what it builds on, what it adds, and what it cannot claim.</p></div></div>

      <section><h2>Why this project exists</h2>
        <p>Signature-based tools look for known indicators: addresses, domains, payload patterns. A bot that changes its servers or hides its payload can slip past them. But an infected machine usually still has to keep in touch with whoever controls it, and that contact leaves traces in connection metadata: who talks to whom, how often, and how the pattern changes over time.</p>
        <p>C2-TRACE asks whether those behavioural traces — available even when payloads are not — can identify infected workstations, and whether the stored history can help an analyst reconstruct what happened. Metadata-based detection is not a replacement for payload inspection, and encrypted traffic is not automatically detectable.</p>
      </section>

      <section className="section"><h2>Literature foundation</h2>
        <div className="grid g2">
          <Panel title="Base paper (IEEE)"><p className="small">N. Sun, L. Chen and G. Han, “HADGA: Hierarchical Attention-Based Dynamic GNN Algorithm for IoT Botnet Detection,” <i>IEEE Internet of Things Journal</i>, vol. 12, no. 16, pp. 33520–33532, 2025. doi:10.1109/JIOT.2025.3576710.</p>
            <p className="small">According to its published abstract, HADGA turns traffic into a dynamic graph and separates spatial and temporal evolution: a neighbour-attention module fused with GraphSAGE produces inductive node embeddings, and a temporal-attention module weights each node's historical representations. It is evaluated on BoT-IoT and TON-IoT.</p>
            <p className="small muted">Relationship: HADGA motivates dynamic-graph botnet detection. C2-TRACE does not reproduce HADGA and makes no comparison against it; our closest baseline in spirit is the snapshot GraphSAGE + LSTM model. Summary based on the abstract.</p></Panel>
          <Panel title="Method foundation"><p className="small">E. Rossi, B. Chamberlain, F. Frasca, D. Eynard, F. Monti and M. Bronstein, “Temporal Graph Networks for Deep Learning on Dynamic Graphs,” arXiv:2006.10637, 2020 (not an IEEE journal paper).</p>
            <p className="small">TGN processes a continuous stream of timestamped interactions, keeps a memory vector per node updated by a recurrent cell, and computes embeddings with attention over recent temporal neighbours. C2-TRACE re-implements these components in PyTorch for host-level detection on CTU-13.</p>
            <p className="small">Dataset: S. García, M. Grill, J. Stiborek and A. Zunino, “An empirical comparison of botnet detection methods,” <i>Computers & Security</i> 45, 2014 (CTU-13).</p></Panel>
        </div>
      </section>

      <section className="section"><h2>Our contribution</h2>
        <svg viewBox="0 0 900 90" className="arch" width="100%" role="img" aria-label="From detection to evidence">
          <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 10 5 0 10z" fill="#59635D" /></marker></defs>
          {['Conventional detection', 'Threat classification', 'Temporal host behaviour', 'Historical investigation', 'Evidence & incident report'].map((t, i) =>
            <g key={t}><rect className={`box ${i >= 2 ? 'acc' : ''}`} x={4 + i * 180} y={20} width={150} height={48} rx={4} /><text x={79 + i * 180} y={49} textAnchor="middle">{t}</text>
              {i < 4 && <path className="arrow" d={`M${154 + i * 180} 44 L${182 + i * 180} 44`} />}</g>)}
        </svg>
        <p>None of the building blocks is new: graph neural networks, TGN, GraphSAGE, LSTMs, MLPs, beaconing statistics and risk scoring all exist. The project contributes their integration and an honest evaluation: continuous-time host detection on CTU-13, validation-calibrated risk tiers, a look-back over stored scores, related-host analysis that separates model-flagged hosts from hosts merely sharing a destination, chronological incident reconstruction, and held-out-family testing with corrected family groupings.</p>
      </section>

      <section className="section"><h2>Research questions and current evidence</h2>
        <table className="t"><thead><tr><th>Question</th><th>Evidence so far</th></tr></thead><tbody>
          <tr><td>Does continuous-time graph learning improve host detection over selected baselines?</td>
            <td className="small">{ok('tgn') ? <>Config A host PR-AUC: TGN {fmt3(A.tgn.test.host.pr_auc_ap)}{['sage_lstm', 'sage_static', 'rf', 'mlp_flow'].filter(ok).map(m => `, ${m} ${fmt3(A[m].test.host.pr_auc_ap)}`).join('')}. On this evidence the TGN is not consistently better; see <Link to="/results">Results</Link>.</> : 'Not evaluated yet.'}</td></tr>
          <tr><td>Does temporal information improve detection?</td><td className="small">Answered by the time-encoding, memory and beacon-feature ablations and the static vs. snapshot vs. continuous comparison on the <Link to="/results">Results</Link> page (cells marked “not evaluated” have not been run).</td></tr>
          <tr><td>How well does the model generalise to held-out malware families?</td><td className="small">{lofo.data?.tgn?.detection_rate ? <>TGN mean detection {fmtP(lofo.data.tgn.detection_rate.mean)} and mean normal-host FPR {fmtP(lofo.data.tgn.normal_fpr?.mean)} over {lofo.data.tgn.detection_rate.folds} leave-one-family-out folds.</> : 'LOFO folds still running or not evaluated.'}</td></tr>
          <tr><td>Can historical predictions and metadata support useful incident reconstruction?</td><td className="small">Implemented as the investigation workflow (Traffic Explorer, Live Demo). Usefulness is demonstrated qualitatively on recorded cases; it has not been measured in a user study.</td></tr>
        </tbody></table>
      </section>

      <section className="section"><h2>Limitations</h2>
        <ul style={{ paddingLeft: 18, lineHeight: 1.7 }}>
          <li>CTU-13 was recorded in 2011 on one university network; today's malware and traffic differ.</li>
          <li>Botnet labels are not C&C labels: only {tot ? fmtN(tot.cc_flows) : '—'} of {tot ? fmtN(tot.botnet_flows) : '—'} botnet flows carry a C&C-specific label. The model detects infected-host behaviour, not confirmed C&C sessions.</li>
          <li>Network metadata cannot prove when a machine was infected; the reference onset is the first labelled malicious flow.</li>
          <li>Related hosts are leads, not compromised machines.</li>
          <li>Host samples are small ({tot ? `${tot.infected_hosts} infected and ${tot.normal_workstations} normal workstation-scenario pairs` : '—'}; the same three normal machines recur across scenarios), so confidence intervals are wide.</li>
          <li>Thresholds chosen on validation scenarios do not guarantee zero false alarms on test scenarios — Config B shows exactly this.</li>
          <li>High checkpoint-level scores do not imply equally good host-level operation.</li>
        </ul>
      </section>
      <section className="section small muted"><p>Dataset: CTU-13, Stratosphere Laboratory / Czech Technical University in Prague, licensed CC BY 2.0. Source: mcfp.felk.cvut.cz. Host addresses are shown as scenario-scoped pseudonyms. No malware binaries or packet captures are used.</p></section>
    </div>
  )
}
