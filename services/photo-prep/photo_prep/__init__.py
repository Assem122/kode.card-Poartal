"""
PHOTO PREP — the step that used to be Marketing's job.

It takes the photo a coordinator uploaded and returns the card photo: the person cut out of
whatever was behind them, lit to the same brightness as every other card, and placed on the
club's grey at the same size and in the same place. Two people photographed in different rooms
on different phones come out looking like one set of cards.

The service has two jobs, and `pipeline.py` is where each one reads from top to bottom:

  check(data)    looks at the photo and says whether a correct card can be made from it, without
                 changing it. The portal calls this while the coordinator is still on the upload
                 screen, so a photo that cannot work is refused while they can still take another
                 one. It refuses only what cannot give a correct card; everything else is a warning.
  prepare(data)  does the work and returns a JPEG. The portal calls this after HR has approved, so a
                 photo HR rejected is never processed.

It holds no state and knows nothing about the portal: bytes in, bytes out. One file per concern:

  config.py          the numbers: dimensions, thresholds, constants, settings
  image_io.py        reads the photo into one standard picture
  face_detection.py  finds the face, makes the working copy, measures the head
  segmentation.py    separates the person from the background
  edge_cleanup.py    cleans the cut-out's edges and the hair
  lighting.py        haze, brightness, shadows and colour
  quality_check.py   the checks behind check(): problems and warnings
  enhancement.py     sharpening, and the network that cleans photos enlarged a lot
  composition.py     places the person on the grey and exports the JPEG
  pipeline.py        the order the above are called in

Importing the package loads the cut-out model once, which takes a few seconds.
"""
from .pipeline import check, prepare

__all__ = ['check', 'prepare']
