from PIL import Image, ImageDraw
S = 1024
BG = (17, 20, 24); AMBER = (242, 169, 59); AMBER_D = (200, 128, 30)
NECK = (92, 58, 30); HOLE = (40, 26, 14); STR = (235, 235, 235); METAL = (200, 200, 205)

g = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(g)
cx = S // 2
# Neck and headstock (drawn first so the body overlaps)
d.rounded_rectangle([cx - 34, 140, cx + 34, 600], 10, fill=NECK)
d.rounded_rectangle([cx - 58, 40, cx + 58, 190], 26, fill=NECK)
for y in (75, 120, 160):  # tuning pegs
    d.ellipse([cx - 92, y - 14, cx - 64, y + 14], fill=METAL)
    d.ellipse([cx + 64, y - 14, cx + 92, y + 14], fill=METAL)
for y in range(230, 600, 55):  # frets
    d.line([cx - 34, y, cx + 34, y], fill=(190, 170, 140), width=5)
# Body: upper bout, lower bout, waist
def body(col, grow=0):
    d.ellipse([cx - 175 - grow, 470 - grow, cx + 175 + grow, 780 + grow], fill=col)
    d.ellipse([cx - 230 - grow, 640 - grow, cx + 230 + grow, 1000 + grow], fill=col)
    d.rectangle([cx - 165 - grow, 640, cx + 165 + grow, 780], fill=col)
body(AMBER_D, 10)
body(AMBER)
d.ellipse([cx - 82, 600, cx + 82, 764], fill=HOLE)
d.rounded_rectangle([cx - 95, 860, cx + 95, 892], 8, fill=NECK)  # bridge
for i in range(6):  # strings
    x = cx - 25 + i * 10
    d.line([x, 150, x, 876], fill=STR, width=3)

g = g.rotate(-35, resample=Image.BICUBIC, expand=False, center=(cx, 560))
bbox = g.getbbox()
glyph = g.crop(bbox)
scale = 0.78 * S / max(glyph.size)
glyph = glyph.resize((int(glyph.width * scale), int(glyph.height * scale)), Image.LANCZOS)

icon = Image.new('RGBA', (S, S), BG + (255,))
icon.alpha_composite(glyph, ((S - glyph.width) // 2, (S - glyph.height) // 2))
import sys
out = sys.argv[1]
for size, name in [(180, 'apple-touch-icon.png'), (192, 'icon-192.png'), (512, 'icon-512.png'), (32, 'favicon-32.png')]:
    icon.resize((size, size), Image.LANCZOS).convert('RGB').save(f'{out}/{name}', optimize=True)
icon.resize((512, 512), Image.LANCZOS).convert('RGB').save('/tmp/icon/preview.png')
