/**
 * js/game/forecast.js
 *
 * The weather by itself: what it is at any moment, worked out from the clock alone, so every game (and the server)
 * has the same weather at the same time with nothing sent, and the phone's Weather app can show what's coming.
 * No three.js; the server loads it too (multiplayerServer.js).
 *
 * Time is game hours since the epoch: `gameHours(ms) = ms / 60000` (dayNight.js: one game day is 24 real minutes).
 * Each game day is cut into spells (clear 3-8 h, clouds, rain, a thunderstorm 1-3 h, which can spin up a tornado,
 * snow in winter) chained by how weather goes from one to the next; a day's spells come from a generator seeded by
 * the day, so they never change once you've seen them.
 *
 *   weatherAt(h)             { kind, intensity, start, end, id }   the spell at game hour h (id: same all through it)
 *   hourly(h, n)             n hours from h: { h, kind, intensity, temp (°F), precip (% chance), wind (mph) }
 *   daily(h, n)              n days from h's: { day, kind (the worst of it), hi, lo, precip }
 *   alerts(h)                [{ level: 'warning' | 'watch', kind, title, text, until }]   what the app (and a toast) warns of
 *   spellWeather(spell, ms)  the weather.js message for a spell (the tornado's path is the caller's: it's aimed at a player)
 */

export const MS_PER_GAME_HOUR = 60000;
export const gameHours = (ms) => ms / MS_PER_GAME_HOUR;

// What each kind goes to next (weights), and how long a spell of it lasts (game hours)
const NEXT = {
    clear:        { clear: 25, clouds: 50, rain: 13, thunderstorm: 12 },
    clouds:       { clear: 35, clouds: 8, rain: 32, thunderstorm: 25 },
    rain:         { clear: 15, clouds: 40, rain: 8, thunderstorm: 37 },
    thunderstorm: { clear: 10, clouds: 25, rain: 35, tornado: 30 },
    tornado:      { thunderstorm: 100 },
    blizzard:     { clear: 25, clouds: 55, blizzard: 20 }
};
const LENGTH = { clear: [3, 8], clouds: [2, 6], rain: [2, 5], thunderstorm: [1, 3], tornado: [1.5, 1.5], blizzard: [2, 5] };
const INTENSITY = { clear: [0, 0], clouds: [0.45, 1], rain: [0.4, 1], thunderstorm: [0.7, 1], tornado: [1, 1], blizzard: [0.5, 1] };
/** How bad a kind is (the day's icon is its worst). */
export const SEVERITY = { clear: 0, clouds: 1, rain: 2, blizzard: 3, thunderstorm: 3, tornado: 4 };
const WET = { rain: 1, thunderstorm: 1, tornado: 1, blizzard: 1 };

function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function pick(weights, r) {
    let total = 0;
    for (const k in weights) total += weights[k];
    let x = r * total;
    for (const k in weights) { x -= weights[k]; if (x <= 0) return k; }
    return Object.keys(weights)[0];
}

/** The real month (0..11) at game hour h: the season (snow in winter, warmer in summer). */
function monthAt(h) { return held === null ? new Date(h * MS_PER_GAME_HOUR).getUTCMonth() : held; }
let held = null;
/** Holds the month (0..11; null: the real one) for this game: the Season setting. The forecast is worked out again. */
export function holdMonth(m) { if (m === held) return false; held = m; _days.clear(); return true; }
export { monthAt };
const winter = (m) => m === 11 || m <= 1;

const _days = new Map();
/** Day d's spells ({ kind, intensity, start, end, id } in game hours since the epoch), cached. */
export function daySpells(d) {
    let s = _days.get(d);
    if (s) return s;
    const r = mulberry(d * 2654435761 + 977);
    const m = monthAt(d * 24 + 12);
    // where the day starts (its own seed: no chain back to the epoch; the 8 s blend covers a jump at midnight)
    const prev = mulberry((d - 1) * 2654435761 + 977);
    let kind = pick({ clear: 45, clouds: 35, rain: 12, thunderstorm: 8 }, prev());
    s = [];
    let t = d * 24, i = 0;
    while (t < (d + 1) * 24) {
        if (i > 0) kind = pick(NEXT[kind] || NEXT.clear, r());
        // winter: rain (and some storms) fall as snow instead
        if (winter(m) && (kind === 'rain' || kind === 'thunderstorm') && r() < 0.45) kind = 'blizzard';
        const [a, b] = LENGTH[kind], [ia, ib] = INTENSITY[kind];
        const len = a + (b - a) * r();
        const end = Math.min((d + 1) * 24, t + len);
        s.push({ kind, intensity: Math.round((ia + (ib - ia) * r()) * 100) / 100, start: t, end, id: d * 100 + i });
        t = end;
        i++;
    }
    _days.set(d, s);
    if (_days.size > 64) _days.delete(_days.keys().next().value);
    return s;
}

/** The spell at game hour h. */
export function weatherAt(h) {
    const d = Math.floor(h / 24);
    for (const sp of daySpells(d)) if (h >= sp.start && h < sp.end) return sp;
    const s = daySpells(d);
    return s[s.length - 1];
}

// ---- What the app shows ----
/** Ohio's normal highs / lows by month (°F, Toledo-ish). */
const NORMAL_HI = [32, 36, 47, 60, 71, 80, 84, 82, 75, 63, 49, 37];
const NORMAL_LO = [18, 20, 29, 39, 50, 59, 63, 61, 54, 42, 33, 24];
function noise(h, salt) { return mulberry(Math.floor(h) * 7919 + salt)() * 2 - 1; }

/** The temperature (°F) at game hour h: the season, the time of day (coolest at 6, warmest at 15), the weather. */
export function tempAt(h) {
    const m = monthAt(h), hod = ((h % 24) + 24) % 24;
    const hi = NORMAL_HI[m] + noise(h / 24, 31) * 6, lo = NORMAL_LO[m] + noise(h / 24, 37) * 5;
    // warming from 6:00 to 15:00, cooling through the 15 hours after
    const k = hod >= 6 && hod <= 15 ? 0.5 - 0.5 * Math.cos(Math.PI * (hod - 6) / 9) : 0.5 + 0.5 * Math.cos(Math.PI * ((hod - 15 + 24) % 24) / 15);
    const w = weatherAt(h), cool = { clear: 0, clouds: -2, rain: -5, thunderstorm: -7, tornado: -6, blizzard: -6 }[w.kind] * (0.5 + 0.5 * w.intensity);
    return Math.round(lo + (hi - lo) * Math.max(0, Math.min(1, k)) + cool);
}

/** The % chance of rain / snow at game hour h, as a forecast made at `from`: surer close by, hazier further out. */
export function precipChance(h, from = h) {
    const ahead = Math.max(0, h - from), blur = Math.min(0.6, ahead / 48);
    let wet = WET[weatherAt(h).kind] ? 1 : 0;
    // nearby wet spells bleed in (the timing of a front is never quite known)
    const span = 1 + ahead / 8;
    for (const dh of [-span, span]) if (WET[weatherAt(h + dh).kind]) wet = Math.max(wet, 0.35);
    const n = noise(h, 53) * 8 * (0.3 + blur);
    const p = wet >= 1 ? 92 - blur * 40 + n : wet > 0 ? 25 + blur * 20 + n : 4 + blur * 15 + Math.abs(n);
    return Math.max(0, Math.min(100, Math.round(p / 5) * 5));
}

export function windAt(h) {
    const w = weatherAt(h), base = { clear: 5, clouds: 9, rain: 12, thunderstorm: 20, tornado: 35, blizzard: 28 }[w.kind];
    return Math.max(0, Math.round(base * (0.6 + 0.5 * w.intensity) + noise(h, 71) * 4));
}

export function hourly(h, n = 12) {
    const out = [];
    for (let i = 0; i < n; i++) {
        const t = Math.floor(h) + i, w = weatherAt(t + 0.5);
        out.push({ h: t, kind: w.kind, intensity: w.intensity, temp: tempAt(t), precip: precipChance(t + 0.5, h), wind: windAt(t) });
    }
    out[0].kind = weatherAt(h).kind;
    return out;
}

export function daily(h, n = 5) {
    const d0 = Math.floor(h / 24), out = [];
    for (let i = 0; i < n; i++) {
        const d = d0 + i;
        let worst = 'clear', hi = -999, lo = 999, precip = 0;
        for (const sp of daySpells(d)) if ((SEVERITY[sp.kind] || 0) > (SEVERITY[worst] || 0)) worst = sp.kind;
        for (let k = 0; k < 24; k += 3) {
            const t = d * 24 + k;
            hi = Math.max(hi, tempAt(t)); lo = Math.min(lo, tempAt(t));
            precip = Math.max(precip, precipChance(t + 0.5, h));
        }
        hi = Math.max(hi, tempAt(d * 24 + 15));
        out.push({ day: d, kind: worst, hi, lo, precip });
    }
    return out;
}

/** What to warn of at game hour h: a tornado down now (warning) or in the next 3 h (watch), storms, snow. */
export function alerts(h) {
    const out = [], now = weatherAt(h);
    const ahead = [];
    for (let t = now.end; t < h + 4; ) { const s = weatherAt(t + 0.001); ahead.push(s); t = s.end; }
    if (now.kind === 'tornado') out.push({ level: 'warning', kind: 'tornado', title: 'TORNADO WARNING', text: 'A tornado is on the ground nearby. Take shelter now: get inside, to the lowest floor, away from windows.', until: now.end });
    else if (ahead.some((s) => s.kind === 'tornado')) out.push({ level: 'watch', kind: 'tornado', title: 'Tornado Watch', text: 'Conditions are right for tornadoes in the next few hours. Be ready to take shelter.', until: ahead.find((s) => s.kind === 'tornado').end });
    if (now.kind === 'thunderstorm') out.push({ level: 'warning', kind: 'thunderstorm', title: 'Severe Thunderstorm Warning', text: 'Damaging winds, heavy rain and frequent lightning. Stay indoors.', until: now.end });
    else if (now.kind !== 'tornado' && ahead.some((s) => s.kind === 'thunderstorm' && s.start < h + 2)) out.push({ level: 'watch', kind: 'thunderstorm', title: 'Severe Thunderstorm Watch', text: 'Storms are building and could turn severe within the next two hours.', until: h + 2 });
    if (now.kind === 'blizzard') out.push({ level: 'warning', kind: 'blizzard', title: 'Winter Storm Warning', text: 'Heavy snow and blowing snow: poor visibility. Avoid travel.', until: now.end });
    return out;
}

/** The weather.js message for a spell (`tornado` path left to the caller). */
export function spellWeather(sp) {
    return { kind: sp.kind, intensity: sp.kind === 'clear' ? 0 : sp.intensity, seed: (sp.id * 2654435761) >>> 0, at: sp.start * MS_PER_GAME_HOUR };
}

export const KIND_LABEL = { clear: 'Clear', clouds: 'Cloudy', rain: 'Rain', thunderstorm: 'Thunderstorms', tornado: 'Tornado', blizzard: 'Snow' };
