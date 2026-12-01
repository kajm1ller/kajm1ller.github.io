/**
 * tools/geotiff.mjs
 *
 * GeoTIFF reading (classic + BigTIFF, strips / tiles, none / deflate / LZW, horizontal predictor, 8-bit), downloads and
 * sparse range-read copies of remote COGs. Shared by tools/buildVegetation.mjs and tools/ohio/buildOhioCover.mjs.
 */
import fs from 'fs';
import zlib from 'zlib';

// ---------------------------------------------------------------------------------------------
export function openTiff(file) {
    const fd = fs.openSync(file, 'r');
    const read = (off, len) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, off); return b; };
    const h = read(0, 16), big = h.readUInt16LE(2) === 43;
    const ifd = big ? Number(h.readBigUInt64LE(8)) : h.readUInt32LE(4);
    const cnt = big ? Number(read(ifd, 8).readBigUInt64LE(0)) : read(ifd, 2).readUInt16LE(0);
    const es = big ? 20 : 12, ents = read(ifd + (big ? 8 : 2), cnt * es), tags = {};
    for (let i = 0; i < cnt; i++) {
        const e = i * es, tag = ents.readUInt16LE(e), type = ents.readUInt16LE(e + 2);
        const n = big ? Number(ents.readBigUInt64LE(e + 4)) : ents.readUInt32LE(e + 4);
        const size = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8, 16: 8 }[type] || 4, inl = big ? 8 : 4, total = n * size;
        const buf = total <= inl ? ents.subarray(e + (big ? 12 : 8), e + (big ? 12 : 8) + total) : read(big ? Number(ents.readBigUInt64LE(e + 12)) : ents.readUInt32LE(e + 8), total);
        const v = [];
        for (let k = 0; k < n; k++) v.push(size === 1 ? buf[k] : size === 2 ? buf.readUInt16LE(k * 2) : type === 12 ? buf.readDoubleLE(k * 8) : size === 8 ? Number(buf.readBigUInt64LE(k * 8)) : buf.readUInt32LE(k * 4));
        tags[tag] = v;
    }
    const W = tags[256][0], H = tags[257][0], comp = (tags[259] || [1])[0], pred = (tags[317] || [1])[0];
    const tiled = !!tags[324], bw = tiled ? tags[322][0] : W, bh = tiled ? tags[323][0] : (tags[278] || [H])[0];
    const offs = tiled ? tags[324] : tags[273], lens = tiled ? tags[325] : tags[279];
    const cache = new Map();
    function block(i) {
        let b = cache.get(i);
        if (b) return b;
        const raw = read(offs[i], lens[i]);
        b = comp === 1 ? raw : comp === 8 || comp === 32946 ? zlib.inflateSync(raw) : comp === 5 ? lzw(raw, bw * bh) : null;
        if (!b) throw new Error('compression ' + comp);
        if (pred === 2) for (let y = 0; y < bh; y++) for (let x = 1; x < bw; x++) b[y * bw + x] = (b[y * bw + x] + b[y * bw + x - 1]) & 255;
        if (cache.size > 4096) cache.clear();
        cache.set(i, b);
        return b;
    }
    const across = Math.ceil(W / bw);
    return {
        W, H, tags,
        scale: tags[33550], tie: tags[33922],
        at(x, y) {
            if (x < 0 || y < 0 || x >= W || y >= H) return 0;
            const bx = Math.floor(x / bw), by = Math.floor(y / bh);
            return block(by * across + bx)[(y - by * bh) * bw + (x - bx * bw)];
        },
        close() { fs.closeSync(fd); cache.clear(); }
    };
}
function lzw(src, outLen) {
    const out = Buffer.alloc(outLen); let op = 0, bitPos = 0, width = 9;
    let dict = [], prev = null;
    const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict.push([i]); dict.push(null, null); width = 9; };
    reset();
    const next = () => { let v = 0; for (let i = 0; i < width; i++) { const byte = src[(bitPos + i) >> 3]; v = (v << 1) | ((byte >> (7 - ((bitPos + i) & 7))) & 1); } bitPos += width; return v; };
    while ((bitPos + width) <= src.length * 8) {
        const code = next();
        if (code === 257) break;
        if (code === 256) { reset(); prev = null; continue; }
        let entry = dict[code];
        if (!entry) entry = prev.concat([prev[0]]);
        for (const v of entry) if (op < outLen) out[op++] = v;
        if (prev) dict.push(prev.concat([entry[0]]));
        prev = entry;
        if (dict.length + 1 >= (1 << width) && width < 12) width++;
    }
    return out;
}

export async function download(url, file) {
    if (fs.existsSync(file)) return;
    console.log('downloading', url);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
/** Range-reads just the tiles of a remote COG we need into a sparse local copy (header + those tiles). */
export async function sparseCog(url, file, needTile) {
    if (fs.existsSync(file)) return;
    const get = async (a, b) => Buffer.from(await (await fetch(url, { headers: { Range: `bytes=${a}-${b}` } })).arrayBuffer());
    const head = await get(0, 65535);
    fs.writeFileSync(file + '.head', head);
    const t = openTiff(file + '.head');   // offsets live in the first 64 KB for these COGs
    const bw = t.tags[322][0], across = Math.ceil(t.W / bw), offs = t.tags[324], lens = t.tags[325];
    const end = Math.max(...offs.map((o, i) => (needTile(i % across, Math.floor(i / across), bw) ? o + lens[i] : 0)));
    const out = Buffer.alloc(end);
    head.copy(out, 0);
    for (let i = 0; i < offs.length; i++) {
        if (!needTile(i % across, Math.floor(i / across), bw)) continue;
        (await get(offs[i], offs[i] + lens[i] - 1)).copy(out, offs[i]);
    }
    t.close(); fs.unlinkSync(file + '.head');
    fs.writeFileSync(file, out);
}
