# photo-prep

The step that used to be Marketing's job.

It takes the photo a coordinator uploaded and returns the card photo: the person cut out of
whatever was behind them, lit to the same brightness as every other card, and placed on the club's
grey at the same size and in the same place. Two people photographed in different rooms on
different phones come out looking like one set of cards.

## Why it is a separate service

The portal is TypeScript and the tools that do this well are Python (U2-Net through `rembg`,
OpenCV, Pillow). Keeping them in their own container keeps a 400 MB machine-learning image out of
the API image, and means a photo that crashes the cut-out cannot take the portal down with it.

Nothing here is paid and nothing leaves the machine. U2-Net is MIT-licensed and is baked into the
image at build time, so the running container needs no internet at all.

## Where things are

```
services/photo-prep/
├── server.py                  handles /check and /prepare requests (standard library only)
├── photo_prep/
│   ├── __init__.py            the package's two jobs: check() and prepare()
│   ├── pipeline.py            the order of the work: check, and prepare
│   ├── config.py              dimensions, thresholds, constants and settings (the look of a card)
│   ├── image_io.py            reads the photo into one standard picture
│   ├── face_detection.py      finds the face, makes the working copy, measures the head
│   ├── segmentation.py        separates the person from the background (U2-Net)
│   ├── edge_cleanup.py        cleans the cut-out's edges, hair and temples
│   ├── lighting.py            haze, brightness, shadows and colour
│   ├── quality_check.py       the checks behind /check: problems and warnings
│   ├── enhancement.py         sharpening, and the network for photos enlarged a lot
│   └── composition.py         places the person on the grey and exports the JPEG
├── models/waifu2x-photo/      the quality network's files
├── tests/                     test_quality_check, test_segmentation, test_pipeline
├── Dockerfile
├── requirements.txt
└── README.md
```

To change how a card looks, change a number in `config.py`. To change the order the steps run in,
read `pipeline.py` first: it is the only file that calls the others in sequence. The behaviour is
exactly what it was when everything was one file (`app.py`, up to 28 Nov 2026): the same photo
gives the same JPEG, byte for byte, which is how the split was checked.

Run the tests from this folder with `pip install pytest` and `python -m pytest tests`. They use
pictures made on the spot; set `PHOTO_PREP_SAMPLE` to a photo of one person to run the two
tests that need a real face.

## The two endpoints

Both are POST with the raw image bytes as the body — no form, no JSON wrapper.

| Route      | What it does |
| ---------- | ------------ |
| `/check`   | Looks at the photo and says whether a card can be printed from it. Changes nothing. The portal calls this while the coordinator is still on the upload screen, so a photo that cannot work is refused while they can still take another one. |
| `/prepare` | Does the work and returns a JPEG, with the measurements in an `X-Photo-Meta` header. The portal calls this after HR has approved, so a photo HR rejected is never processed. |

`GET /health` answers `{"status":"ok"}` once the model is loaded.

`/check` answers:

```json
{ "ok": true, "problems": [], "warnings": ["…"], "metrics": { "faceWidth": 420, "sharpness": 180.4 }, "ms": 1430 }
```

`problems` is why a *correct* card cannot be made, and there are only five: nobody can be picked out
of the photo, more than one person, the top of the head is cut off, fewer than 120 pixels across
the head in the original, or too blurry to rescue. Each line is written to be shown to the
coordinator as it is. `warnings` are everything else that is less than ideal (a little soft,
enlarged, a possible cap, a face the detector could not find). They are shown to HR and never stop
the card, because the aim is an accurate card, not a refused photo.

## The numbers that decide the look

Every one of these was measured from the finished example the owner supplied on 25 November 2026.
Changing one changes how every future card looks, which is why they are constants in `photo_prep/config.py` and
not settings:

| Constant     | Value         | What it is |
| ------------ | ------------- | ---------- |
| `OUT_W/OUT_H`| 960 × 1280    | the output size, the same 47:50 shape the card crops to |
| `BG`         | `(181,181,181)` | the grey behind the person |
| `HEAD_TOP`   | 0.096         | how far down the frame the top of the head sits |
| `HEAD_WIDTH` | 0.475         | how much of the frame's width the head takes, ear to ear |
| `FACE_LUMA`  | 140.3         | the brightness the face is lit to |

## Full-size photos

Send the biggest file there is. The photo is looked at on the whole file, but faces and blur are
judged on a copy scaled to 1280 px on its longest side (the size the thresholds were tuned at, so a
sharp 12-megapixel photo is not mistaken for a blurry one), and the number of pixels across the head
is counted in the **original**. The cut-out is then done on a working copy that is first cropped to
the part of the picture that can reach the card and then, only if still large, scaled down to 2.5
megapixels. A head 1000 pixels wide in the original is 456 on the card, so the working copy still has
more detail than the card can show. A photo that ends up smaller than the card gets enlarged and an
unsharp mask; one that ends up larger gets a gentler one. A 28 MP file takes under 3 seconds.

Tone and colour are done on the **lightness** and **chroma** channels in LAB, never on red, green
and blue separately (lifting the three together washes colour out of a shirt). In order:

1. A gamma that brightens the whole person, but keeps the photo's own black (the darkest 8 % of the
   person, hair and shadow, stays where it is) so hair does not turn grey. It goes no brighter than
   0.82.
2. If the face is still short of the standard, which is what happens to a person standing in front
   of a bright wall, the rest of the brightening is added on the face and neck only, through a
   softly edged mask. No single curve can lift a face 20 points and leave a shirt 7 and hair 10 down.
3. The shadows are pressed back down a little, outside the face.
4. A vibrance boost on colour, more for muted colours (skin) than for saturated ones (an orange shirt).

Each gamma is found by search on a small patch of the face so it lands on the standard whatever the
curves do to the numbers.

### It looks at each photo before deciding what to do

Nothing is applied by a fixed recipe. For every photo:

- **Size and framing:** the head is measured from the cut-out and scaled to the card's head size, so a
  full-body shot is brought in and a close-up is taken out to the same framing; it is never cropped
  down to a face. A photo already at the card's framing is carried across at scale 1.
- **Head size:** normally 0.475 of the frame's width, but crown-to-chin up to 0.49 of the
  frame's height (the example's own) is left as it is; above that the head is made smaller the taller it
  is (`HEAD_HEIGHT_FREE`, `HEAD_HEIGHT_SLOPE`), so a tall head (lots of hair, a long face) shows more
  body instead of a collar, and a normal head is not touched.
- **Light:** `lift_need` compares the face with the wall behind the person (0.44 of the wall's
  brightness or less: full lift; 0.78 or more: none). The face is brought toward the standard only by
  that share, and a face already lit is left alone (pulled down only above 175).
- **Haze:** a photo shot into a bright wall or window has a veil over it, so its darkest hair is grey.
  The person's darkest 1 % is measured; whatever it sits above 10 (of 100) is taken off the bottom
  and the scale stretched back (at most 14), mostly off the hair and clothes and 85 % less off the face.
  Photos with true blacks are not touched.
- **Small heads are handled by tier**, by how much the photo has to be enlarged to reach the card
  (456 / head pixels in the original), and nothing is refused for being small above 120 pixels:

  | Tier | Head in the original | Enlargement | Handling |
  |---|---|---|---|
  | reduced | 540 px or more | under 0.85 | shrunk to the card, gentle sharpen |
  | native | 415-540 px | 0.85-1.1 | left alone |
  | enlarged | 253-415 px | 1.1-1.8 | light sharpen |
  | small | 120-253 px | over 1.8 | wider, stronger sharpen growing with the enlargement, and a warning to HR with the actual pixel count |

  The tone, colour and haze steps run at every tier. The tier is returned as `tier`.
- **Hair and body edge:** when the old wall was lighter than the card's grey (more than 12 above it),
  edge pixels lighter than the person's own colour just inside them are given that colour, so the
  wall's light does not show as a pale fringe or a white spot where it came through a curl. When the
  photo is also enlarged more than 1.8 times (the `small` tier) the matte is smoothed and its faint
  outer part cut off. A wall that was darker or the same grey is not touched, and neither is a photo
  with enough pixels, so real hair detail is kept.
- **Hair at the temples** (only when the old wall was lighter than the card's grey): a pixel far darker
  than the wall near the head is made fully solid, and thin hair beside the face (down to the top of
  the ear) that came out lighter than the hair on top of the head is pulled most of the way to it, so
  it does not show as a grey streak. Only grey-ish pixels in that strip are touched, never skin, and
  the reference is the person's own hair, so grey or light hair stays grey or light.
- **Face colour** (only on photos whose face had to be lifted, which is the ones whose light took the
  colour out): if the lit face is yellower than hue 52 it is turned toward red by at most 8 degrees,
  it is given back colour up to a chroma of 37 (at most +25 % x how much lift it needed), and very
  colourful skin is held back above 36. Only skin-coloured pixels are touched, so a shirt in the same
  ellipse is not. Photos that needed no lift are not touched.
- **Colour and shadow work** is scaled by the same need, down to 35 %.
- **Background:** always replaced, by the same grey.
- The decision is returned (`lightNeeded`, `gamma`, `faceGamma`, `scale`) so it can be read back.

- **Shoulders:** a photo that ends at the neck (a face filling the frame, less than 0.35 head-widths
  of person under the chin) is refused: "take it again from further away so the head and shoulders
  show". Every real photo tested had 1.0 or more.
- **Background:** a photo whose background is a busy room (many edges: beams, doors, furniture) is
  refused with "take it again in front of a plain wall". Plain walls, marked or shadowed, measured
  0-0.007 of their pixels as edges and rooms 0.035-0.047; the limit is 0.02.

## The quality step for photos enlarged a lot

When the card needs more than 1.5 times the head's pixels (head under about 300 px in the file), `enhance()` runs a small
network (waifu2x "photo", the files in `models/waifu2x-photo/`) on the person before the resize to card size. It removes the
compression blocks and noise that enlarging would otherwise make visible, and it only works from what is in the photo, so the face
keeps its own shape (a generative upscaler was rejected for that reason, see DECISIONS.md, 28 Nov 2026 later). Light strength up to
1.8 times, strongest above. Nothing changes for sharp photos. `PHOTO_PREP_ENHANCE_FROM=0` turns it off. `/prepare` returns `improved: true`
when it ran. It still cannot bring back detail the photo never had: the best card comes from the camera's original file.

## Running it on its own

```bash
docker compose up -d photo-prep
curl -s --data-binary @photo.jpg http://localhost:8081/check | python -m json.tool
curl -s --data-binary @photo.jpg http://localhost:8081/prepare -o card-photo.jpg -D -
```

The first `/prepare` after the container starts takes a few seconds while the model warms up;
after that it is about one to two seconds per photo on the club's PC.
