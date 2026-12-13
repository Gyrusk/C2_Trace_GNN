"""Temporal Graph Network for host-level detection (implemented directly in PyTorch).

Follows Rossi et al. (2020) TGN components:
  * memory s_i (scenario-scoped, reset per capture)               -> self.memory store
  * message  m_i = MLP[s_i || s_j || phi(t - t_i^-) || e_ij || dir] (both endpoints)
  * aggregation: mean of messages per node within a sub-batch (all computed from the
    pre-batch memory => simultaneous events never see each other)
  * memory updater: GRUCell(m_i, s_i)
  * embedding: temporal graph attention over the host's K most recent interactions,
      q = W[s_i || phi(0)],  k,v = W[s_j || e_ij || phi(t - t_ij)]
  * head: MLP[z_i || host_features] -> one binary logit
Processing convention (see docs/MODEL.md): events are dated at flow end (avail_ts). For a
checkpoint at time t we first apply every event with avail_ts <= t, then embed. No event
after t is ever used. Truncated BPTT: gradients flow within one checkpoint interval.
"""
from __future__ import annotations

import math

import torch
import torch.nn as nn
import torch.nn.functional as F


class TimeEncoder(nn.Module):
    def __init__(self, dim: int, enabled: bool = True):
        super().__init__()
        self.dim, self.enabled = dim, enabled
        self.lin = nn.Linear(1, dim)
        with torch.no_grad():  # TGN/TGAT initialisation: geometric frequencies
            self.lin.weight.copy_((1 / 10 ** torch.linspace(0, 9, dim)).view(dim, 1))
            self.lin.bias.zero_()

    def forward(self, dt: torch.Tensor) -> torch.Tensor:
        if not self.enabled:
            return torch.zeros(*dt.shape, self.dim, device=dt.device)
        return torch.cos(self.lin(dt.unsqueeze(-1)))


class TGN(nn.Module):
    def __init__(self, edge_dim: int, host_dim: int, memory_dim=100, time_dim=32, embedding_dim=100,
                 neighbours=15, mlp_hidden=64, dropout=0.2, use_time=True, use_edge=True, use_memory=True,
                 use_host_features=True):
        super().__init__()
        self.D, self.K, self.E = memory_dim, neighbours, edge_dim
        self.use_edge, self.use_memory, self.use_host = use_edge, use_memory, use_host_features
        self.time = TimeEncoder(time_dim, use_time)
        msg_in = 2 * memory_dim + time_dim + edge_dim + 1
        self.msg = nn.Sequential(nn.Linear(msg_in, memory_dim), nn.ReLU(), nn.Linear(memory_dim, memory_dim))
        self.gru = nn.GRUCell(memory_dim, memory_dim)
        self.q = nn.Linear(memory_dim + time_dim, embedding_dim)
        self.kv = nn.Linear(memory_dim + edge_dim + time_dim, 2 * embedding_dim)
        self.attn = nn.MultiheadAttention(embedding_dim, num_heads=2, dropout=dropout, batch_first=True)
        self.emb_out = nn.Sequential(nn.Linear(memory_dim + embedding_dim, embedding_dim), nn.ReLU())
        head_in = embedding_dim + (host_dim if use_host_features else 0)
        self.head = nn.Sequential(nn.Linear(head_in, mlp_hidden), nn.ReLU(), nn.Dropout(dropout),
                                  nn.Linear(mlp_hidden, mlp_hidden), nn.ReLU(), nn.Dropout(dropout),
                                  nn.Linear(mlp_hidden, 1))

    # ------------------------------------------------------------------ state
    def new_state(self, num_nodes: int, tracked: torch.Tensor, device) -> dict:
        n_tr = len(tracked)
        pos = torch.full((num_nodes,), -1, dtype=torch.long, device=device)
        pos[tracked] = torch.arange(n_tr, device=device)
        return {
            "memory": torch.zeros(num_nodes, self.D, device=device),
            "last": torch.zeros(num_nodes, device=device),
            "seen": torch.zeros(num_nodes, dtype=torch.bool, device=device),
            "tracked": tracked, "pos": pos,
            "nb_id": torch.zeros(n_tr, self.K, dtype=torch.long, device=device),
            "nb_t": torch.zeros(n_tr, self.K, device=device),
            "nb_e": torch.zeros(n_tr, self.K, self.E, device=device),
            "nb_valid": torch.zeros(n_tr, self.K, dtype=torch.bool, device=device),
        }

    @staticmethod
    def detach_state(st: dict) -> None:
        st["memory"] = st["memory"].detach()

    # ------------------------------------------------------------------ events
    def update(self, st: dict, src: torch.Tensor, dst: torch.Tensor, t: torch.Tensor, e: torch.Tensor) -> None:
        """Apply one sub-batch of simultaneous events (all messages use the pre-batch memory)."""
        if not self.use_edge:
            e = torch.zeros_like(e)
        mem = st["memory"]
        if self.use_memory:
            nodes = torch.cat([src, dst])
            m_self = torch.cat([mem[src], mem[dst]])
            m_other = torch.cat([mem[dst], mem[src]])
            dt = torch.cat([t - st["last"][src], t - st["last"][dst]])
            dt = torch.where(torch.cat([st["seen"][src], st["seen"][dst]]), dt, torch.zeros_like(dt))
            ee = torch.cat([e, e])
            flag = torch.cat([torch.ones_like(t), torch.zeros_like(t)]).unsqueeze(-1)
            msg = self.msg(torch.cat([m_self, m_other, self.time(torch.log1p(dt.clamp(min=0))), ee, flag], -1))
            uniq, inv = torch.unique(nodes, return_inverse=True)
            agg = torch.zeros(len(uniq), self.D, device=msg.device).index_add_(0, inv, msg)
            cnt = torch.zeros(len(uniq), device=msg.device).index_add_(0, inv, torch.ones_like(inv, dtype=torch.float))
            agg = agg / cnt.unsqueeze(-1)
            new = self.gru(agg, mem[uniq])
            st["memory"] = mem.index_copy(0, uniq, new)
        tt = torch.cat([t, t])
        allnodes = torch.cat([src, dst])
        st["last"].index_reduce_(0, allnodes, tt, "amax", include_self=True)
        st["seen"][allnodes] = True
        self._update_neighbours(st, src, dst, t, e)

    def _update_neighbours(self, st, src, dst, t, e):
        ps, pd = st["pos"][src], st["pos"][dst]
        mask = (ps >= 0) | (pd >= 0)
        if not mask.any():
            return
        idx = torch.nonzero(mask).squeeze(-1)
        for host_pos in torch.unique(torch.cat([ps[idx], pd[idx]])):
            if host_pos < 0:
                continue
            sel = idx[(ps[idx] == host_pos) | (pd[idx] == host_pos)][-self.K:]
            other = torch.where(ps[sel] == host_pos, dst[sel], src[sel])
            k = len(sel)
            hp = int(host_pos)
            # shift buffer left by k and append (keeps the K most recent, chronological)
            for key, val in (("nb_id", other), ("nb_t", t[sel]), ("nb_e", e[sel])):
                buf = st[key][hp]
                st[key][hp] = torch.cat([buf[k:], val]) if k < self.K else val[-self.K:]
            v = st["nb_valid"][hp]
            st["nb_valid"][hp] = torch.cat([v[k:], torch.ones(min(k, self.K), dtype=torch.bool, device=v.device)]) \
                if k < self.K else torch.ones(self.K, dtype=torch.bool, device=v.device)

    # ------------------------------------------------------------------ readout
    def embed(self, st: dict, hosts: torch.Tensor, t: float) -> torch.Tensor:
        p = st["pos"][hosts]
        mem = st["memory"]
        h_mem = mem[hosts]
        nb_mem = mem[st["nb_id"][p]]                       # [B,K,D]
        dt = (t - st["nb_t"][p]).clamp(min=0)
        k_in = torch.cat([nb_mem, st["nb_e"][p], self.time(torch.log1p(dt))], -1)
        q_in = torch.cat([h_mem, self.time(torch.zeros(len(hosts), device=mem.device))], -1)
        q = self.q(q_in).unsqueeze(1)
        k, v = self.kv(k_in).chunk(2, -1)
        valid = st["nb_valid"][p]
        pad = ~valid
        none = pad.all(1)
        pad = pad.clone(); pad[none, 0] = False            # avoid all-masked rows (NaN)
        a, _ = self.attn(q, k, v, key_padding_mask=pad)
        a = a.squeeze(1) * (~none).float().unsqueeze(-1)
        return self.emb_out(torch.cat([h_mem, a], -1))

    def classify(self, z: torch.Tensor, host_feats: torch.Tensor | None) -> torch.Tensor:
        if self.use_host and host_feats is not None:
            z = torch.cat([z, host_feats], -1)
        return self.head(z).squeeze(-1)


def focal_loss(logits, y, gamma=2.0, pos_weight=None):
    bce = F.binary_cross_entropy_with_logits(logits, y, reduction="none", pos_weight=pos_weight)
    p = torch.sigmoid(logits)
    pt = torch.where(y > 0.5, p, 1 - p)
    return ((1 - pt) ** gamma * bce).mean()


def count_parameters(m: nn.Module) -> int:
    return sum(p.numel() for p in m.parameters() if p.requires_grad)
