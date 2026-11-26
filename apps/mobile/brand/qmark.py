"""Redraw of the QCut "Q with scissors tail" mark (docs/assets/qcut-logo.png) as geometry, so icons render
crisply at any size. Coordinates are in a 100 x 100 box. Also prints Android vector path data."""
import math, sys
from PIL import Image, ImageDraw

PURPLE = (0x7B, 0x2F, 0xF7)
PINK = (0xE9, 0x1E, 0x8C)

CX, CY = 46.0, 44.0
RO, RI = 33.0, 19.5
GAP_A, GAP_B = 34.0, 86.0  # degrees, clockwise from +x (screen coordinates, y down)
BLADE = [(45.0, 45.5), (47.0, 45.8), (76.0, 72.0), (69.5, 79.5)]
LOOP_C, LOOP_RO, LOOP_RI = (77.5, 79.0), 8.2, 3.6
HANDLE = ((69.0, 79.5), (63.0, 90.0), 5.6)  # second finger arm: start, end, width (round caps)

def ring_polygon(steps=180):
  pts = []
  a0, a1 = GAP_B, GAP_A + 360
  for i in range(steps + 1):
    a = math.radians(a0 + (a1 - a0) * i / steps)
    pts.append((CX + RO * math.cos(a), CY + RO * math.sin(a)))
  for i in range(steps + 1):
    a = math.radians(a1 - (a1 - a0) * i / steps)
    pts.append((CX + RI * math.cos(a), CY + RI * math.sin(a)))
  return pts

def mask(size, scale=1.0, offset=(0, 0), ss=4):
  W = size * ss
  k = W / 100.0 * scale
  ox, oy = offset[0] * W / 100.0, offset[1] * W / 100.0
  tr = lambda p: (p[0] * k + ox, p[1] * k + oy)
  m = Image.new('L', (W, W), 0)
  d = ImageDraw.Draw(m)
  d.polygon([tr(p) for p in ring_polygon()], fill=255)
  d.polygon([tr(p) for p in BLADE], fill=255)
  (a, b, w) = HANDLE
  d.line([tr(a), tr(b)], fill=255, width=round(w * k))
  for c in (a, b):
    x, y = tr(c)
    d.ellipse([x - w * k / 2, y - w * k / 2, x + w * k / 2, y + w * k / 2], fill=255)
  cx, cy = tr(LOOP_C)
  d.ellipse([cx - LOOP_RO * k, cy - LOOP_RO * k, cx + LOOP_RO * k, cy + LOOP_RO * k], fill=255)
  d.ellipse([cx - LOOP_RI * k, cy - LOOP_RI * k, cx + LOOP_RI * k, cy + LOOP_RI * k], fill=0)
  return m.resize((size, size), Image.LANCZOS)

def gradient(size):
  g = Image.new('RGB', (size, size))
  px = g.load()
  for y in range(size):
    for x in range(size):
      t = min(1.0, max(0.0, (x + y) / (2.0 * size) * 1.15 - 0.05))
      px[x, y] = tuple(round(PURPLE[i] + (PINK[i] - PURPLE[i]) * t) for i in range(3))
  return g

def render(size, bg=(255, 255, 255, 255), scale=1.0, offset=(0, 0), round_mask=False, radius=None):
  base = Image.new('RGBA', (size, size), bg)
  m = mask(size, scale, offset)
  base.paste(gradient(size), (0, 0), m)
  if round_mask or radius is not None:
    cm = Image.new('L', (size * 4, size * 4), 0)
    d = ImageDraw.Draw(cm)
    if round_mask:
      d.ellipse([0, 0, size * 4 - 1, size * 4 - 1], fill=255)
    else:
      d.rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], radius=radius * 4, fill=255)
    cm = cm.resize((size, size), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(base, (0, 0), cm)
    return out
  return base

if __name__ == '__main__':
  render(512).save(sys.argv[1])
