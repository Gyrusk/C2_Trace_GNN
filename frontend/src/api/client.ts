import { useQuery } from '@tanstack/react-query'

export class ApiError extends Error {
  status: number
  kind: string
  constructor(status: number, kind: string, message: string) {
    super(message); this.status = status; this.kind = kind
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!r.ok) {
    let kind = 'error', msg = r.statusText
    try { const j = await r.json(); kind = j.detail?.error ?? kind; msg = j.detail?.message ?? JSON.stringify(j.detail) } catch { /* ignore */ }
    throw new ApiError(r.status, kind, msg)
  }
  return r.json() as Promise<T>
}

export const post = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) })

export function useApi<T>(path: string | null, opts: { refetchInterval?: number; staleTime?: number } = {}) {
  return useQuery<T, ApiError>({
    queryKey: [path], enabled: !!path, queryFn: () => api<T>(path as string),
    staleTime: opts.staleTime ?? 5 * 60_000, refetchInterval: opts.refetchInterval, retry: 1,
  })
}

/* ---------------- types (mirroring backend responses) */
export type Tier = 'legitimate' | 'suspicious' | 'malicious'
export interface Status { state: string; detail: string; models?: string[]; tgn_bundles?: string[]; results?: boolean; default_scenario?: string }
export interface Scenario { id: string; capture: number; family: string; auxiliary: boolean; note?: string; available: boolean;
  duration_s: number; records: number; unique_hosts: number; scored_hosts: number }
export interface GNode { id: string; internal: boolean; flows: number; scored: boolean; tier: Tier | null; max_logit: number | null; ground_truth: string }
export interface GEdge { source: string; target: string; flows: number; bytes: number; recent: number[] }
export interface GraphResp { scenario: string; t_from: number; t_to: number; scenario_start: number; scenario_end: number; nodes: GNode[]; edges: GEdge[]; note: string; model: string }
export interface HostItem { id: string; connections: number; distinct_destinations: number; last_seen: number; first_seen: number; tier: Tier | null; flagged: boolean; internal: boolean; ground_truth: string }
export interface HostList { total: number; page: number; page_size: number; items: HostItem[] }
export interface ScorePt { t: number; logit: number }
export interface HostDetail { id: string; scenario: string; internal: boolean; first_seen: number; last_seen: number; outgoing_flows: number; incoming_flows: number;
  bytes_out: number; bytes_in: number; distinct_destinations: number; flows_per_hour: number | null;
  timing: { median_interarrival_s: number | null; interarrival_cv: number | null };
  top_destinations: { id: string; contacts: number; bytes: number; median_interval_s: number | null; interval_cv: number | null }[];
  score: null | { last_logit: number; max_logit: number; tier: Tier; thresholds: { lower: number; upper: number }; fold: string; history: ScorePt[] };
  ground_truth: string }
export interface Flow { event_id: number; start_ts: number; avail_ts: number; src_host: string; dst_host: string; proto: string; sport: number | null; dport: number | null;
  dur: number; tot_pkts: number; tot_bytes: number; src_bytes: number; dst_bytes: number; state: string; dir: string; checkpoint_t?: number | null; checkpoint_logit?: number | null }
export interface HostTimeline { total: number; page: number; page_size: number; flows: Flow[]; activity: { t: number; flows: number; outgoing: number }[]; scores: ScorePt[]; thresholds: { lower: number; upper: number } | null }
export interface Incident {
  incident_id: string; scenario_id: string; host: string; model_fold: string; status: string; detection_ts: number; threat_logit: number; threat_probability: number;
  risk_tier: Tier; thresholds: { lower_logit: number; upper_logit: number }; estimated_onset_ts: number; estimated_onset_method: string; first_observed_ts: number;
  relevant_destinations: { node_id: number; pseudonym: string; contacts: number; bytes: number; ports: number[]; protocols: string[]; first_contact_ts: number; new_since_onset: boolean; median_interval_s: number | null; interval_cv: number | null; regular: boolean }[];
  related_hosts: { pseudonym: string; contacts: number; first_contact_ts: number; shared_destinations: number; independently_flagged: boolean; relationship: string }[];
  communication_summary: { outgoing_flows_until_detection: number; incoming_flows_until_detection: number; distinct_destinations: number };
  score_trajectory: { t: number; logit: number; tier: Tier }[]; timeline: { ts: number; type: string; text: string; wallclock?: boolean }[];
  summary: string; limitations: string[]; evaluation_overlay: { role: string; reference_onset_ts: number | null; relevant_destination_flow_labels: Record<string, number> } }

/* ---------------- formatting */
export const fmtTs = (t: number | null | undefined) => t == null ? '—' : new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ')
export const fmtClock = (t: number | null | undefined) => t == null ? '—' : new Date(t * 1000).toISOString().slice(11, 19)
export const fmtDur = (s: number | null | undefined) => {
  if (s == null || !isFinite(s)) return '—'
  if (s < 90) return `${s.toFixed(0)} s`
  if (s < 5400) return `${(s / 60).toFixed(1)} min`
  return `${(s / 3600).toFixed(1)} h`
}
export const fmtN = (n: number | null | undefined, d = 0) => n == null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d })
export const fmtP = (n: number | null | undefined, d = 1) => n == null ? '—' : `${(n * 100).toFixed(d)}%`
export const fmt3 = (n: number | null | undefined) => n == null ? '—' : n.toFixed(3)
export const fmtBytes = (b: number) => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`
export const MODEL_LABEL: Record<string, string> = { tgn: 'TGN + MLP (proposed)', sage_lstm: 'Snapshot GraphSAGE + LSTM', sage_static: 'Static GraphSAGE', rf: 'Random Forest', mlp_flow: 'Non-temporal MLP' }
export const MODEL_ORDER = ['tgn', 'sage_lstm', 'sage_static', 'rf', 'mlp_flow']

/* v2: the three models the UI compares. The base paper (HADGA, IEEE IoT-J 2025) learns from graph snapshots over time;
   our snapshot GraphSAGE + LSTM is the closest model of that kind in this project, so it stands in for it. */
export const V2_MODELS = ['tgn', 'sage_lstm', 'rf'] as const
export const V2_NAME: Record<string, string> = { tgn: 'Ours', sage_lstm: 'Snapshot GNN', rf: 'Random Forest' }
export const V2_SUB: Record<string, string> = { tgn: 'temporal graph network', sage_lstm: 'the base paper’s method: the network as 2-min snapshots', rf: 'classic machine learning' }
export interface AlertTally { caught: number; infected: number; false_alarms: number; normal: number; median_min: number | null }
export interface AlertHost { id: string; scenario: string; family: string; infected: boolean; span_min: number; normal_min: number | null; confirm_min: (number | null)[]; k_val: number }
export interface Alerts { model: string; label: string; folds: Record<string, { upper: number; lower: number; k_val: number }>; hosts: AlertHost[];
  normal_rule: AlertTally; confirm_rule: AlertTally; confirm_by_k: Record<string, AlertTally> }
