# Investigation workflow — `ml/investigation/investigate.py`

Input: the stored held-out checkpoint scores for one scenario, a host, and optionally a time.
Everything below is computed from stored scores and recorded flow metadata. No model is re-run, and no external lookup is made.

1. **Detection point**: the first Malicious checkpoint. If there is none, the first Suspicious checkpoint. Otherwise the highest-scoring checkpoint.
2. **Estimated onset (model)**: walk back from the detection point while scores stay elevated (≥ lower threshold), tolerating gaps of up to 2 checkpoints. This is the *start of elevated behaviour*, not the infection time.
3. **Relevant destinations**: destinations the host contacted at least 3 times between one hour before the estimated onset and the detection point. The top 8 are listed with first contact, number of contacts and interval regularity (coefficient of variation).
4. **Related hosts**: up to 25 other hosts that contacted those destinations. Each is labelled either **flagged by model** (it independently reached Malicious) or **shares destination only**. Related hosts are leads, not compromised machines.
5. **Timeline**: first observation, first contacts with the relevant destinations, tier changes and the detection, in chronological capture-clock time (UTC).
6. **Summary and limitations**: generated text that states what is observed and what cannot be concluded.
7. **Evaluation overlay**: the dataset ground truth and the reference onset (first labelled malicious flow). The UI shows it only when "Show ground truth" is on.

Incidents are stored in `artifacts/app.sqlite` and exported through `/api/incidents/{id}/report?format=html|json|csv`. The HTML export is print-friendly, so "Print to PDF" works from the browser.
Hosts appear only as pseudonyms; raw IP addresses and payloads are never returned.
