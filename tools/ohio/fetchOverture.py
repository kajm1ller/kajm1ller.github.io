"""
Caches the Overture Maps buildings over Ohio's box (tools/ohio/extractOhio.mjs OHIO_BOX) into
.cache/ohio/overture_ohio.parquet for tools/ohio/buildOhioBuildingAttrs.py: height, floors, roof shape, roof / facade
colour and material, and the footprint (WKB, lon / lat). Free, open data (heights from lidar / ML); the release must be
one Overture still hosts (they keep the last couple: list them at
https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/).

Needs: pip install duckdb.   Run: python tools/ohio/fetchOverture.py [release]
"""
import os, sys, time
import duckdb

RELEASE = sys.argv[1] if len(sys.argv) > 1 else '2026-11-18.0'
BOX = dict(minLat=38.33, maxLat=42.33, minLon=-84.9, maxLon=-80.45)
OUT = '.cache/ohio/overture_ohio.parquet'
os.makedirs('.cache/ohio', exist_ok=True)
c = duckdb.connect()
c.execute("install httpfs; install spatial; load httpfs; load spatial; set s3_region='us-west-2';")
t0 = time.time()
# in latitude bands (each its own query: one failing doesn't lose the rest)
parts = []
lat = BOX['minLat']
while lat < BOX['maxLat']:
    hi = min(BOX['maxLat'], lat + 0.5)
    f = f'.cache/ohio/overture_{lat:.2f}.parquet'
    if not os.path.exists(f):
        c.execute(f"""copy (select height, num_floors, roof_shape, roof_color, facade_color, facade_material, roof_material,
                bbox.xmin as x0, bbox.ymin as y0, bbox.xmax as x1, bbox.ymax as y1, ST_AsWKB(geometry) as wkb
            from read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=buildings/type=building/*', hive_partitioning=1)
            where bbox.xmin > {BOX['minLon']} and bbox.xmax < {BOX['maxLon']} and bbox.ymin >= {lat} and bbox.ymin < {hi})
            to '{f}.part' (format parquet)""")
        os.replace(f + '.part', f)
    n = c.execute(f"select count(*) from read_parquet('{f}')").fetchone()[0]
    print(f'lat {lat:.2f}..{hi:.2f}: {n} buildings ({time.time() - t0:.0f} s)', flush=True)
    parts.append(f)
    lat = hi
c.execute(f"copy (select * from read_parquet({parts!r})) to '{OUT}' (format parquet)")
print('wrote', OUT, c.execute(f"select count(*) from read_parquet('{OUT}')").fetchone()[0], 'buildings', flush=True)
