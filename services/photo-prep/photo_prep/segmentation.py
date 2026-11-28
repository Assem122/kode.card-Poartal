"""
SEPARATING THE PERSON FROM THE BACKGROUND. The U2-Net model and the person mask made from it (with alpha matting).
"""

import os

import numpy as np
from PIL import Image
from rembg import new_session, remove

from .edge_cleanup import clean_edge, darken_temples


SESSION = new_session(os.environ.get('PHOTO_PREP_MODEL', 'u2net'))


def coarse_mask(img: Image.Image):
    """Who is in the picture, quickly: no edge refinement. Enough to measure a head and to know
    whether anybody is there; the card itself is cut out with `subject_mask`."""
    return np.asarray(remove(img, session=SESSION, only_mask=True, post_process_mask=True)) > 128


def subject_mask(img: Image.Image, band: int = 0, smooth: bool = False, solid: bool = False, face=None):
    # Alpha matting costs a second or so and is worth it on hair: without it the old background
    # survives as a bright rim around the head once the person is put on the grey.
    cut = remove(img, session=SESSION, post_process_mask=True, alpha_matting=True,
                 alpha_matting_foreground_threshold=240, alpha_matting_background_threshold=15,
                 alpha_matting_erode_size=8)
    mask = np.asarray(cut.split()[-1]) > 128
    cleaned = clean_edge(cut, band, smooth, img if solid else None) if band else cut
    if band and solid:
        cleaned = darken_temples(cleaned, face)
    return cleaned, mask
