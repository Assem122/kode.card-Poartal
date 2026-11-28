"""
THE ORDER OF THE WORK. `check` (look, never change) and `prepare` (make the card photo), calling the other modules in the order the owner's finished example was made.
"""

import numpy as np

from .config import (
    CARD_BG_LUMA,
    EDGE_BAND,
    EDGE_CLEAN_FROM,
    HEAD_PER_FACE,
    HEAD_WIDTH,
    OUT_H,
    OUT_W,
    PALE_WALL_MARGIN,
)
from .composition import card_scale, compose
from .enhancement import finish_tier
from .face_detection import face_from_shape, faces_in, head_of, working_copy
from .image_io import load
from .lighting import dehaze, expose, lift_need, person_black
from .quality_check import inspect
from .segmentation import coarse_mask, subject_mask


def prepare(data: bytes):
    """The card photo made from the photo's bytes: (JPEG bytes, what was decided about it)."""
    img = load(data)
    faces, _ = faces_in(img)
    work, s, wface = working_copy(img, faces[0] if len(faces) else None)
    # Who is in the picture, before anything is lightened: the photo's own black comes from the
    # person's pixels, and a missing face is read from their shape. If nobody is there at all, this
    # is where the photo is refused.
    rough = coarse_mask(work)
    if wface is None:
        wface = face_from_shape(rough)
    # How light the wall was, measured before any tone work changes it.
    grey = (np.asarray(work).astype(np.float64) * [0.299, 0.587, 0.114]).sum(axis=2)
    pale_wall = bool((~rough).any() and float(np.median(grey[~rough])) > CARD_BG_LUMA + PALE_WALL_MARGIN)
    work = dehaze(work, rough, wface)
    need = lift_need(work, wface, rough)
    work, gammas = expose(work, wface, person_black(work, rough), need)
    # The edge clean-up is for a wall LIGHTER than the card's grey: its light then shows as a pale
    # fringe round the hair (a wall that was darker or the same grey leaves nothing visible, and the
    # clean-up would only cost real hair detail). The smoothing of the matte on top of it is further
    # limited to photos enlarged a lot, whose matte is coarse; a photo with enough pixels has a good
    # edge of its own.
    head_here = HEAD_PER_FACE * wface[2] if wface is not None else work.width * 0.3
    coarse = HEAD_WIDTH * OUT_W / max(1.0, head_here / s) > EDGE_CLEAN_FROM
    cut, mask = subject_mask(work, max(3, round(EDGE_BAND * head_here)) if pale_wall else 0, coarse, solid=True, face=wface)
    top, bottom, head_w, head_cx = head_of(mask)
    chin = None if wface is None else wface[1] + wface[3]
    scale = card_scale(head_w, top, chin)
    # From the original file to the card, the whole way. Below 1 means the card is made from more
    # detail than it can show, which is the good case.
    overall = scale * s
    jpeg, improved = compose(cut, mask, top, head_cx, scale, overall)
    return jpeg, {'headWidth': round(head_w / s), 'gamma': gammas[0], 'faceGamma': gammas[1], 'lightNeeded': round(need, 2), 'tier': finish_tier(overall), 'improved': improved, 'scale': round(overall, 3),
                  'enlarged': overall > 1, 'width': OUT_W, 'height': OUT_H,
                  'sourceWidth': img.width, 'sourceHeight': img.height}


def check(data: bytes) -> dict:
    """Whether a correct card can be made from the photo, and what to tell the coordinator: the
    answer of /check. The photo is not changed."""
    return inspect(load(data))
