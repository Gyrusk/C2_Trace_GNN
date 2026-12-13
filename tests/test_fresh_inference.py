"""Fresh TGN replay must reproduce the stored held-out scores of the same fold (replay == fresh)."""
from pathlib import Path

import numpy as np
import polars as pl
import pytest

ROOT = Path(__file__).resolve().parents[1]
RUN = ROOT / "artifacts" / "runs" / "tgn" / "lofo_Neris" / "main"
pytestmark = pytest.mark.skipif(not (RUN / "model_bundle.pt").exists() or not (RUN / "predictions.parquet").exists(),
                                reason="Neris-fold TGN not trained")


def test_fresh_matches_stored_scores_s01():
    from backend.services.inference import fresh_scores
    stored = pl.read_parquet(RUN / "predictions.parquet").filter(pl.col("scenario_id") == "S01")
    assert stored.height > 0
    t_end = float(stored["t"].sort()[min(60, stored.height - 1)])   # first part of the capture keeps the test quick
    fresh = pl.DataFrame(fresh_scores("S01", t_end)["rows"])
    want = stored.filter(pl.col("t") <= t_end).select("node_id", "t", pl.col("logit").alias("want"))
    j = want.join(fresh, on=["node_id", "t"], how="inner")
    assert j.height == want.height, "fresh replay is missing checkpoints"
    np.testing.assert_allclose(j["logit"].to_numpy(), j["want"].to_numpy(), atol=1e-3)
    # truncating the replay must not change earlier scores (no look-ahead)
    again = fresh_scores("S01", t_end)
    assert again["cache"] == "hit"
