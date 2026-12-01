/**
 * Shared settings for the Toledo extension of the map (tools/toledo/*).
 *
 * Toledo is exported by OSM2World in the same frame as Bowling Green's /mapfinal: every region
 * file gets a <bounds> centred on BG's OSM2World origin, which OSM2World uses as its projection
 * origin (MetricMapProjection), so the parts need the same MAP_OFFSET as /mapfinal and no other
 * transform.
 */

// Bowling Green's extract (newmap2/OSM2World-latest-bin/map.osm) and its OSM2World origin.
export const BG_BOUNDS = Object.freeze({ minLat: 41.3023, minLon: -83.7549, maxLat: 41.4497, maxLon: -83.5579 });
export const O2W_ORIGIN = Object.freeze({
    lat: (BG_BOUNDS.minLat + BG_BOUNDS.maxLat) / 2,   // 41.376
    lon: (BG_BOUNDS.minLon + BG_BOUNDS.maxLon) / 2,   // -83.6564
});

// Toledo + Maumee, Perrysburg, Rossford, Sylvania edge, Oregon's west side, and the corridor
// down to BG's extract (its south edge is BG's north edge).
export const TOLEDO_BBOX = Object.freeze({ minLat: 41.4497, minLon: -83.755, maxLat: 41.74, maxLon: -83.42 });

// Overpass download tiles (each small enough for the public server).
export const FETCH_GRID = Object.freeze({ rows: 6, cols: 5 });

// OSM2World export regions: each a separate run (memory), each way / relation in exactly one.
export const REGION_GRID = Object.freeze({ rows: 4, cols: 3 });

/** <bounds> for a region file: centred on O2W_ORIGIN and big enough to hold the whole extract. */
export function fakeBoundsXml() {
    const halfLat = Math.max(O2W_ORIGIN.lat - BG_BOUNDS.minLat, TOLEDO_BBOX.maxLat - O2W_ORIGIN.lat) + 0.02;
    const halfLon = Math.max(O2W_ORIGIN.lon - TOLEDO_BBOX.minLon, TOLEDO_BBOX.maxLon - O2W_ORIGIN.lon) + 0.02;
    const f = (v) => v.toFixed(7);
    return `<bounds minlat="${f(O2W_ORIGIN.lat - halfLat)}" minlon="${f(O2W_ORIGIN.lon - halfLon)}" maxlat="${f(O2W_ORIGIN.lat + halfLat)}" maxlon="${f(O2W_ORIGIN.lon + halfLon)}"/>`;
}
