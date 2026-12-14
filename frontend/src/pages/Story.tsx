/* eslint-disable @typescript-eslint/no-explicit-any */
import { ArrowRight, EyeOff, Radio, Waves } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useApi } from '../api/client'
import { CountUp, GradientText, Reveal, SplitHeading, SpotlightCard, usePinnedSteps, VantaNet } from '../fx/motion'

const frac = (s?: string) => { const [a, b] = (s ?? '0/0').split('/').map(Number); return [a || 0, b || 0] }
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }
const mins = (s: number | null) => s == null ? '—' : s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(s < 600 ? 1 : 0)} min`

function lofoSummary(L: any) {
  if (!L?.folds) return null
  const folds = Object.entries<any>(L.folds).filter(([, f]) => f.status === 'ok')
  let tp = 0, pos = 0, fp = 0, neg = 0
  for (const [, f] of folds) { const [a, b] = frac(f.detected); const [c, d] = frac(f.false_positive_hosts); tp += a; pos += b; fp += c; neg += d }
  return { tp, pos, fp, neg, folds, delay: median(folds.map(([, f]) => f.median_delay_malicious_s).filter((x: any) => x != null)) }
}

export default function Story() {
  const ds = useApi<any>('/dataset/summary')
  const lofo = useApi<any>('/results/lofo')
  const T = ds.data?.profile?.totals
  const events = ds.data ? Object.values<any>(ds.data.preprocess ?? {}).reduce((a, s) => a + (s.retained_events ?? 0), 0) : 0
  const scen = ds.data ? Object.keys(ds.data.preprocess ?? {}).length : 0
  const tgn = lofoSummary(lofo.data?.tgn), rf = lofoSummary(lofo.data?.rf)
  const how = usePinnedSteps(4)

  return (
    <div>
      {/* ---------- hero */}
      <section className="hero">
        <VantaNet className="hero-bg" />
        <div className="hero-inner">
          <Reveal y={20}><span className="eyebrow">Behaviour-based malware C2 detection</span></Reveal>
          <SplitHeading by="words">Catching infected computers by <GradientText>how they talk,</GradientText> not what they say.</SplitHeading>
          <Reveal y={20} delay={0.5}><p className="sub">Bots secretly “phone home” to the attacker’s command-and-control server. We watch the <b>pattern</b> of every computer’s conversations over time with a temporal graph neural network, and raise an alert when one starts behaving like a bot.</p></Reveal>
          <Reveal y={20} delay={0.7} className="cta">
            <Link className="btn primary" to="/demo">Watch it find a bot <ArrowRight size={16} /></Link>
            <Link className="btn ghost" to="/results">See the results</Link>
          </Reveal>
        </div>
        <div className="scroll-hint"><i />scroll</div>
      </section>

      {/* ---------- 1. the problem */}
      <section className="chapter">
        <div className="chapter-head"><span className="eyebrow">1 · The problem</span>
          <SplitHeading as="h2" scroll>Malware hides what it says. It can’t hide how it talks.</SplitHeading></div>
        <Reveal className="cards3" stagger={0.12}>
          <SpotlightCard color="rgba(169,205,242,.55)"><div className="ico" style={{ background: '#7DB4EE' }}><Radio size={22} /></div>
            <h3>It has to phone home</h3><p className="muted">An infected computer (a “bot”) regularly checks in with the attacker’s command-and-control server to receive orders.</p></SpotlightCard>
          <SpotlightCard color="rgba(188,174,243,.55)"><div className="ico" style={{ background: '#A99BF0' }}><EyeOff size={22} /></div>
            <h3>The content is hidden</h3><p className="muted">Traffic is encrypted and servers change often, so blocklists and payload signatures miss new bots.</p></SpotlightCard>
          <SpotlightCard color="rgba(247,198,214,.6)"><div className="ico" style={{ background: '#EE9DBA' }}><Waves size={22} /></div>
            <h3>The rhythm gives it away</h3><p className="muted">Who it contacts, how often, how regularly and how that changes over time still leaks. That behaviour is what we learn from.</p></SpotlightCard>
        </Reveal>
      </section>

      {/* ---------- 2. the data */}
      <section className="chapter" style={{ paddingTop: 20 }}>
        <div className="chapter-head"><span className="eyebrow">2 · The data</span>
          <SplitHeading as="h2" scroll>Real botnet traffic, recorded on a university network.</SplitHeading>
          <Reveal><p>CTU-13 (Czech Technical University, 2011): real computers were infected on purpose and every connection was logged and labelled. We use only connection records — who talked to whom, when, and how much. No packet contents, no malware files.</p></Reveal></div>
        <Reveal className="cards4" stagger={0.1}>
          {[[events, 'network connections replayed in time order'], [scen, 'separate recordings'], [7, 'malware families (Neris, Rbot, Virut, …)'], [T ? T.infected_hosts + T.normal_workstations : 0, `computers judged (per recording): ${T?.infected_hosts ?? '—'} infected, ${T?.normal_workstations ?? '—'} normal`]].map(([v, l], i) =>
            <SpotlightCard key={i}><div className="big-num">{ds.data ? <CountUp to={v as number} /> : '—'}</div><div className="big-label">{l}</div></SpotlightCard>)}
        </Reveal>
      </section>

      {/* ---------- 3. how it works (pinned) */}
      <section className="how" ref={how.ref}>
        <div className="how-pin">
          <div>
            <span className="eyebrow">3 · How it works</span>
            <h2 style={{ fontSize: 'clamp(30px,4vw,46px)', lineHeight: 1.08, margin: '0 0 26px' }}>Four steps from raw traffic to an alert you can explain.</h2>
            <div className="how-steps">
              {[['Record every connection', 'Each record says: computer A talked to B at time t and sent this many bytes.'],
                ['Draw it as a living graph', 'Computers become dots, conversations become links — and every link carries a timestamp.'],
                ['Remember each computer', 'Our temporal graph network keeps a small “memory” for every computer and updates it each time it talks, including how long since it last did.'],
                ['Score, alert, investigate', 'Every 2 minutes each computer gets a threat score: green, amber or red. Then we trace back what it did before the alert.']].map(([h, p], i) =>
                <div key={i} className={`how-step ${how.step === i ? 'on' : ''}`} onClick={() => how.setStep(i)}><h3><span className="n">{i + 1}</span>{h}</h3><p>{p}</p></div>)}
            </div>
          </div>
          <div className="how-visual"><HowVisual step={how.step} /></div>
        </div>
      </section>

      {/* ---------- 4. findings */}
      <section className="chapter">
        <div className="chapter-head"><span className="eyebrow">4 · What we found</span>
          <SplitHeading as="h2" scroll>Tested on malware families it had never seen.</SplitHeading>
          <Reveal><p>For each family we trained the model <b>without</b> it, then asked it to find that family’s infected computers. This is the honest test: a real network meets new malware.</p></Reveal></div>
        {tgn ? <Reveal stagger={0.12}>
          <div className="finding"><div className="big-num">{tgn.tp}/{tgn.pos}</div>
            <div><h3>infected computers caught</h3><p>across {tgn.folds.length} unseen malware families.</p>
              <div className="family-strip">{tgn.folds.map(([f, v]) => <span key={f} className="fam" style={{ borderColor: frac(v.detected)[0] === frac(v.detected)[1] ? '#A3DFCB' : '#FFCDB0' }}>{f} <b>{v.detected}</b></span>)}</div></div></div>
          <div className="finding"><div className="big-num">{tgn.fp}/{tgn.neg}</div>
            <div><h3>normal computers wrongly flagged</h3><p>False alarms are what make analysts ignore a tool, so the red threshold is set strictly using separate validation recordings.</p></div></div>
          <div className="finding"><div className="big-num">{mins(tgn.delay)}</div>
            <div><h3>typical time to the red alert</h3><p>Median across families, measured from the bot’s first labelled malicious connection.</p></div></div>
          {rf && <div className="honest"><b>Honest comparison.</b> A Random Forest using the same hand-made behaviour features caught {rf.tp}/{rf.pos} with {rf.fp}/{rf.neg} false alarms — a very strong baseline on this dataset.
            The graph model is competitive, learns behaviour directly from who-talks-to-whom over time, and drives the investigation timeline. <Link to="/results">Full comparison →</Link></div>}
        </Reveal> : <div className="empty">Results not available yet.</div>}
      </section>

      <section className="cta-band">
        <Reveal><h2>See it catch a bot, live.</h2>
          <p className="muted" style={{ fontSize: 17, marginBottom: 26 }}>Pick a recorded case, let the models judge it, then reveal the answer.</p>
          <Link className="btn primary" style={{ padding: '14px 30px', fontSize: 16 }} to="/demo">Open the live demo <ArrowRight size={16} /></Link></Reveal>
        <p className="small muted" style={{ marginTop: 60 }}>Data: CTU-13 (García et al., Stratosphere Lab, CTU Prague), CC BY. Computers are shown as anonymous ids like S11-h001025.</p>
      </section>
    </div>
  )
}

/* Illustrations for the four steps (schematic, not data). */
function HowVisual({ step }: { step: number }) {
  const nodes = [[110, 120], [240, 80], [360, 150], [180, 230], [300, 280], [430, 250], [90, 330], [400, 360], [250, 380]]
  const links = [[0, 1], [1, 2], [0, 3], [3, 4], [4, 5], [2, 5], [3, 6], [5, 7], [4, 8], [8, 7], [1, 3]]
  const bot = 4
  const rows = ['10:02:11  h0412 → h0091  tcp  1.2 kB', '10:02:13  h0412 → h7781  udp    86 B', '10:02:14  h0033 → h0091  tcp  9.8 kB', '10:02:19  h0412 → h7781  udp    86 B', '10:02:24  h0412 → h7781  udp    86 B', '10:02:29  h0412 → h7781  udp    86 B']
  const on = (i: number) => ({ opacity: step === i ? 1 : 0, transition: 'opacity .6s' })
  return (
    <svg viewBox="0 0 520 450" role="img" aria-label="Illustration of the current step">
      <defs><linearGradient id="gsky" x1="0" x2="1"><stop offset="0" stopColor="#7DB4EE" /><stop offset=".5" stopColor="#A99BF0" /><stop offset="1" stopColor="#F4A9C4" /></linearGradient></defs>
      {/* step 1: records */}
      <g style={on(0)}>{rows.map((r, i) => <g key={i}><rect x={40} y={60 + i * 56} width={440} height={42} rx={12} fill={i % 2 ? '#F2F7FE' : '#fff'} stroke="#DCE5F2" />
        <text x={58} y={86 + i * 56} fontFamily="IBM Plex Mono" fontSize={14} fill={r.includes('h0412') ? '#3A78C9' : '#5B6B86'}>{r}</text></g>)}</g>
      {/* step 2 + 3: graph */}
      <g style={{ opacity: step === 1 || step === 2 ? 1 : 0, transition: 'opacity .6s' }}>
        {links.map(([a, b], i) => <line key={i} x1={nodes[a][0]} y1={nodes[a][1]} x2={nodes[b][0]} y2={nodes[b][1]} stroke="#CAD8EC" strokeWidth={2}>
          <animate attributeName="stroke" values="#CAD8EC;#7DB4EE;#CAD8EC" dur={`${2 + (i % 4) * 0.7}s`} repeatCount="indefinite" /></line>)}
        {nodes.map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r={i === bot ? 20 : 14} fill={i === bot ? 'url(#gsky)' : '#fff'} stroke={i === bot ? 'none' : '#9CAECB'} strokeWidth={2} />
          {step === 2 && <g><rect x={x - 22} y={y + (i === bot ? 26 : 20)} width={44} height={7} rx={3.5} fill="#EDF3FB" />
            <rect x={x - 22} y={y + (i === bot ? 26 : 20)} height={7} rx={3.5} fill={i === bot ? '#DB5A79' : '#7DB4EE'} width={10}>
              <animate attributeName="width" values={i === bot ? '8;44;30;44' : '6;18;10;14'} dur={`${2.4 + i * 0.2}s`} repeatCount="indefinite" /></rect></g>}</g>)}
        {step === 2 && <text x={260} y={430} textAnchor="middle" fontSize={14} fill="#5B6B86">each bar = a computer’s memory, updated on every conversation</text>}
      </g>
      {/* step 4: score */}
      <g style={on(3)}>
        <rect x={50} y={70} width={430} height={80} fill="#FDE7EE" /><rect x={50} y={150} width={430} height={60} fill="#FFF1DF" />
        <text x={470} y={92} textAnchor="end" fontSize={13} fill="#DB5A79" fontWeight={700}>Malicious</text>
        <text x={470} y={172} textAnchor="end" fontSize={13} fill="#D98B2B" fontWeight={700}>Suspicious</text>
        <text x={470} y={300} textAnchor="end" fontSize={13} fill="#5B6B86" fontWeight={700}>Legitimate</text>
        <path d="M50 330 L110 320 L160 325 L210 300 L250 240 L290 190 L330 120 L380 100 L430 95 L480 90" fill="none" stroke="url(#gsky)" strokeWidth={4} strokeLinecap="round" strokeDasharray="700" strokeDashoffset={step === 3 ? 0 : 700} style={{ transition: 'stroke-dashoffset 1.6s ease' }} />
        <circle cx={330} cy={120} r={9} fill="#DB5A79" opacity={step === 3 ? 1 : 0} style={{ transition: 'opacity .4s 1.1s' }} />
        <text x={330} y={395} textAnchor="middle" fontSize={14} fill="#1B2A44" fontWeight={600}>alert → trace back what happened before it</text>
      </g>
    </svg>
  )
}
