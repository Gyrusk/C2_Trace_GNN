# Examiner demo guide (about 10 minutes)

Start: `.\run.ps1`. The browser opens http://127.0.0.1:8765. Wait for the green **Model ready** dot. No internet is needed.

1. **Overview (1 min)**: the graph of scenario S11 (Rbot). Scored workstations are coloured by tier. Drag the timeline scrubber to show the tiers changing over the capture. Click a red host to show its score history. Point out that the headline numbers on the left come from the held-out Config A test split, with denominators shown.
2. **How It Works (2 min)**: one real flow record, then the graph growing with the slider, then the snapshot vs. continuous-time illustration, then a real score history with both thresholds.
3. **Live Demo (3 min)**: click *Pick a random case* (uniform over all windows, no cherry-picking), choose TGN + MLP and Random Forest, and click *Run detection*. Discuss the flagged hosts. Click *Reveal ground truth* to show caught, missed and false alarms for both models. Click *Investigate host* on a true positive. Optionally tick *Fresh TGN inference*, which re-runs the saved model over the capture on this machine.
4. **Traffic Explorer (2 min)**: pick a host in the directory, look at its activity and flows, and open the investigation. Walk through the look-back, relevant destinations, related hosts (flagged vs. shares-destination-only), the timeline, and the HTML export.
5. **Results and Model (2 min)**: host metrics with 95% Wilson CIs, the PR curve vs. baselines, detection delays, LOFO per family (including weak folds), the ablation table, and the calibration histogram with thresholds.
6. **Research**: be clear about the limitations. Labels are botnet labels, not confirmed C&C. The onset is not the infection time. Host counts are small. Validation thresholds do not transfer perfectly (Config B).

Answers to likely questions:
- *Why is RF sometimes better?* Config A trains on only three captures, and the hand-crafted host features are strong. The Results page reports this as measured, with no claim of superiority.
- *Is this live traffic?* No. These are recorded CTU-13 flows replayed in time order.
- *Can the attention weights explain a decision?* No. They are not presented as explanations. The investigation shows observable evidence instead.
