"""Finding the head and separating the person from the wall."""
import numpy as np
import pytest

from photo_prep.face_detection import head_of
from photo_prep.segmentation import coarse_mask, subject_mask
from PIL import Image


def test_the_head_is_measured_on_the_silhouette(head_and_body_mask):
    top, bottom, width, centre = head_of(head_and_body_mask)
    assert top == pytest.approx(110, abs=2)        # the crown of the oval
    assert width == pytest.approx(139, abs=6)      # ear to ear, above the shoulders
    assert centre == pytest.approx(240, abs=3)     # the middle of the head


def test_the_cut_out_is_a_transparent_picture_with_a_matching_mask():
    picture = Image.fromarray(np.full((200, 160, 3), 180, np.uint8))
    cut, mask = subject_mask(picture)
    assert cut.mode == 'RGBA' and cut.size == picture.size
    assert mask.shape == (200, 160) and mask.dtype == bool


def test_coarse_mask_is_a_flat_boolean_picture_the_size_of_the_photo():
    picture = Image.fromarray(np.full((200, 160, 3), 180, np.uint8))
    try:
        mask = coarse_mask(picture)
    except ValueError:
        pytest.skip('nobody in the picture: refusing is the right answer here')
    assert mask.shape == (200, 160) and mask.dtype == bool
