"""Makes the masks for the character maker of the office (backend/office_site/people/*_part.webp and parts.json).

For each character: which parts of its two pictures are skin, hair, top, trousers or shoes, and their usual colour. With that the
page can give every part another colour. What a place on the body is comes from the bones that move it; skin and hair are told apart by
colour. Run again after adding a character: python tools/office_masks.py (needs numpy and Pillow).

Masks are 256 x 256. Body: red skin, green top, blue trousers or skirt; nothing of these is shoes or a detail that keeps its colour.
Head: red skin, green hair."""
import glob
import json
import os
import struct

import numpy as np
from PIL import Image, ImageFilter

P = os.path.join(os.path.dirname(__file__), "..", "backend", "office_site", "people")
N = 256
TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
SIZE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
# what shows skin below the elbow, above it, and below the knee: looked up once, colour alone can't tell pink cloth from a hand
BARE_ARM = {"Male_Adult_08", "Male_Adult_14", "Female_Adult_03", "Female_Adult_08", "Female_Adult_13", "Female_Adult_17", "Female_Adult_11"}
HALF = {"Female_Adult_11", "Male_Adult_14", "Male_Adult_08"}         # rolled up: only the forearm


def read(f):
    b = open(f, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j, bin_ = json.loads(b[20:20 + n]), b[20 + n + 8:]

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        t, k = np.dtype(TYPES[a["componentType"]]), SIZE[a["type"]]
        step = v.get("byteStride") or t.itemsize * k
        o = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        raw = np.frombuffer(bin_, np.uint8, count=step * (a["count"] - 1) + t.itemsize * k, offset=o)
        x = np.stack([raw[r * step:r * step + t.itemsize * k] for r in range(a["count"])]).copy().view(t).reshape(a["count"], k)
        if a.get("normalized"):
            x = x.astype(np.float32) / np.iinfo(t).max
        return x
    out = {}
    for p in j["meshes"][0]["primitives"]:
        A = p["attributes"]
        out[j["materials"][p["material"]]["name"]] = {"uv": acc(A["TEXCOORD_0"]).astype(np.float32), "j": acc(A["JOINTS_0"]), "w": acc(A["WEIGHTS_0"]).astype(np.float32), "p": acc(A["POSITION"]), "i": acc(p["indices"]).reshape(-1, 3)}
    return out, [j["nodes"][x].get("name", "") for x in j["skins"][0]["joints"]]


def group(name):
    n = name.replace("Bip01_", "")
    if "Hand" in n or "Finger" in n:
        return 0
    if "Forearm" in n:
        return 1
    if "UpperArm" in n or "Clavicle" in n or "Spine" in n or "Neck" in n:
        return 2
    if "Thigh" in n or "Pelvis" in n:
        return 3
    if "Calf" in n:
        return 4
    if "Foot" in n or "Toe" in n:
        return 5
    return 2


def raster(m, names):
    """Per pixel of the picture: how much each group of bones moves it, and then whether the piece of cloth it lies on is top, trousers or shoe."""
    G = np.array([group(x) for x in names])
    V = np.zeros((len(m["uv"]), 9), np.float32)
    for k in range(4):
        np.add.at(V, (np.arange(len(V)), G[m["j"][:, k]]), m["w"][:, k])
    up = np.arange(len(V))                  # pieces: what hangs together in the picture
    for _ in range(400):
        was = up.copy()
        low = up[m["i"]].min(1)
        for k in range(3):
            np.minimum.at(up, m["i"][:, k], low)
        if (was == up).all():
            break
    for k in np.unique(up):
        q = V[up == k]
        V[up == k, 6 + int(np.argmax([q[:, :3].sum(), q[:, 3:5].sum(), q[:, 5].sum()]))] = 1
    img, got = np.zeros((N, N, 9), np.float32), np.zeros((N, N), bool)
    uv = (m["uv"] % 1.0001) * N
    uv[:, 1] = N - uv[:, 1]                 # the files count from the bottom
    for t in m["i"]:
        a, b, c = uv[t]
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, N), min(y1, N)
        if x1 - x0 > N * .6 or y1 - y0 > N * .6 or x1 <= x0 or y1 <= y0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-6:
            continue
        u = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
        v = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
        w = 1 - u - v
        ok = (u > -.35) & (v > -.35) & (w > -.35)
        q = u[..., None] * V[t[0]] + v[..., None] * V[t[1]] + w[..., None] * V[t[2]]
        sure = (u >= -.02) & (v >= -.02) & (w >= -.02)
        s = img[y0:y1, x0:x1]
        g = got[y0:y1, x0:x1]
        put = sure | (ok & ~g)
        s[put] = q[put]
        g |= sure
    return img, got


lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)          # noqa: E731
soft = lambda m, r=1.2: np.asarray(Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255          # noqa: E731


def like(t, ref, far):
    """1 where the colour is that of the skin: mostly by its tint, a bit by how light it is."""
    c = lambda x: np.stack([np.log(x[..., 0] + .01) - np.log(x[..., 1] + .01), np.log(x[..., 1] + .01) - np.log(x[..., 2] + .01), .35 * np.log(x.mean(-1) + .01)], -1)          # noqa: E731
    d = np.linalg.norm(c(t) - c(ref[None, None]), axis=-1)
    return np.clip((far - d) / (far * .45), 0, 1)


def main():
    parts = {}
    yy, xx = np.mgrid[0:N, 0:N] / N
    for f in sorted(glob.glob(f"{P}/*.glb")):
        id_ = os.path.basename(f)[:-4]
        m, names = read(f)
        pic = lambda k: lin(np.asarray(Image.open(f"{P}/{id_}_{k}_color.webp").convert("RGB").resize((N, N), Image.BOX), np.float32) / 255)          # noqa: E731,B023
        avg = lambda t, w: [round(float(x), 4) for x in (t * w[..., None]).sum((0, 1)) / max(w.sum(), 1e-3)]          # noqa: E731
        # body
        t, (g, got) = pic("body"), raster(m["body"], names)
        hand = g[..., 0] > .8
        ref = np.median(t[hand & (t.mean(-1) > np.median(t[hand].mean(-1)) * .6)], axis=0)
        sk = like(t, ref, .62)
        arm = id_ in BARE_ARM
        if id_ == "Gardener_Male_01":           # gloves
            sk = sk * 0
        legs = float(sk[(g[..., 4] > .8)].mean()) > .2 and "Female" in id_
        skin = np.clip(g[..., 0] * 1.6 - .3, 0, 1) * np.where(sk > .05, 1, .0) + (sk * (g[..., 1] > (.8 if id_ in HALF else .5)) if arm else 0) + (sk * (g[..., 2] > .5) if arm and id_ not in HALF or id_ == "Female_Adult_12" else 0) + (sk * ((g[..., 4] > .3) | (g[..., 3] > .5) | (g[..., 5] > .5)) if legs else 0)
        skin = np.clip(skin, 0, 1)
        kind = np.argmax(g[..., 6:], -1)
        top, low, shoe = ((1 - skin) * (kind == k) for k in range(3))
        M = np.stack([soft(skin), soft(top), soft(low)], -1)
        Image.fromarray((M * 255).astype(np.uint8)).save(f"{P}/{id_}_body_part.webp", quality=82, method=6)
        e = {"body": {"skin": avg(t, skin * got), "top": avg(t, top * got), "low": avg(t, low * got), "shoe": avg(t, shoe * got)}}
        # head: every face lies on the same place of its picture
        t, (g, got) = pic("head"), raster(m["head"], names)
        cheek = ((np.abs(xx - .5) < .11) & (np.abs(yy - .43) < .05) & (np.abs(xx - .5) > .05))
        ref = np.median(t[cheek], axis=0)
        sk = like(t, ref, .55)
        face = np.clip(1.35 - (((xx - .5) / .135) ** 2 + ((yy - .385) / .15) ** 2), 0, 1)
        if "Female" in id_:                 # fair hair has nearly the colour of skin, so here the place decides
            sk = sk * np.clip(np.maximum(1.9 - ((xx - .5) / .2) ** 2 - ((yy - .4) / .17) ** 2, np.maximum((yy - .5) / .03, 1.6 - ((np.abs(xx - .5) - .21) / .04) ** 2 - ((yy - .36) / .06) ** 2)), 0, 1)
            sk = np.where((yy > .64) & (xx > .5) & (yy - .64 > (.86 - xx) * .9), 0, sk)
        neck = np.clip((yy - .5) / .04, 0, 1) * (np.abs(xx - .5) < .5 - .9 * np.clip(yy - .55, 0, 1))
        inner = (yy > .58) & (xx < .36) & ((xx < .2) | (yy > .8))               # eyeballs and the inside of the mouth keep their colour
        skin = np.clip(np.maximum(sk, np.maximum(face * np.clip(sk * 3 + .35, 0, 1), neck * (sk > .12))), 0, 1) * ~inner
        hair = (1 - skin) * ~inner * np.clip((.6 - yy) / .03 + (xx > .5) * (yy > .66) * 9, 0, 1)
        Image.fromarray((np.stack([soft(skin), soft(hair), np.zeros((N, N), np.float32)], -1) * 255).astype(np.uint8)).save(f"{P}/{id_}_head_part.webp", quality=82, method=6)
        e["head"] = {"skin": avg(t, skin * cheek), "hair": avg(t, hair * got)}
        o = f"{P}/{id_}_opacity.webp"
        if os.path.exists(o):
            q = np.asarray(Image.open(o).convert("RGBA").resize((N, N), Image.BOX), np.float32) / 255
            e["head"]["strand"] = avg(lin(q[..., :3]), (q[..., 3] > .6).astype(np.float32))
        parts[id_] = e
    json.dump(parts, open(f"{P}/parts.json", "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
