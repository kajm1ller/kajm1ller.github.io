"""
Bakes js/game/data/buildings.json: every OSM building in the map's extract with its footprint (game world
x, z, metres) and real-world look (height, floors, roof shape, wall / roof colour and material, use),
taken from the OSM tags first and filled in from the Overture Maps buildings layer (free, open: heights
from lidar / ML) where OSM has nothing. realBuildings.js draws them. Needs: pip install duckdb shapely.   Run: python tools/buildBuildingAttrs.py
"""
import re, json, sys, math
import duckdb
from shapely.geometry import Polygon, LineString
from shapely.ops import nearest_points
from shapely import wkt
from shapely.strtree import STRtree

OSM = 'newmap2/OSM2World-latest-bin/map.osm'
OUT = 'js/game/data/buildings.json'
MAP_OFFSET = (-2324.73, -748.02)   # = ANOTHERMAPO_CONFIG.MAP_OFFSET in mapLoader.js
RELEASE = '2026-09-23.1'
FLOOR_H = 3.2

s = open(OSM, encoding='utf-8').read()
bb = [float(x) for x in re.search(r'<bounds minlat="([-\d.]+)" minlon="([-\d.]+)" maxlat="([-\d.]+)" maxlon="([-\d.]+)"', s).groups()]
nodes = {m[0]: (float(m[2]), float(m[1])) for m in re.findall(r'<node id="(\d+)"[^>]*? lat="([-\d.]+)" lon="([-\d.]+)"', s)}
if not nodes:
    nodes = {m[0]: (float(m[2]), float(m[1])) for m in re.findall(r'<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"', s)}

LAT0, LON0 = (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2
D2R, K = math.pi / 180, 6378137 * math.cos(LAT0 * math.pi / 180)
mercY = lambda lat: math.log(math.tan(math.pi / 4 + lat * D2R / 2))
Y0 = mercY(LAT0)
def project(lat, lon):
    return ((lon - LON0) * D2R * K + MAP_OFFSET[0], -(mercY(lat) - Y0) * K + MAP_OFFSET[1])

# streets, so each building knows which side is its front
ROADS = {'residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street', 'trunk', 'tertiary_link', 'secondary_link', 'primary_link'}
road_lines = []
for m in re.finditer(r'<way id="\d+"[^>]*>(.*?)</way>', s, re.S):
    body = m.group(1)
    if re.search(r'<tag k="highway" v="(%s)"' % '|'.join(ROADS), body):
        pts = [nodes[r] for r in re.findall(r'<nd ref="(\d+)"', body) if r in nodes]
        if len(pts) > 1:
            road_lines.append(LineString(pts))
road_tree = STRtree(road_lines)

osm = []  # (id, polygon, tags)
for m in re.finditer(r'<way id="(\d+)"[^>]*>(.*?)</way>', s, re.S):
    body = m.group(2)
    tags = dict(re.findall(r'<tag k="([^"]+)" v="([^"]*)"', body))
    if 'building' not in tags:
        continue
    pts = [nodes[r] for r in re.findall(r'<nd ref="(\d+)"', body) if r in nodes]
    if len(pts) < 4:
        continue
    poly = Polygon(pts)
    if not poly.is_valid:
        poly = poly.buffer(0)
    if poly.is_empty:
        continue
    osm.append((m.group(1), poly, tags, pts))
print('osm buildings', len(osm), file=sys.stderr)

c = duckdb.connect()
c.execute("load httpfs; load spatial; set s3_region='us-west-2';")
rows = c.execute(f"""select height, num_floors, roof_shape, roof_color, facade_color, facade_material, roof_material, ST_AsText(geometry)
  from read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=buildings/type=building/*', hive_partitioning=1)
  where bbox.xmin>{bb[1]} and bbox.xmax<{bb[3]} and bbox.ymin>{bb[0]} and bbox.ymax<{bb[2]}""").fetchall()
ov = [(wkt.loads(r[7]), r[:7]) for r in rows]
tree = STRtree([g for g, _ in ov])
print('overture buildings', len(ov), file=sys.stderr)

def num(v):
    m = re.match(r'\s*([\d.]+)', v or '')
    return float(m.group(1)) if m else None

out, stats = {}, dict(h=0, fl=0, roof=0, wc=0)
for wid, poly, t, pts in osm:
    best, bestA = None, 0
    for i in tree.query(poly):
        a = poly.intersection(ov[i][0]).area
        if a > bestA:
            best, bestA = ov[i][1], a
    o = best if best and bestA > 0.3 * poly.area else (None,) * 7
    h = num(t.get('height'))
    fl = num(t.get('building:levels'))
    if fl is None and o[1]:
        fl = float(o[1])
    if h is None:
        h = o[0] if o[0] else (fl * FLOOR_H if fl else None)
    a = {
        'h': round(h, 1) if h else None,
        'fl': int(fl) if fl else None,
        'roof': t.get('roof:shape') or o[2],
        'rc': t.get('roof:colour') or o[3],
        'wc': t.get('building:colour') or o[4],
        'wm': t.get('building:material') or o[5],
        'rm': t.get('roof:material') or o[6],
    }
    a['bt'] = t['building'] if t['building'] != 'yes' else None
    for key in ('shop', 'amenity', 'office', 'tourism', 'name'):
        if t.get(key):
            a[{'name': 'nm'}.get(key, key)] = t[key]
    a = {k: v for k, v in a.items() if v is not None}
    ri = road_tree.nearest(poly)
    fp = nearest_points(road_lines[ri], poly.centroid)[0]
    a['fp'] = [round(c, 1) for c in project(fp.y, fp.x)]
    ring = [project(la, lo) for lo, la in pts[:-1]]   # (pts are lon, lat)
    a['p'] = [round(c, 1) for xz in ring for c in xz]
    out[wid] = a
    for k in stats:
        stats[k] += k in a
json.dump(out, open(OUT, 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
print(len(out), 'buildings', stats, file=sys.stderr)
