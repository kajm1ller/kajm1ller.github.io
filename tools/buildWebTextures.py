"""
Bakes WebP copies of the map's big textures into .cache/webtex/<path>.webp, which server.js sends in place of the
originals (same size in pixels, about a fifth of the bytes: the map's textures were ~220 MB of the first load).
Re-run after changing or adding textures; a copy older than its original is ignored by the server.

    python tools/buildWebTextures.py            (needs Pillow: pip install pillow)
    python tools/buildWebTextures.py --force    (re-encode everything)
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, '.cache', 'webtex')
SOURCES = ['newmap2/OSM2World-latest-bin/textures', 'mapfinal']
MIN_BYTES = 128 * 1024          # small files aren't worth a second copy
KEEP_IF_UNDER = 0.8             # a copy that isn't at least 20 % smaller isn't kept


def jobs(force):
    for src in SOURCES:
        for dirpath, _, files in os.walk(os.path.join(ROOT, src)):
            for f in files:
                if not f.lower().endswith(('.png', '.jpg', '.jpeg')):
                    continue
                path = os.path.join(dirpath, f)
                if os.path.getsize(path) < MIN_BYTES:
                    continue
                rel = os.path.relpath(path, ROOT)
                dst = os.path.join(OUT, rel + '.webp')
                if not force and os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(path):
                    continue
                yield path, dst


def encode(args):
    path, dst = args
    try:
        im = Image.open(path)
        if im.mode == 'P':
            im = im.convert('RGBA' if 'transparency' in im.info else 'RGB')
        elif im.mode == 'LA':
            im = im.convert('RGBA')
        elif im.mode == 'L':
            im = im.convert('RGB')
        if im.mode not in ('RGB', 'RGBA'):
            return path, None, 'mode ' + im.mode
        # normal maps hold directions in their channels: a higher quality
        q = 92 if 'normal' in os.path.basename(path).lower() else 85
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        tmp = dst + '.%d.tmp' % os.getpid()
        im.save(tmp, 'WEBP', quality=q, method=5, exact=(im.mode == 'RGBA'))
        a, b = os.path.getsize(path), os.path.getsize(tmp)
        if b > a * KEEP_IF_UNDER:
            os.remove(tmp)
            if os.path.exists(dst):
                os.remove(dst)
            return path, None, 'not smaller'
        os.replace(tmp, dst)
        return path, (a, b), None
    except Exception as e:  # a texture Pillow can't read is just left as it is
        return path, None, str(e)


def main():
    todo = list(jobs('--force' in sys.argv))
    print('%d textures to encode' % len(todo))
    before = after = 0
    with ProcessPoolExecutor() as pool:
        for path, sizes, err in pool.map(encode, todo, chunksize=4):
            if sizes:
                before += sizes[0]
                after += sizes[1]
            elif err and err != 'not smaller':
                print('skipped', os.path.relpath(path, ROOT), err)
    print('%.1f MB -> %.1f MB' % (before / 1e6, after / 1e6))


if __name__ == '__main__':
    main()
