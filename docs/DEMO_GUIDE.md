# Examiner demo guide (about 10 minutes)

Start: `.\run.ps1`. The browser opens http://127.0.0.1:8765. No internet is needed. If the backend isn't up, the nav shows "Backend offline".

1. **Overview (1 min).** The hero figure shows one real bot (S13, Virut) over one hour next to a normal computer. Click **Replay the hour**: the red dots (check-ins to its controller, 3.8 min apart) draw in, and the model's threat score crosses the red line 52 s after the first malicious connection. The figure states its selection rule: the most regular detected bot, not a typical one. Below it are 8 key numbers, all read from generated files.
2. **How it works (2 min).** The pipeline with real counts (19,976,700 raw records → 19,975,082 events → 9,932 checkpoints), the model blocks with their sizes, the leave-one-family-out grid (which recordings are train, tune and test in each round), the ablation bars and the training curve. The full technical detail is in the fold at the bottom.
3. **Live demo (3 min).** Click **Pick a random case**: the choice is uniform over every scenario window, with no cherry-picking. Choose the models, for example TGN + MLP and Random Forest, then click **Run detection**. Discuss the flagged hosts, then click **Reveal ground truth** to show caught, missed and false alarms, and the model comparison table. Click **Investigate host** on a true positive. Optionally tick *Fresh TGN inference*, which replays the capture through the saved model on this machine.
4. **Explore (2 min).** Pick a recording and a host from the directory or the graph. **Open investigation** dims the page and opens the report: estimated onset (model), score look-back, relevant destinations, related hosts (flagged vs. shares-destination-only), the incident timeline, and Print/PDF, JSON and CSV exports.
5. **Results (2 min).** Switch between Unseen families, Split A and Split B. There are four headline numbers, four comparison bar charts (caught, false alarms, ranking quality, time to alert) and the family-by-family table, including the weak folds. The **For examiners** folds hold Wilson CIs, PR/ROC curves, calibration, timing and the detailed tables, plus background and limitations.

Answers to likely questions:
- *Why is Random Forest sometimes better?* The hand-crafted causal host features are strong and the captures are few. The app reports this as measured and claims no superiority.
- *Is this live traffic?* No. These are recorded CTU-13 flows replayed in time order.
- *Is "onset" the infection time?* No. It is the first observed malicious flow (dataset) or the start of elevated scores (model).
- *Can the attention weights explain a decision?* They are not presented as explanations. The investigation shows observable evidence instead.
