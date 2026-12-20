<div align="center">

# C2-TRACE

**Finding malware-infected computers by the rhythm of their traffic, not its content.**

M.Tech minor project · Behaviour-based detection of malware command-and-control traffic with temporal graph networks

<img src="docs/media/v2/overview.png" width="860" alt="C2-TRACE overview: 'A bot has to phone home. We listen for the rhythm.' above one real hour of a bot's traffic">

</div>

> **You are on the `ui-v2` branch: the redesigned interface.** The original five-tab interface stays on [`master`](../../tree/master).
> The two branches share the same data, models and results; only the web app differs. They are kept apart on purpose and are not merged.

## The idea

An infected computer has to keep in touch with the attacker's server, so it "phones home" again and again. The messages can be encrypted, but the *timing* still shows: who it talks to, and when.

1. **Record.** 13 real recordings from a university network (CTU-13): **19,975,082** connections. Only flow records are used (who, to whom, when, how many bytes), never packet contents.
2. **Stream.** The connections are replayed in time order as one temporal graph. A score at time *t* never sees anything after *t*.
3. **Remember.** A **Temporal Graph Network** keeps a running memory for every computer and updates it on every connection (GRU memory, time encoding, attention over the 15 most recent contacts; 218,017 parameters).
4. **Judge.** Every 2 minutes each computer is rated **clear, suspicious or malicious**. Alarm lines are set on separate tuning recordings, never on the test.
5. **Explain.** Every alert can be investigated: when the behaviour began, which server it kept calling and how regularly, and which other computers are involved.

<div align="center">
<img src="docs/media/v2/rhythm.png" width="860" alt="One real hour: red dots are the bot's check-ins with its controller every 3.8 minutes; our model's score crosses into the red band 52 seconds after the infection starts">
</div>

## What this project adds

We compare our model with the **Snapshot GNN**, the base paper's kind of model: a graph neural network that looks at the network as a series of 2-minute snapshots and remembers the last 8 of them. (Base paper: N. Sun, L. Chen, G. Han, "HADGA: Hierarchical Attention-Based Dynamic GNN Algorithm for IoT Botnet Detection," *IEEE Internet of Things Journal*, 2025. Our Snapshot GNN is our own implementation of that idea, not the authors' code.)

| | |
|---|---|
| **A memory with no cut-off** | The Snapshot GNN sees the last 16 minutes. Our model updates each computer's memory on every connection and keeps it for the whole recording. |
| **A confirmation rule** | The alarm goes off only when a computer stays suspicious for several 2-minute checks in a row. How many is chosen per round on tuning recordings only. |
| **An explanation for every alert** | Onset estimate, the destinations the computer kept returning to, their timing, and related computers, exportable as HTML, JSON or CSV. |

<div align="center">
<img src="docs/media/v2/memories.png" width="860" alt="The same hour drawn twice: the Snapshot GNN keeps only the last eight 2-minute pictures, our model keeps a running memory of everything so far">
</div>

## Results

The hardest test: **leave one malware family out.** In each of six rounds, one family's recordings are removed from training and tuning, and the model is tested on that family alone. Pooled over the rounds: **34 infected and 35 normal computers**.

<div align="center">
<img src="docs/media/v2/rounds.png" width="860" alt="One round of the test: the recordings sorted into Learn from, Set the alarm line on, and Test on; Rbot is the unseen family in this round">
</div>

| Model | Caught (normal alarm line) | False alarms | Caught (confirmation rule) | False alarms | Typical alert, confirmation rule | Ranking quality |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Ours (TGN)** | 24/34 | 4/35 | **28/34** | **4/35** | 23 min | 0.89 |
| Snapshot GNN (base paper's method) | 24/34 | 4/35 | 22/34 | 6/35 | 32 min | 0.80 |
| Random Forest | **33/34** | **3/35** | 21/34 | 3/35 | 49 min | 0.97 |
| Static GraphSAGE | 24/34 | 6/35 | 28/34 | 6/35 | 23 min | 0.93 |
| Flow-only MLP | 12/34 | 8/35 | 21/34 | 8/35 | 2.3 h | 0.85 |

*Typical alert = median time from infection to alarm. Ranking quality = average precision of the 2-minute scores (1 is perfect).*

**In plain words**
- With the confirmation rule, our model catches the most bots (28 of 34) with 4 false alarms. The Snapshot GNN catches 22 with 6.
- With the normal alarm line, a Random Forest on our behaviour features catches more (33 of 34). We report that.
- The confirmation rule costs time: our typical alert moves from 1.6 min to 23 min after infection.
- Our model ranks bots above normal computers almost perfectly. Most misses happen because an alarm line tuned on other families is too strict for the new one.
- 34 + 35 computers is a small test set; a difference of one or two computers is within noise.

<div align="center">
<img src="docs/media/v2/lines.png" width="860" alt="Every infected computer as one line, with a mark where each model raised the alarm">
<br><sub>Results tab: every infected computer is one line, and each mark is when a model raised the alarm. No mark means missed.</sub>
</div>

## Inside the app

| Tab | What it answers |
|---|---|
| **Overview** | Can you tell a bot from a normal computer without reading its traffic? One real hour of one real bot, and the three additions above. |
| **How it works** | What does each model get to see? The same hour drawn as the Snapshot GNN and our model remember it (drag the time slider), the model in five steps, and the fair test one round at a time. |
| **Live demo** | On traffic neither model trained on, which computers does each call a bot? One row per computer, one cell per 2-minute check. Reveal the truth, then investigate any computer. |
| **Results** | Which bots did each model catch, and when? Switch between the confirmation rule and the normal alarm line, see every infected computer as a line and every normal one as a square, and open **Full metrics** for all five models. |

<div align="center">
<img src="docs/media/v2/demo.png" width="860" alt="Live demo on recording S11 (Rbot): ours caught 3 of 3 infected computers, the Snapshot GNN 2 of 3, no false alarms">
<br><sub>Live demo on recording S11 (Rbot): ours caught 3 of 3 infected computers, the Snapshot GNN 2 of 3. One case; the table above is the evaluation.</sub>
</div>

## Try it

Needs Git, Python 3.12 and Node 20+. Clone this branch: `git clone -b ui-v2 https://github.com/Gyrusk/C2_Trace_GNN.git`.

**Quick start: no training, no GPU.** Uses the processed flows and trained models from the [`data-v1` release](https://github.com/Gyrusk/C2_Trace_GNN/releases/tag/data-v1) (one ~610 MB zip, SHA-256 checked):

```powershell
.\setup.ps1 -Prepared -Cpu   # one time: Python env, packages, web app build, prepared data + models
.\run.ps1                    # then, any time, offline: http://127.0.0.1:8765
```

Already have the zip (e.g. on a USB stick)? `.\setup.ps1 -Zip D:\c2trace-prepared-v1.zip -Cpu`. Linux/macOS: `./setup.sh --prepared --cpu` (or `--zip=PATH`), then `./run.sh`.

**Full rebuild from the raw dataset:**

```powershell
.\setup.ps1 -Data -Train   # one time: Python env, packages, web app build, dataset (~2.5 GB of flow records), training
.\run.ps1
```

Linux/macOS: `./setup.sh --data --train`, then `./run.sh`. Add `-Cpu` / `--cpu` for CPU-only PyTorch. `run` never downloads or trains anything.

Switching between the two interfaces:

```powershell
git switch ui-v2     # this interface   (or: git switch master for the original)
cd frontend; npm run build; cd ..
.\run.ps1
```

Model checkpoints, predictions, the demo cache and the raw-IP host manifest are generated, not stored in the repo. `-Data` downloads the flows and rebuilds the manifest; `-Train` trains the models and writes everything the app reads. `-Prepared` installs the same generated files from the release instead (built by `scripts/make_prepared_bundle.py`; it leaves out the raw download and the raw-IP manifest, which the app does not need).

> Research prototype. It runs locally and replays **recorded** traffic only. It cannot operate malware, contact captured destinations, generate traffic or act on a live network.

<details>
<summary><b>For the technically curious</b></summary>

<br>

- **Data:** CTU-13 bidirectional NetFlow (`.binetflow`) for all 13 scenarios. Each event is dated at flow end, when its features become known. Computers appear as scenario-scoped pseudonyms (`S11-h001025`); raw IPs never leave the backend. No pcaps or executables are ever downloaded.
- **Model:** a TGN in PyTorch: 100-d GRU memory, 32-d time encoding, temporal attention over K=15 neighbours, an MLP head with 64 hidden units, BCE loss. Trained in about 80 s on a laptop RTX 4060; about 519k events/s at test time.
- **Features:** 26 causal host features (beacon timing regularity, fan-out, port and byte profiles, …). A test checks that future events never change past features.
- **Compared models:** Snapshot GNN = GraphSAGE on 2-minute snapshot graphs + LSTM over the last 8 snapshots; static GraphSAGE; Random Forest and a flow-level MLP on the same features. All use the same splits and alarm rules.
- **Protocol:** six leave-one-family-out rounds (Neris, Rbot, Virut, DonBot/Menti, Murlo, NSIS.ay); a family is never split across rounds. S07 (Sogou) is an auxiliary check, never used for selection. Thresholds live in logit space and are chosen on tuning recordings only.
- **Confirmation rule:** alarm once k consecutive checkpoints are above the Suspicious threshold; k is the smallest value in 1..5 with no normal tuning computer alarming (else 5). Computed per computer from stored predictions by `backend/services/alerts.py` (`GET /api/results/alerts`); a test checks it against the stored evaluation.
- **Ablations (Config A, host AP):** full model 0.85 · no time encoding 0.83 · no memory 0.83 · no edge features 0.96 · no beacon features 0.92 · no host features 0.67 · K=5 0.95 · K=30 0.70 · focal loss 0.90. With 20 test positives, differences under about 0.1 are noise; removing the host features hurts most.
- **Stack:** PyTorch · FastAPI · React 19 + TypeScript · Sigma.js/graphology · D3 · GSAP.
- **More:** [model](docs/MODEL.md) · [investigation](docs/INVESTIGATION.md) · [data](docs/DATA.md) · [design](DESIGN.md) · [status and all results](PROJECT_STATUS.md)

**Reproduce and test:**

```powershell
.\setup.ps1 -Data -Train                                         # download, preprocess, train all models, LOFO, calibration
.\.venv\Scripts\python.exe -X utf8 scripts\run_ablations.py      # the ablations
.\.venv\Scripts\python.exe -X utf8 scripts\prepare_story.py      # the Overview figure
.\.venv\Scripts\python.exe -X utf8 -m pytest -q tests            # safety, splits, metrics, causality, API, alarm rules
cd frontend; npx playwright test                                 # 4 tabs x 4 screen sizes (app must be running)
node tests/capture_readme.mjs http://127.0.0.1:8765              # regenerate the README images
```

</details>

<br>

<sub>Data: CTU-13, Stratosphere Laboratory, Czech Technical University in Prague (García et al., <i>Computers &amp; Security</i> 45, 2014), CC BY.</sub>
