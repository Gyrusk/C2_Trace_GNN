import { createContext, useContext, type ReactNode } from 'react'
import type { ApiError, Tier } from '../api/client'

export function TierTag({ tier }: { tier: Tier | null | undefined }) {
  if (!tier) return <span className="tag outline">not scored</span>
  return <span className={`tag ${tier}`}>{tier === 'malicious' ? 'Malicious' : tier === 'suspicious' ? 'Suspicious' : 'Legitimate'}</span>
}

export function TruthTag({ gt }: { gt: string }) {
  const label = gt === 'infected' ? 'Labelled infected' : gt === 'normal_ws' || gt === 'normal' ? 'Labelled normal' : gt === 'unlabelled' ? 'Unlabelled' : gt
  return <span className="tag gt" title="Dataset ground truth (evaluation overlay)">{label}</span>
}

export function Loading({ h = 120, label }: { h?: number; label?: string }) {
  return <div aria-busy="true" style={{ height: h }} className="skeleton" title={label ?? 'Loading'} />
}

export function ErrorBox({ error, what }: { error: ApiError | Error | null | undefined; what?: string }) {
  if (!error) return null
  return <div className="err-box" role="alert"><b>{what ?? 'Could not load data'}.</b> {error.message}</div>
}

export function Panel({ title, right, children, className, bodyClass }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={`panel ${className ?? ''}`}>
      {title !== undefined && <div className="panel-head"><h3>{title}</h3>{right}</div>}
      <div className={bodyClass ?? 'panel-body'} data-lenis-prevent={bodyClass?.includes('scroll') ? '' : undefined}>{children}</div>
    </section>
  )
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(o => <button key={o.v} className={o.v === value ? 'on' : ''} aria-pressed={o.v === value} onClick={() => onChange(o.v)}>{o.l}</button>)}
    </div>
  )
}

export function Stat({ value, denom, label }: { value: ReactNode; denom?: ReactNode; label: ReactNode }) {
  return <div className="stat"><div className="v">{value}{denom && <small>{denom}</small>}</div><div className="l">{label}</div></div>
}

/* ---- app-wide UI state: selected scenario + ground-truth overlay */
export interface UiState { scenario: string; setScenario: (s: string) => void; showTruth: boolean; setShowTruth: (b: boolean) => void }
export const UiCtx = createContext<UiState>({ scenario: 'S11', setScenario: () => {}, showTruth: false, setShowTruth: () => {} })
export const useUi = () => useContext(UiCtx)
