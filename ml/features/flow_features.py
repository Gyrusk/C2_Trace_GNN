"""Per-flow (edge) features used by the TGN messages and the non-temporal MLP (spec §11).

Numeric (standardised with TRAIN statistics): log1p of dur, tot_pkts, tot_bytes, src_bytes,
dst_bytes, bytes/packet, plus src_bytes/tot_bytes.
Categorical one-hots: protocol (tcp/udp/icmp/other), direction (-> <- <-> <?> other),
destination-port category (well-known <1024, registered <49152, dynamic, none),
connection state (top-K vocabulary fitted on TRAIN, rest -> other).
Identifiers (IPs, node ids, scenario, labels) are never features.
"""
from __future__ import annotations

import numpy as np
import polars as pl

PROTOS = ["tcp", "udp", "icmp"]
DIRS = ["->", "<-", "<->", "<?>"]


class FlowFeaturizer:
    def __init__(self, state_vocab: int = 16):
        self.k = state_vocab
        self.states: list[str] = []
        self.mean = self.std = None

    def _numeric(self, df: pl.DataFrame) -> np.ndarray:
        e = df.select(
            pl.col("dur").clip(lower_bound=0).log1p(),
            pl.col("tot_pkts").cast(pl.Float64).log1p(),
            pl.col("tot_bytes").cast(pl.Float64).log1p(),
            pl.col("src_bytes").cast(pl.Float64).log1p(),
            pl.col("dst_bytes").cast(pl.Float64).log1p(),
            (pl.col("tot_bytes") / pl.col("tot_pkts").clip(lower_bound=1)).log1p().alias("bpp"),
            (pl.col("src_bytes") / pl.col("tot_bytes").clip(lower_bound=1)).alias("src_frac"),
        )
        return e.to_numpy().astype(np.float32)

    def fit(self, df: pl.DataFrame) -> "FlowFeaturizer":
        x = self._numeric(df)
        self.mean, self.std = x.mean(0), x.std(0) + 1e-6
        vc = df["state"].value_counts(sort=True)
        self.states = vc["state"].drop_nulls().head(self.k).to_list()
        return self

    @property
    def dim(self) -> int:
        return 7 + len(PROTOS) + 1 + len(DIRS) + 1 + 4 + len(self.states) + 1

    def transform(self, df: pl.DataFrame) -> np.ndarray:
        n = df.height
        x = (self._numeric(df) - self.mean) / self.std
        proto = df["proto"].to_numpy()
        d = df["dir"].to_numpy()
        st = df["state"].to_numpy()
        dport = df["dport"].fill_null(-1).to_numpy()
        oh_p = np.zeros((n, len(PROTOS) + 1), np.float32)
        oh_d = np.zeros((n, len(DIRS) + 1), np.float32)
        oh_s = np.zeros((n, len(self.states) + 1), np.float32)
        for i, p in enumerate(PROTOS):
            oh_p[:, i] = proto == p
        oh_p[:, -1] = oh_p[:, :-1].sum(1) == 0
        for i, v in enumerate(DIRS):
            oh_d[:, i] = d == v
        oh_d[:, -1] = oh_d[:, :-1].sum(1) == 0
        for i, v in enumerate(self.states):
            oh_s[:, i] = st == v
        oh_s[:, -1] = oh_s[:, :-1].sum(1) == 0
        pc = np.zeros((n, 4), np.float32)
        pc[:, 0] = (dport >= 0) & (dport < 1024)
        pc[:, 1] = (dport >= 1024) & (dport < 49152)
        pc[:, 2] = dport >= 49152
        pc[:, 3] = dport < 0
        return np.concatenate([x, oh_p, oh_d, pc, oh_s], 1).astype(np.float32)

    def state_dict(self) -> dict:
        return {"k": self.k, "states": self.states, "mean": self.mean.tolist(), "std": self.std.tolist()}

    @classmethod
    def from_state(cls, s: dict) -> "FlowFeaturizer":
        f = cls(s["k"]); f.states = s["states"]; f.mean = np.array(s["mean"], np.float32); f.std = np.array(s["std"], np.float32)
        return f
