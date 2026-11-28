"""
FINDING THE FACE AND SIZING THE HEAD. Face boxes, the working copy the cut-out is done on, and the head measured on the cut-out.
"""

import math

import cv2
import numpy as np
from PIL import Image

from .config import (
    CROWN_ABOVE_FACE,
    DETECT_SIDE,
    HEAD_PER_FACE,
    WORK_MAX_PIXELS,
)


CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')


def faces_in(img: Image.Image):
    """Faces as boxes in the ORIGINAL picture's pixels, plus the grey picture they were found in.

    The detector's settings were tuned on pictures about 1280 pixels tall, so a bigger photo is
    shrunk to that size for detection and the boxes are scaled back. The grey picture is returned
    at that detection size too, because blur is measured on it: the same sharp photo reads as
    blurrier the more pixels it has, so it has to be judged at one fixed size.
    """
    s = min(1.0, DETECT_SIDE / max(img.size))
    small = img if s == 1.0 else img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)
    grey = cv2.cvtColor(np.asarray(small), cv2.COLOR_RGB2GRAY)
    found = sorted(CASCADE.detectMultiScale(grey, 1.1, 6, minSize=(40, 40)), key=lambda f: -f[2] * f[3])
    if len(found) > 1:
        # The detector finds the same person twice often enough, on a collar or a patterned
        # shirt, that counting raw boxes would refuse good photos. A second person is only
        # believed when the box is a comparable size and does not sit on top of the first.
        main = found[0]
        found = [main] + [f for f in found[1:] if f[2] >= main[2] * 0.6 and not overlaps(main, f) and not below(main, f)]
    return [tuple(int(round(float(v) / s)) for v in f) for f in found], grey


def below(a, b) -> bool:
    """True when b sits under a and in the same column: a collar or a hand, not a second person,
    who would be standing beside them rather than inside their own chest."""
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    column = max(0, min(ax + aw, bx + bw) - max(ax, bx)) > 0.4 * min(aw, bw)
    return column and by > ay + ah * 0.6


def overlaps(a, b) -> bool:
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    x = max(0, min(ax + aw, bx + bw) - max(ax, bx))
    y = max(0, min(ay + ah, by + bh) - max(ay, by))
    return x * y > 0.3 * min(aw * ah, bw * bh)


def working_copy(img: Image.Image, face):
    """The picture the cut-out is done on, and what is needed to map back to the original.

    With a face found, the original is first cropped to the part that can reach the card: the card
    shows about two head-widths across and two and a half down from the crown, so the crop is a
    little more than that, around the head. Cropping first is what makes a full-length photo work
    (the legs are never cut out) and what keeps a small head in a big photo sharp (the working
    copy is not shrunk to fit the whole body in). Then, if it is still large, it is scaled down.

    Returns (working image, scale from original to working, the face box in working pixels or None).
    """
    x0, y0, x1, y1 = 0, 0, img.width, img.height
    if face is not None:
        x, y, w, h = face
        head = HEAD_PER_FACE * w
        crown = y - CROWN_ABOVE_FACE * h
        x0, x1 = max(0, int(x + w / 2 - 1.6 * head)), min(img.width, int(x + w / 2 + 1.6 * head))
        y0, y1 = max(0, int(crown - 0.5 * head)), min(img.height, int(crown + 2.7 * head))
    crop = img.crop((x0, y0, x1, y1))
    s = min(1.0, math.sqrt(WORK_MAX_PIXELS / (crop.width * crop.height)))
    if s < 1.0:
        crop = crop.resize((max(1, round(crop.width * s)), max(1, round(crop.height * s))), Image.LANCZOS)
    mapped = None if face is None else tuple(int(round(v * s)) for v in ((face[0] - x0), (face[1] - y0), face[2], face[3]))
    return crop, s, mapped


def face_from_shape(mask):
    """A stand-in face box, read from the cut-out, for a photo where the detector found no face
    (a head turned a little, glasses, hard light). Built from the proportions measured on real
    photos, so the brightness can still be set; the portal says so to HR."""
    top, _, head_w, cx = head_of(mask)
    return (int(cx - head_w / 2), int(top + CROWN_ABOVE_FACE * head_w), int(head_w), int(head_w))


def head_of(mask):
    """Where the head is, read from the cut-out shape rather than from a face model."""
    rows = np.where(mask.any(axis=1))[0]
    if not len(rows):
        raise ValueError('Nobody could be separated from the background in that photo.')
    top, bottom = int(rows.min()), int(rows.max())
    band = mask[top:top + max(1, int((bottom - top) * 0.25))]
    widest = int(band.sum(axis=1).argmax())
    xs = np.where(band[widest])[0]
    return top, bottom, int(xs.max() - xs.min() + 1), float((xs.max() + xs.min()) / 2)
