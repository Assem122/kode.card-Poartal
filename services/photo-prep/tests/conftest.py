"""Shared set-up for the photo-prep tests.

Run them from services/photo-prep:   python -m pytest tests

They use pictures made on the spot (no photo of a real person is kept in the repository). To also
run the checks on a real photo, point PHOTO_PREP_SAMPLE at a JPG or PNG of one person, head and
shoulders, in front of a plain wall.
"""
import io
import os
import sys

import numpy as np
import pytest
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def to_bytes(array: np.ndarray, fmt: str = 'PNG') -> bytes:
    out = io.BytesIO()
    Image.fromarray(array).save(out, fmt)
    return out.getvalue()


@pytest.fixture
def blank_wall() -> bytes:
    """A plain light wall with nobody in front of it."""
    return to_bytes(np.full((600, 480, 3), 200, np.uint8))


@pytest.fixture
def head_and_body_mask() -> np.ndarray:
    """A person's silhouette: an oval head (139 px wide) on a body that runs off the bottom."""
    mask = np.zeros((600, 480), bool)
    rows, cols = np.ogrid[:600, :480]
    mask |= ((rows - 200) / 90.0) ** 2 + ((cols - 240) / 70.0) ** 2 < 1
    mask[290:, :] = True
    return mask


@pytest.fixture
def sample_photo():
    path = os.environ.get('PHOTO_PREP_SAMPLE')
    if not path or not os.path.exists(path):
        pytest.skip('set PHOTO_PREP_SAMPLE to a photo of one person to run this test')
    with open(path, 'rb') as handle:
        return handle.read()
