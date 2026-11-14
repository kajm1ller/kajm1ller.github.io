"""
Downloads the best street-level Mapillary photo (free, CC-BY-SA) of each building in a box, for reading its real
colours / storefront / roof off by eye (js/game/data/buildingLooks.json). Photos go in --out, not the repo.
Token: env MAPILLARY_TOKEN or --token-file.
  python tools/fetchMapillary.py --box minX,maxX,minZ,maxZ --out DIR [--min-area 120] [--limit 40] [--token-file F]
"""
import argparse, json, math, os, re, sys, urllib.request, urllib.parse

ap = argparse.ArgumentParser()
ap.add_argument('--box', required=True)
ap.add_argument('--out', required=True)
ap.add_argument('--min-area', type=float, default=120)
ap.add_argument('--limit', type=int, default=40)
ap.add_argument('--token-file')
a = ap.parse_args()
tok = os.environ.get('MAPILLARY_TOKEN') or open(a.token_file).read().strip()
x0, x1, z0, z1 = [float(v) for v in a.box.split(',')]
os.makedirs(a.out, exist_ok=True)

# world (x, z) <-> lat / lon: same projection as buildBuildingAttrs.py
bb = [41.3023, -83.7549, 41.4497, -83.5579]
LAT0, LON0 = (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2
D2R = math.pi / 180
K = 6378137 * math.cos(LAT0 * D2R)
mercY = lambda lat: math.log(math.tan(math.pi / 4 + lat * D2R / 2))
Y0 = mercY(LAT0)
OX, OZ = -2324.73, -748.02
def to_ll(x, z):
    lon = (x - OX) / (D2R * K) + LON0
    my = -(z - OZ) / K + Y0
    return 2 * math.atan(math.exp(my)) / D2R - 90, lon
def to_xz(lat, lon):
    return (lon - LON0) * D2R * K + OX, -(mercY(lat) - Y0) * K + OZ

B = json.load(open('js/game/data/buildings.json', encoding='utf-8'))
cands = []
for i, r in B.items():
    xs, zs = r['p'][0::2], r['p'][1::2]
    cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
    area = (max(xs) - min(xs)) * (max(zs) - min(zs))
    if x0 <= cx <= x1 and z0 <= cz <= z1 and area >= a.min_area:
        cands.append((i, cx, cz, r))
cands.sort(key=lambda c: (c[1] // 60, c[2]))
cands = cands[:a.limit]

def api(path, **q):
    q['access_token'] = tok
    with urllib.request.urlopen('https://graph.mapillary.com/' + path + '?' + urllib.parse.urlencode(q)) as f:
        return json.load(f)

index = {}
for i, cx, cz, r in cands:
    la, lo = to_ll(cx, cz)
    d = 35 / 111000
    res = api('images', bbox=f'{lo - d / math.cos(la * D2R)},{la - d},{lo + d / math.cos(la * D2R)},{la + d}',
              fields='id,captured_at,compass_angle,computed_geometry,thumb_1024_url', limit=200)['data']
    best, bs, bpos = None, -1e9, None
    for im in res:
        px, pz = to_xz(im['computed_geometry']['coordinates'][1], im['computed_geometry']['coordinates'][0])
        dx, dz = cx - px, cz - pz
        dist = math.hypot(dx, dz)
        if dist < 5 or dist > 45:
            continue
        bearing = (math.degrees(math.atan2(dx, -dz)) + 360) % 360       # world bearing, 0 = -z (north)
        off = abs((bearing - im['compass_angle'] + 180) % 360 - 180)
        if off > 45:
            continue
        score = -off - dist * 0.6 + im['captured_at'] / 3.2e10
        if score > bs:
            best, bs, bpos = im, score, (px, pz)
    if not best:
        continue
    path = os.path.join(a.out, f'{i}.jpg')
    urllib.request.urlretrieve(best['thumb_1024_url'], path)
    index[i] = {'img': best['id'], 'year': 1970 + int(best['captured_at'] / 3.156e10), 'x': round(cx), 'z': round(cz),
                'h': r.get('h'), 'fl': r.get('fl'), 'nm': r.get('nm') or r.get('shop') or r.get('amenity'), 'bt': r.get('bt'),
                'face': ('S' if bpos[1] - cz > abs(bpos[0] - cx) else 'N' if cz - bpos[1] > abs(bpos[0] - cx) else 'E' if bpos[0] > cx else 'W'),
                'w': round(max(r['p'][0::2]) - min(r['p'][0::2])), 'd': round(max(r['p'][1::2]) - min(r['p'][1::2]))}
json.dump(index, open(os.path.join(a.out, 'index.json'), 'w'), indent=1)
print(len(index), 'photos of', len(cands), 'buildings', file=sys.stderr)
