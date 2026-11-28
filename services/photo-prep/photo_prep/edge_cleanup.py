"""
CLEANING THE CUT-OUT'S EDGES. The fringe of old wall round the hair, hair that came out see-through, and the grey strip beside the face.
"""

import cv2
import numpy as np
from PIL import Image

from .config import (
    EDGE_ALPHA_HIGH,
    EDGE_ALPHA_LOW,
    EDGE_MARGIN,
    NEUTRAL_DOWN,
    NEUTRAL_UP,
    SOLID_FROM,
    SOLID_FULL,
    TEMPLE_PULL,
)


def clean_edge(cut: Image.Image, band: int, smooth: bool = False, photo: Image.Image = None) -> Image.Image:
    """Take the old background's light out of the cut-out's edge.

    Hair, a collar and an ear are cut out with partial transparency, and the colour of those edge
    pixels is a mix of the person and the wall they stood in front of. Over a grey card that mix
    shows as a pale, speckled fringe, and a bright spot where the wall showed through a curl. The
    edge is rebuilt from the person's own colour just inside it: each edge pixel that is lighter
    than that is given the inside colour (the transparency is kept, so thin hair stays thin).
    Darker edge pixels are real detail and are left alone."""
    rgba = np.asarray(cut).copy()
    alpha = rgba[:, :, 3]
    solid = alpha > 128
    depth = cv2.distanceTransform(solid.astype(np.uint8), cv2.DIST_L2, 3)
    inside = solid & (depth > band)
    edge = (alpha > 0) & ~inside
    if not inside.any() or not edge.any():
        return cut
    rgb = np.ascontiguousarray(rgba[:, :, :3])
    # Inside colour carried outward over the edge band (and the partly transparent fringe).
    filled = cv2.inpaint(rgb, edge.astype(np.uint8) * 255, 3, cv2.INPAINT_TELEA)
    light_now = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)[:, :, 0].astype(np.int16)
    light_in = cv2.cvtColor(filled, cv2.COLOR_RGB2LAB)[:, :, 0].astype(np.int16)
    contaminated = edge & (light_now > light_in + EDGE_MARGIN)
    rgba[:, :, :3][contaminated] = filled[contaminated]
    # The matte's soft outer fringe is mostly wall. It is smoothed (the stair-steps of a small
    # photo's pixels) and its faint outer part is cut off, so what is left over the card is the
    # person's edge and not a grey haze around it.
    if photo is not None:
        alpha = solidify(rgba, np.asarray(photo), band)
        rgba[:, :, 3] = alpha
    if not smooth:
        return Image.fromarray(rgba, 'RGBA')
    soft = cv2.GaussianBlur(alpha.astype(np.float32), (0, 0), max(0.8, band / 5.0))
    rgba[:, :, 3] = np.clip((soft - EDGE_ALPHA_LOW) / (EDGE_ALPHA_HIGH - EDGE_ALPHA_LOW) * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA')


def solidify(rgba, photo, band: int):
    """Make dark hair solid. Thin hair at the temples and sideburns is only partly covered by the
    matte, so the card's grey shows through it and the hair turns into a grey ghost beside the face.
    Against a light wall that is certain to be wrong: a pixel far darker than the wall cannot be
    wall, so near the head it is made fully opaque however little the matte gave it. Returns the new
    alpha."""
    alpha = rgba[:, :, 3]
    solid = alpha > 128
    light = cv2.cvtColor(np.ascontiguousarray(photo), cv2.COLOR_RGB2LAB)[:, :, 0].astype(np.float32)
    wall = float(np.median(light[alpha == 0])) if (alpha == 0).any() else 255.0
    darker = (wall - light) / 255.0 * 100.0                      # how much darker than the wall, 0-100 scale
    sure = np.clip((darker - SOLID_FROM) / (SOLID_FULL - SOLID_FROM), 0.0, 1.0)
    near = cv2.dilate(solid.astype(np.uint8), np.ones((4 * band + 1, 4 * band + 1), np.uint8)) > 0
    return np.maximum(alpha, (sure * 255.0 * near).astype(np.uint8))


def darken_temples(cut: Image.Image, face) -> Image.Image:
    """Give the hair beside the face its own colour. At the temples and sideburns the hair is thin,
    so in a small photo it is a mix of hair and wall, and it shows as a grey streak running down the
    side of the face where the hair is really black. In that strip (beside the face, down to the
    top of the ear) anything lighter than the hair on top of the head is pulled most of the way
    back to it. The reference is the person's own hair, so grey or light hair stays grey or light."""
    rgba = np.asarray(cut).copy()
    alpha = rgba[:, :, 3]
    solid = alpha > 128
    rows = np.where(solid.any(axis=1))[0]
    if not len(rows) or face is None:
        return cut
    top = int(rows.min())
    x, y, w, h = (int(v) for v in face)
    lab = cv2.cvtColor(np.ascontiguousarray(rgba[:, :, :3]), cv2.COLOR_RGB2LAB).astype(np.float32)
    crown = lab[top:top + max(2, int(0.25 * h)), :, 0][solid[top:top + max(2, int(0.25 * h))]]
    if crown.size < 50:
        return cut
    hair = float(np.percentile(crown, 40))
    if hair > 110:                      # light hair (0-255 scale, about L 43): nothing to restore
        return cut
    strip = np.zeros(alpha.shape, np.float32)
    bottom = min(alpha.shape[0], y + int(0.45 * h))
    strip[top:bottom, :max(0, x + int(0.08 * w))] = 1.0
    strip[top:bottom, min(alpha.shape[1], x + int(0.92 * w)):] = 1.0
    # Soft edges to the strip, so no straight line shows where it stops.
    k = int(0.25 * h) | 1
    strip = cv2.GaussianBlur(strip, (k, k), 0.1 * h)
    # Only pixels that are hair-coloured: grey-ish. Skin (an ear, a temple) is far more colourful
    # and is not touched.
    chroma = np.hypot(lab[:, :, 1] - 128, lab[:, :, 2] - 128)
    neutral = np.clip((NEUTRAL_UP - chroma) / (NEUTRAL_UP - NEUTRAL_DOWN), 0.0, 1.0)
    weight = strip * neutral * (alpha > 0) * (lab[:, :, 0] > hair + 6) * TEMPLE_PULL
    if not (weight > 0.01).any():
        return cut
    lab[:, :, 0] = lab[:, :, 0] + (hair - lab[:, :, 0]) * weight
    rgba[:, :, :3] = cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)
    return Image.fromarray(rgba, 'RGBA')
