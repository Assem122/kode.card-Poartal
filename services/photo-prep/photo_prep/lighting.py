"""
LIGHT, SHADOW AND COLOUR. Haze removal, how much a photo needs lifting, the brightness of the face, and the colour work (LAB only, never R/G/B).
"""

import cv2
import numpy as np
from PIL import Image

from .config import (
    BLACK_EASE,
    BLACK_PERCENTILE,
    FACE_CHROMA_GAIN,
    FACE_HAZE_SPARED,
    FACE_LUMA,
    GLOBAL_GAMMA_MIN,
    HUE_TOLERANCE,
    MAX_BLACK,
    MAX_GAMMA,
    MAX_HAZE,
    MAX_HUE_TURN,
    MIN_LOCAL_GAMMA,
    NEED_FULL,
    NEED_NONE,
    OVEREXPOSED,
    SHADOW_DEEPEN,
    SHADOW_KNEE,
    SKIN_CHROMA,
    SKIN_HUE,
    SKIN_KNEE,
    SKIN_ONLY_BELOW,
    STRENGTH_MIN,
    TARGET_BLACK,
    VIBRANCE_BASE,
    VIBRANCE_EXTRA,
    VIBRANCE_FULL,
)


def face_luma(img: Image.Image, face) -> float:
    """How bright the middle of the face is, 0-255. The patch is the centre third of the face box,
    which is cheek and forehead rather than eyes, hair or the edge of the jaw."""
    x, y, w, h = (int(v) for v in face)
    cx, cy = x + w // 2, y + h // 2
    patch = np.asarray(img).astype(np.float64)[max(0, cy - h // 6):cy + h // 6, max(0, cx - w // 6):cx + w // 6]
    if not patch.size:
        return 0.0
    return float((patch * [0.299, 0.587, 0.114]).sum(axis=2).mean())


def tone(arr, gamma: float, black: float, local=None, weight=1.0, strength: float = 1.0, skin=None):
    """The card's tone curve, applied to an RGB array. Returns an RGB array.

    Three things are done, all in LAB so that colour is not dragged around by brightness:

    1. A gamma on lightness that KEEPS THE PHOTO'S OWN BLACK. A plain gamma lifts everything, the
       darkest hair and shadows included, and that is what made the first cards look milky and flat:
       black hair came out grey. Here the darkest part of the person (`black`, 0-1) stays where it
       is, and the brightening fades in above it.
    2. A second gamma, `local`, that is applied through `weight` (1 inside the face, fading to 0
       outside it). A face that is dark because the person stood in front of a bright wall needs a
       lot more light than their shirt or their hair, and no single curve can give the face that
       and leave the rest alone. The owner's own finished example did exactly this: face 20 points
       lighter than the photo, hair 10 darker, shirt 7 lighter.
    3. A vibrance boost on colour, bigger for muted colours (skin, dark hair) than for saturated
       ones (an orange shirt, which has no room left). Brightening alone costs colour.
    """
    lab = cv2.cvtColor(arr, cv2.COLOR_RGB2LAB)
    lightness = lab[:, :, 0].astype(np.float32) / 255.0
    if local is None:
        exponent, floor = gamma, black
    else:
        # In the face the photo's black is let go: a shadow under the chin is shadow, not hair, and
        # holding it down while its surroundings come up leaves a blotchy stencil.
        exponent, floor = gamma * np.power(local, weight), black * (1.0 - weight)
    # Eased in from the black rather than switched on at it: a curve that starts brightening at
    # a hard edge posterises everything that sits just above that edge.
    ease = np.clip((lightness - floor) / BLACK_EASE, 0.0, 1.0)
    ease = ease * ease * (3.0 - 2.0 * ease)
    curved = lightness + ease * (np.power(lightness, exponent) - lightness)
    # Then the shadows are pressed back down a little. Brightening a dark photo lifts its hair and
    # clothing as well as its face, and a card whose darks are grey looks flat and cheap; the
    # owner's example keeps them close to black. The face is spared most of it.
    low = np.clip(curved / SHADOW_KNEE, 0.0, 1.0)
    low = low * low * (3.0 - 2.0 * low)
    spared = 1.0 if local is None else 1.0 - 0.9 * weight
    curved = np.power(np.clip(curved, 0.0, 1.0), 1.0 + SHADOW_DEEPEN * strength * (1.0 - low) * spared)
    lab[:, :, 0] = np.clip(curved * 255.0, 0, 255).astype(np.uint8)
    a = lab[:, :, 1].astype(np.float32) - 128
    c = lab[:, :, 2].astype(np.float32) - 128
    chroma = np.hypot(a, c)
    boost = 1.0 + strength * (VIBRANCE_BASE - 1.0 + VIBRANCE_EXTRA * (1.0 - np.clip(chroma / VIBRANCE_FULL, 0.0, 1.0)))
    a, c = a * boost, c * boost
    if skin is not None and local is not None:
        # Skin colour, on the face only (through the same weight): turned toward red if the photo's
        # light left it yellow-green, and given back the colour the lift took out of it.
        turn, gain = skin
        # Only what is skin-coloured: the ellipse also takes in a collar, and an orange shirt is far
        # more colourful than any skin, so colour above SKIN_ONLY_BELOW fades out of this step.
        weight = weight * np.clip((SKIN_ONLY_BELOW + 12.0 - np.hypot(a, c)) / 12.0, 0.0, 1.0)
        angle = np.radians(turn) * weight
        sin, cos = np.sin(angle), np.cos(angle)
        scale = 1.0 + gain * weight
        a, c = (a * cos - c * sin) * scale, (a * sin + c * cos) * scale
        # Skin that is already colourful (a bright forehead, a flushed cheek) is held back above a
        # knee so the face is evenly coloured rather than orange in the lights.
        rich = np.hypot(a, c)
        over = np.maximum(rich - SKIN_KNEE, 0.0)
        hold = (rich - 0.7 * over * weight) / np.maximum(rich, 1e-3)
        a, c = a * hold, c * hold
    lab[:, :, 1] = np.clip(a + 128, 0, 255).astype(np.uint8)
    lab[:, :, 2] = np.clip(c + 128, 0, 255).astype(np.uint8)
    return cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)


def dehaze(img: Image.Image, mask, face=None) -> Image.Image:
    """Put the photo's black back where it belongs. A photo taken into a bright window or wall has
    a veil of light over it: its darkest hair is grey, not black, and everything is a little milky.
    The person's own darkest 1 % tells how much (a clean photo's is near 0; the owner's example is
    10 on the 0-100 scale), and that much is taken off the bottom and the scale stretched back
    to fill. Photos with true blacks are not touched."""
    lab = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2LAB)
    pixels = lab[:, :, 0][mask].astype(np.float32) / 255.0
    if not pixels.size:
        return img
    shift = float(np.clip(np.percentile(pixels, 1) - TARGET_BLACK, 0.0, MAX_HAZE))
    if shift < 0.01:
        return img
    lightness = lab[:, :, 0].astype(np.float32) / 255.0
    amount = shift
    if face is not None:
        # The veil is taken off hair and clothes, not (mostly) off the face: darkening the face
        # makes the lighting step brighten it back harder, and that amplifies the stubble and
        # the shadow under the jaw into a rough, dirty-looking skin.
        amount = shift * (1.0 - FACE_HAZE_SPARED * face_weight(img.size, face))
    lab[:, :, 0] = np.clip((lightness - amount) / (1.0 - amount) * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(cv2.cvtColor(lab, cv2.COLOR_LAB2RGB))


def person_black(img: Image.Image, mask) -> float:
    """How dark the darkest part of the person is, 0-1 on the LAB lightness scale. A low
    percentile rather than the minimum, so one stray dark pixel cannot set it."""
    lightness = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2LAB)[:, :, 0].astype(np.float32) / 255.0
    pixels = lightness[mask]
    if not pixels.size:
        return 0.0
    return float(min(max(np.percentile(pixels, BLACK_PERCENTILE), 0.0), MAX_BLACK))


def lift_need(img: Image.Image, face, mask) -> float:
    """How much this photo needs lighting, 0 (none) to 1 (as much as the standard asks for).

    A face's brightness alone cannot say: a dark complexion in good light and a pale one against a
    bright window can have the same number. What does say is the face compared with what is behind
    it. A person lit from the front is not much darker than their wall; a person with their back to
    a window is far darker. The two ends were measured on real photos: the owner's orange-shirt
    photo (face 0.44 of its wall, needs the full lift) and the finished example (0.78, needs none).
    """
    grey = (np.asarray(img).astype(np.float64) * [0.299, 0.587, 0.114]).sum(axis=2)
    behind = grey[~mask]
    if face is None or behind.size < 100:
        return 1.0
    ratio = face_luma(img, face) / max(1.0, float(np.median(behind)))
    return float(np.clip((NEED_NONE - ratio) / (NEED_NONE - NEED_FULL), 0.0, 1.0))


def face_weight(size, face):
    """1 over the face and neck, fading to 0 around them, as an array the size of the picture.
    A tall ellipse from just under the hairline to the collar, edged softly so that no line shows
    where the face stops being lit more than the rest."""
    width, height = size
    x, y, w, h = (float(v) for v in face)
    ys, xs = np.mgrid[0:height, 0:width].astype(np.float32)
    inside = ((xs - (x + w / 2)) / (0.62 * w)) ** 2 + ((ys - (y + 0.85 * h)) / (1.05 * h)) ** 2
    weight = (inside <= 1.0).astype(np.float32)
    k = int(w * 0.35) | 1
    return np.clip(cv2.GaussianBlur(weight, (k, k), w * 0.14), 0.0, 1.0)


def face_patch(img: Image.Image, face):
    x, y, w, h = (int(v) for v in face)
    cx, cy = x + w // 2, y + h // 2
    return np.asarray(img.crop((max(0, cx - w // 6), max(0, cy - h // 6), cx + w // 6, cy + h // 6)))


def expose(img: Image.Image, face, black: float = 0.0, need: float = 1.0):
    """Bring the face to the standard brightness. Returns the image and the gammas used.

    First the whole person is brightened, as far as GLOBAL_GAMMA_MIN allows. If the face is still
    short of the standard (a person in front of a bright wall), the rest is added on the face and
    neck alone. Both gammas are found by search on the small face patch, not by a formula, so they
    land on the target whatever the curve and the colour boost do to the numbers.
    """
    if face is None:
        return img, (1.0, 1.0)
    luma = face_luma(img, face)
    if luma <= 1 or luma >= 254:
        return img, (1.0, 1.0)
    patch = face_patch(img, face)
    # The face is brought toward the standard only as far as the photo needs. A photo that is
    # already lit is left where it is (and only pulled down if it is overexposed).
    goal = luma + need * (FACE_LUMA - luma) if luma < FACE_LUMA else (luma if luma <= OVEREXPOSED else FACE_LUMA)
    strength = STRENGTH_MIN + (1.0 - STRENGTH_MIN) * need
    if abs(goal - luma) < 1.5:
        return Image.fromarray(tone(np.asarray(img), 1.0, black, strength=strength)), (1.0, 1.0)

    def reached(gamma: float, local: float = 1.0) -> float:
        lit = tone(patch, gamma, black, local=local if local != 1.0 else None, strength=strength)
        return float((lit.astype(np.float64) * [0.299, 0.587, 0.114]).sum(axis=2).mean())

    def search(fn, low, high):
        # fn falls as the gamma falls; find the gamma where it equals the standard.
        if fn(low) < goal:
            return low
        if fn(high) > goal:
            return high
        for _ in range(24):
            mid = (low + high) / 2
            low, high = (mid, high) if fn(mid) > goal else (low, mid)
        return (low + high) / 2

    gamma = search(reached, GLOBAL_GAMMA_MIN, MAX_GAMMA)
    local = 1.0
    if reached(gamma) < goal:
        local = search(lambda g: reached(gamma, g), MIN_LOCAL_GAMMA, 1.0)
    weight = None if local == 1.0 else face_weight(img.size, face)
    skin = None
    if weight is not None:
        # What the face looks like once lit, and what it still needs in colour. Only photos that
        # needed the face lifted get here, which is the ones whose light took the colour away.
        lit = cv2.cvtColor(tone(patch, gamma, black, local=local, weight=1.0, strength=strength), cv2.COLOR_RGB2LAB).astype(np.float32)
        a, b = float((lit[:, :, 1] - 128).mean()), float((lit[:, :, 2] - 128).mean())
        hue, chroma = float(np.degrees(np.arctan2(b, a))), float(np.hypot(a, b))
        turn = float(np.clip(SKIN_HUE - hue, -MAX_HUE_TURN, 0.0)) if hue > SKIN_HUE + HUE_TOLERANCE else 0.0
        gain = float(np.clip(min(FACE_CHROMA_GAIN * need, SKIN_CHROMA / max(chroma, 1.0) - 1.0), 0.0, 1.0))
        skin = (turn, gain) if (turn or gain) else None
    return Image.fromarray(tone(np.asarray(img), gamma, black, local=None if weight is None else local, weight=1.0 if weight is None else weight, strength=strength, skin=skin)), (round(gamma, 3), round(local, 3))
