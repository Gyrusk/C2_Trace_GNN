"""Soundtrack for the C2-TRACE video: 120 BPM, D minor, a bar is 2 s, and every cut sits on a bar line
(14, 24, 40, 50, 60). The synth structure is adapted from the TerrainMatch rig. Writes music.wav (48 kHz stereo).
The bot's real check-ins become soft pings, timed to the dots drawing in during "Replay the hour"."""
import json
import wave
from pathlib import Path

import numpy as np
from scipy.signal import lfilter

HERE = Path(__file__).parent
SR, DUR, BPM = 48000, 66.0, 120
BEAT = 60 / BPM
BAR = 4 * BEAT
N = int(SR * DUR)
t_all = np.arange(N) / SR
rng = np.random.default_rng(11)
mix = np.zeros((N, 2))


def hz(m): return 440 * 2 ** ((m - 69) / 12)


def lp(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    return lfilter([1 - a], [1, -a], x)


def add(sig, start, gain=1.0, pan=0.0):
    i = int(round(start * SR))
    if i >= N or i < 0: return
    sig = sig[: N - i]
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    mix[i:i + len(sig), 0] += sig * gain * l * 1.414
    mix[i:i + len(sig), 1] += sig * gain * r * 1.414


def section(t):
    if t < 4: return "intro"
    if t < 14: return "build"
    if t < 60: return "full"
    return "outro"


CHORDS = [[50, 53, 57, 62], [46, 50, 53, 58], [45, 48, 53, 57], [48, 52, 55, 60]]   # Dm Bb F C
ROOTS = [38, 34, 41, 36]
nbars = int(np.ceil(DUR / BAR))

# pad: detuned saws, low-passed, slow attack, opens up once the story starts
for b in range(nbars):
    st = b * BAR
    n = int(BAR * SR * 1.2); tt = np.arange(n) / SR
    sig = sum(2 * ((tt * hz(m + d)) % 1.0) - 1 for m in CHORDS[b % 4] for d in (-0.07, 0.07))
    sig = lp(sig, {"intro": 600, "build": 850, "full": 1150, "outro": 700}[section(st)])
    e = np.minimum(1, tt / 0.5) * np.clip((BAR * 1.2 - tt) / 0.55, 0, 1)
    add(sig * e / 8, st, 0.12)

# arp: plucked sines in 8ths, alternating pan
for b in range(nbars):
    st = b * BAR
    sec = section(st)
    if sec == "intro": continue
    ch = CHORDS[b % 4]
    for k, m in enumerate([ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[3] + 12, ch[2] + 12, ch[1] + 12, ch[3] + 12, ch[2] + 24]):
        n = int(0.4 * SR); tt = np.arange(n) / SR
        sig = (np.sin(2 * np.pi * hz(m) * tt) + 0.28 * np.sin(4 * np.pi * hz(m) * tt)) * np.exp(-tt / 0.15)
        add(sig, st + k * BEAT / 2, {"build": 0.045, "full": 0.06, "outro": 0.04}[sec], -0.45 if k % 2 else 0.45)

# drums and bass on the grid
for i in range(int(DUR / BEAT)):
    tb = i * BEAT
    sec = section(tb)
    if (sec == "build" and tb >= 8) or sec == "full":
        n = int(0.38 * SR); tt = np.arange(n) / SR
        f = 48 + 90 * np.exp(-tt / 0.035)
        add(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.16), tb, 0.36 if sec == "full" else 0.26)
    if sec == "full":
        n = int(0.06 * SR)
        hat = rng.standard_normal(n) * np.exp(-np.arange(n) / SR / 0.011)
        add(hat - lp(hat, 6500), tb + BEAT / 2, 0.05, 0.3)
        b = int(tb / BAR) % 4
        n = int(0.22 * SR); tt = np.arange(n) / SR
        add(lp(np.tanh(2.2 * np.sin(2 * np.pi * hz(ROOTS[b]) * tt)) * np.exp(-tt / 0.12), 700), tb + BEAT / 2, 0.18)
        if i % 4 in (1, 3):
            n = int(0.18 * SR)
            clap = rng.standard_normal(n) * np.exp(-np.arange(n) / SR / 0.04)
            add(lp(clap - lp(clap, 900), 5000), tb, 0.07, -0.1)


# effects, in key and under the music
def sub_hit(at, g=0.4):
    n = int(2.0 * SR); tt = np.arange(n) / SR
    f = 36 + 40 * np.exp(-tt / 0.08)
    add(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.7), at, g)


def whoosh(end, length=0.7, g=0.06):
    n = int(length * SR); tt = np.arange(n) / SR
    noise = rng.standard_normal(n); sig = np.zeros(n)
    for j in range(0, n, 2400):
        seg = noise[j:j + 2400]; sig[j:j + len(seg)] = lp(seg, 400 + 5000 * (j / n) ** 2)
    add(sig * (tt / length) ** 2.2, end - length, g)


def blip(at, m=86, g=0.045):
    n = int(0.25 * SR); tt = np.arange(n) / SR
    add(np.sin(2 * np.pi * hz(m) * tt) * np.exp(-tt / 0.05), at, g, 0.15)


def ping(at, m=81, g=0.05):
    n = int(0.9 * SR); tt = np.arange(n) / SR
    add((np.sin(2 * np.pi * hz(m) * tt) + 0.15 * np.sin(6 * np.pi * hz(m) * tt)) * np.exp(-tt / 0.28), at, g, 0.2)


def chime(at, ms=(74, 77, 81), g=0.055):
    for k, m in enumerate(ms):
        n = int(1.6 * SR); tt = np.arange(n) / SR
        add((np.sin(2 * np.pi * hz(m) * tt) + 0.2 * np.sin(6 * np.pi * hz(m) * tt)) * np.exp(-tt / 0.5), at + k * BEAT / 4, g, (k - 1) * 0.4)


sub_hit(0.0, 0.32)
sub_hit(4.0, 0.42)
for c in (14, 24, 40, 50, 60):
    whoosh(c); sub_hit(c, 0.3)
for c in (7.41, 25.66, 26.36, 27.06, 27.96, 28.96, 35.66, 44.36, 45.36):   # cursor clicks
    blip(c)
# the bot's check-ins as the replay sweep (5.5 s, starting at the click) uncovers them
story = json.loads((HERE.parent.parent / "artifacts" / "demo_cache" / "story.json").read_text())
# chart at the 1600 px recording viewport: svg 1016 px wide (1240 wrap - 2*48 - 2*40 - 2*24), plot from x=150 to 1004
L_FRAC, W_FRAC = 150 / 1016, (1016 - 162) / 1016
for tc in story["bot"]["to_c2"]:
    ping(7.43 + 5.5 * (L_FRAC + W_FRAC * tc / story["window_s"]), 81, 0.04)
chime(11.0, (74, 77, 81))      # red alert caption
chime(35.7, (74, 79, 82))      # reveal
chime(37.4, (74, 77, 81, 86))  # 10/10
chime(60.5, (69, 74, 77, 81))  # title

# master: gentle glue, fades, normalise
mix[: int(0.25 * SR)] *= np.linspace(0, 1, int(0.25 * SR))[:, None]
fade = t_all > DUR - 3.0
mix[fade] *= np.clip((DUR - t_all[fade]) / 3.0, 0, 1)[:, None]
mix = np.tanh(mix * 1.5) / np.tanh(1.5)
mix *= 0.89 / np.max(np.abs(mix))
pcm = (mix * 32767).astype(np.int16)
with wave.open(str(HERE / "music.wav"), "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print("ok", pcm.shape[0] / SR, "s")
