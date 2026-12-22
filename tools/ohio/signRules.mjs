/**
 * tools/ohio/signRules.mjs
 *
 * Which approaches to a junction get a stop / yield sign, for the statewide sign bake (buildOhioProps.mjs). OSM tags
 * few of Ohio's stop signs, so where a junction has none the minor road stops:
 *   - OSM first: an approach with a highway=stop / give_way node on it near the junction gets that; stop=all (or every
 *     approach tagged stop) makes it an all-way stop. A junction with any of these takes nothing else.
 *   - a roundabout: every approach into it yields.
 *   - else the through road (the highest-ranked approaches, paired with the one most nearly opposite) runs free and
 *     every other approach stops; four or more equal approaches of tertiary or more are an all-way stop.
 * Approaches: { dx, dz (out of the junction along the road), rank, incoming, roundabout, osm: 'stop'|'yield'|'all'|null }.
 * Returns one of null | 'stop' | 'allway' | 'yield' per approach.
 */
export const RANK = { residential: 1, living_street: 1, unclassified: 1, tertiary: 2, secondary: 3, primary: 4, trunk: 5 };

export function junctionControl(apps, hash = 0.5) {
    const out = apps.map(() => null);
    if (apps.length < 3) return out;
    if (apps.some((a) => a.osm)) {
        const all = apps.some((a) => a.osm === 'all') || apps.filter((a) => a.incoming).every((a) => a.osm === 'stop');
        apps.forEach((a, i) => { if (a.incoming && (all || a.osm)) out[i] = all ? 'allway' : a.osm; });
        return out;
    }
    if (apps.some((a) => a.roundabout)) {
        apps.forEach((a, i) => { if (a.incoming && !a.roundabout) out[i] = 'yield'; });
        return out;
    }
    const top = Math.max(...apps.map((a) => a.rank));
    const major = apps.map((a, i) => i).filter((i) => apps[i].rank === top);
    if (major.length >= 4 && top >= 2) {
        apps.forEach((a, i) => { if (a.incoming) out[i] = 'allway'; });
        return out;
    }
    // the free pair: the most nearly opposite pair among the major ones, or the lone major one and its opposite
    const dot = (i, j) => apps[i].dx * apps[j].dx + apps[i].dz * apps[j].dz;
    let free = [];
    if (major.length === 1) {
        const m = major[0];
        let best = -1, bd = -0.5;
        apps.forEach((_, j) => { if (j !== m && dot(m, j) < bd) { bd = dot(m, j); best = j; } });
        free = best >= 0 ? [m, best] : [m];
    } else if (major.length === 2) free = major;
    else {
        let bd = Infinity;
        for (let a = 0; a < major.length; a++) for (let b = a + 1; b < major.length; b++) {
            // (a tie between two crossing pairs at a 4-way of side streets: the hash picks the axis)
            const d = dot(major[a], major[b]) + (a === 0 ? (hash - 0.5) * 0.01 : 0);
            if (d < bd) { bd = d; free = [major[a], major[b]]; }
        }
    }
    apps.forEach((a, i) => { if (a.incoming && !free.includes(i)) out[i] = 'stop'; });
    return out;
}

/** US speed limit (mph) for a road with no maxspeed tag; 0 = no sign. */
export function defaultMph(hw, builtUp) {
    if (hw === 'motorway') return builtUp ? 65 : 70;
    if (hw === 'trunk') return builtUp ? 45 : 55;
    if (hw === 'primary' || hw === 'secondary' || hw === 'tertiary') return builtUp ? 35 : 55;
    if (hw === 'unclassified') return builtUp ? 25 : 55;
    if (hw === 'residential' || hw === 'living_street') return 25;
    return 0;
}

/** maxspeed tag -> mph (0 if none / unreadable); bare numbers are km/h as OSM says. */
export function parseMph(v) {
    if (!v) return 0;
    const m = /^(\d+)\s*(mph)?$/.exec(String(v).trim());
    if (!m) return 0;
    const n = +m[1];
    return m[2] ? n : Math.round(n / 1.609 / 5) * 5;
}
