"""The checks behind /check: what is refused, what is only a warning, and how the sentences read."""
import os
import re

import pytest

from photo_prep import check
from photo_prep.config import HOPELESS_SHARPNESS, IDEAL_HEAD_PIXELS, MIN_HEAD_PIXELS, SOFT_SHARPNESS
from photo_prep.enhancement import finish_tier
from photo_prep import quality_check


def test_a_wall_with_nobody_is_refused(blank_wall):
    result = check(blank_wall)
    assert result['ok'] is False
    assert result['problems'], 'a refusal must say why, so the coordinator knows what to fix'


def test_a_file_that_is_not_a_picture_is_an_error_not_a_verdict():
    with pytest.raises(Exception):
        check(b'this is not an image')


def test_the_thresholds_are_in_a_sensible_order():
    assert 0 < HOPELESS_SHARPNESS < SOFT_SHARPNESS      # refuse before warning
    assert 0 < MIN_HEAD_PIXELS < IDEAL_HEAD_PIXELS      # a floor below the size a card wants


@pytest.mark.parametrize('enlargement, tier', [
    (0.84, 'reduced'), (0.85, 'native'), (1.10, 'native'),
    (1.11, 'enlarged'), (1.80, 'enlarged'), (1.81, 'small'),
])
def test_how_a_photo_is_finished_depends_on_how_much_it_is_enlarged(enlargement, tier):
    assert finish_tier(enlargement) == tier


def test_every_sentence_the_service_says_has_an_arabic_translation():
    """Coordinators read these in the portal, which can be in Arabic; a missing line would show in English."""
    web = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'apps', 'web', 'src', 'lib')
    if not os.path.isdir(web):
        pytest.skip('the web app is not next to this service (running inside the container)')
    table = ''.join(open(os.path.join(web, name), encoding='utf-8').read() for name in ('i18n.tsx', 'i18n-messages.ts'))
    source = open(quality_check.__file__, encoding='utf-8').read()
    sentences = re.findall(r"(?:problems|warnings)\.append\(\s*f?'([^']{25,})'", source)
    assert sentences, 'the test could not find the sentences; update the pattern'
    for sentence in sentences:
        # a number inside the sentence is written {n} / {m} in the translation table
        plain = re.sub(r"\{[^}]*\}", '{x}', sentence)
        keys = [re.sub(r"\{[^}]*\}", '{x}', key) for key in re.findall(r"^\s*'((?:[^'\\]|\\.)*)'\s*:", table, re.M)]
        assert any(plain == key.replace("\\'", "'") for key in keys), f'no Arabic for: {sentence}'
