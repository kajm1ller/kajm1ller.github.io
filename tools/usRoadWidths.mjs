#!/usr/bin/env node
/**
 * tools/usRoadWidths.mjs
 *
 * US road widths for OSM2World. Untagged, OSM2World draws roads at German defaults: residential / tertiary /
 * unclassified 4 m (one lane for two-way traffic), primary 7.1 m, 3.5 m a lane, no shoulders. This writes a `width`
 * tag (kerb to kerb, or edge of shoulder to edge of shoulder) onto every road way that has none, marked
 * `us:width=yes` so a re-run replaces its own and never a mapper's. Everything baked from the .osm then follows: the
 * drawn asphalt (OSM2World), cityNav's measured half-widths, kerbs / sidewalks, markings (they read `width`).
 *
 *   node tools/usRoadWidths.mjs <file.osm> [...]     rewrites each in place (idempotent)
 *   import { usRoadWidth, widenOsmText } from './usRoadWidths.mjs'
 */
import fs from 'fs';
import { fileURLToPath } from 'url';

const ONEWAY_IMPLIED = new Set(['motorway', 'motorway_link']);

/** Metres for a road's tags (an object), or null when it isn't a road this sets (paths, tracks, areas, tagged). */
export function usRoadWidth(t) {
    const hw = t.highway;
    if (!hw || t.area === 'yes') return null;
    const oneway = ['yes', '1', 'true', '-1'].includes(t.oneway) || t.junction === 'roundabout' || (ONEWAY_IMPLIED.has(hw) && t.oneway !== 'no');
    const tagged = parseInt(t.lanes, 10);
    const lanes = (d) => (tagged > 0 ? tagged : d);
    const r = (w) => Math.round(w * 10) / 10;
    switch (hw) {
        case 'motorway': case 'trunk':
            // 3.6 m lanes, a 3 m outside shoulder and 1.2 m inside (a two-way trunk: 2.4 m each side)
            return oneway ? r(3.6 * lanes(2) + 4.2) : r(3.6 * lanes(4) + 4.8);
        case 'motorway_link': case 'trunk_link':
            return r(3.6 * lanes(1) + 3.0);
        case 'primary': case 'secondary':
            return oneway ? r(3.6 * lanes(2) + 1.8) : r(3.6 * lanes(2) + 2.4);
        case 'primary_link': case 'secondary_link': case 'tertiary_link':
            return r(3.6 * lanes(1) + 1.2);
        case 'tertiary':
            return oneway ? r(3.4 * lanes(1) + 1.8) : r(3.4 * lanes(2) + 1.2);
        case 'residential': case 'living_street':
            // ~30 ft kerb to kerb: two lanes and parking
            if (tagged > 0) return r(3.3 * tagged + 2.4);
            return oneway ? 6.0 : 9.0;
        case 'unclassified': case 'road':
            return oneway ? r(3.2 * lanes(1) + 0.6) : r(3.2 * lanes(2) + 0.6);
        case 'busway':
            return r(3.6 * lanes(oneway ? 1 : 2) + 1.0);
        case 'service':
            return { driveway: 3.6, parking_aisle: 7.2, alley: 4.8, 'drive-through': 3.6, emergency_access: 3.6 }[t.service] || 5.5;
        default:
            return null;
    }
}

const TAG = /<tag k="([^"]*)" v="([^"]*)"\s*\/>/;
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The .osm text with US widths on its roads; { text, set } (set: how many ways got one). */
export function widenOsmText(text) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/);
    const out = [];
    let set = 0;
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (!/^\s*<way[\s>]/.test(l) || /\/>\s*$/.test(l)) { out.push(l); continue; }
        // the way's lines up to </way>
        let j = i + 1;
        while (j < lines.length && !/^\s*<\/way>/.test(lines[j])) j++;
        const body = lines.slice(i + 1, j);
        const t = {};
        for (const b of body) { const m = TAG.exec(b); if (m) t[unesc(m[1])] = unesc(m[2]); }
        const ours = t['us:width'] === 'yes';
        const kept = ours ? body.filter((b) => !/<tag k="(width|us:width)"/.test(b)) : body;
        if (ours) { delete t.width; delete t['us:width']; }
        const w = t.width === undefined ? usRoadWidth(t) : null;
        out.push(l);
        for (const b of kept) out.push(b);
        if (w) {
            const ind = (kept.find((b) => /<tag /.test(b)) || '    ').match(/^\s*/)[0];
            out.push(`${ind}<tag k="us:width" v="yes"/>`, `${ind}<tag k="width" v="${w}"/>`);
            set++;
        }
        if (j < lines.length) out.push(lines[j]);
        i = j;
    }
    return { text: out.join(eol), set };
}

export function widenOsmFile(file) {
    const { text, set } = widenOsmText(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file + '.tmp', text);
    fs.renameSync(file + '.tmp', file);
    return set;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    for (const f of process.argv.slice(2)) console.log(f, widenOsmFile(f), 'roads widened');
}
