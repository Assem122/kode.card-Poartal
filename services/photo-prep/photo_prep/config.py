"""
THE NUMBERS. Every dimension, threshold and setting of the photo service, in one place.
"""
import os

# ---------------------------------------------------------------------------------------------
# The look of a finished card photo. Every number here was measured from the finished example the
# owner supplied on 25 November 2026, so changing one changes how every future card looks.
# ---------------------------------------------------------------------------------------------
OUT_W = int(os.environ.get('PHOTO_PREP_WIDTH', 960))
OUT_H = int(os.environ.get('PHOTO_PREP_HEIGHT', 1280))
BG = (181, 181, 181)      # the grey behind the person
HEAD_TOP = 0.096          # the top of the head sits this far down the frame
HEAD_WIDTH = 0.475        # the head, ear to ear, is this much of the frame's width
HEAD_HEIGHT_FREE = 0.49     # crown to chin up to this share of the frame is left as it is (the owner's example)
HEAD_HEIGHT_SLOPE = 1.2     # above it, the head is shrunk: allowed = 0.49 - 1.2 * (height - 0.49)
FACE_LUMA = 140.3         # the brightness the face is lit to
# The colour of the card photo. Measured against the owner's finished example (26 November 2026):
# its skin is about 1.3x as colourful as the same photo only brightened, its shirt about 1.1x, and
# its darkest hair is as dark as the unedited photo's. These three set the boost and the black.
VIBRANCE_BASE = 1.15      # every colour gets at least this much
VIBRANCE_EXTRA = 0.55     # muted colours (skin, hair) get up to this much more
VIBRANCE_FULL = 60.0      # a colour this saturated or more gets only the base
MAX_BLACK = 0.30          # the photo's own black is kept, but never above this
SHADOW_KNEE = 0.55       # lightness below this is pressed down...
SHADOW_DEEPEN = 1.5       # ...by up to this much extra gamma (1.0 = no change)
NEED_FULL, NEED_NONE = 0.44, 0.78  # face / wall brightness at which the full lift, and no lift, is asked for
OVEREXPOSED = 175.0       # a face brighter than this is brought down to the standard
STRENGTH_MIN = 0.35       # colour and shadow work on a photo that needs no lift, as a share of the full amount
BLACK_EASE = 0.25         # the brightening reaches full strength this far above the black
BLACK_PERCENTILE = 8     # how much of the person's darkest pixels (hair, shadow) is held at black
GLOBAL_GAMMA_MIN = 0.82   # the whole person is brightened no further than this
MIN_LOCAL_GAMMA = 0.45    # and the face and neck alone, no further than this
MAX_GAMMA = 1.3

# What a photo must be for a card to be printed from it. Only the first and last are refusals;
# the others are said to HR as warnings, because the aim is a correct card, not a refused photo.
# The quality step for photos enlarged a lot. A small neural network trained to undo exactly one
# thing, a picture made smaller and compressed, is run on the person (waifu2x "photo" model, MIT
# licence, 1 MB, CPU only). It was chosen over the popular generative upscalers on purpose: it
# only sharpens what is already in the photo and cannot invent a nose, an eyelid or a hairline, so
# the person keeps their own face. See DECISIONS.md.
ENHANCE_FROM = float(os.environ.get('PHOTO_PREP_ENHANCE_FROM', 1.5))   # enlargement (card head / head in the file) from which it runs; 0 turns it off
ENHANCE_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'models', 'waifu2x-photo')
# The network exists in strengths. Light for a photo enlarged a little (it has few blocks to remove),
# the strongest from the 'small' tier (EDGE_CLEAN_FROM), where the source's compression blocks are
# enlarged into the visible squares the owner pointed at on 28 Nov 2026.
ENHANCE_LIGHT, ENHANCE_STRONG = 'noise1_scale2.0x_model', 'noise3_scale2.0x_model'
ENHANCE_TILE, ENHANCE_PAD = 128, 7    # the network looks 7 pixels beyond what it returns, so tiles overlap by that much

MIN_HEAD_PIXELS = 120     # below this, in the ORIGINAL file, there is nothing to print from
IDEAL_HEAD_PIXELS = round(HEAD_WIDTH * OUT_W)
MIN_BODY_BELOW_CHIN = 0.35    # head-widths of person under the chin; under this the shoulders are missing
TARGET_BLACK = 0.10           # the darkest 1 % of the person should sit about here (owner's example: 10 of 100)
SKIN_HUE, HUE_TOLERANCE, MAX_HUE_TURN = 49.0, 3.0, 8.0   # a face yellower than this is turned toward red, by at most 8 degrees
SKIN_CHROMA, FACE_CHROMA_GAIN = 37.0, 0.25              # and given back colour, up to 37, by at most 25 % x how much lift it needed
SKIN_ONLY_BELOW = 48.0          # skin never gets this colourful; above it (plus 12) a pixel is left out of the skin step
SKIN_KNEE = 36.0                # skin colour above this is held back (by 70 % of the excess)
FACE_HAZE_SPARED = 0.85       # share of the haze removal that the face is spared
MAX_HAZE = 0.14               # and no more than this is ever taken off, so a dark scene is not crushed
EDGE_ALPHA_LOW, EDGE_ALPHA_HIGH = 70.0, 215.0   # matte values below the first vanish, above the second are solid
NEUTRAL_DOWN, NEUTRAL_UP = 12.0, 22.0   # LAB colour below the first is hair-like, above the second is skin
TEMPLE_PULL = 0.85                   # how much of the way to the hair's own colour a too-light temple pixel is pulled
SOLID_FROM, SOLID_FULL = 22.0, 45.0     # a pixel this much darker than the wall (0-100 lightness) starts to be made solid, and is fully solid at the second
EDGE_CLEAN_FROM = 1.8                # enlargement above which the matte is also smoothed (the 'small' tier)
CARD_BG_LUMA = 181.0                 # the card's background, as luma; a wall this much lighter leaves a pale fringe
PALE_WALL_MARGIN = 12.0
EDGE_BAND, EDGE_MARGIN = 0.03, 10   # edge depth cleaned, as a share of the head width; and how much lighter than the inside it must be
MAX_BACKGROUND_CLUTTER = 0.02  # edge share of the background; plain walls measured 0-0.007, rooms 0.035-0.047
HOPELESS_SHARPNESS = 15.0 # blurrier than this cannot be rescued
SOFT_SHARPNESS = 40.0     # blurrier than this prints a little soft
MAX_INPUT_PIXELS = 100_000_000

# How a full-size photo is handled. Everything is looked at and measured on the whole file, but the
# cut-out (the slow, memory-hungry part) is done on a working copy: first cropped to the part of
# the picture that can end up on the card, then, only if it is still large, scaled down to
# WORK_MAX_PIXELS. A head that is 1000 pixels wide in the original is 456 on the card, so the
# working copy still holds more detail than the card can show.
DETECT_SIDE = 1280        # faces and blur are judged at this size, whatever the original was
WORK_MAX_PIXELS = 2_500_000
HEAD_PER_FACE = 0.99      # head width / detector box width, measured on two real photos
CROWN_ABOVE_FACE = 0.27   # the crown sits this fraction of a face-height above the face box
