# The photo-prep service: cuts the person out of the submitted photo and puts them on the club's
# grey at the card's size. See services/photo-prep/README.md for what it does and why.
FROM python:3.13-slim

# The U2-Net model is downloaded once, here, and baked into the image. The running container
# therefore needs no internet at all: it starts, loads the model from disk and answers. U2NET_HOME
# must be set before the download so the file lands where the running process looks for it.
#
# NUMBA_CACHE_DIR: the alpha-matting library (pymatting) compiles its functions with numba and
# caches them on disk. Numba normally caches next to the library or in the user's home folder, and
# the service runs as a user that owns neither, so without a folder of its own the container dies on
# start with "cannot cache function ... no locator available". It is created below, owned by that
# user, and filled during the build so the first photo does not wait for the compiling.
ENV U2NET_HOME=/models \
    NUMBA_CACHE_DIR=/numba-cache \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /srv

COPY services/photo-prep/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY services/photo-prep/server.py ./
COPY services/photo-prep/photo_prep ./photo_prep
# The two small quality-step networks (about 1 MB each, MIT licence), read from disk at run time.
COPY services/photo-prep/models ./models

# Fetch the model and prove the service imports cleanly, so a broken image fails the build rather
# than the first photo.
RUN python -c "from rembg import new_session; new_session('u2net')"

# Not root: the service only ever reads bytes off a socket and writes bytes back, and owns no files
# except the compile cache below.
RUN useradd --no-log-init --no-create-home --uid 10001 prep && mkdir -p /numba-cache && chown -R prep /models /numba-cache
USER prep

# Import the service as the user that will run it, so a broken image fails the build rather than the
# first start, and the numba cache is already warm. This used to run as root, which is exactly why
# it passed the build and then failed as `prep`.
RUN python -c "import photo_prep, ncnn, os; from photo_prep.config import ENHANCE_LIGHT, ENHANCE_STRONG; [ncnn.Net().load_param(os.path.join('models/waifu2x-photo', n + '.param')) for n in (ENHANCE_LIGHT, ENHANCE_STRONG)]"

EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8081/health', timeout=4).status == 200 else 1)"

CMD ["python", "server.py"]
