"""Split the muse.ai renders into web-ready layers for faxbot.js.

  python prepare.py      (run from design/faxbot/art/, needs Pillow)

Inputs (1600x1600 RGBA, same framing):  bot-idle.webp  bot-listen.webp  bot-transmit.webp
Outputs (800x800, shadow removed):       body-idle.webp body-listen.webp body-transmit.webp  shadow.webp

The renders have the floor shadow baked in. The code bobs the body and leaves the shadow on the floor, so the
shadow is cut into its own layer. In idle/listen there is a clean transparent gap above it. In transmit the
lightning overlaps it, so below the cut line we keep only lightning fill (saturated green) and dark outline.
"""
from PIL import Image, ImageFilter

CUT = {'idle': 1362, 'listen': 1392, 'transmit': 1365}
OUT = 800

def keep_lightning(p):
    r, g, b, a = p
    return max(r, g, b) - min(r, g, b) > 110 or max(r, g, b) < 90

def saturated(p):
    return p[3] and max(p[:3]) - min(p[:3]) > 110

for name, cut in CUT.items():
    im = Image.open(f'bot-{name}.webp').convert('RGBA')
    px = im.load()
    # Dark outline pixels count as lightning only if they sit next to lightning fill (the shadow has a dark rim too).
    fill = Image.new('L', im.size)
    fp = fill.load()
    for y in range(cut - 10, im.height):
        for x in range(im.width):
            if saturated(px[x, y]):
                fp[x, y] = 255
    near = fill.filter(ImageFilter.MaxFilter(13)).load()
    for y in range(cut, im.height):
        for x in range(im.width):
            p = px[x, y]
            if p[3] and not (name == 'transmit' and keep_lightning(p) and near[x, y]):
                px[x, y] = (0, 0, 0, 0)
    im.resize((OUT, OUT), Image.LANCZOS).save(f'body-{name}.webp', quality=88, method=6)

shadow = Image.open('bot-idle.webp').convert('RGBA')
sp = shadow.load()
for y in range(CUT['idle']):
    for x in range(shadow.width):
        sp[x, y] = (0, 0, 0, 0)
shadow.crop((0, CUT['idle'], 1600, 1600)).resize((OUT, OUT * (1600 - CUT['idle']) // 1600), Image.LANCZOS).save('shadow.webp', quality=85)
print('ok')
