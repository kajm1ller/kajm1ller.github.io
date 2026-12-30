/**
 * js/game/ui.js
 *
 * Small helpers for what's on the screen, so every panel says things the same way. The looks are styles/game-ui.css.
 *
 *   setKeyed(el, 'Your house:  (E) Knock   (Click) Try the door')   the keys drawn as keys
 *   keysHtml([['R', 'Reload'], ['Click', 'Shoot']])                 a row of them
 *   plain('🔧 The engine died.')                                    a notice without the picture in front
 */
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const keyHtml = (k) => `<span class="ui-key">${esc(k)}</span>`;

/** [[key, what it does], ...] as a row of keys. */
export const keysHtml = (list) => list.map(([k, what]) => `<span>${keyHtml(k)}${esc(what)}</span>`).join('');

const KEY = /\((E|F|G|B|Q|R|X|Z|K|Click|Hold right click|Right click|Hold click|Click \/ E)\)\s*/g;

/** Text with "(E) " and the like in it, as HTML with those drawn as keys. */
export function keyed(text) {
    let out = '', at = 0;
    const s = String(text);
    for (const m of s.matchAll(KEY)) {
        out += esc(s.slice(at, m.index).trimEnd()) + keyHtml(m[1]);
        at = m.index + m[0].length;
    }
    return out + esc(s.slice(at));
}

/** Puts keyed text in an element, only touching it when the words change. */
export function setKeyed(el, text) {
    if (!el || el._keyed === text) return;
    el._keyed = text;
    el.innerHTML = keyed(text);
}

// (hearts stay: those are Imogen's)
const PICTURES = /(?![\u2764\u00a9\u00ae\u2122\u2194-\u21aa])\p{Extended_Pictographic}\ufe0f?\u200d?/gu;

/** A notice's words without emoji. */
export const plain = (text) => String(text).replace(PICTURES, '').replace(/ {2,}/g, ' ').trim();
