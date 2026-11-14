#!/usr/bin/env node
/**
 * Bakes GPU-compressed copies (.ktx2, UASTC 4x4 + mipmaps, flipped for WebGL) of the map's big textures: every
 * texture mapfinal/materials.mtl names, plus the _Normal / _ORM maps next to each cc0textures _Color map (what
 * mapLoader.js `_loadPbrSiblings` loads), wherever it is at least MIN_SIZE px on a side. Each .ktx2 goes next to its
 * original and mapfinal/ktx2.json lists the originals that have one; mapLoader.js loads those instead on phones at
 * High (`ktx2Loader`). Uncompressed the map's textures take ~1.9 GB of GPU memory, compressed about a quarter.
 *
 *   node tools/buildMapKtx2.mjs --basisu <path to basisu(.exe) or basisu_st.wasm> [--force]
 *
 * basisu is Binomial's Basis Universal encoder (github.com/BinomialLLC/basis_universal: build it, or take
 * bin/basisu_st.wasm from the source zip, which this runs through Node's WASI). Re-runnable: textures whose .ktx2
 * is newer than the original are skipped unless --force.
 */
import { readFileSync, writeFileSync, existsSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAP_DIR = join(ROOT, 'mapfinal');
const MIN_SIZE = 1024;

const args = process.argv.slice(2);
const basisu = args.includes('--basisu') ? resolve(args[args.indexOf('--basisu') + 1]) : process.env.BASISU;
const force = args.includes('--force');
if (!basisu || !existsSync(basisu)) {
    console.error('usage: node tools/buildMapKtx2.mjs --basisu <basisu(.exe) | basisu_st.wasm> [--force]');
    process.exit(1);
}

/** Width and height from a PNG or JPEG header (null if it can't tell). */
function imageSize(file) {
    const fd = openSync(file, 'r');
    const buf = Buffer.alloc(Math.min(statSync(file).size, 256 * 1024));
    readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    if (buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
        for (let i = 2; i + 9 < buf.length;) {
            if (buf[i] !== 0xff) { i++; continue; }
            const marker = buf[i + 1];
            if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
            }
            i += 2 + buf.readUInt16BE(i + 2);
        }
    }
    return null;
}

// What the map loads: materials.mtl's maps (colour, alpha) and the cc0textures siblings of the colour maps
const mtl = readFileSync(join(MAP_DIR, 'materials.mtl'), 'utf8');
const textures = new Map();   // absolute path -> { linear }
for (const m of mtl.matchAll(/^\s*map_\w+\s+(.+?)\s*$/gm)) {
    const file = resolve(MAP_DIR, m[1]);
    textures.set(file, { linear: false });
    if (/_Color\.(png|jpe?g)$/i.test(file)) {
        for (const kind of ['_Normal.jpg', '_ORM.jpg']) textures.set(file.replace(/_Color\.(png|jpe?g)$/i, kind), { linear: true, normal: kind === '_Normal.jpg' });
    }
}

/** Runs basisu with `argv`; a .wasm build runs through Node's WASI with the repo mounted at /r. */
function runBasisu(argv, files) {
    if (!basisu.endsWith('.wasm')) { execFileSync(basisu, argv, { stdio: 'pipe' }); return; }
    const toWasi = (p) => '/r/' + relative(ROOT, p).split(sep).join('/');
    const wasiArgs = argv.map((a) => (files.includes(a) ? toWasi(a) : a));
    const runner = `import { WASI } from 'node:wasi'; import { readFileSync } from 'node:fs';
        const wasi = new WASI({ version: 'preview1', args: ['basisu', ...${JSON.stringify(wasiArgs)}], preopens: { '/r': ${JSON.stringify(ROOT)} } });
        const inst = await WebAssembly.instantiate(await WebAssembly.compile(readFileSync(${JSON.stringify(basisu)})), wasi.getImportObject());
        process.exitCode = wasi.start(inst);`;
    execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', runner], { stdio: 'pipe' });
}

const baked = [];
let made = 0, skipped = 0;
for (const [file, { linear, normal }] of textures) {
    if (!existsSync(file)) continue;
    const size = imageSize(file);
    if (!size || Math.max(size.w, size.h) < MIN_SIZE) continue;
    const out = file.replace(/\.[^./\\]+$/, '.ktx2');
    const url = encodeURI('/' + relative(ROOT, file).split(sep).join('/'));
    if (!force && existsSync(out) && statSync(out).mtimeMs >= statSync(file).mtimeMs) {
        baked.push(url);
        skipped++;
        continue;
    }
    const argv = ['-ktx2', '-uastc', '-uastc_level', '2', '-mipmap', '-y_flip',
        ...(normal ? ['-normal_map'] : linear ? ['-linear', '-mip_linear'] : ['-srgb']),
        '-file', file, '-output_file', out];
    process.stdout.write(`${relative(ROOT, file)} (${size.w}x${size.h}${linear ? ', linear' : ''})... `);
    try {
        runBasisu(argv, [file, out]);
        console.log(`${(statSync(out).size / 1e6).toFixed(1)} MB`);
        baked.push(url);
        made++;
    } catch (err) {
        console.log('FAILED');
        console.error(String(err.stderr || err.message).slice(-2000));
    }
}

writeFileSync(join(MAP_DIR, 'ktx2.json'), JSON.stringify({ files: baked.sort() }, null, 1) + '\n');
console.log(`${made} baked, ${skipped} already up to date; mapfinal/ktx2.json lists ${baked.length}`);
