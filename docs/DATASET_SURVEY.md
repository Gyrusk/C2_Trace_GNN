# Newer datasets for C2-TRACE: survey (2026-12-14)

CTU-13 was recorded in 2011. This note records what was checked, in the browser, when looking for a newer dataset to extend the project. Nothing here has been downloaded or run; every figure below is quoted from the dataset's own page, and "unverified" marks what was not confirmed.

## What C2-TRACE needs from a dataset
1. **One network, many hosts.** The TGN, the related-hosts part of the investigation, and the host-level metrics all need infected and clean machines that share one timeline and one address space.
2. **Host-level ground truth with an onset**, so checkpoints can be labelled 1 / 0 / −1.
3. **Flow records with start time and duration** (or end time), so `avail_ts` can be computed causally.
4. **Several malware families**, for leave-one-family-out testing.
5. **No packet captures or binaries need to be stored** (project rule), and a size a laptop can process.

**No public dataset found meets all five.** Newer datasets give either the network structure (1–3) or family diversity (4), not both.

## Candidates

| Dataset | Year | Setting | Hosts | Flows / labels | Fit |
|---|---|---|---|---|---|
| **CTU-SME-11** | 2023 | Real small-business LAN, Prague, 7 days | 11 devices (Windows 7 VMs, Ubuntu VM, MacBook, Android, iPhone, IoT honeypots) | Zeek `conn.log.labeled`: benign / malicious / background, plus an expert descriptive label | **Best structural fit, same lab as CTU-13** |
| **DEDALE** | 2025 (data Dec 2024–Jan 2025) | Simulated company, 4 zones, 28 days | 55 VMs, 30 Windows workstations | Zeek conn.log labelled per flow: 0 benign / 1 attack / 2 attack-related, plus MITRE tactic and technique | **Best modern C2 + lateral-movement case** |
| Unraveled | 2021 | Simulated company on a cloud platform, 6 weeks | 27+ | NFStream flow CSVs labelled with activity, stage, defender response, attacker group | Usable, older |
| CESNET-CC25 | 2025 | Bot VMs in a lab + live ISP backbone benign | n/a | Folder-level labels only | Poor (see below) |
| IoT-23 | 2018–19 captures | One Raspberry Pi per malware capture; 3 separate benign devices | 1 per capture | Zeek labelled flows incl. C&C labels; flows-only download (8.8 GB) | Flow-level only |
| Stratosphere MCFP | 2013–2022 | ~400 single-host malware captures; "Mixed" captures = one host normal, then infected | 1 per capture | Per capture | Flow-level only |

### CTU-SME-11 (Zenodo 10.5281/zenodo.7958259, CC BY 4.0)
- Captured 2023-02-20 to 2023-02-26 on a real network; the devices "were infected with malware or exposed to Internet attacks, and factory reset to restore benign behavior". The thesis abstract says it contains malware captures, attacks inside the network and from the internet, and attacks with data exfiltration.
- Labels are put by experts on Zeek flows, using the same labelling tooling as IoT-23. Infection and reset times give an onset per device.
- **Download problem:** files are one `.tar.bz2` per device (0.7–26.5 GB, 96.6 GB in total, 170 GB unpacked) and each bundles the raw `.pcap` next to the Zeek logs. The CTU server folder `publicDatasets/CTU-SME-11/` is empty. Getting the flows without storing a pcap means streaming each archive and extracting only `zeek/*` (the project's archive mode already does this), but the pcap bytes still cross the network. **This needs the user's decision under the "never download pcaps" rule.**
- Weaknesses: only 11 hosts, so host-level confidence intervals stay wide; "malicious" mixes malware C2 with inbound internet attacks on the honeypots, so C2 has to be picked out from the descriptive label; Zeek format needs a new loader (`ml/data/ctu13.py` parses Argus).
- Unverified: which malware samples ran, and the flow count. The summary CSV lists about 1.25 M flows for 8 devices; the "99 million flows" on the dataset pages could not be reconciled with it.

### DEDALE (dedale.inria.fr; paper: ESORICS 2025)
- 30 Windows workstations, servers, DMZ; benign users simulated by a tool (AURA).
- One APT campaign over 8 days from week 3: phishing macro, HTTPS meterpreter, registry persistence, **custom Python malware with daily beaconing as C2**, credential discovery, lateral movement (PrintNightmare), collection, exfiltration to the C2.
- Zeek logs are published as one archive per zone, separate from the pcaps, so no pcap needs downloading. Archive sizes were not shown; the full network data is 2.9 TB packed.
- The authors recommend weeks 1–2 for training and calibration and weeks 3–4 for testing only, which matches this project's validation-only thresholds.
- Weaknesses: one campaign, so one or two compromised hosts and no families; daily beacons are far slower than the 120 s checkpoint grid; simulated users.
- Good use: a modern test of the investigation module (onset, related hosts, lateral movement, timeline), not a training set.

### CESNET-CC25 (checked earlier; Zenodo 16753890)
Modern IoT families (Mirai 14 captures, Gafgyt 10, Hailbot 5, Kaiji, Miori, Xorbot 1 each), but the bots ran in isolated lab VMs and the benign traffic is anonymised ISP backbone traffic "captured at different points of the infrastructure". There is no shared network, no onset, and timing differs by capture point (the authors warn about this). Usable only for flow-level or periodicity experiments.

## Checked and not recommended
- **UWF-ZeekData22 / 24** (2022, 2025): university cyber range; attacks are scripted nmap scans and Metasploit, mostly reconnaissance; not malware C2.
- **CIC-IDS2017 / CSE-CIC-IDS2018**: 2017–18, older than SME-11 and DEDALE; flows from CICFlowMeter; one bot (Ares) in 2018.
- **UGR'16** (2016, injected attacks), **UNSW-NB15**, **NF-UQ-NIDS**: general intrusion data, not host C2.
- **DARPA OpTC** (2020): ~1 TB of custom endpoint events with semi-manual labelling; too heavy for this project.
- **LANL Unified Host and Network** (2017): no attacks.
- **CasinoLimit** (2025): CTF attempts with no benign behaviour.

Catalogue used for coverage: COMIDDS (fkie-cad.github.io/COMIDDS, version 1.9, January 2026).

## Recommendation
1. **CTU-SME-11 as a modern external test**: same lab and label philosophy as CTU-13, real devices, 2023. Run the CTU-13 models on it without retraining, then retrain from scratch on it, and report both. It needs a Zeek loader and the pcap decision above.
2. **DEDALE as an investigation case study**: one modern APT with real C2 beaconing and lateral movement across 30 workstations, test weeks only.
3. Keep CTU-13 as the main benchmark: it still has the most infected hosts (35) and families (7) of any dataset checked.
