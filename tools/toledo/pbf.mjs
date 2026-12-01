/**
 * Minimal OpenStreetMap .osm.pbf reader (no dependencies: protobuf by hand, zlib from Node).
 *
 *   for (const block of readPbfBlocks(buffer)) forEachElement(block, { node, way, relation })
 *
 * node(id, lat, lon, tags|null), way(id, refs: number[], tags), relation(id, members: [{type, ref, role}], tags).
 * Tags are plain objects. Ids are JS numbers (exact below 2^53). Only zlib / raw blobs are supported.
 */
import zlib from 'zlib';

class Reader {
    constructor(buf, start = 0, end = buf.length) { this.b = buf; this.p = start; this.end = end; }
    eof() { return this.p >= this.end; }
    varint() {
        // numbers, not bit ops: ids / deltas pass 2^32
        const b = this.b;
        let v = 0, mul = 1, x;
        do { x = b[this.p++]; v += (x & 0x7f) * mul; mul *= 128; } while (x & 0x80);
        return v;
    }
    svarint() { const v = this.varint(); return v % 2 === 1 ? -(v + 1) / 2 : v / 2; }
    /** Reads a field key: returns [fieldNumber, wireType]. */
    key() { const k = this.varint(); return [Math.floor(k / 8), k & 7]; }
    bytes() { const n = this.varint(); const s = this.p; this.p += n; return [s, this.p]; }
    skip(wt) {
        if (wt === 0) this.varint();
        else if (wt === 1) this.p += 8;
        else if (wt === 2) { const n = this.varint(); this.p += n; }
        else if (wt === 5) this.p += 4;
        else throw new Error('bad wire type ' + wt);
    }
}

function packed(buf, [s, e], signed, delta) {
    const r = new Reader(buf, s, e), out = [];
    let acc = 0;
    while (!r.eof()) {
        const v = signed ? r.svarint() : r.varint();
        if (delta) { acc += v; out.push(acc); } else out.push(v);
    }
    return out;
}

/** Yields { type: 'OSMHeader' | 'OSMData', data: Buffer } for each blob in the file. */
export function* readPbfBlobs(file) {
    let p = 0;
    while (p < file.length) {
        const hlen = file.readUInt32BE(p); p += 4;
        const hr = new Reader(file, p, p + hlen);
        let type = '', datasize = 0;
        while (!hr.eof()) {
            const [f, wt] = hr.key();
            if (f === 1) { const [s, e] = hr.bytes(); type = file.toString('utf8', s, e); }
            else if (f === 3) datasize = hr.varint();
            else hr.skip(wt);
        }
        p += hlen;
        const br = new Reader(file, p, p + datasize);
        let data = null;
        while (!br.eof()) {
            const [f, wt] = br.key();
            if (f === 1) { const [s, e] = br.bytes(); data = file.subarray(s, e); }
            else if (f === 3) { const [s, e] = br.bytes(); data = zlib.inflateSync(file.subarray(s, e)); }
            else br.skip(wt);
        }
        p += datasize;
        if (!data) throw new Error('unsupported blob compression in ' + type);
        yield { type, data };
    }
}

/** Calls the handlers for every element of one OSMData blob. Missing handlers skip that kind cheaply. */
export function forEachElement(data, h) {
    const r = new Reader(data);
    const groups = [];
    let strings = [], gran = 100, latOff = 0, lonOff = 0;
    while (!r.eof()) {
        const [f, wt] = r.key();
        if (f === 1) {
            const [s, e] = r.bytes();
            const sr = new Reader(data, s, e);
            while (!sr.eof()) {
                const [sf, swt] = sr.key();
                if (sf === 1) { const [a, b] = sr.bytes(); strings.push(data.toString('utf8', a, b)); } else sr.skip(swt);
            }
        } else if (f === 2) groups.push(r.bytes());
        else if (f === 17) gran = r.varint();
        else if (f === 19) latOff = r.varint();
        else if (f === 20) lonOff = r.varint();
        else r.skip(wt);
    }
    const lat = (v) => 1e-9 * (latOff + gran * v), lon = (v) => 1e-9 * (lonOff + gran * v);
    const tagsOf = (keys, vals) => {
        if (!keys.length) return null;
        const t = {};
        for (let i = 0; i < keys.length; i++) t[strings[keys[i]]] = strings[vals[i]];
        return t;
    };
    for (const [gs, ge] of groups) {
        const g = new Reader(data, gs, ge);
        while (!g.eof()) {
            const [f, wt] = g.key();
            if (wt !== 2) { g.skip(wt); continue; }
            const span = g.bytes();
            if (f === 2 && h.node) {
                const d = new Reader(data, span[0], span[1]);
                let ids = [], lats = [], lons = [], kv = null;
                while (!d.eof()) {
                    const [df, dwt] = d.key();
                    if (df === 1) ids = packed(data, d.bytes(), true, true);
                    else if (df === 8) lats = packed(data, d.bytes(), true, true);
                    else if (df === 9) lons = packed(data, d.bytes(), true, true);
                    else if (df === 10) kv = packed(data, d.bytes(), false, false);
                    else d.skip(dwt);
                }
                let k = 0;
                for (let i = 0; i < ids.length; i++) {
                    let tags = null;
                    if (kv) {
                        while (k < kv.length && kv[k] !== 0) {
                            (tags || (tags = {}))[strings[kv[k]]] = strings[kv[k + 1]];
                            k += 2;
                        }
                        k++;
                    }
                    h.node(ids[i], lat(lats[i]), lon(lons[i]), tags);
                }
            } else if (f === 1 && h.node) {
                const d = new Reader(data, span[0], span[1]);
                let id = 0, la = 0, lo = 0, keys = [], vals = [];
                while (!d.eof()) {
                    const [df, dwt] = d.key();
                    if (df === 1) id = d.svarint();
                    else if (df === 2) keys = packed(data, d.bytes(), false, false);
                    else if (df === 3) vals = packed(data, d.bytes(), false, false);
                    else if (df === 8) la = d.svarint();
                    else if (df === 9) lo = d.svarint();
                    else d.skip(dwt);
                }
                h.node(id, lat(la), lon(lo), tagsOf(keys, vals));
            } else if (f === 3 && h.way) {
                const d = new Reader(data, span[0], span[1]);
                let id = 0, keys = [], vals = [], refs = [];
                while (!d.eof()) {
                    const [df, dwt] = d.key();
                    if (df === 1) id = d.varint();
                    else if (df === 2) keys = packed(data, d.bytes(), false, false);
                    else if (df === 3) vals = packed(data, d.bytes(), false, false);
                    else if (df === 8) refs = packed(data, d.bytes(), true, true);
                    else d.skip(dwt);
                }
                h.way(id, refs, tagsOf(keys, vals) || {});
            } else if (f === 4 && h.relation) {
                const d = new Reader(data, span[0], span[1]);
                let id = 0, keys = [], vals = [], roles = [], mem = [], types = [];
                while (!d.eof()) {
                    const [df, dwt] = d.key();
                    if (df === 1) id = d.varint();
                    else if (df === 2) keys = packed(data, d.bytes(), false, false);
                    else if (df === 3) vals = packed(data, d.bytes(), false, false);
                    else if (df === 8) roles = packed(data, d.bytes(), false, false);
                    else if (df === 9) mem = packed(data, d.bytes(), true, true);
                    else if (df === 10) types = packed(data, d.bytes(), false, false);
                    else d.skip(dwt);
                }
                const members = mem.map((ref, i) => ({ type: ['node', 'way', 'relation'][types[i]], ref, role: strings[roles[i]] }));
                h.relation(id, members, tagsOf(keys, vals) || {});
            }
        }
    }
}

/** Runs handlers over every element of the file (one pass). */
export function scanPbf(file, handlers) {
    for (const blob of readPbfBlobs(file)) if (blob.type === 'OSMData') forEachElement(blob.data, handlers);
}
