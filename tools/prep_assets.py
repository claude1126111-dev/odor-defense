"""
除臭大作戰 素材前處理
用法：python tools/prep_assets.py
輸出：assets/processed/*.png、assets/processed/manifest.json、assets/processed/_preview.png

規則
- 先檢查 PNG 有沒有真正的透明通道（四周邊緣是否透明）。有就沿用原本的 alpha；
  沒有就從四周邊緣做 flood fill 去背（容許色差），邊緣 1px 柔化。
  不直接刪除所有白色/黑色像素，避免挖空噴霧罐、深色衣服、鞋帶。
- 一張圖多個物件時，用 connected components 找出每個物件的範圍來切。
- shoes_sheet：先照 2×5 格子切，每格只留面積最大的連通區塊（鞋子本體），
  刪掉臭氣線、蒼蠅與虛線。
- ui_controls：只切三個圓形圖示，不含下方文字標籤。
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets")
OUT = os.path.join(SRC, "processed")

ALPHA_SOLID = 40       # 判斷「有東西」的 alpha 門檻（連通區塊用）
ALPHA_NOISE = 10       # 低於這個值的 alpha 視為雜訊歸零
PAD = 4                # 裁切時四周留白
POSE_SCALE = 1.75      # 角色姿勢放大倍率
POSE_SHEETS = ("character_poses_hd.png", "character_poses.png")
OPEN_SHOES = {"rainboot": 8}   # 臭氣線黏在鞋子上、需要額外切斷的鞋（值 = opening 半徑 px）

EIGHT = np.ones((3, 3), dtype=bool)

manifest = {"generated_by": "tools/prep_assets.py", "images": {}}


# ---------------------------------------------------------------- 基本工具
def load_rgba(name):
    im = Image.open(os.path.join(SRC, name))
    return im.mode, np.array(im.convert("RGBA"))


def upscale(arr, k):
    """原圖解析度不足（每個姿勢只有約 300px 寬）：Lanczos 放大後做輕微銳化，
    讓手機高解析螢幕上不會糊成一片。只處理 RGB，alpha 只放大不銳化。"""
    im = Image.fromarray(arr, "RGBA")
    big = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    rgb = big.convert("RGB").filter(ImageFilter.UnsharpMask(radius=1.8, percent=90, threshold=2))
    rgb = rgb.filter(ImageFilter.UnsharpMask(radius=0.8, percent=50, threshold=1))
    out = np.array(rgb.convert("RGBA"))
    out[:, :, 3] = np.array(big)[:, :, 3]
    return out


def has_real_alpha(mode, arr):
    """四周邊緣大部分透明，才算真的有去背。"""
    if mode not in ("RGBA", "LA", "PA") and "transparency" not in mode:
        return False
    a = arr[:, :, 3]
    border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    return (border < 128).mean() > 0.6


def flood_fill_bg(arr, tol=30, soft=18):
    """從四周邊緣做 flood fill 去背。
    tol：與背景色的色差在 tol 以內才算背景候選；只有「跟邊緣連通」的候選才會被移除。
    soft：邊界外圍色差在 tol..tol+soft 之間的像素給部分透明（去掉黑/白邊）。
    """
    rgb = arr[:, :, :3].astype(np.int32)
    h, w = rgb.shape[:2]
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))

    cand = dist <= tol
    lab, n = ndimage.label(cand, structure=EIGHT)
    edge_labels = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    edge_labels = edge_labels[edge_labels > 0]
    bgmask = np.isin(lab, edge_labels)

    alpha = np.where(bgmask, 0.0, 1.0)
    # 柔化：緊貼背景 1px 的前景像素，依色差給部分透明
    ring = ndimage.binary_dilation(bgmask, structure=EIGHT) & ~bgmask
    t = np.clip((dist - tol) / soft, 0.0, 1.0)
    alpha[ring] = np.maximum(t[ring], 0.35)
    # 再做一點點模糊讓鋸齒消失（只影響邊界）
    blurred = ndimage.gaussian_filter(alpha, 0.6)
    edge_zone = ndimage.binary_dilation(ring, structure=EIGHT)
    alpha[edge_zone] = np.minimum(alpha[edge_zone], blurred[edge_zone])

    out = arr.copy()
    out[:, :, 3] = (alpha * 255).round().astype(np.uint8)
    return out, bg.tolist()


def clean_alpha(arr):
    out = arr.copy()
    a = out[:, :, 3]
    a[a < ALPHA_NOISE] = 0
    return out


def components(arr, thresh=ALPHA_SOLID):
    solid = arr[:, :, 3] >= thresh
    lab, n = ndimage.label(solid, structure=EIGHT)
    if n == 0:
        return lab, []
    idx = np.arange(1, n + 1)
    areas = ndimage.sum(solid, lab, idx)
    slices = ndimage.find_objects(lab)
    comps = []
    for i, (ar, sl) in enumerate(zip(areas, slices)):
        comps.append({"label": i + 1, "area": int(ar),
                      "y0": sl[0].start, "y1": sl[0].stop,
                      "x0": sl[1].start, "x1": sl[1].stop})
    comps.sort(key=lambda c: -c["area"])
    return lab, comps


def keep_mask(arr, mask, grow=3):
    """只保留 mask（向外長 grow px 以保留柔邊）內的像素。"""
    m = ndimage.binary_dilation(mask, structure=EIGHT, iterations=grow) if grow else mask
    out = arr.copy()
    out[:, :, 3] = np.where(m, out[:, :, 3], 0)
    return out


def trim(arr, pad=PAD):
    a = arr[:, :, 3]
    ys, xs = np.nonzero(a >= ALPHA_NOISE)
    if len(ys) == 0:
        return arr, (0, 0, arr.shape[1], arr.shape[0])
    y0, y1 = max(ys.min() - pad, 0), min(ys.max() + 1 + pad, arr.shape[0])
    x0, x1 = max(xs.min() - pad, 0), min(xs.max() + 1 + pad, arr.shape[1])
    return arr[y0:y1, x0:x1], (int(x0), int(y0), int(x1), int(y1))


def save(arr, name, source, bbox, **extra):
    path = os.path.join(OUT, name)
    if name.endswith(".webp"):
        # 大張的角色圖用 WebP（含透明），檔案小很多、手機讀取快
        Image.fromarray(arr, "RGBA").save(path, quality=90, method=6)
    else:
        Image.fromarray(arr, "RGBA").save(path, optimize=True)
    h, w = arr.shape[:2]
    info = {"file": name, "w": w, "h": h, "source": source,
            "src_bbox": list(bbox)}
    info.update(extra)
    manifest["images"][os.path.splitext(name)[0]] = info
    print(f"  {name:28s} {w}x{h}")
    return info


def get_source(name):
    mode, arr = load_rgba(name)
    if has_real_alpha(mode, arr):
        print(f"{name}: 已有透明通道，沿用原 alpha")
        return clean_alpha(arr), "existing-alpha"
    out, bg = flood_fill_bg(arr)
    print(f"{name}: 無透明通道，邊緣 flood fill 去背（背景色 {[round(v) for v in bg]}）")
    return out, "flood-fill"


# ---------------------------------------------------------------- 各素材
def do_character_poses():
    # 有高解析版（character_poses_hd.png，已去背）就用它，否則用原本黑底的版本
    src = POSE_SHEETS[0] if os.path.exists(os.path.join(SRC, POSE_SHEETS[0])) else POSE_SHEETS[1]
    arr, method = get_source(src)
    # 有些匯出的去背圖不透明處 alpha 只有 253，補成完全不透明
    a = arr[:, :, 3].astype(np.int32)
    arr[:, :, 3] = np.where(a >= 240, 255, a).astype(np.uint8)
    h, w = arr.shape[:2]
    rows, cols = 3, 2
    names = ["pose_wave", "pose_point", "pose_spray",
             "pose_thumbsup", "pose_finger", "pose_cheer"]
    ch, cw = h / rows, w / cols

    if method == "flood-fill":
        # 被身體圍住、沒跟邊緣連通的黑底（例如手叉腰時手臂和身體之間）：
        # 只移除「幾乎純黑、面積夠大」的封閉區塊，避免挖掉深色衣服或頭髮
        rgb = arr[:, :, :3].astype(np.int32)
        near_black = np.sqrt((rgb ** 2).sum(axis=2)) < 12
        hl, hn = ndimage.label(near_black & (arr[:, :, 3] > 0), structure=EIGHT)
        if hn:
            hareas = ndimage.sum(np.ones_like(hl), hl, np.arange(1, hn + 1))
            holes = np.isin(hl, np.arange(1, hn + 1)[hareas >= 300])
            if holes.any():
                af = arr[:, :, 3].astype(float) / 255
                af[holes] = 0
                ring = ndimage.binary_dilation(holes, structure=EIGHT) & ~holes
                af[ring] *= 0.5
                arr[:, :, 3] = (af * 255).astype(np.uint8)

    # 以「整張圖的連通區塊」依重心分到 3×2 格子：噴霧、閃光超出格線也不會被切斷
    lab, comps = components(arr)
    masks = [np.zeros(lab.shape, bool) for _ in range(rows * cols)]
    for cp in comps:
        if cp["area"] < 25:
            continue
        m = lab == cp["label"]
        ys, xs = np.nonzero(m)
        r = min(rows - 1, int(ys.mean() // ch)); c = min(cols - 1, int(xs.mean() // cw))
        masks[r * cols + c] |= m
    for i, name in enumerate(names):
        cell = keep_mask(arr, masks[i], grow=2)
        cell, bb = trim(cell)
        cell = upscale(cell, POSE_SCALE)
        save(cell, name + ".webp", src, bb, method=method, upscale=POSE_SCALE)


def do_shoes():
    arr, method = get_source("shoes_sheet.png")
    h, w = arr.shape[:2]
    rows, cols = 2, 5
    ch, cw = h / rows, w / cols
    names = ["canvas", "workboot", "hightop", "flipflop", "heel",
             "runner", "rainboot", "loafer", "slipon", "sandal"]
    for r in range(rows):
        for c in range(cols):
            i = r * cols + c
            y0, y1 = int(round(r * ch)), int(round((r + 1) * ch))
            x0, x1 = int(round(c * cw)), int(round((c + 1) * cw))
            cell = arr[y0:y1, x0:x1].copy()
            lab, comps = components(cell)
            main = lab == comps[0]["label"]
            if names[i] in OPEN_SHOES:
                # 臭氣線直接黏在鞋口上：先用 opening 切斷細線，取最大塊再長回原本範圍
                rad = OPEN_SHOES[names[i]]
                disk = ndimage.generate_binary_structure(2, 1)
                opened = ndimage.binary_opening(main, structure=disk, iterations=rad)
                ol, on = ndimage.label(opened, structure=EIGHT)
                if on:
                    big = np.argmax(ndimage.sum(opened, ol, np.arange(1, on + 1))) + 1
                    body = ndimage.binary_dilation(ol == big, structure=EIGHT, iterations=2)
                    main = main & body
            # 鞋子內部的洞（例如鞋帶間隙）若被其他小區塊佔據，一併保留
            filled = ndimage.binary_fill_holes(main)
            cell = keep_mask(cell, filled, grow=3)
            cell, bb = trim(cell)
            bb = (bb[0] + x0, bb[1] + y0, bb[2] + x0, bb[3] + y0)
            save(cell, f"shoe_{i + 1:02d}_{names[i]}.png", "shoes_sheet.png", bb,
                 method=method, removed_components=len(comps) - 1)


def do_hands():
    arr, method = get_source("hands_spray.png")
    lab, comps = components(arr)
    two = sorted(comps[:2], key=lambda c: c["x0"])
    for side, cp in zip(("left", "right"), two):
        mask = lab == cp["label"]
        out = keep_mask(arr, mask, grow=2)
        out, bb = trim(out)
        # 噴嘴位置：罐子頂端（最上方的不透明像素附近），以裁切後圖片的比例座標記錄
        a = out[:, :, 3] >= 128
        ys, xs = np.nonzero(a)
        top = ys.min()
        top_xs = xs[ys <= top + 6]
        nozzle = [float(round(top_xs.mean() / out.shape[1], 3)),
                  float(round((top + 30) / out.shape[0], 3))]
        save(out, f"hand_{side}.png", "hands_spray.png", bb, method=method,
             nozzle=nozzle, note="nozzle 為圖片內比例座標 (0~1)")


def do_ui():
    arr, method = get_source("ui_controls.png")
    h, w = arr.shape[:2]
    names = ["ui_joystick", "ui_crosshair", "ui_shoot"]
    lab, comps = components(arr, thresh=16)
    for i, name in enumerate(names):
        x0, x1 = w * i // 3, w * (i + 1) // 3
        # 這一欄裡面積最大的區塊 = 圓形圖示主體
        main = next(c for c in comps if x0 <= (c["x0"] + c["x1"]) / 2 < x1)
        # 從主體往下找第一段空白列（至少 6 列沒東西），以上才是圖示，以下是文字標籤
        col = arr[:, x0:x1, 3] >= 16
        rows_used = col.any(axis=1)
        cut = h
        y = main["y1"]
        while y < h - 6:
            if not rows_used[y:y + 6].any():
                cut = y
                break
            y += 1
        region = np.zeros((h, w), bool)
        region[:cut, x0:x1] = True
        out = arr.copy()
        out[:, :, 3] = np.where(region, out[:, :, 3], 0)
        out, bb = trim(out)
        save(out, name + ".png", "ui_controls.png", bb, method=method,
             label_cut_y=int(cut))


def do_joystick_parts(knob_r=95):
    """把搖桿拆成「底座」和「可移動的握把」：
    握把 = 中央深色圓鈕＋金色外圈（半徑 knob_r）；底座 = 把中央填成米白色凹槽。"""
    arr = np.array(Image.open(os.path.join(OUT, "ui_joystick.png")).convert("RGBA"))
    h, w = arr.shape[:2]
    cy, cx = h / 2, w / 2
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt((yy + 0.5 - cy) ** 2 + (xx + 0.5 - cx) ** 2)

    knob = arr.copy()
    edge = np.clip(knob_r + 0.5 - d, 0, 1)            # 1px 抗鋸齒
    knob[:, :, 3] = (knob[:, :, 3] * edge).astype(np.uint8)
    knob, bb = trim(knob, pad=2)
    save(knob, "ui_joystick_knob.png", "ui_joystick.png", bb, method="circle-crop",
         knob_radius=knob_r)

    base = arr.astype(np.float64)
    cream = np.array([244, 236, 214], dtype=np.float64)
    shade = np.array([214, 203, 178], dtype=np.float64)
    inner = d <= knob_r + 2
    # 凹槽：中心米白，靠邊緣漸暗，看起來像下凹的軌道
    t = np.clip((d - knob_r * 0.55) / (knob_r * 0.47), 0, 1)[..., None]
    fill = cream * (1 - t) + shade * t
    blend = np.clip(knob_r + 2.5 - d, 0, 1)[..., None]
    base[:, :, :3] = base[:, :, :3] * (1 - blend) + fill * blend
    base = base.astype(np.uint8)
    save(base, "ui_joystick_base.png", "ui_joystick.png", (0, 0, w, h), method="center-fill")


def do_single(src, name, keep_all=True):
    arr, method = get_source(src)
    if not keep_all:
        lab, comps = components(arr)
        arr = keep_mask(arr, lab == comps[0]["label"])
    arr, bb = trim(arr)
    save(arr, name + ".png", src, bb, method=method)


def do_background():
    im = Image.open(os.path.join(SRC, "bg_rooftop.png")).convert("RGB")
    im.save(os.path.join(OUT, "bg_rooftop.jpg"), quality=88, optimize=True)
    manifest["images"]["bg_rooftop"] = {"file": "bg_rooftop.jpg", "w": im.width,
                                        "h": im.height, "source": "bg_rooftop.png",
                                        "method": "copy (jpg)"}
    print(f"  {'bg_rooftop.jpg':28s} {im.width}x{im.height}")


# ---------------------------------------------------------------- 預覽圖
def make_preview():
    items = [v for k, v in manifest["images"].items()]
    tile = 220
    gap = 14
    cols = 6
    rows = (len(items) + cols - 1) // cols
    W = cols * (tile + gap) + gap
    H = rows * (tile * 2 + gap + 22) + gap
    sheet = Image.new("RGB", (W, H), (40, 40, 48))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("arial.ttf", 13)
    except OSError:
        font = ImageFont.load_default()

    def checker(size):
        a = np.indices((size, size)).sum(0)
        ck = ((np.indices((size, size))[0] // 12 + np.indices((size, size))[1] // 12) % 2)
        c = np.where(ck[..., None] == 1, [205, 205, 205], [245, 245, 245]).astype(np.uint8)
        return Image.fromarray(c, "RGB")

    for n, info in enumerate(items):
        r, c = divmod(n, cols)
        x = gap + c * (tile + gap)
        y = gap + r * (tile * 2 + gap + 22)
        im = Image.open(os.path.join(OUT, info["file"])).convert("RGBA")
        im.thumbnail((tile - 8, tile - 8))
        # 上：淺色棋盤（看白邊）；下：深藍底（看黑邊與挖洞）
        for k, base in enumerate((checker(tile), Image.new("RGB", (tile, tile), (25, 45, 80)))):
            b = base.convert("RGBA")
            b.alpha_composite(im, ((tile - im.width) // 2, (tile - im.height) // 2))
            sheet.paste(b.convert("RGB"), (x, y + k * tile))
        draw.text((x + 2, y + tile * 2 + 4), f"{info['file']}  {info['w']}x{info['h']}",
                  fill=(230, 230, 230), font=font)
    path = os.path.join(OUT, "_preview.png")
    sheet.save(path)
    print("預覽圖：", path)


def main():
    os.makedirs(OUT, exist_ok=True)
    do_character_poses()
    do_single("character_full.png", "character_full")
    do_hands()
    do_ui()
    do_joystick_parts()
    do_shoes()
    do_single("stinky_box.png", "stinky_box")
    do_background()
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print("manifest.json 已寫入")
    make_preview()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
