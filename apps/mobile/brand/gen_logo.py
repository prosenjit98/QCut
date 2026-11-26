"""Transparent QCut logos, rendered from geometry (qmark.py) and the OFL Nunito font, so they stay sharp at any size.

  python brand/gen_logo.py               (run from apps/mobile)

Writes:
  src/assets/qmark-clear{,@2x,@3x}.png      Q mark alone, transparent background
  src/assets/qmark-dark{,@2x,@3x}.png       Q mark centred in a 150 dp box, brighter gradient, for navy (JS splash)
  src/assets/wordmark{,@2x,@3x}.png         "QCut" for light backgrounds: purple -> pink Q and lettering
  src/assets/wordmark-dark{,@2x,@3x}.png    "QCut" for navy backgrounds: brighter gradient Q, white lettering
  android/.../drawable/ic_splash_logo.xml   native splash mark (vector, transparent, Android 12 circle-safe)
  ios/QCut/Images.xcassets/LaunchLogo       iOS launch mark (same art and size as qmark-dark)
  ../../docs/assets/qcut-logo-transparent.png and ../web/public/qcut-wordmark{,-dark}.png (same art, for docs and web)
"""
import math, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import qmark  # noqa: E402

ROOT = os.path.dirname(HERE)  # apps/mobile
ASSETS = os.path.join(ROOT, 'src', 'assets')
FONT = os.path.join(HERE, 'fonts', 'Nunito-Variable.ttf')

PURPLE, PINK = qmark.PURPLE, qmark.PINK
# On navy the brand purple is under 3:1. The on-dark variant lifts both ends of the gradient, keeping the hue.
PURPLE_L, PINK_L = (0xA8, 0x6B, 0xFF), (0xFF, 0x5C, 0xAE)


def lin_gradient(w, h, a, b, diagonal=True):
  g = Image.new('RGB', (w, h))
  px = g.load()
  for y in range(h):
    for x in range(w):
      t = (x / w * 0.8 + y / h * 0.2) if diagonal else x / w
      t = min(1.0, max(0.0, t))
      px[x, y] = tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))
  return g


def font(px):
  f = ImageFont.truetype(FONT, px)
  try:
    f.set_variation_by_name('Black')
  except Exception:
    pass
  return f


def qmark_clear(size, a=PURPLE, b=PINK):
  m = qmark.mask(size)
  out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
  out.paste(lin_gradient(size, size, a, b), (0, 0), m)
  return out


def wordmark(height, dark=False):
  """Q mark plus 'Cut', laid out like docs/assets/qcut-logo.png (about 2.15 : 1), transparent background."""
  ss = 2
  H = height * ss
  q = H  # the Q mark box is square, the full height
  f = font(round(H * 0.62))
  text = 'Cut'
  l, t, r, b = f.getbbox(text)
  tw, th = r - l, b - t
  gap = round(H * 0.02)
  qx = round(q * 0.875)  # the ring and scissor loop end at about 87 % of the mark box
  W = qx + gap + tw + round(H * 0.04)
  canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
  a, z = (PURPLE_L, PINK_L) if dark else (PURPLE, PINK)
  canvas.alpha_composite(qmark_clear(q, a, z), (0, 0))
  # Baseline of 'Cut' sits at the bottom of the Q's ring, the cap height reaches just above the ring's centre.
  tx = qx + gap - l
  ty = round(H * 0.80) - b
  tmask = Image.new('L', (W, H), 0)
  ImageDraw.Draw(tmask).text((tx, ty), text, font=f, fill=255)
  if dark:
    fill = Image.new('RGB', (W, H), (255, 255, 255))
  else:
    fill = lin_gradient(W, H, PURPLE, PINK, diagonal=False)
  layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
  layer.paste(fill, (0, 0), tmask)
  canvas.alpha_composite(layer)
  bbox = canvas.getbbox()
  canvas = canvas.crop(bbox)
  return canvas.resize((round(canvas.width / ss), round(canvas.height / ss)), Image.LANCZOS)


# Centre of the mark's bounding box in qmark.py's 100 x 100 coordinates (ring 13..79, loop / handle to 86 / 93).
MARK_CENTER = (49.5, 52.0)
# Mark scale inside its own square box for qmark-dark / the launch logos: mark height = 0.818 * MARK_SCALE * box.
MARK_SCALE = 0.92
# The splash mark is about 113 dp tall on every platform: Android vector (viewport 108 -> 240 dp, scale 0.62) and the
# 150 dp qmark-dark / iOS launch box (0.818 * 0.92 * 150 = 113), so the native -> JS hand-off doesn't jump.
SPLASH_BOX_DP = 150
SPLASH_VEC_SCALE = 0.62


def qmark_centered(size, a=PURPLE_L, b=PINK_L, scale=MARK_SCALE):
  off = (50 - MARK_CENTER[0] * scale, 50 - MARK_CENTER[1] * scale)
  m = qmark.mask(size, scale, off)
  out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
  out.paste(lin_gradient(size, size, a, b), (0, 0), m)
  return out


# ---- Android vector (same path maths as gen_icons.py)
def _f(v):
  return f'{v:.2f}'.rstrip('0').rstrip('.')


def _ring_path():
  a0, a1 = math.radians(qmark.GAP_B), math.radians(qmark.GAP_A + 360)
  p = lambda r, a: (qmark.CX + r * math.cos(a), qmark.CY + r * math.sin(a))
  os_, oe = p(qmark.RO, a0), p(qmark.RO, a1)
  is_, ie = p(qmark.RI, a1), p(qmark.RI, a0)
  large = 1 if (a1 - a0) > math.pi else 0
  return (f'M{_f(os_[0])},{_f(os_[1])}A{_f(qmark.RO)},{_f(qmark.RO)} 0,{large} 1,{_f(oe[0])},{_f(oe[1])}'
          f'L{_f(is_[0])},{_f(is_[1])}A{_f(qmark.RI)},{_f(qmark.RI)} 0,{large} 0,{_f(ie[0])},{_f(ie[1])}Z')


def _circle(cx, cy, r):
  return f'M{_f(cx - r)},{_f(cy)}a{_f(r)},{_f(r)} 0,1 1,{_f(2 * r)},0a{_f(r)},{_f(r)} 0,1 1,{_f(-2 * r)},0Z'


def splash_vector():
  hexc = lambda c: '#FF%02X%02X%02X' % c
  grad = ('<aapt:attr name="android:{attr}">\n'
          '                <gradient android:type="linear" android:startX="13" android:startY="11" android:endX="86" android:endY="94">\n'
          f'                    <item android:offset="0" android:color="{hexc(PURPLE_L)}" />\n'
          f'                    <item android:offset="1" android:color="{hexc(PINK_L)}" />\n'
          '                </gradient>\n'
          '            </aapt:attr>')
  fill = (_ring_path() + 'M' + 'L'.join(f'{_f(x)},{_f(y)}' for x, y in qmark.BLADE) + 'Z'
          + _circle(*qmark.LOOP_C, qmark.LOOP_RO) + _circle(*qmark.LOOP_C, qmark.LOOP_RI))
  (a, b, w) = qmark.HANDLE
  sc = SPLASH_VEC_SCALE
  tx, ty = 54 - MARK_CENTER[0] * sc, 54 - MARK_CENTER[1] * sc
  return f'''<?xml version="1.0" encoding="utf-8"?>
<!-- Generated by brand/gen_logo.py: the QCut Q mark (on-dark gradient), transparent, centred, for the navy launch
     window (Android 7-11 windowBackground) and the Android 12+ SplashScreen icon. Android 12 shows a 240 dp icon
     inside a 160 dp circle (radius 36 of this 108 viewport); the mark's farthest point is about 29 units out. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="240dp"
    android:height="240dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group android:scaleX="{_f(sc)}" android:scaleY="{_f(sc)}" android:translateX="{_f(tx)}" android:translateY="{_f(ty)}">
        <path android:fillType="evenOdd"
            android:pathData="{fill}">
            {grad.format(attr='fillColor')}
        </path>
        <path android:strokeWidth="{_f(w)}" android:strokeLineCap="round" android:fillColor="#00000000"
            android:pathData="M{_f(a[0])},{_f(a[1])}L{_f(b[0])},{_f(b[1])}">
            {grad.format(attr='strokeColor')}
        </path>
    </group>
</vector>
'''


def save_scaled(img_fn, base_h, name):
  for suffix, k in (('', 1), ('@2x', 2), ('@3x', 3)):
    img_fn(base_h * k).save(os.path.join(ASSETS, f'{name}{suffix}.png'), optimize=True)


if __name__ == '__main__':
  save_scaled(lambda s: qmark_clear(s), 128, 'qmark-clear')
  save_scaled(lambda s: qmark_centered(s), SPLASH_BOX_DP, 'qmark-dark')
  # 96 px tall art -> about 177 x 82 dp at 1x, so the 3x file stays sharp up to ~180 dp wide.
  save_scaled(lambda h: wordmark(h), 96, 'wordmark')
  save_scaled(lambda h: wordmark(h, dark=True), 96, 'wordmark-dark')
  res = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable')
  open(os.path.join(res, 'ic_splash_logo.xml'), 'w', encoding='utf-8').write(splash_vector())
  ios = os.path.join(ROOT, 'ios', 'QCut', 'Images.xcassets', 'LaunchLogo.imageset')
  if os.path.isdir(ios):
    for suffix, k in (('', 1), ('@2x', 2), ('@3x', 3)):
      qmark_centered(SPLASH_BOX_DP * k).save(os.path.join(ios, f'launch-logo{suffix}.png'), optimize=True)
  docs = os.path.join(ROOT, '..', '..', 'docs', 'assets')
  wordmark(280).save(os.path.join(docs, 'qcut-logo-transparent.png'), optimize=True)
  wordmark(280, dark=True).save(os.path.join(docs, 'qcut-logo-transparent-dark.png'), optimize=True)
  web = os.path.join(ROOT, '..', 'web', 'public')
  if os.path.isdir(web):
    wordmark(160).save(os.path.join(web, 'qcut-wordmark.png'), optimize=True)
    wordmark(160, dark=True).save(os.path.join(web, 'qcut-wordmark-dark.png'), optimize=True)
  print('ok')
