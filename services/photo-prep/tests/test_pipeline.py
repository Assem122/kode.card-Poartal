"""The two jobs end to end: check() and prepare()."""
import io

import numpy as np
from PIL import Image

import photo_prep
from photo_prep.config import OUT_H, OUT_W
from photo_prep.enhancement import enhance


def test_the_package_offers_exactly_the_two_jobs():
    assert set(photo_prep.__all__) == {'check', 'prepare'}


def test_a_real_photo_becomes_a_card_photo_of_the_standard_size(sample_photo):
    jpeg, meta = photo_prep.prepare(sample_photo)
    card = Image.open(io.BytesIO(jpeg))
    assert card.format == 'JPEG' and card.size == (OUT_W, OUT_H)
    for key in ('headWidth', 'tier', 'scale', 'improved', 'width', 'height', 'sourceWidth', 'sourceHeight'):
        assert key in meta
    assert meta['tier'] in ('reduced', 'native', 'enlarged', 'small')


def test_check_does_not_change_the_answer_between_two_calls(sample_photo):
    first, second = photo_prep.check(sample_photo), photo_prep.check(sample_photo)
    assert first['ok'] == second['ok'] and first['problems'] == second['problems']


def test_the_quality_step_doubles_the_size_and_keeps_the_colours():
    rng = np.random.default_rng(1)
    picture = Image.fromarray((rng.random((64, 48, 3)) * 40 + 100).astype(np.uint8))
    try:
        bigger = enhance(picture, strong=False)
    except Exception as error:   # the network files or the library are missing
        import pytest
        pytest.skip(f'the quality step is not available here: {error}')
    assert bigger.size == (96, 128)
    assert abs(np.asarray(bigger, float).mean() - np.asarray(picture, float).mean()) < 4   # same overall colour
