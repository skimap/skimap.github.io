"""Tuning preview: one PNG per area with the steepness wash, white segment outlines, black
junction dots and segment numbers. Nothing in the build reads this."""
from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from tools.surface.area import load_points, split_areas
from tools.surface.colors import SHADES, shade_index
from tools.surface.correct import correct_heights
from tools.surface.grid import fit_surface
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline
from tools.tilemath import load_config

THIN_GREY = (150, 150, 150)
BACKGROUND = (30, 30, 34)


def _rgb(hexcol: str):
    return tuple(int(hexcol[i:i + 2], 16) for i in (1, 3, 5))


def process(a, cfg):
    c = correct_heights(a, cfg)
    s = fit_surface(a, c, cfg)
    sh = streamline(s, cfg, None, a)
    t0 = time.time()
    segs, labels = cut_segments(a, c, s, sh, cfg)
    return s, sh, segs, labels, time.time() - t0


def render(a, s, sh, segs, labels, path: Path):
    ny, nx = s.shape
    img = np.zeros((ny, nx, 3), np.uint8)
    img[:] = BACKGROUND
    pal = np.array([_rgb(h) for h in SHADES], np.uint8)
    fin = sh.mask & np.isfinite(sh.steep)
    img[fin] = pal[shade_index(sh.steep[fin])]
    img[sh.mask & ~fin] = THIN_GREY
    # white where the segment label changes, inside the mask
    edge = np.zeros((ny, nx), bool)
    for dy, dx in ((0, 1), (1, 0)):
        l0 = labels[:ny - dy, :nx - dx]
        l1 = labels[dy:, dx:]
        diff = (l0 != l1) & ((l0 >= 0) | (l1 >= 0))
        edge[:ny - dy, :nx - dx] |= diff
        edge[dy:, dx:] |= diff
    img[edge] = (255, 255, 255)
    im = Image.fromarray(img[::-1])  # row 0 is south: flip so north is up
    d = ImageDraw.Draw(im)

    def px(p):
        return (p[0] - s.x0) / s.cell, ny - (p[1] - s.y0) / s.cell

    drawn = set()
    for sg in segs:
        for name, p in zip(sg.ends, sg.end_xy):
            if '-j' in name and name not in drawn:
                drawn.add(name)
                x, y = px(p)
                d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(0, 0, 0), outline=(255, 255, 255))
        x, y = px(sg.centre)
        d.text((x - 4, y - 5), sg.id.split('-')[-1], fill=(255, 255, 0))
    im.save(path)
    return len(drawn)


def pick(areas, near, fewest):
    chosen = []
    for lat, lon in near:
        best, bd = None, 1e18
        for a in areas:
            lo, la = np.median(a.lon_lat[0]), np.median(a.lon_lat[1])
            dd = (lo - lon) ** 2 + (la - lat) ** 2
            if dd < bd:
                best, bd = a, dd
        chosen.append(best)
    if fewest and areas:
        chosen.append(min(areas, key=lambda a: len(np.unique(a.pass_id))))
    out, seen = [], set()
    for a in chosen:
        if a.key not in seen:
            seen.add(a.key)
            out.append(a)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('points_csv')
    ap.add_argument('out_dir')
    ap.add_argument('--area-near', action='append', default=[], metavar='LAT,LON')
    ap.add_argument('--fewest-passes', action='store_true', help='also draw the area with the fewest passes')
    args = ap.parse_args(argv)
    cfg = load_config()['surface']
    areas = split_areas(load_points(Path(args.points_csv)), cfg)
    from tools.surface.area import to_lonlat
    for a in areas:
        a.lon_lat = to_lonlat(a, a.xy[:, 0], a.xy[:, 1])
    near = [tuple(float(v) for v in t.split(',')) for t in args.area_near]
    chosen = pick(areas, near, args.fewest_passes) if (near or args.fewest_passes) else areas
    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    for a in chosen:
        s, sh, segs, labels, dt = process(a, cfg)
        path = out / f'{a.key}.png'
        nj = render(a, s, sh, segs, labels, path)
        rough = sum(g.rough for g in segs)
        print(f'{a.key} passes={len(np.unique(a.pass_id))} grid={s.shape} segments={len(segs)} '
              f'junctions={nj} rough={rough}/{len(segs)} cut={dt:.1f}s -> {path}', flush=True)


if __name__ == '__main__':
    main()
