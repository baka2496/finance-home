"""Black-background version of the cream 'Fg' app icon, for dark mode.
Usage: py scripts/make_dark_app_icon.py frontend/public/finance-home-fg-icon-1024.png frontend/public/finance-home-fg-icon-dark-1024.png frontend/public/finance-home-fg-icon-dark-192.png

The cream background (#f8f5f0) is uniform apart from faint grain, so the 'g' is cut out with a soft
mask on its distance from the cream (grain stays background), soft edges have the cream blend undone,
and pixels lighter than the cream (a white sharpening rim around the strokes) count as background.
"""
import sys
from PIL import Image
import numpy as np

src_path, out_1024, out_192 = sys.argv[1:4]
src = Image.open(src_path).convert("RGB")
a = np.asarray(src).astype(np.float64)
bg = np.array([248.0, 245.0, 240.0])
d = np.abs(a - bg).max(axis=2)
alpha = np.clip((d - 8) / (48 - 8), 0, 1)
alpha[a.mean(axis=2) >= bg.mean() - 2] = 0
alpha = alpha[..., None]
safe = np.where(alpha > 1e-6, alpha, 1)
fg = np.clip((a - (1 - alpha) * bg) / safe, 0, 255)
dark_bg = np.array([13.0, 13.0, 14.0])  # dark theme canvas #0d0d0e
img = Image.fromarray((fg * alpha + dark_bg * (1 - alpha) + 0.5).astype(np.uint8), "RGB")
img.save(out_1024, optimize=True)
img.resize((192, 192), Image.LANCZOS).save(out_192, optimize=True)
print("corner", img.getpixel((0, 0)))
