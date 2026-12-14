"""Post pass for the C2-TRACE video: crops every 2x full-viewport frame to its logged camera rectangle with
sub-pixel accuracy (Lanczos, fractional box), so zooms, drifts and scrolls glide instead of stepping by whole
pixels, and streams 1920x1080 frames straight into ffmpeg with the soundtrack.

  python render.py video  [out.mp4]        -> frames/ + music.wav -> out.mp4 (default ../../brag-output/brag.mp4)
  python render.py stills                  -> stills/s_*.png -> stills/c_*.png (cropped)
  python render.py frame N out.png         -> one cropped frame
"""
import json
import os
import subprocess
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).parent
OW, OH = 1920, 1080


def crop(path, cam, meta):
    im = Image.open(path).convert("RGB")
    s = meta["dpr"]
    w = cam["w"] * s
    h = w * meta["vh"] / meta["vw"]
    # a full-frame shot has no slack for the fractional scroll offset: extend the image by a few edge-replicated
    # rows/columns so the sub-pixel shift is kept (else it clamps to 0 and the scroll steps by whole pixels)
    pad = 6
    if cam["x"] * s + w > im.width or cam["y"] * s + h > im.height:
        a = np.pad(np.asarray(im), ((0, pad), (0, pad), (0, 0)), mode="edge")
        im = Image.fromarray(a)
    x = min(max(cam["x"] * s, 0), im.width - w)
    y = min(max(cam["y"] * s, 0), im.height - h)
    return im.resize((OW, OH), Image.LANCZOS, box=(x, y, x + w, y + h), reducing_gap=None)


_meta = None


def _init(meta):
    global _meta
    _meta = meta


def _job(arg):
    f, cam = arg
    return crop(HERE / "frames" / f"f_{f:05d}.jpg", cam, _meta).tobytes()


def video(out):
    meta = json.loads((HERE / "frames" / "cams.json").read_text())
    cams = {int(k): v for k, v in meta["cams"].items()}
    n = len(cams)
    ff = subprocess.Popen(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{OW}x{OH}", "-framerate", str(meta["fps"]), "-i", "-",
                           "-i", str(HERE / "music.wav"),
                           "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p", "-r", str(meta["fps"]),
                           "-x264-params", "keyint=120:min-keyint=60", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(out)],
                          stdin=subprocess.PIPE)
    with Pool(8, initializer=_init, initargs=(meta,)) as pool:
        # frame 0 is the poster (POSTER=frame index), so the idle thumbnail is the best frame, not a blank intro
        poster = int(os.environ.get("POSTER", "0"))
        order = [poster] + list(range(1, n))
        for i, buf in enumerate(pool.imap(_job, ((f, cams[f]) for f in order), chunksize=4)):
            ff.stdin.write(buf)
            if i % 600 == 0: print("frame", i, flush=True)
    ff.stdin.close(); ff.wait()
    print("wrote", out, n, "frames")


def stills():
    meta = json.loads((HERE / "stills" / "cams.json").read_text())
    for k, cam in meta["cams"].items():
        crop(HERE / "stills" / f"s_{int(k):05d}.png", cam, meta).save(HERE / "stills" / f"c_{int(k) / meta['fps']:.2f}.png")
    print("ok", len(meta["cams"]))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "video": video(Path(sys.argv[2]) if len(sys.argv) > 2 else HERE.parent.parent / "brag-output" / "brag.mp4")
    elif cmd == "stills": stills()
    elif cmd == "frame":
        meta = json.loads((HERE / "frames" / "cams.json").read_text())
        f = int(sys.argv[2]); crop(HERE / "frames" / f"f_{f:05d}.jpg", meta["cams"][str(f)], meta).save(sys.argv[3])
