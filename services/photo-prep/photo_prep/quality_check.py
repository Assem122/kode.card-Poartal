"""
IS THIS PHOTO GOOD ENOUGH? The checks behind /check: what makes a card impossible (problems) and what only deserves a word to HR (warnings).
"""

import cv2
import numpy as np
from PIL import Image

from .config import (
    HOPELESS_SHARPNESS,
    IDEAL_HEAD_PIXELS,
    MAX_BACKGROUND_CLUTTER,
    MIN_BODY_BELOW_CHIN,
    MIN_HEAD_PIXELS,
    SOFT_SHARPNESS,
)
from .enhancement import finish_tier
from .face_detection import faces_in, head_of, working_copy
from .segmentation import coarse_mask


def background_clutter(img: Image.Image, mask) -> float:
    """The share of the background that is edges, 0 for a plain wall. The area next to the person
    is left out (their outline and any blur or glow there are not background)."""
    grey = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(grey, 60, 160) > 0
    behind = cv2.erode((~mask).astype(np.uint8), np.ones((25, 25), np.uint8)) > 0
    return float(edges[behind].mean()) if behind.any() else 0.0


def inspect(img: Image.Image):
    """Can a correct card be made from this photo? Never changes it.

    A photo is refused only when the card would come out wrong: nobody can be picked out of it,
    there is more than one person, the top of the head is cut off, the head has too few pixels in
    the original to print, or it is too blurred to rescue. Everything else that is merely less than
    ideal is a warning for HR, and the card is still made as well as it can be.
    """
    faces, grey = faces_in(img)
    problems, warnings = [], []
    metrics = {'width': img.width, 'height': img.height}

    if len(faces) > 1:
        problems.append('More than one person is in that photo. Use a photo of the employee on their own.')
    face = faces[0] if len(faces) else None

    sharpness = float(cv2.Laplacian(grey, cv2.CV_64F).var())
    metrics['sharpness'] = round(sharpness, 1)
    if sharpness < HOPELESS_SHARPNESS:
        problems.append('That photo is too blurry to print. Hold the camera still and take it again.')
    elif sharpness < SOFT_SHARPNESS:
        warnings.append('That photo is a little soft, so the card may look slightly less sharp than usual.')

    if face is not None:
        metrics['faceWidth'] = face[2]
        metrics['faceFraction'] = round(face[2] / img.width, 4)
        if face[0] <= 1 or face[0] + face[2] >= img.width - 1:
            warnings.append('The head is very close to the side of that photo. Leave some space around the head.')
    else:
        warnings.append('The face could not be found automatically, so the brightness is a best guess. Check the photo before approving.')

    work, s, wface = working_copy(img, face)
    mask = coarse_mask(work)
    if mask.mean() < 0.02:
        problems.append('Nobody could be picked out from the background in that photo. Use a photo of the employee, face-on, in good light.')
        return {'ok': False, 'problems': problems, 'warnings': warnings, 'metrics': metrics}

    # A photo taken in the middle of a room (ceiling beams, doors, windows, furniture behind the
    # person) is a snapshot, not an ID photo. The cut-out can usually still separate them, but the
    # result is the wrong picture for a card and it is cheaper to ask for another than to guess.
    # A plain wall, even a lit or marked one, has almost no edges; a room has many.
    clutter = background_clutter(work, mask)
    metrics['backgroundClutter'] = round(clutter, 4)
    if clutter > MAX_BACKGROUND_CLUTTER:
        problems.append('The background of that photo is a busy room (ceiling, doors, furniture). Take it again in front of a plain wall.')

    top, bottom, head_w, _ = head_of(mask)
    # Measured in the ORIGINAL's pixels: that is the detail the card has to be made from.
    head_px = head_w / s
    metrics['headWidth'] = round(head_px)
    if head_px < MIN_HEAD_PIXELS:
        problems.append('That photo does not have enough detail to print a card from. Take it again from closer, or send the full-size file rather than a copy sent through chat.')
    elif finish_tier(IDEAL_HEAD_PIXELS / head_px) == 'small':
        warnings.append(f'The head in that photo is small ({round(head_px)} pixels wide, a card needs about {IDEAL_HEAD_PIXELS}), so the card is cleaned up automatically but will still be softer than usual. For the best card, send the original file from the phone camera, not a copy sent through chat.')
    elif head_px < IDEAL_HEAD_PIXELS:
        warnings.append('The photo will be enlarged to fit the card, so it may look a little soft in print.')

    # The crown touching the top edge means the head itself is cut off, which no card can hide.
    edge = mask[:2].any(axis=0)
    if edge.sum() > 0.3 * head_w:
        problems.append('The top of the head is cut off in that photo. Leave some space above the head.')

    # A face with nothing under the chin (the photo ends at the neck) cannot be made into a card:
    # the shoulders would have to be invented, and what the service can do instead is smear the
    # neck down the frame. The body is measured below the face in head-widths.
    if wface is not None:
        below = (bottom - (wface[1] + wface[3])) / max(1, head_w)
        metrics['bodyBelowChin'] = round(float(below), 2)
        if below < MIN_BODY_BELOW_CHIN:
            problems.append('The shoulders are not in that photo, only the face. Take it again from further away so the head and shoulders show.')

    if wface is not None:
        crown = (wface[1] - top) / wface[3]
        metrics['crownRatio'] = round(float(crown), 3)
        # A cap or a hood puts a lot of shape above the face. So does a tall hairstyle, which is
        # why this is said to HR rather than used to refuse the photo.
        if crown > 0.38:
            warnings.append('There may be a cap, a hood or something else on the head. Check before approving.')

    return {'ok': not problems, 'problems': problems, 'warnings': warnings, 'metrics': metrics}
