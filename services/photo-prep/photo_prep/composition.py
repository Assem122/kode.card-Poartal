"""
THE CARD. Places the cut-out on the club's grey at the card's size and in the card's place, and exports the JPEG.
"""

import io

import cv2
import numpy as np
from PIL import Image, ImageFilter
try:
    import ncnn
except ImportError:   # the quality step is optional: without the library cards are made without it
    ncnn = None

from .config import (
    BG,
    EDGE_CLEAN_FROM,
    ENHANCE_FROM,
    HEAD_HEIGHT_FREE,
    HEAD_HEIGHT_SLOPE,
    HEAD_TOP,
    HEAD_WIDTH,
    OUT_H,
    OUT_W,
)
from .enhancement import enhance, finish


def card_scale(head_w: float, top: float, chin) -> float:
    """How much the cut-out is scaled to sit on the card: the head's width is the card's standard
    width, unless a tall head would then fill too much of the frame."""
    scale = (HEAD_WIDTH * OUT_W) / head_w
    # A tall head (a lot of hair, a long face) would fill too much of the frame at that width and
    # crop the body to a collar. The head is held to a share of the frame's height as well, and
    # whichever limit is smaller wins, so such a card shows more of the person.
    if chin is not None and chin > top:
        height = (chin - top) * scale / OUT_H          # crown to chin, as a share of the frame
        if height > HEAD_HEIGHT_FREE:
            # Up to the example's own proportion nothing changes; above it the head is made
            # smaller the taller it is, so a tall head shows more body (and a normal one is not
            # touched, which the first, hard cap did).
            allowed = HEAD_HEIGHT_FREE - HEAD_HEIGHT_SLOPE * (height - HEAD_HEIGHT_FREE)
            scale *= allowed / height
    return scale


def compose(cut: Image.Image, mask, top: float, head_cx: float, scale: float, overall: float):
    """Puts the cut-out on the club's grey at the card's size and in the card's place, and returns the
    JPEG and whether the quality step ran.

    `scale` is the cut-out's own resize; `overall` is the whole way from the original file to the card."""
    size = (max(1, round(cut.width * scale)), max(1, round(cut.height * scale)))
    improved = False
    if ncnn is not None and ENHANCE_FROM > 0 and overall >= ENHANCE_FROM:
        # Enlarged a lot: the quality step first (twice the size, blockiness removed), then down to
        # the size the card needs. The cut-out's edge (alpha) is resized on its own, as before.
        r, g, b, a = cut.split()
        big = enhance(Image.merge('RGB', (r, g, b)), overall > EDGE_CLEAN_FROM).resize(size, Image.LANCZOS)
        cut = Image.merge('RGBA', (*big.split(), a.resize(size, Image.LANCZOS)))
        improved = True
    else:
        cut = cut.resize(size, Image.LANCZOS)
    r, g, b, a = cut.split()
    cut = Image.merge('RGBA', (r, g, b, a.filter(ImageFilter.GaussianBlur(0.5))))

    left = round(OUT_W / 2 - head_cx * scale)
    topo = round(HEAD_TOP * OUT_H - top * scale)

    canvas = Image.new('RGB', (OUT_W, OUT_H), BG)
    # A photo that was itself cut off at the chest leaves a gap under the shoulders once the head
    # is scaled into its place. The body is carried on down to the bottom edge, blurred first, or
    # whatever happened to be on the last row (a line of print on a hoodie) is stretched into
    # stripes down the rest of the frame.
    if mask[-1].any():
        gap = OUT_H - (topo + cut.height)
        if gap > 0:
            # One colour per column from the last 40 rows (the median, so a line of print is
            # ignored), softened sideways, then run on down the frame.
            rows = np.asarray(cut.crop((0, cut.height - 40, cut.width, cut.height)))
            column = np.median(rows, axis=0).astype(np.uint8)[None, :, :]
            column = cv2.GaussianBlur(column, (0, 0), sigmaX=12, sigmaY=0.1)
            tail = Image.fromarray(np.repeat(column, gap, axis=0), 'RGBA')
            extended = Image.new('RGBA', (cut.width, cut.height + gap))
            extended.paste(cut, (0, 0))
            extended.paste(tail, (0, cut.height))
            cut = extended
    canvas.paste(cut, (left, topo), cut)

    canvas = finish(canvas, scale, overall)

    out = io.BytesIO()
    canvas.save(out, 'JPEG', quality=94, subsampling=0, optimize=True)
    return out.getvalue(), improved
