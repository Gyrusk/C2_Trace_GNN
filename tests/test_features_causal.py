"""Causality: a checkpoint feature at time t must not change when events after t are added."""
import numpy as np

from ml.features.host_features import FEATURE_NAMES, host_checkpoint_features


def _arrays(n, rng, t0=0.0, t1=3600.0):
    ts = np.sort(rng.uniform(t0, t1, n))
    return dict(out_ts=ts, out_dst=rng.integers(0, 30, n), out_dport=rng.choice([53, 80, 443, 6667], n),
                out_bytes=rng.integers(60, 5000, n).astype(float), out_pkts=rng.integers(1, 20, n).astype(float),
                out_dur=rng.uniform(0, 5, n), out_dbytes=rng.integers(0, 5000, n).astype(float),
                out_proto=rng.choice(["tcp", "udp"], n))


def _concat(a, b):
    out = {k: np.concatenate([a[k], b[k]]) for k in a}
    order = np.argsort(out["out_ts"], kind="stable")
    return {k: v[order] for k, v in out.items()}


def test_future_events_do_not_change_past_features():
    rng = np.random.default_rng(0)
    past = _arrays(400, rng, 0, 3600)
    future = _arrays(400, rng, 3600.5, 7200)
    in_past = np.sort(rng.uniform(0, 3600, 100))
    in_future = np.sort(rng.uniform(3600.5, 7200, 100))
    grid = np.arange(120.0, 3601.0, 120.0)
    a = host_checkpoint_features(**past, in_ts=in_past, grid=grid)
    both = _concat(past, future)
    b = host_checkpoint_features(**both, in_ts=np.concatenate([in_past, in_future]), grid=grid)
    assert a.shape == (len(grid), len(FEATURE_NAMES))
    np.testing.assert_allclose(a, b, rtol=0, atol=1e-6)


def test_empty_host_gives_finite_zeros():
    rng = np.random.default_rng(1)
    e = {k: v[:0] for k, v in _arrays(1, rng).items()}
    f = host_checkpoint_features(**e, in_ts=np.array([]), grid=np.array([120.0, 240.0]))
    assert np.isfinite(f).all()
