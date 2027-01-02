/**
 * js/game/settings.js
 *
 * The game's settings: what there is (SETTINGS), their values (saved in localStorage `kajsim.settings.v1`) and the rows of
 * the settings menu that show them. What each one does is game.html's (SETTINGS MENU: `settings.on(key, fn)`).
 *
 *   const s = createSettings({ storage: localStorage });
 *   s.get('fov'); s.set('fov', 90); s.on('fov', (v) => ...); s.applyAll(); s.reset();
 *   buildSettingRows(s, rootEl, { hide: new Set(['shadows']) })   // fills every [data-settings="<tab>"] under rootEl
 */
export const SETTINGS_KEY = 'kajsim.settings.v1';

const pct = (v) => `${Math.round(v * 100)}%`;

/** { key, tab, label, hint?, type: 'toggle' | 'range' | 'select', def, min, max, step, options: [[value, label]], fmt(v), session: true = not saved } */
export const SETTINGS = [
    { key: 'viewDistance', tab: 'graphics', label: 'View distance', type: 'range', min: 0.4, max: 2, step: 0.1, def: 1, fmt: pct, hint: 'How far you see before the fog. Lower runs faster.' },
    { key: 'renderScale', tab: 'graphics', label: 'Resolution', type: 'range', min: 0.5, max: 1.5, step: 0.05, def: 1, fmt: pct, hint: 'Lower runs faster, higher is sharper.' },
    { key: 'fpsCap', tab: 'graphics', label: 'Frame rate limit', type: 'select', def: 0, options: [[0, 'Unlimited'], [30, '30 fps'], [60, '60 fps'], [90, '90 fps'], [120, '120 fps'], [144, '144 fps']] },
    { key: 'brightness', tab: 'graphics', label: 'Brightness', type: 'range', min: 0.6, max: 1.8, step: 0.05, def: 1, fmt: pct },
    { key: 'shadows', tab: 'graphics', label: 'Sun shadows', type: 'toggle', def: true },
    { key: 'ao', tab: 'graphics', label: 'Ambient occlusion', type: 'toggle', def: true, hint: 'Soft shading in corners.' },
    { key: 'bloom', tab: 'graphics', label: 'Bloom', type: 'toggle', def: true, hint: 'Glow round bright lights.' },
    { key: 'rayTracing', tab: 'graphics', label: 'Ray tracing', type: 'select', def: 'high', options: [['off', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], hint: 'How finely light is traced. Lower runs faster.' },
    { key: 'rtReflections', tab: 'graphics', label: 'Ray traced reflections', type: 'toggle', def: true, hint: 'Puddles, glass and car paint mirror what is really there.' },
    { key: 'sunbeams', tab: 'graphics', label: 'Sunbeams', type: 'toggle', def: true },
    { key: 'motionBlur', tab: 'graphics', label: 'Motion blur when driving', type: 'range', min: 0, max: 1, step: 0.05, def: 1, fmt: pct },
    { key: 'grass', tab: 'graphics', label: 'Grass', type: 'toggle', def: true },

    { key: 'fov', tab: 'display', label: 'Field of view', type: 'range', min: 60, max: 110, step: 1, def: 75, fmt: (v) => `${v}°` },
    { key: 'cameraShake', tab: 'display', label: 'Camera shake', type: 'range', min: 0, max: 1, step: 0.05, def: 1, fmt: pct },
    { key: 'hud', tab: 'display', label: 'Show the HUD', type: 'toggle', def: true, hint: 'Off hides every panel on screen. ` still opens this menu.' },
    { key: 'uiScale', tab: 'display', label: 'HUD size', type: 'range', min: 0.8, max: 1.6, step: 0.05, def: 1, fmt: pct },
    { key: 'hints', tab: 'display', label: 'Control hints', type: 'select', def: 'auto', options: [['auto', 'When you switch item'], ['always', 'Always'], ['off', 'Off']], hint: 'What the thing in your hand does, along the bottom.' },
    { key: 'crosshair', tab: 'display', label: 'Crosshair', type: 'toggle', def: true },
    { key: 'minimap', tab: 'display', label: 'Minimap', type: 'toggle', def: true },
    { key: 'coords', tab: 'display', label: 'Coordinates', type: 'toggle', def: typeof location !== 'undefined' && /[?&]map=test\b/.test(location.search) },
    { key: 'fps', tab: 'display', label: 'Frame rate counter', type: 'toggle', def: false },

    { key: 'masterVolume', tab: 'sound', label: 'Master volume', type: 'range', min: 0, max: 1, step: 0.01, def: 1, fmt: pct },
    { key: 'music', tab: 'sound', label: 'Background music', type: 'toggle', def: true, hint: 'Off: hear the town instead. Birds, wind, passing cars, people talking.' },
    { key: 'ambientVolume', tab: 'sound', label: 'Town sounds', type: 'range', min: 0, max: 1.5, step: 0.05, def: 1, fmt: pct, hint: 'How loud they are with the background music off.' },
    { key: 'musicVolume', tab: 'sound', label: 'Music and car radio', type: 'range', min: 0, max: 1, step: 0.01, def: 1, fmt: pct },
    { key: 'voices', tab: 'sound', label: 'People speak out loud', type: 'toggle', def: true, hint: 'Off leaves their speech bubbles.' },
    { key: 'voiceVolume', tab: 'sound', label: 'Voice volume', type: 'range', min: 0, max: 1, step: 0.01, def: 1, fmt: pct },
    { key: 'muteUnfocused', tab: 'sound', label: 'Mute when the window is in the background', type: 'toggle', def: false },

    { key: 'mouseSens', tab: 'controls', label: 'Mouse sensitivity', type: 'range', min: 0.1, max: 3, step: 0.05, def: 1, fmt: (v) => `${v.toFixed(2)}x` },
    { key: 'aimSens', tab: 'controls', label: 'Sensitivity while aiming', type: 'range', min: 0.1, max: 2, step: 0.05, def: 1, fmt: (v) => `${v.toFixed(2)}x`, hint: 'On top of mouse sensitivity.' },
    { key: 'invertY', tab: 'controls', label: 'Invert vertical look', type: 'toggle', def: false },
    { key: 'escMenu', tab: 'controls', label: 'Esc opens this menu', type: 'toggle', def: true },

    { key: 'police', tab: 'gameplay', label: 'Police', type: 'toggle', def: true, hint: 'Off: nothing you do gets you wanted, nobody calls 911, and any chase ends now.' },
    { key: 'godMode', tab: 'gameplay', label: 'God mode', type: 'toggle', def: false, session: true, hint: 'You take no damage. Off again when you reload.' },
    { key: 'infiniteAmmo', tab: 'gameplay', label: 'Infinite ammo', type: 'toggle', def: false, session: true, hint: 'Off again when you reload.' },
    { key: 'traffic', tab: 'gameplay', label: 'Traffic in town', type: 'range', min: 0, max: 1, step: 0.1, def: 1, fmt: pct },
    { key: 'people', tab: 'gameplay', label: 'People on the streets', type: 'range', min: 0, max: 1.5, step: 0.1, def: 1, fmt: pct },
    { key: 'season', tab: 'gameplay', label: 'Season', type: 'select', def: 'auto', options: [['auto', 'Today\'s real one'], ['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn'], ['winter', 'Winter']], hint: 'Trees, weather, animals and holidays follow it.' },
    { key: 'pause', tab: 'gameplay', label: 'Pause while this menu is open', type: 'toggle', def: true, hint: 'Single player only.' }
];

/** A value made valid for its setting, or its default when it can't be. */
export function cleanSetting(d, v) {
    if (d.type === 'toggle') return typeof v === 'boolean' ? v : d.def;
    if (d.type === 'select') { const o = d.options.find(([k]) => String(k) === String(v)); return o ? o[0] : d.def; }
    if (v === null || v === '' || typeof v === 'boolean') return d.def;
    const n = Number(v);
    if (!Number.isFinite(n)) return d.def;
    const stepped = d.min + Math.round((Math.max(d.min, Math.min(d.max, n)) - d.min) / d.step) * d.step;
    return Number(Math.min(d.max, stepped).toFixed(4));
}

export function createSettings({ defs = SETTINGS, storage = null } = {}) {
    const byKey = new Map(defs.map((d) => [d.key, d])), values = {}, hooks = new Map(), watchers = new Set();
    let saved = {};
    try { saved = JSON.parse((storage && storage.getItem(SETTINGS_KEY)) || '{}') || {}; } catch (e) { saved = {}; }
    for (const d of defs) values[d.key] = !d.session && d.key in saved ? cleanSetting(d, saved[d.key]) : d.def;
    const save = () => {
        // (only what's been changed, so a new default reaches whoever never touched it)
        const out = {};
        for (const d of defs) if (!d.session && values[d.key] !== d.def) out[d.key] = values[d.key];
        try { if (storage) storage.setItem(SETTINGS_KEY, JSON.stringify(out)); } catch (e) { /* full / private */ }
    };
    const tell = (key) => {
        for (const fn of hooks.get(key) || []) fn(values[key]);
        for (const fn of watchers) fn(key, values[key]);
    };
    return {
        defs,
        get: (key) => values[key],
        set(key, v) {
            const d = byKey.get(key);
            if (!d) return undefined;
            const c = cleanSetting(d, v);
            if (c !== values[key]) { values[key] = c; save(); tell(key); }
            return c;
        },
        /** fn(value) whenever it changes, and on applyAll() */
        on(key, fn) { if (!hooks.has(key)) hooks.set(key, []); hooks.get(key).push(fn); },
        /** fn(key, value) on every change */
        watch(fn) { watchers.add(fn); },
        applyAll() { for (const d of defs) tell(d.key); },
        /** Back to the defaults: one tab's, or all */
        reset(tab = null) {
            for (const d of defs) if ((!tab || d.tab === tab) && values[d.key] !== d.def) { values[d.key] = d.def; tell(d.key); }
            save();
        }
    };
}

/** The rows for each tab, kept in step with the settings however they're changed. */
export function buildSettingRows(settings, root, { hide = new Set() } = {}) {
    const sync = new Map();
    for (const d of settings.defs) {
        const box = root.querySelector(`[data-settings="${d.tab}"]`);
        if (!box || hide.has(d.key)) continue;
        const row = document.createElement('label'), name = document.createElement('span'), ctl = document.createElement('span');
        row.className = 'set-row';
        name.className = 'set-name';
        name.textContent = d.label;
        if (d.hint) { const h = document.createElement('small'); h.textContent = d.hint; name.appendChild(h); }
        ctl.className = 'set-ctl';
        let input, val = null;
        if (d.type === 'select') {
            input = document.createElement('select');
            for (const [v, t] of d.options) input.add(new Option(t, String(v)));
        } else {
            input = document.createElement('input');
            input.type = d.type === 'toggle' ? 'checkbox' : 'range';
            if (d.type === 'range') {
                input.min = d.min; input.max = d.max; input.step = d.step;
                val = document.createElement('output');
            } else input.className = 'set-switch';
        }
        input.id = `set-${d.key}`;
        input.addEventListener(d.type === 'range' ? 'input' : 'change', () => settings.set(d.key, d.type === 'toggle' ? input.checked : input.value));
        if (val) ctl.appendChild(val);
        ctl.appendChild(input);
        row.append(name, ctl);
        box.appendChild(row);
        const show = (v) => {
            if (d.type === 'toggle') input.checked = v; else input.value = String(v);
            if (val) val.textContent = d.fmt ? d.fmt(v) : String(v);
        };
        show(settings.get(d.key));
        sync.set(d.key, show);
    }
    settings.watch((key, v) => { const f = sync.get(key); if (f) f(v); });
}
