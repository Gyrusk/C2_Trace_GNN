# C2-TRACE design notes

## Visual language
- Editorial, light, calm. A warm off-white page, white panels, thin borders and no heavy shadows. Colour carries meaning only.
- Palette (`frontend/src/styles/tokens.css`): deep green accent for the proposed model and primary actions, amber for Suspicious, red for Malicious, and neutral greys and taupe for baselines and unscored nodes.
- Type: IBM Plex Sans for UI and text, IBM Plex Mono for host ids, timestamps and numbers. Both are bundled locally via `@fontsource` and never requested from the network.
- Every metric is shown with its denominator ("5 of 20") or sample size (n=5). Missing results read "not evaluated" rather than a placeholder number.

## Layout
- A top navigation bar with a scenario selector and a readiness indicator; it collapses to a menu below 760 px.
- Overview is canvas-first: the graph is the hero, with the facts column on the left and a host strip below.
- Explorer has three columns (directory, graph, inspector) that stack on mobile. Wide tables scroll horizontally on narrow screens.
- The investigation opens as a right-hand drawer, full-screen on mobile.

## Graph (`frontend/src/graph/NetworkGraph.tsx`)
- Sigma 3 (WebGL) with graphology and ForceAtlas2. Layouts are cached per scenario and window.
- Node colour is the tier for scored hosts, otherwise internal or external grey. Size is log(flows). Selecting a node highlights its neighbourhood.
- A particle canvas overlay animates recent flows on edges. Pause and reduced-motion are respected.
- Ground truth is never shown by default; the toggle draws a dot on infected hosts.

## Charts (`frontend/src/charts/Charts.tsx`)
D3 renders into measured containers through a ResizeObserver. The chart types are score histories with threshold bands, PR/ROC curves, horizontal bars, logit histograms, reliability diagrams, delay dot plots, line charts and activity bars.

## Accessibility and testing
- Keyboard-reachable host lists (the graph has a list alternative), visible focus, aria labels on controls, and `prefers-reduced-motion`.
- Playwright (`frontend/tests/app.spec.ts`) runs every page at 1366×768, 1600×900, 1920×1080 and 390×844. It checks for console errors, horizontal overflow, raw IPv4 addresses in the UI, `undefined`/`NaN` artefacts and external network requests, and saves full-page screenshots.

## Safety boundaries (also enforced in the API)
The API binds to 127.0.0.1 only. Inputs are validated (scenario ids, host pseudonym regex, bounded sizes). There are no file, shell or command endpoints, and IP addresses and payloads are never returned. The app has no network actions: it does not isolate devices, send C2 commands or contact destinations.
