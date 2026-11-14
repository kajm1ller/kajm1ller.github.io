/**
 * Walmart Radio: the in-store station ("Walmart Radio Global" on Radiomast, via streamurl.link), streamed live, over the ceiling speakers
 * inside and the lot's pole speakers outside. A plain <audio>, marked `__fxRouted` so soundFx.js leaves it out of its bus.
 * If the stream can't be reached it stays quiet and tries again a minute later. Now and then it cuts out for the store's
 * chime (`onChime(where)`, CHIME_MIN..CHIME_MAX s apart while it's heard); `hold(s)` silences it (the top of the hour).
 */
export const RADIO = { URL: 'https://streams.radiomast.io/2ce0b08d-2fe6-42a1-b64a-9f0a682f5508', IN: 0.32, LOT: 0.1, FADE: 1.5, RETRY: 60,
    CHIME_MIN: 90, CHIME_MAX: 300, CHIME_CUT: 2.6 };

export class WalmartRadio {
    constructor(url = RADIO.URL) {
        this.url = url;
        this.el = null;
        this.vol = 0;
        this.retry = 0;
        this.failed = false;
        this.held = 0;             // cut out for this long (the chime, the top of the hour)
        this.chimeT = RADIO.CHIME_MIN * 0.5 + Math.random() * RADIO.CHIME_MAX * 0.5;
        this.onChime = null;
        this.muffle = 0;           // 0..1 your ears (soundFx.js earMuffle): it's quieter through ringing ears
    }
    /** Cut out for `s` seconds. */
    hold(s) { this.held = Math.max(this.held, s); }
    _make() {
        if (typeof Audio === 'undefined') return null;
        const el = new Audio();
        el.__fxRouted = true;
        el.preload = 'none';
        el.volume = 0;
        el.addEventListener('error', () => { if (el.getAttribute('src')) { this.failed = true; this.retry = RADIO.RETRY; } });   // (not the one from unloading it)
        return el;
    }
    /** It's playing and loud enough to hear (the game's background music waits meanwhile). */
    get audible() { return !!this.el && !this.el.paused && !this.failed && this.el.readyState >= 2 && this.vol > 0.005; }
    /** where: 'in' (inside the store), 'lot' (the parking lot / the front), or null (out of earshot). */
    update(dt, where) {
        const want = where === 'in' ? RADIO.IN : where === 'lot' ? RADIO.LOT : 0;
        this.vol += Math.sign(want - this.vol) * Math.min(Math.abs(want - this.vol), dt * RADIO.FADE * 0.3);
        if (this.retry > 0) this.retry -= dt;
        if (want > 0 && (!this.el || this.el.paused) && !(this.failed && this.retry > 0)) {
            if (!this.el) this.el = this._make();
            if (!this.el) return;
            this.failed = false;
            // (a live stream: start from now each time, not from where it was paused)
            this.el.src = this.url;
            const p = this.el.play();
            if (p && p.catch) p.catch(() => { this.failed = true; this.retry = 5; });   // (blocked until the page has had a click: soon)
        }
        if (!this.el) return;
        // the store's chime now and then, over the speakers in place of the music
        if (this.held > 0) this.held -= dt;
        else if (where && this.audible && (this.chimeT -= dt) <= 0) {
            this.chimeT = RADIO.CHIME_MIN + Math.random() * (RADIO.CHIME_MAX - RADIO.CHIME_MIN);
            this.hold(RADIO.CHIME_CUT);
            if (this.onChime) this.onChime(where);
        }
        this.el.volume = this.held > 0 ? 0 : Math.max(0, Math.min(1, this.vol * (1 - this.muffle * 0.75)));
        // out of earshot: stop downloading it
        if (want === 0 && this.vol <= 0.001 && !this.el.paused) { this.el.pause(); this.el.removeAttribute('src'); this.el.load(); }
    }
}
