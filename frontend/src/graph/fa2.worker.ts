/* ForceAtlas2 layout off the main thread: the page keeps animating while a new recording is laid out. */
import Graph from 'graphology'
import forceAtlas2 from 'graphology-layout-forceatlas2'

export interface LayoutReq { key: string; nodes: string[]; edges: [string, string][] }
export interface LayoutResp { key: string; pos: Record<string, { x: number; y: number }> }

self.onmessage = (ev: MessageEvent<LayoutReq>) => {
  const { key, nodes, edges } = ev.data
  const g = new Graph({ type: 'directed', multi: false })
  // deterministic seed positions on a circle, then FA2 (same settings as before the move to a worker)
  nodes.forEach((n, i) => { const a = (2 * Math.PI * i) / nodes.length; g.addNode(n, { x: Math.cos(a), y: Math.sin(a) }) })
  for (const [s, t] of edges) if (g.hasNode(s) && g.hasNode(t) && !g.hasEdge(s, t)) g.addEdge(s, t)
  if (g.order > 0) forceAtlas2.assign(g, { iterations: 250, settings: { ...forceAtlas2.inferSettings(g), gravity: 1.2, scalingRatio: 6, barnesHutOptimize: g.order > 200 } })
  const pos: LayoutResp['pos'] = {}
  g.forEachNode((n, a) => { pos[n] = { x: a.x, y: a.y } })
  ;(self as unknown as Worker).postMessage({ key, pos } satisfies LayoutResp)
}
