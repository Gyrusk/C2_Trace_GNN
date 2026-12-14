<div align="center">

# C2-TRACE

**Finding malware-infected computers by the rhythm of their traffic, not its content.**

M.Tech minor project · Behaviour-based detection of malware command-and-control traffic with temporal graph neural networks

<img src="docs/media/rhythm.gif" width="820" alt="A real bot's hour of traffic: red dots are its check-ins with its controller every 3.8 minutes; the model's threat score crosses the red line 52 seconds after the infection shows">

</div>

<br>

## The idea

An infected computer has to keep in touch with the attacker's server, so it "phones home" again and again. The content can be encrypted, but the *habit* still shows: who it talks to, and when.

1. **Record.** 13 real recordings from a university network (CTU-13), **19,975,082** connections. Only flow records are used: who, to whom, when, how many bytes. There are no packet contents.
2. **Stream.** The connections become one temporal graph, replayed in time order. A score at time *t* never sees anything after *t*.
3. **Remember.** A **Temporal Graph Network** keeps a running memory for every computer. A GRU updates it on each connection, with a time encoding and attention over the 15 most recent contacts. It has 218,017 parameters.
4. **Judge.** Every 2 minutes, each computer gets a threat score: **clear, suspicious or malicious**. The thresholds are chosen on separate tuning recordings.
5. **Explain.** Each alert can be investigated. The system estimates when the behaviour started, which destinations the computer kept returning to, and which other computers touched the same places.

## Does it work?

This is the hardest test: **leave one malware family out**. Each of the 6 families is removed from training and threshold tuning entirely, then tested. A computer counts as caught if the model ever raises a red alert for it.

| Model | Infected computers caught | False alarms | Ranking quality (AP) | Typical time to alert |
|---|:---:|:---:|:---:|:---:|
| **TGN + MLP (ours)** | **24/34** | **4/35** | 0.89 | 4.2 min |
| Snapshot GraphSAGE + LSTM | 24/34 | 4/35 | 0.80 | 5.7 min |
| Static GraphSAGE | 24/34 | 6/35 | 0.93 | 1.8 min |
| Random Forest (hand-made behaviour features) | 33/34 | 3/35 | 0.97 | 1.6 min |
| Flow-only MLP (single connections, no history) | 12/34 | 8/35 | 0.85 | 29.3 min |

**In plain words:**
- Every model that looks at behaviour over time beats the one that sees connections in isolation (12/34).
- On a dataset this small, a Random Forest on good behaviour features is just as strong, and we report that.
- The graph model learns behaviour straight from the connection stream, and its memory is what powers the investigation timeline.
- Neris was the hardest family to catch.
- With 35 infected computers in total, every rate has wide error bars. The app shows 95% intervals.

<div align="center">
<img src="docs/media/demo.gif" width="820" alt="Live demo: five models judge a real one-hour slice of recorded traffic; after the reveal, TGN caught 10 of 10 infected computers and the flow-only MLP caught none">
<br><sub>The live demo on a real one-hour slice of an Rbot recording: 289,175 connections and 13 computers. TGN caught 10/10; the flow-only MLP caught 0/10. This is one case; the table above is the evaluation.</sub>
</div>

## Try it

On Windows:

```powershell
.\setup.ps1 -Data -Train   # one time: Python env, packages, web app build, dataset (~2.5 GB of flow records), training
.\run.ps1                  # then, any time, offline: http://127.0.0.1:8765
```

Linux/macOS: run `./setup.sh --data --train`, then `./run.sh`. Add `-Cpu` / `--cpu` for CPU-only PyTorch. `run` never downloads or trains anything.

Model checkpoints, predictions, the demo cache and the raw-IP host manifest are generated, not stored in the repo. `-Data` downloads the flows and rebuilds the manifest. `-Train` trains the models and writes everything the app reads.

> Research prototype. It runs locally and replays **recorded** traffic only. It cannot operate malware, contact captured destinations, generate traffic or act on a live network.

## Inside the app

| Tab | What you see |
|---|---|
| **Overview** | One real bot's hour of traffic next to a normal computer's, with the model's score crossing the line, plus the key numbers |
| **How it works** | The pipeline with real counts, the model's building blocks, the leave-one-family-out grid, what each part contributes, the training curve |
| **Live demo** | Pick a random slice of real traffic, let five models judge every computer, reveal the truth, investigate any host |
| **Explore** | Any recording as a live communication graph, host scores over time, and an investigation drawer with an exportable report |
| **Results** | Five models compared on caught, false alarms, ranking quality and time to alert, then family by family; full metrics in folds for examiners |

<div align="center">
<img src="docs/media/investigate.gif" width="820" alt="Explore: the communication graph of a recording; clicking a malicious host and opening its investigation shows the incident timeline">
<br><sub>Explore and investigate: every alert comes with its story.</sub>
</div>

| How it works | Results |
|---|---|
| <img src="docs/media/method.gif" alt="How it works: pipeline counts, the temporal graph network, and the leave-one-family-out grid"> | <img src="docs/media/results.gif" alt="Results: headline numbers and comparison bars for five models"> |

The full launch video (1080p, 60 fps) is recorded frame by frame from the running app by `tools/video/`; see [the video notes](docs/VIDEO.md).

<details>
<summary><b>For the technically curious</b></summary>

<br>

- **Data:** CTU-13 bidirectional NetFlow (`.binetflow`) for all 13 scenarios. Each event is dated at flow end, when its features become known. Hosts appear as scenario-scoped pseudonyms (`S11-h001025`); raw IPs never leave the backend. No pcaps or executables are ever downloaded.
- **Model:** a TGN written in PyTorch: memory 100-d (GRU), time encoding 32-d, temporal attention over K=15 neighbours, an MLP head with 64 hidden units, and BCE loss. It was trained in 80 s on a laptop RTX 4060 and runs at ~519k events/s.
- **Features:** 26 causal host features (beacon timing regularity, fan-out, port and byte profiles, …). A test checks that future events never change past features.
- **Baselines:** Random Forest and a flow-level MLP on the same features and alert rule; static GraphSAGE; snapshot GraphSAGE + LSTM on 2-minute graphs.
- **Protocol:**
  - **Config A** trains on S01, S06 and S09, validates on S02 and S08, and tests on S03–S05 and S10–S13. **Config B** reverses the roles.
  - **LOFO** uses 6 folds, one held-out family each; a family is never split across folds.
  - **S07** (Sogou) is an auxiliary check, never used for selection.
  - Thresholds live in logit space, chosen on validation only.
  - Host-level metrics come with Wilson 95% intervals.
- **Ablations (Config A, host AP):**

  | Variant | Host AP |
  |---|---|
  | Full model | 0.85 |
  | No time encoding | 0.83 |
  | No memory | 0.83 |
  | No edge features | 0.96 |
  | No beacon features | 0.92 |
  | No host features | 0.67 |
  | K=5 | 0.95 |
  | K=30 | 0.70 |
  | Focal loss | 0.90 |

  With 20 test positives, differences under about 0.1 are noise. Removing the host features hurts most.
- **Investigation:** it looks back over stored checkpoint scores and flows to estimate onset, finds destinations the host contacted repeatedly, and separates related hosts the model flagged on its own from hosts that only share a destination. Reports export as HTML, JSON or CSV.
- **Stack:** PyTorch · FastAPI · React 19 + TypeScript · Sigma.js/graphology · D3 · GSAP + Lenis.
- **Full details:** [model](docs/MODEL.md) · [investigation](docs/INVESTIGATION.md) · [data](docs/DATA.md) · [design](DESIGN.md) · [demo guide](docs/DEMO_GUIDE.md) · [status and all results](PROJECT_STATUS.md)

**Reproduce:**

```powershell
.\setup.ps1 -Data -Train                                         # download, preprocess, train TGN + baselines, LOFO, calibration
.\.venv\Scripts\python.exe -X utf8 scripts\run_ablations.py      # the 8 ablations
.\.venv\Scripts\python.exe -X utf8 scripts\prepare_story.py      # the Overview figure
.\.venv\Scripts\python.exe -X utf8 -m pytest -q tests            # safety, splits, metrics, causality, API, fresh inference
cd frontend; npx playwright test                                 # 5 pages × 4 viewports (app must be running)
```

</details>

<br>

<sub>Data: CTU-13, Stratosphere Laboratory, Czech Technical University in Prague (García et al., <i>Computers &amp; Security</i> 45, 2014), CC BY.</sub>
