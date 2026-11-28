"""
READING THE PHOTO. Turns the uploaded bytes into one standard picture (RGB, upright).
"""

import io

from PIL import Image, ImageOps

from .config import (
    MAX_INPUT_PIXELS,
)


def load(data: bytes) -> Image.Image:
    img = Image.open(io.BytesIO(data))
    img.verify()
    img = Image.open(io.BytesIO(data))
    if img.width * img.height > MAX_INPUT_PIXELS:
        raise ValueError('That image is too large to process.')
    # A phone records a portrait as a sideways picture plus a rotation flag. The portal already
    # applies it on upload, but this service must not depend on that.
    return ImageOps.exif_transpose(img).convert('RGB')
