# C2-TRACE design notes (v3)

Earlier looks are kept so any of them can be restored:
- v1 (green, 7 tabs): folder `archive/dashboard-v1/` and git tag `dashboard-v1`.
- v2 (pastel, 4 tabs, Vanta background): git tag `dashboard-v2-pastel`.
To restore one: `git checkout dashboard-v1 -- frontend` (or `dashboard-v2-pastel`), then `cd frontend; npm install; npm run build`.

## Visual language
- Modelled on the calm, editorial style of checklist.design: a warm paper ground (`#F4F3EE`), ink text (`#26211C`), large flat rounded panels (24 px) and white cards. There are no gradients, shadows, eyebrows, badges or status pills.
- One colour: baby blue. The panel colour is `#DCE7F3` and the readable accent is `#2F6FB3`, used for our model, links and the test split. Red (`#D94F3D`) appears only to mark the bot and the Malicious tier; amber appears only for Suspicious.
- Type: Hanken Grotesk Variable (600 for headings, tight tracking) and IBM Plex Mono for host ids. Both are bundled via `@fontsource` and never requested from the network.
- Every number is read from generated files (`artifacts/metrics`, `artifacts/demo_cache`, `data/manifests`). Every rate keeps its denominator.

## Information architecture (5 tabs)
| Tab | Route | What a reader gets |
|---|---|---|
| Overview | `/` | The hero figure: one real bot's hour of traffic versus a normal workstation, with the TGN's score crossing the red line. Below it: 8 key numbers, summary panels, the honest comparison and the limits. |
| How it works | `/method` | The pipeline with real counts, the model blocks with their real sizes, the leave-one-family-out grid, ablation bars and the training curve. Full technical detail is in a fold. |
| Live demo | `/demo` | A random case and model run, then the reveal. Advanced settings are in a fold. |
| Explore | `/explore` | Host list, communication graph, inspector and investigation drawer. |
| Results | `/results` | Four headline numbers, four comparison bar charts (caught, false alarms, ranking quality, time to alert), the family-by-family table, plain-language readings and the examiner folds. |

Old routes redirect: `/how` and `/model` go to `/method`, `/research` to `/results`, and `/explorer` to `/explore`.

## The hero figure (`scripts/prepare_story.py` → `/api/story`)
The figure uses a fixed, stated rule. Among the infected hosts that the held-out TGN flagged, it takes the (host, destination) pair with at least 30 contacts and the lowest variation in time between contacts. That is S13 Virut: 13 check-ins about 3.8 min apart, with 4% variation. The window is the hour starting just before the bot's first labelled malicious connection. The page says this is the most regular case, not a typical one. Rerun the script after retraining.

## Motion (borrowed ideas)
- Lenis smooth scroll runs on the GSAP ticker.
- GSAP drives the nav underline, the "Replay the hour" sweep in the hero figure, Reveal-on-scroll, adapted from React Bits AnimatedContent, and CountUp.
- All motion is off under `prefers-reduced-motion`.
- Vanta is no longer used. Its WebGL background read as decoration and fought the data.

## Testing
Playwright (`frontend/tests/app.spec.ts`) runs all 5 pages plus the demo flow, the investigation drawer and the old-route redirects. It covers 4 viewports: 1366×768, 1600×900, 1920×1080 and 390×844. It checks for console errors, horizontal overflow, raw IPv4 addresses in the UI (including folded sections), `undefined`/`NaN` and external requests.

## Safety boundaries (also enforced in the API)
- The API binds to 127.0.0.1 only and validates its inputs.
- It has no file, shell or command endpoints and never returns IP addresses or payloads.
- The app takes no network actions.
