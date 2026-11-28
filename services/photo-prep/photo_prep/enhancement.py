"""
SHARPENING AND ENLARGING. How a photo is finished for its size, and the small network that cleans photos that are enlarged a lot.
"""

import os

import numpy as np
from PIL import Image, ImageFilter
try:
    import ncnn
except ImportError:   # the quality step is optional: without the library cards are made without it
    ncnn = None

from .config import (
    ENHANCE_DIR,
    ENHANCE_LIGHT,
    ENHANCE_PAD,
    ENHANCE_STRONG,
    ENHANCE_TILE,
)


# How a photo is finished, by how much it was enlarged to reach the card (card head width divided by
# the head width in the ORIGINAL file; 456 / head pixels). Each tier is a different amount of
# sharpening, because sharpening cannot add detail and hurts when it is too strong for the picture.
# Measured by shrinking full-size photos to small heads and comparing the card with the one made
# from the full-size file (see DECISIONS.md, 28 Nov 2026).
def finish_tier(overall: float) -> str:
    if overall < 0.85:
        return 'reduced'        # head 540 px or more: shrunk to the card
    if overall <= 1.1:
        return 'native'         # head 415-540 px: close to card size already
    if overall <= 1.8:
        return 'enlarged'       # head 253-415 px
    return 'small'              # head under 253 px: enlarged a lot


def finish(canvas: Image.Image, scale: float, overall: float) -> Image.Image:
    """Sharpening for the tier the photo is in. `scale` is the cut-out's own resize, `overall` is
    the whole way from the original file to the card."""
    tier = finish_tier(overall)
    if tier == 'reduced':
        # Shrinking keeps the detail but leaves a picture a touch flat, as every camera file is at
        # pixel level, so a gentle sharpen restores the crispness a printed card should have.
        return canvas.filter(ImageFilter.UnsharpMask(radius=0.8, percent=int(min(30 + (1 - overall) * 40, 60)), threshold=2))
    if tier == 'native':
        return canvas
    if tier == 'enlarged':
        return canvas.filter(ImageFilter.UnsharpMask(radius=1.4, percent=int(min(55 + (overall - 1) * 45, 110)), threshold=3))
    # Small head: a wider, stronger mask, growing with the enlargement. Stronger again was tried
    # and only made the card less like one made from the full-size photo (halos around the hair).
    return canvas.filter(ImageFilter.UnsharpMask(radius=1.0 + 0.5 * (overall - 1), percent=int(min(60 + 50 * (overall - 1), 250)), threshold=2))


_ENHANCERS = {}


def enhance(img: Image.Image, strong: bool) -> Image.Image:
    """The picture at twice the size, with the blockiness of a small compressed photo taken out.
    Returns it unchanged in size terms only if the network is unavailable (the caller checks)."""
    name = ENHANCE_STRONG if strong else ENHANCE_LIGHT
    if name not in _ENHANCERS:
        net = ncnn.Net()
        net.opt.use_vulkan_compute = False
        net.load_param(os.path.join(ENHANCE_DIR, name + '.param'))
        net.load_model(os.path.join(ENHANCE_DIR, name + '.bin'))
        _ENHANCERS[name] = net
    net = _ENHANCERS[name]
    a = np.asarray(img.convert('RGB'))
    h, w, _ = a.shape
    padded = np.pad(a, ((ENHANCE_PAD, ENHANCE_PAD), (ENHANCE_PAD, ENHANCE_PAD), (0, 0)), mode='edge')
    out = np.zeros((h * 2, w * 2, 3), np.uint8)
    for y in range(0, h, ENHANCE_TILE):
        for x in range(0, w, ENHANCE_TILE):
            y1, x1 = min(y + ENHANCE_TILE, h), min(x + ENHANCE_TILE, w)
            tile = np.ascontiguousarray(padded[y:y1 + 2 * ENHANCE_PAD, x:x1 + 2 * ENHANCE_PAD])
            mat = ncnn.Mat.from_pixels(tile, ncnn.Mat.PixelType.PIXEL_RGB, tile.shape[1], tile.shape[0])
            mat.substract_mean_normalize([0, 0, 0], [1 / 255.0] * 3)
            ex = net.create_extractor()
            ex.input('Input1', mat)
            _, res = ex.extract('Eltwise4')
            res = np.clip(np.array(res).transpose(1, 2, 0) * 255.0 + 0.5, 0, 255).astype(np.uint8)
            out[y * 2:y1 * 2, x * 2:x1 * 2] = res[:(y1 - y) * 2, :(x1 - x) * 2]
    return Image.fromarray(out, 'RGB')
