"""
Bakes the detailed look of every building in Ohio outside Bowling Green, as tools/buildBuildingAttrs.py does for BG's
data/buildings.json (realBuildings.js draws them; mapStream.js streams them with the map), into mapohio/bld/:
  <cx>_<cz>.json   the buildings of one 800 m streaming cell (by footprint centre), id -> record: footprint `p` in game
                   x / z, `h` (with the roof), `fl`, `roof`, `rc`, `wc`, `wm`, `rm`, `bt`, `shop` / `amenity` / `office` /
                   `tourism` / `nm` (from the building, else from a named business point inside it), `fp` (the nearest
                   street point: its front)
  index.json       { cellSize, blocks: { "<bx>_<bz>": [cell keys] } } (32 km blocks)
OSM tags first; the Overture Maps buildings layer (.cache/ohio/overture_ohio.parquet, tools/ohio/fetchOverture.py)
where OSM has nothing (the footprint it overlaps most, if over 30% of the OSM one), and Overture's footprints OSM lacks
as buildings of their own (record `ov`; most of the countryside's). Input from
tools/ohio/exportOhioBuildingsOsm.mjs. Done in latitude bands so memory stays bounded.

Needs: pip install duckdb shapely.   Run: python tools/ohio/buildOhioBuildingAttrs.py
"""
import json, math, os, re, sys, time, glob
import numpy as np
import duckdb
import shapely
from shapely import STRtree

OUT = 'mapohio/bld'
CELL, BLOCK = 800, 40
FLOOR_H = 3.2
MAP_OFFSET = (-2324.73, -748.02)
LAT0, LON0 = 41.376, -83.6564        # BG's OSM2World origin (tools/toledo/toledoConfig.mjs O2W_ORIGIN)
D2R = math.pi / 180
K = 6378137 * math.cos(LAT0 * D2R)
Y0 = math.log(math.tan(math.pi / 4 + LAT0 * D2R / 2))
t0 = time.time()
def log(*a): print(f'[{time.time() - t0:.0f}s]', *a, flush=True)

def proj_x(lon): return (lon - LON0) * D2R * K + MAP_OFFSET[0]
def proj_z(lat): return -(np.log(np.tan(np.pi / 4 + lat * D2R / 2)) - Y0) * K + MAP_OFFSET[1]

def num(v):
    m = re.match(r'\s*([\d.]+)', v or '')
    return float(m.group(1)) if m else None

# streets (each building's front faces the nearest)
roads = []
with open('.cache/ohio/bld_roads.ndjson', encoding='utf-8') as f:
    for line in f:
        r = json.loads(line)
        if len(r) >= 4: roads.append(shapely.linestrings(np.array(r).reshape(-1, 2)))
roads = np.array(roads)
road_tree = STRtree(roads)
log(len(roads), 'streets')
# business points
pois_xy, pois_t = [], []
with open('.cache/ohio/bld_poi.ndjson', encoding='utf-8') as f:
    for line in f:
        p = json.loads(line)
        pois_xy.append((p['x'], p['y'])); pois_t.append(p['t'])
pois = shapely.points(np.array(pois_xy)) if pois_xy else np.array([])
log(len(pois_t), 'business points')
# OSM buildings
osm_id, osm_ring, osm_t, osm_lat = [], [], [], []
with open('.cache/ohio/bld_osm.ndjson', encoding='utf-8') as f:
    for line in f:
        b = json.loads(line)
        r = b['r']
        osm_id.append(b['id']); osm_ring.append(r); osm_t.append(b['t'])
        osm_lat.append(sum(r[1::2]) / (len(r) // 2))
log(len(osm_id), 'OSM buildings')

con = duckdb.connect()
bands = sorted(glob.glob('.cache/ohio/overture_*.parquet'))
bands = [b for b in bands if re.search(r'overture_[\d.]+\.parquet$', b)]
band_lat = [float(re.search(r'overture_([\d.]+)\.parquet', b).group(1)) for b in bands]

# Overture's footprints that OSM doesn't have (most of the countryside's houses, barns and sheds: Microsoft / Google
# footprints), in the cells the 3D map covers (Ohio): added as buildings of their own (id 'v<n>', record `ov`: no
# OSM2World box under them, so streamBuildings.js gives them colliders), each matched to itself below for its attributes
map_cells = set()
for e in os.scandir('mapohio'):
    m = re.match(r'c_(-?\d+)_(-?\d+)_', e.name)
    if m: map_cells.add(m.group(1) + '_' + m.group(2))
log(len(map_cells), 'map cells')
osm_tree = STRtree(shapely.make_valid(np.array([shapely.Polygon(np.array(r).reshape(-1, 2)) for r in osm_ring], dtype=object)))
n_osm = len(osm_id)
for bf in bands:
    g = shapely.from_wkb([r[0] for r in con.execute(f"select wkb from read_parquet('{bf}')").fetchall()])
    hit = np.zeros(len(g), bool)
    gi, _ = osm_tree.query(g, predicate='intersects')
    hit[gi] = True
    added = 0
    for k in np.where(~hit)[0]:
        p = g[k]
        if p.geom_type == 'MultiPolygon': p = max(p.geoms, key=lambda q: q.area)
        if p.geom_type != 'Polygon': continue
        r = np.array(p.exterior.coords)
        xs, zs = proj_x(r[:, 0]), proj_z(r[:, 1])
        if abs(np.dot(xs[:-1], zs[1:]) - np.dot(xs[1:], zs[:-1])) / 2 < 15: continue   # (under 15 m^2: not a building to draw)
        if f'{math.floor(float(xs[:-1].mean()) / CELL)}_{math.floor(float(zs[:-1].mean()) / CELL)}' not in map_cells: continue
        osm_id.append(f'v{len(osm_id) - n_osm}'); osm_ring.append(r.ravel().tolist()); osm_t.append({'building': 'yes'})
        osm_lat.append(float(r[:-1, 1].mean()))
        added += 1
    log(f'{bf}: {len(g)} Overture, {added} not in OSM added')
del osm_tree
osm_lat = np.array(osm_lat)
log(len(osm_id), 'buildings with Overture\'s')
cells, stats = {}, dict(h=0, fl=0, roof=0, wc=0, poi=0, overture=0)
for bi, lat in enumerate(band_lat):
    hi = band_lat[bi + 1] if bi + 1 < len(band_lat) else 90
    sel = np.where((osm_lat >= lat) & (osm_lat < hi))[0]
    if not len(sel): continue
    # Overture: this band and the one below (a footprint is filed by its southern edge)
    files = [bands[bi]] + ([bands[bi - 1]] if bi > 0 else [])
    rows = con.execute(f"select height, num_floors, roof_shape, roof_color, facade_color, facade_material, roof_material, wkb from read_parquet({files!r})").fetchall()
    ov_geom = shapely.from_wkb([r[7] for r in rows])
    ov_attr = [r[:7] for r in rows]
    ov_tree = STRtree(ov_geom)
    # (one by one: the rings have different lengths)
    polys = np.array([shapely.Polygon(np.array(osm_ring[i]).reshape(-1, 2)) for i in sel], dtype=object)
    polys = shapely.make_valid(polys)
    areas = shapely.area(polys)
    # the Overture footprint each overlaps most
    pi, oi = ov_tree.query(polys, predicate='intersects')
    best = np.full(len(sel), -1); best_a = np.zeros(len(sel))
    if len(pi):
        inter = shapely.area(shapely.intersection(polys[pi], ov_geom[oi]))
        order = np.argsort(inter)   # (later ones win: the largest)
        for k in order:
            if inter[k] > best_a[pi[k]]: best_a[pi[k]] = inter[k]; best[pi[k]] = oi[k]
    # a named business inside
    poi_of = {}
    if len(pois):
        q_pts, q_poly = STRtree(polys).query(pois, predicate='intersects')
        rank = lambda t: 0 if t.get('shop') else 1 if t.get('amenity') else 2 if t.get('office') else 3
        for p_k, b_k in zip(q_pts, q_poly):
            t = pois_t[p_k]
            if b_k not in poi_of or rank(t) < rank(poi_of[b_k]): poi_of[b_k] = t
    # fronts: the nearest street point to each centre
    cen = shapely.centroid(polys)
    ci, ri = road_tree.query_nearest(cen, return_distance=False, all_matches=False)
    fp = np.zeros((len(sel), 2)); fp[:] = np.nan
    nearest = shapely.get_coordinates(shapely.get_point(shapely.shortest_line(roads[ri], cen[ci]), 0))
    fp[ci] = nearest
    for k, i in enumerate(sel):
        t = osm_t[i]
        o = ov_attr[best[k]] if best[k] >= 0 and best_a[k] > 0.3 * areas[k] else (None,) * 7
        if o[0] is not None or o[1] is not None: stats['overture'] += 1
        h = num(t.get('height')); fl = num(t.get('building:levels'))
        if fl is None and o[1]: fl = float(o[1])
        if h is None: h = o[0] if o[0] else (fl * FLOOR_H if fl else None)
        a = {'h': round(h, 1) if h else None, 'fl': int(fl) if fl else None, 'roof': t.get('roof:shape') or o[2], 'rc': t.get('roof:colour') or o[3],
             'wc': t.get('building:colour') or o[4], 'wm': t.get('building:material') or o[5], 'rm': t.get('roof:material') or o[6]}
        a['bt'] = t['building'] if t.get('building') != 'yes' else None
        src = t
        if not any(t.get(x) for x in ('shop', 'amenity', 'office', 'tourism')) and k in poi_of:
            src = {**poi_of[k], **{x: t[x] for x in ('name',) if t.get(x)}}
            stats['poi'] += 1
        for key in ('shop', 'amenity', 'office', 'tourism', 'name'):
            v = src.get(key) or (src.get('brand') if key == 'name' else None)
            if v: a['nm' if key == 'name' else key] = v
        a = {kk: v for kk, v in a.items() if v is not None}
        if i >= n_osm: a['ov'] = 1
        r = np.array(osm_ring[i]).reshape(-1, 2)[:-1]
        xs, zs = proj_x(r[:, 0]), proj_z(r[:, 1])
        a['p'] = [round(float(c), 1) for xz in zip(xs, zs) for c in xz]
        if not np.isnan(fp[k][0]): a['fp'] = [round(float(proj_x(fp[k][0])), 1), round(float(proj_z(fp[k][1])), 1)]
        cx, cz = math.floor(float(xs.mean()) / CELL), math.floor(float(zs.mean()) / CELL)
        # (as JSON text, not dicts: 6.5 M records as dicts ran the machine out of memory)
        cells.setdefault(f'{cx}_{cz}', []).append(json.dumps(osm_id[i]) + ':' + json.dumps(a, separators=(',', ':'), ensure_ascii=False))
        for s in ('h', 'fl', 'roof', 'wc'):
            stats[s] += s in a
    log(f'band {lat:.2f}: {len(sel)} buildings, {len(rows)} Overture; {len(cells)} cells so far')

os.makedirs(OUT, exist_ok=True)
for f in glob.glob(OUT + '/*.json'): os.remove(f)
blocks = {}
for key, recs in cells.items():
    with open(f'{OUT}/{key}.json', 'w', encoding='utf-8') as f: f.write('{' + ','.join(recs) + '}')
    cx, cz = map(int, key.split('_'))
    blocks.setdefault(f'{math.floor(cx / BLOCK)}_{math.floor(cz / BLOCK)}', []).append(key)
with open(f'{OUT}/index.json', 'w') as f: json.dump({'version': 1, 'cellSize': CELL, 'blocks': blocks}, f, separators=(',', ':'))
log(sum(len(v) for v in cells.values()), 'buildings in', len(cells), 'cells', stats)
