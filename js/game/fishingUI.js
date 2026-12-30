/**
 * js/game/fishingUI.js
 *
 * Everything fishing puts on the screen (fishing.js drives it): the cast meter, the waiting strip, the strike ring over
 * the bobber, the fight gauge, the card for a landed fish, and the tackle box (J): Journal (all 2000 species, searched and
 * filtered, a page of detail for the one picked), Creel (what you've kept: sell or let go), Tackle (the baits and what
 * takes them), Stats.
 */
import { FISH, FISH_COUNT, RARITIES, BAITS, BAIT_NAMES, drawFish } from './fishSpecies.js';

const CSS = `
.fsh{font-family:var(--ui-font);font-weight:500;color:var(--ui-fg);--ac:var(--ui-accent);--bg:var(--ui-bg);--ln:var(--ui-line)}
.fsh-kbd{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:3px;background:var(--ui-fg);color:var(--ui-ink);font:600 13px/1 var(--ui-font);text-shadow:none}
#fsh-hud{position:fixed;left:50%;bottom:9%;transform:translateX(-50%);z-index:40;pointer-events:none;text-align:center;display:none}
#fsh-hud .pill{display:inline-flex;gap:14px;align-items:center;padding:8px 16px;border-radius:var(--ui-radius);background:var(--bg);border:1px solid var(--ln);font-size:13px;box-shadow:none}
#fsh-hud .pill b{font-weight:600}
#fsh-hud .dot{width:9px;height:9px;border-radius:50%;display:inline-block;margin-right:6px;vertical-align:-1px}
#fsh-hud .sep{width:1px;height:14px;background:var(--ln)}
#fsh-hud .hint{margin-top:8px;font-size:13px;opacity:.8;text-shadow:0 1px 3px #000}
#fsh-hud .keen{display:inline-flex;gap:3px;vertical-align:middle;margin-left:6px}
#fsh-hud .keen i{width:5px;height:12px;border-radius:2px;background:rgba(255,255,255,.18)}
#fsh-hud .keen i.on{background:var(--ac)}
#fsh-cast{position:fixed;left:50%;top:50%;width:150px;height:150px;margin:-75px 0 0 -75px;z-index:40;pointer-events:none;display:none}
#fsh-cast .num{position:absolute;left:0;right:0;top:100%;margin-top:4px;text-align:center;font:600 14px/1.3 var(--ui-font);text-shadow:0 1px 4px #000}
#fsh-cast .num small{display:block;font-weight:600;opacity:.85}
#fsh-bite{position:fixed;z-index:41;pointer-events:none;display:none;width:0;height:0}
#fsh-bite .ring{position:absolute;left:-60px;top:-60px;width:120px;height:120px;border-radius:50%;border:5px solid var(--ui-accent);box-sizing:border-box}
#fsh-bite .core{position:absolute;left:-17px;top:-17px;width:34px;height:34px;border-radius:50%;border:1px solid #fff;box-sizing:border-box}
#fsh-bite .txt{position:absolute;left:-100px;width:200px;top:-108px;text-align:center;font:600 30px/1.3 var(--ui-font);color:var(--ui-accent);text-shadow:0 2px 10px #000}
#fsh-fight{position:fixed;left:50%;bottom:6%;transform:translateX(-50%);z-index:40;pointer-events:none;display:none;width:360px;padding:12px 18px 14px;border-radius:var(--ui-radius);background:var(--bg);border:1px solid var(--ln);box-shadow:0 10px 36px rgba(0,0,0,.55)}
#fsh-fight .top{display:flex;justify-content:space-between;align-items:baseline;font-size:13px;opacity:.85}
#fsh-fight .top b{font-size:14px;opacity:1}
#fsh-fight svg{display:block;margin:2px auto 0;width:300px;height:150px;overflow:visible}
#fsh-fight .cue{height:30px;margin-top:8px;display:flex;justify-content:center;align-items:center;gap:8px;font:600 15px/1.3 var(--ui-font)}
#fsh-fight .cue .fsh-kbd{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:3px;background:var(--ui-fg);color:var(--ui-ink);font:600 13px/1 var(--ui-font);text-shadow:none}
#fsh-fight .cue.reel{color:var(--ui-good)}#fsh-fight .cue.ease{color:var(--ui-bad)}#fsh-fight .cue.steer{color:var(--ui-accent)}#fsh-fight .cue.tight{color:var(--ui-fg)}
#fsh-fight .bars{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:10px;font-size:13px}
#fsh-fight .bar{height:7px;border-radius:4px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:4px}
#fsh-fight .bar i{display:block;height:100%;width:0;border-radius:4px}
#fsh-fight .lab{display:flex;justify-content:space-between;opacity:.9}
#fsh-fight.strain{border-color:var(--ui-bad);box-shadow:0 0 0 2px rgba(255,91,74,.5),0 10px 36px rgba(0,0,0,.55)}
#fsh-card{position:fixed;left:50%;top:46%;transform:translate(-50%,-50%);z-index:160;pointer-events:none;width:440px;border-radius:var(--ui-radius);overflow:hidden;background:var(--ui-bg-strong);border:1px solid var(--ln);box-shadow:0 18px 60px rgba(0,0,0,.7);display:none;animation:fshpop .28s cubic-bezier(.2,1.4,.4,1)}
@keyframes fshpop{from{transform:translate(-50%,-46%) scale(.86);opacity:0}to{transform:translate(-50%,-50%) scale(1);opacity:1}}
#fsh-card .art{position:relative;height:190px;background:#1d3a47}
#fsh-card .art canvas{position:absolute;left:30px;top:10px;width:380px;height:170px}
#fsh-card .tags{position:absolute;left:14px;top:12px;display:flex;gap:6px}
#fsh-card .tag{padding:3px 9px;border-radius:var(--ui-radius);font:600 13px/1.3 var(--ui-font);color:#10161c}
#fsh-card .body{padding:14px 20px 16px;text-align:center}
#fsh-card .rar{font:600 13px/1.3 var(--ui-font)}
#fsh-card h2{margin:4px 0 10px;font-size:24px;font-weight:600}
#fsh-card .stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
#fsh-card .stats div{padding:8px 4px;border-radius:var(--ui-radius);background:rgba(255,255,255,.06);font-size:13px;opacity:.95}
#fsh-card .stats b{display:block;font-size:19px}
#fsh-card .size{margin:12px 2px 2px;font-size:13px;text-align:left;opacity:.9}
#fsh-card .size .trk{position:relative;height:6px;border-radius:3px;background:rgba(255,255,255,.12);margin-top:5px}
#fsh-card .size .trk i{position:absolute;top:-3px;width:4px;height:12px;border-radius:2px;background:#fff;margin-left:-2px}
#fsh-card .size .trk u{position:absolute;top:-2px;width:2px;height:10px;background:var(--ui-accent);margin-left:-1px}
#fsh-card .acts{display:flex;gap:10px;margin-top:14px}
#fsh-card .acts div{flex:1;padding:9px;border-radius:var(--ui-radius);font:600 13px/1.3 var(--ui-font);background:rgba(255,255,255,.07)}
#fsh-card .acts .keep{background:var(--ui-fg);color:var(--ui-ink)}
#fsh-box{position:fixed;inset:6% 8%;z-index:170;display:none;flex-direction:column;border-radius:var(--ui-radius);overflow:hidden;background:var(--ui-bg-strong);border:1px solid var(--ln);box-shadow:0 20px 70px rgba(0,0,0,.75);font-size:13px}
#fsh-box *{scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.22) transparent}
#fsh-box header{display:flex;align-items:center;gap:6px;padding:12px 16px 0;border-bottom:1px solid var(--ln)}
#fsh-box header h2{margin:0 16px 10px 4px;font-size:18px;font-weight:600}
#fsh-box .tab{padding:9px 16px 11px;border-radius:var(--ui-radius);cursor:pointer;font-weight:600;opacity:.65;border-bottom:3px solid transparent;user-select:none}
#fsh-box .tab:hover{opacity:.9}
#fsh-box .tab.on{opacity:1;border-bottom-color:var(--ui-fg);background:none}
#fsh-box .tab small{font-weight:600;opacity:.7;margin-left:5px}
#fsh-box .grow{flex:1}
#fsh-box button,#fsh-box input,#fsh-box select{font:inherit;color:inherit;background:rgba(255,255,255,.07);border:1px solid var(--ln);border-radius:var(--ui-radius);padding:7px 11px;outline:none}
#fsh-box button{cursor:pointer;font-weight:600}
#fsh-box button:hover{background:rgba(255,255,255,.14)}
#fsh-box button.go{background:var(--ui-fg);color:var(--ui-ink);border-color:transparent}
#fsh-box button.x{margin-bottom:8px}
#fsh-box select option{background:#23262b}
#fsh-box .pane{flex:1;min-height:0;display:none}
#fsh-box .pane.on{display:flex}
#fsh-box .col{flex:1;min-width:0;display:flex;flex-direction:column}
#fsh-box .tools{display:flex;gap:8px;padding:12px 16px;align-items:center;flex-wrap:wrap}
#fsh-box .tools input{width:210px}
#fsh-box .chip{padding:5px 11px;border-radius:var(--ui-radius);border:1px solid var(--ln);cursor:pointer;font-weight:600;font-size:13px;opacity:.7;user-select:none}
#fsh-box .chip.on{opacity:1;background:rgba(255,255,255,.12)}
#fsh-box .grid{flex:1;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));grid-auto-rows:122px;gap:8px;padding:2px 16px 16px;align-content:start}
#fsh-box .cell{border-radius:var(--ui-radius);padding:6px;text-align:center;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);cursor:pointer;overflow:hidden}
#fsh-box .cell:hover{background:rgba(255,255,255,.09)}
#fsh-box .cell.sel{outline:2px solid var(--ac)}
#fsh-box .cell canvas{width:100%;height:66px;display:block}
#fsh-box .cell .n{font-size:13px;font-weight:600;line-height:1.2;height:27px;overflow:hidden}
#fsh-box .cell .s{font-size:13px;opacity:.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#fsh-box .cell.no .n{color:#66758a}
#fsh-box .side{width:310px;border-left:1px solid var(--ln);padding:16px;overflow:auto;background:rgba(255,255,255,.02)}
#fsh-box .side .art{border-radius:var(--ui-radius);background:#1d3a47;padding:8px}
#fsh-box .side canvas{width:100%;display:block}
#fsh-box .side h3{margin:12px 0 2px;font-size:18px}
#fsh-box .kv{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin-top:14px;font-size:13px}
#fsh-box .kv span{opacity:.6}
#fsh-box .list{flex:1;overflow:auto;padding:4px 16px 16px}
#fsh-box .row{display:flex;align-items:center;gap:12px;padding:6px 10px;border-radius:var(--ui-radius);background:rgba(255,255,255,.04);margin-bottom:6px}
#fsh-box .row canvas{width:96px;height:44px;flex:none}
#fsh-box .row .nm{flex:1;min-width:0;font-weight:600}
#fsh-box .row .nm small{display:block;font-weight:500;opacity:.65}
#fsh-box .row .v{font-weight:600;width:74px;text-align:right}
#fsh-box .empty{margin:auto;opacity:.6;text-align:center;line-height:1.7}
#fsh-box .baits{flex:1;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;padding:16px;align-content:start}
#fsh-box .bait{border-radius:var(--ui-radius);padding:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);cursor:pointer}
#fsh-box .bait:hover{background:rgba(255,255,255,.08)}
#fsh-box .bait.on{border-color:var(--ac);background:var(--ui-raised)}
#fsh-box .bait h4{margin:0 0 4px;font-size:15px;display:flex;align-items:center;gap:8px}
#fsh-box .bait h4 i{width:12px;height:12px;border-radius:50%}
#fsh-box .bait p{margin:0 0 8px;opacity:.75;font-size:13px;line-height:1.45}
#fsh-box .bait .m{font-size:13px;opacity:.9;line-height:1.6}
#fsh-box .stat{flex:1;overflow:auto;padding:18px 22px;display:grid;grid-template-columns:1fr 1fr;gap:22px;align-content:start}
#fsh-box .stat h4{margin:0 0 10px;font-size:13px;opacity:.6}
#fsh-box .big{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
#fsh-box .big div{padding:12px;border-radius:var(--ui-radius);background:rgba(255,255,255,.05);font-size:13px;opacity:.95}
#fsh-box .big b{display:block;font-size:22px}
#fsh-box .prog{margin-bottom:10px;font-size:13px}
#fsh-box .prog .trk{height:8px;border-radius:4px;background:rgba(255,255,255,.1);overflow:hidden;margin-top:4px}
#fsh-box .prog .trk i{display:block;height:100%;border-radius:4px}
#fsh-box footer{display:flex;align-items:center;gap:12px;padding:10px 16px;border-top:1px solid var(--ln)}
`;

const BAIT_COL = { worm: '#c9826b', minnow: '#b9c7d6', lure: '#ffd23f', corn: '#f2d24b', fly: '#9a8f7a', stinkbait: '#8a6a45' };
const BAIT_TEXT = {
    worm: 'The one in every tackle box. Whatever feeds along the bottom will have a go at it.',
    minnow: 'Live bait for the fish that eat other fish.',
    lure: 'Flash and flutter: cast it out and the bold ones chase.',
    corn: 'A few kernels on the hook for the grazers.',
    fly: 'Sits on the surface for whatever is rising.',
    stinkbait: 'Smelled from the far bank. Not by you, for long.'
};
const TIME_NAME = { any: 'Any time', day: 'By day', dawn: 'At dawn', dusk: 'At dusk', night: 'At night' };
const CUES = {
    reel: ['reel', 'Reel in'], ease: ['ease', 'Let go'], tight: ['tight', 'Keep it in the green'],
    steerL: ['steer', '<span class="fsh-kbd">A</span> Lean left'], steerR: ['steer', 'Lean right <span class="fsh-kbd">D</span>']
};
const lbs = (kg) => (kg * 2.20462).toFixed(kg < 0.5 ? 2 : 1);
const inches = (cm) => (cm / 2.54).toFixed(1);
const money = (v) => '$' + v.toFixed(2);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// what takes each bait: how many species, and the families most of them are
const BAIT_INFO = (() => {
    const out = {};
    for (const b of BAITS) {
        const fam = new Map();
        let n = 0;
        for (const f of FISH) if (f.baits.includes(b)) { n++; fam.set(f.familyName, (fam.get(f.familyName) || 0) + 1); }
        out[b] = { n, top: [...fam.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4).map((e) => e[0]) };
    }
    return out;
})();

// the gauge: a half circle, tension 0 at the left to 110 at the right
const GA = { cx: 150, cy: 138, r: 112, max: 110 };
const gaPt = (t, r = GA.r) => { const a = Math.PI * (1 - Math.max(0, Math.min(GA.max, t)) / GA.max); return [GA.cx + Math.cos(a) * r, GA.cy - Math.sin(a) * r]; };
const gaArc = (t0, t1, r = GA.r) => { const [x0, y0] = gaPt(t0, r), [x1, y1] = gaPt(t1, r); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };

export class FishingUI {
    /** @param {Object} game the FishingGame: save, bait, setBait(id), sellCreel(i?), releaseCreel(i), toggleLog(open) */
    constructor(game) {
        this.game = game;
        this.ok = typeof document !== 'undefined';
        this.open = false;
        this.tab = 'journal';
        this.filter = { q: '', show: 'all', tier: -1, sort: 'id' };
        this.sel = null;
        if (!this.ok) return;
        const css = document.createElement('style');
        css.textContent = CSS;
        document.head.appendChild(css);
        const el = (id, html = '') => { const d = document.createElement('div'); d.id = id; d.className = 'fsh'; d.innerHTML = html; document.body.appendChild(d); return d; };
        this.hud = el('fsh-hud', '<div class="pill"></div><div class="hint"></div>');
        this.castEl = el('fsh-cast', `<svg viewBox="0 0 150 150" width="150" height="150"><circle cx="75" cy="75" r="62" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="10"/><circle class="p" cx="75" cy="75" r="62" fill="none" stroke="var(--ui-fg)" stroke-width="8" stroke-linecap="round" stroke-dasharray="390" stroke-dashoffset="390" transform="rotate(-90 75 75)"/></svg><div class="num"></div>`);
        this.biteEl = el('fsh-bite', '<div class="txt">Strike!</div><div class="ring"></div><div class="core"></div>');
        this.fightEl = el('fsh-fight', `
            <div class="top"><b class="feel"></b><span class="style"></span></div>
            <svg viewBox="0 0 300 150">
                <path d="${gaArc(0, GA.max)}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="16" stroke-linecap="round"/>
                <path d="${gaArc(100, GA.max)}" fill="none" stroke="var(--ui-bad)" stroke-width="16" stroke-linecap="round"/>
                <path class="band" fill="none" stroke="var(--ui-good)" stroke-width="16"/>
                <path class="snap" d="${gaArc(0, GA.max, GA.r + 14)}" fill="none" stroke="var(--ui-bad)" stroke-width="4" stroke-linecap="round" stroke-dasharray="400" stroke-dashoffset="400"/>
                <line class="needle" x1="${GA.cx}" y1="${GA.cy}" x2="${GA.cx}" y2="30" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
                <circle cx="${GA.cx}" cy="${GA.cy}" r="7" fill="#fff"/>
                <text x="26" y="150" font-size="10" fill="rgba(255,255,255,.6)" font-weight="700">Slack</text>
                <text x="246" y="150" font-size="10" fill="var(--ui-bad)" font-weight="700">Snap</text>
            </svg>
            <div class="cue"></div>
            <div class="bars">
                <div><div class="lab"><span>Line out</span><b class="dist"></b></div><div class="bar"><i class="in" style="background:var(--ui-fg)"></i></div></div>
                <div><div class="lab"><span>Its strength</span><b class="stm"></b></div><div class="bar"><i class="st" style="background:var(--ui-accent)"></i></div></div>
            </div>`);
        this.card = el('fsh-card');
        this.box = el('fsh-box');
        for (const e of [this.box, this.card]) e.addEventListener('mousedown', (ev) => ev.stopPropagation());
        const q = (s) => this.fightEl.querySelector(s);
        this.f = { feel: q('.feel'), style: q('.style'), band: q('.band'), snap: q('.snap'), needle: q('.needle'), cue: q('.cue'), dist: q('.dist'), stm: q('.stm'), in: q('.in'), st: q('.st') };
        this._cue = null; this._band = '';
        // while the tackle box is open the keyboard is its own (typing in the search mustn't walk you into the pond)
        window.addEventListener('keydown', (e) => {
            if (!this.open) return;
            e.stopPropagation();
            const typing = e.target && e.target.tagName === 'INPUT';
            if (e.key === 'Escape' || (!typing && (e.key === 'j' || e.key === 'J'))) { e.preventDefault(); this.game.toggleLog(false); }
            else if (!typing && e.key >= '1' && e.key <= '4') this.show(['journal', 'creel', 'tackle', 'stats'][+e.key - 1]);
        }, true);
    }

    // ------------------------------------------------------------------------------------- the HUD
    hideHud() {
        if (!this.ok) return;
        this.hud.style.display = this.castEl.style.display = this.biteEl.style.display = this.fightEl.style.display = 'none';
    }
    /** Rod out, nothing happening. */
    idle(bait) {
        if (!this.ok) return;
        this.castEl.style.display = this.biteEl.style.display = this.fightEl.style.display = 'none';
        this._pill(`<span><i class="dot" style="background:${BAIT_COL[bait]}"></i><b>${BAIT_NAMES[bait]}</b></span>`, 'Hold <span class="fsh-kbd">click</span> to cast · <span class="fsh-kbd">R</span> bait · <span class="fsh-kbd">J</span> tackle box');
    }
    _pill(html, hint = '') {
        const key = html + '|' + hint;
        this.hud.style.display = 'block';
        if (this._pillKey === key) return;
        this._pillKey = key;
        this.hud.firstChild.innerHTML = html;
        this.hud.lastChild.innerHTML = hint;
    }
    /** Drawing back for a cast: `power` 0..1, where it'll come down (`onWater` false: that's the bank). */
    cast(power, dist, onWater) {
        if (!this.ok) return;
        this.hud.style.display = 'none';
        this.castEl.style.display = 'block';
        const p = this.castEl.querySelector('.p');
        p.setAttribute('stroke-dashoffset', (390 * (1 - power)).toFixed(1));
        p.setAttribute('stroke', onWater ? 'var(--ui-fg)' : 'var(--ui-bad)');
        this.castEl.lastChild.innerHTML = `${Math.round(dist)} m<small>${onWater ? 'release to cast' : 'that’s the bank'}</small>`;
    }
    /** Line in the water. `keen` 0..1: how much what lives here likes this bait, here, now. */
    wait(bait, depth, time, keen) {
        if (!this.ok) return;
        this.castEl.style.display = this.biteEl.style.display = this.fightEl.style.display = 'none';
        const bars = Math.max(1, Math.round(keen * 5));
        this._pill(`<span><i class="dot" style="background:${BAIT_COL[bait]}"></i><b>${BAIT_NAMES[bait]}</b></span><i class="sep"></i><span>${depth.toFixed(1)} m deep</span><i class="sep"></i><span>${TIME_NAME[time] ? time[0].toUpperCase() + time.slice(1) : time}</span><i class="sep"></i><span>Interest<span class="keen">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < bars ? 'on' : ''}"></i>`).join('')}</span></span>`,
            'Watch the float. A twitch is only a nibble: strike when it goes under · <span class="fsh-kbd">click</span> reels in');
    }
    /** The float's gone under at screen (x, y): the ring closes over `k` 1..0 of the time there is to strike. */
    bite(x, y, k) {
        if (!this.ok) return;
        this.hud.style.display = 'none';
        const b = this.biteEl;
        b.style.display = 'block';
        b.style.left = x + 'px'; b.style.top = y + 'px';
        const s = 0.3 + 0.7 * k;
        b.children[1].style.transform = `scale(${s.toFixed(3)})`;
        b.children[1].style.borderColor = k > 0.62 ? 'var(--ui-good)' : 'var(--ui-accent)';
    }
    fightStart(feel, styleText) {
        if (!this.ok) return;
        this.hud.style.display = this.castEl.style.display = this.biteEl.style.display = 'none';
        this.fightEl.style.display = 'block';
        this.f.feel.textContent = feel;
        this.f.style.textContent = styleText;
        this._cue = null; this._band = '';
    }
    /** Every frame of a fight, from the FishFight. */
    fight(m) {
        if (!this.ok) return;
        const f = this.f, band = m.lo.toFixed(0) + '-' + m.hi.toFixed(0);
        if (band !== this._band) { this._band = band; f.band.setAttribute('d', gaArc(m.lo, m.hi)); }
        f.band.setAttribute('stroke', m.inBand ? '#5fe886' : '#2f9a52');
        const [x, y] = gaPt(m.tension, GA.r - 4);
        f.needle.setAttribute('x2', x.toFixed(1)); f.needle.setAttribute('y2', y.toFixed(1));
        f.needle.setAttribute('stroke', m.tension > 100 ? 'var(--ui-bad)' : m.inBand ? '#fff' : 'var(--ui-accent)');
        f.snap.setAttribute('stroke-dashoffset', (400 * (1 - Math.min(1, m.strain))).toFixed(0));
        this.fightEl.classList.toggle('strain', m.strain > 0.02);
        const cue = m.tension < 12 && m.cue !== 'ease' ? 'reel' : m.cue;
        if (cue !== this._cue) { this._cue = cue; const c = CUES[cue]; f.cue.className = 'cue ' + c[0]; f.cue.innerHTML = c[1]; }
        f.dist.textContent = m.dist.toFixed(1) + ' m';
        f.in.style.width = (Math.min(1, m.dist / 46) * 100).toFixed(1) + '%';
        f.stm.textContent = Math.round(m.stamina * 100) + '%';
        f.st.style.width = (m.stamina * 100).toFixed(1) + '%';
    }

    // ------------------------------------------------------------------------------------- a landed fish
    /** `d`: { sp, roll, isNew, isRecord, perfect, found } */
    showCard(d) {
        if (!this.ok) return;
        this.hideHud();
        const { sp, roll } = d, rar = RARITIES[sp.tier];
        const pct = Math.max(0, Math.min(1, (roll.cm - sp.cm[0]) / Math.max(0.1, sp.cm[1] - sp.cm[0])));
        const rec = d.best ? Math.max(0, Math.min(1, (d.best.cm - sp.cm[0]) / Math.max(0.1, sp.cm[1] - sp.cm[0]))) : null;
        const word = pct > 0.85 ? 'A giant of its kind' : pct > 0.6 ? 'A big one' : pct > 0.3 ? 'A fair size' : pct > 0.1 ? 'On the small side' : 'A tiddler';
        this.card.innerHTML = `
            <div class="art" style="box-shadow:inset 0 -4px 0 ${rar.color}">
                <canvas width="760" height="340"></canvas>
                <div class="tags">${d.isNew ? '<span class="tag" style="background:var(--ui-accent)">NEW SPECIES</span>' : ''}${d.isRecord ? '<span class="tag" style="background:#4aa3ff">PERSONAL BEST</span>' : ''}${d.perfect ? '<span class="tag" style="background:#7be08a">CLEAN STRIKE</span>' : ''}</div>
            </div>
            <div class="body">
                <div class="rar" style="color:${rar.color}">${rar.name} · ${esc(sp.familyName)} · #${sp.id + 1}</div>
                <h2>${esc(sp.name)}</h2>
                <div class="stats"><div><b>${inches(roll.cm)}"</b>${roll.cm} cm</div><div><b>${lbs(roll.kg)} lb</b>${roll.kg} kg</div><div><b>${money(roll.value)}</b>at the market</div></div>
                <div class="size">${word} <span style="float:right;opacity:.7">${inches(sp.cm[0])}" – ${inches(sp.cm[1])}"</span>
                    <div class="trk">${rec !== null ? `<u style="left:${(rec * 100).toFixed(1)}%"></u>` : ''}<i style="left:${(pct * 100).toFixed(1)}%"></i></div></div>
                <div class="acts"><div class="keep"><span class="fsh-kbd" style="border-color:rgba(0,0,0,.4)">Left click</span> Keep it</div><div><span class="fsh-kbd">Right click</span> Let it go</div></div>
                <div style="margin-top:10px;font-size:11px;opacity:.6">Journal ${d.found} / ${FISH_COUNT} · <span class="fsh-kbd">J</span></div>
            </div>`;
        drawFish(this.card.querySelector('canvas').getContext('2d'), sp, 380, 170, 680);
        this.card.style.display = 'none';
        void this.card.offsetWidth;                 // (restarts the pop)
        this.card.style.display = 'block';
    }
    hideCard() { if (this.ok) this.card.style.display = 'none'; }

    // ------------------------------------------------------------------------------------- the tackle box
    toggle(open) {
        this.open = !!open;
        if (!this.ok) return;
        if (!this.open) { this.box.style.display = 'none'; if (this._io) { this._io.disconnect(); this._io = null; } return; }
        if (document.pointerLockElement) document.exitPointerLock();
        this.box.style.display = 'flex';
        this.render();
    }
    show(tab) { this.tab = tab; this.render(); }

    render() {
        if (!this.ok || !this.open) return;
        const S = this.game.save, found = Object.keys(S.caught).length, creel = S.creel.reduce((s, f) => s + f.value, 0);
        const tabs = [['journal', 'Journal', `${found}/${FISH_COUNT}`], ['creel', 'Creel', S.creel.length], ['tackle', 'Tackle', BAIT_NAMES[this.game.bait]], ['stats', 'Stats', '']];
        this.box.innerHTML = `
            <header><h2>Tackle box</h2>${tabs.map(([id, name, n], i) => `<div class="tab${this.tab === id ? ' on' : ''}" data-tab="${id}"><span class="fsh-kbd">${i + 1}</span> ${name}<small>${n}</small></div>`).join('')}<div class="grow"></div><button class="x">Close <span class="fsh-kbd">J</span></button></header>
            <div class="pane on"></div>
            <footer><span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${BAIT_COL[this.game.bait]};margin-right:6px"></i>On the hook: <b>${BAIT_NAMES[this.game.bait]}</b></span><div class="grow"></div><span>Creel: <b>${S.creel.length}</b> fish · <b>${money(creel)}</b></span><button class="go sellall"${S.creel.length ? '' : ' disabled style="opacity:.4"'}>Sell the lot</button></footer>`;
        const pane = this.box.querySelector('.pane');
        for (const t of this.box.querySelectorAll('.tab')) t.onclick = () => this.show(t.dataset.tab);
        this.box.querySelector('.x').onclick = () => this.game.toggleLog(false);
        this.box.querySelector('.sellall').onclick = () => { this.game.sellCreel(); this.render(); };
        if (this._io) { this._io.disconnect(); this._io = null; }
        ({ journal: () => this._journal(pane), creel: () => this._creel(pane), tackle: () => this._tackle(pane), stats: () => this._stats(pane) })[this.tab]();
    }

    _journal(pane) {
        const F = this.filter, tierChips = RARITIES.map((r, i) => `<span class="chip${F.tier === i ? ' on' : ''}" data-tier="${i}" style="color:${r.color}">${r.name}</span>`).join('');
        pane.innerHTML = `<div class="col"><div class="tools">
                <input class="q" placeholder="Search name or family" value="${esc(F.q)}">
                ${[['all', 'All'], ['caught', 'Caught'], ['missing', 'Not yet']].map(([id, n]) => `<span class="chip${F.show === id ? ' on' : ''}" data-show="${id}">${n}</span>`).join('')}
                <span style="opacity:.3">|</span>${tierChips}<div class="grow"></div>
                <select class="sort"><option value="id">By number</option><option value="name">By name</option><option value="rar">Rarest first</option><option value="size">Biggest catch</option><option value="new">Latest caught</option></select>
            </div><div class="grid"></div></div><div class="side"></div>`;
        const grid = pane.querySelector('.grid'), side = pane.querySelector('.side'), qEl = pane.querySelector('.q'), sort = pane.querySelector('.sort');
        sort.value = F.sort;
        const fill = () => {
            const S = this.game.save, q = F.q.trim().toLowerCase();
            let list = FISH.filter((f) => (F.tier < 0 || f.tier === F.tier) && (F.show === 'all' || (F.show === 'caught') === !!S.caught[f.id])
                && (!q || f.familyName.toLowerCase().includes(q) || (S.caught[f.id] && f.name.toLowerCase().includes(q))));
            const rec = (f) => S.caught[f.id];
            if (F.sort === 'name') list = list.slice().sort((a, b) => (rec(a) ? a.name : '~' + a.id).localeCompare(rec(b) ? b.name : '~' + b.id));
            else if (F.sort === 'rar') list = list.slice().sort((a, b) => b.tier - a.tier || a.id - b.id);
            else if (F.sort === 'size') list = list.slice().sort((a, b) => (rec(b) ? rec(b).kg : -1) - (rec(a) ? rec(a).kg : -1));
            else if (F.sort === 'new') list = list.slice().sort((a, b) => (rec(b) ? rec(b).last || rec(b).first || 0 : -1) - (rec(a) ? rec(a).last || rec(a).first || 0 : -1));
            if (this._io) this._io.disconnect();
            // (2000 little paintings: each is only painted when it scrolls into view)
            this._io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((es) => {
                for (const e of es) if (e.isIntersecting) { paint(e.target); this._io.unobserve(e.target); }
            }, { root: grid, rootMargin: '200px' }) : null;
            const paint = (cell) => { const f = FISH[+cell.dataset.id], cv = cell.firstChild; cv.width = 300; cv.height = 140; drawFish(cv.getContext('2d'), f, 150, 70, 250, !S.caught[f.id]); };
            grid.textContent = '';
            if (!list.length) { grid.innerHTML = '<div class="empty" style="grid-column:1/-1;padding-top:60px">Nothing matches.</div>'; return; }
            const frag = document.createDocumentFragment();
            for (const f of list) {
                const r = rec(f), rar = RARITIES[f.tier], cell = document.createElement('div');
                cell.className = 'cell' + (r ? '' : ' no') + (this.sel === f.id ? ' sel' : '');
                cell.dataset.id = f.id;
                if (r) cell.style.borderColor = rar.color + '55';
                cell.innerHTML = `<canvas></canvas><div class="n" style="${r ? 'color:' + rar.color : ''}">#${f.id + 1} ${r ? esc(f.name) : '???'}</div><div class="s">${r ? `${r.n}× · best ${inches(r.cm)}"` : rar.name + ' · ' + esc(f.familyName)}</div>`;
                frag.appendChild(cell);
                if (this._io) this._io.observe(cell); else paint(cell);
            }
            grid.appendChild(frag);
        };
        const detail = () => {
            const S = this.game.save;
            if (this.sel === null) { side.innerHTML = `<div class="empty" style="margin-top:40%">Pick a fish to see what you know about it.<br>What bites depends on the bait, how deep the float sits and the hour, and each stretch of water has its own fish.</div>`; return; }
            const f = FISH[this.sel], r = S.caught[f.id], rar = RARITIES[f.tier];
            const when = (t) => (t ? new Date(t).toLocaleDateString() : '–');
            side.innerHTML = `<div class="art"><canvas width="560" height="260"></canvas></div>
                <div style="font:800 11px system-ui;letter-spacing:.12em;color:${rar.color};margin-top:12px">${rar.name.toUpperCase()} · #${f.id + 1}</div>
                <h3>${r ? esc(f.name) : '???'}</h3><div style="opacity:.7">${esc(f.familyName)} family</div>
                <div class="kv">${r ? `
                    <span>Caught</span><b>${r.n}</b>
                    <span>Longest</span><b>${inches(r.cm)}" (${r.cm} cm)</b>
                    <span>Heaviest</span><b>${lbs(r.kg)} lb (${r.kg} kg)</b>
                    <span>First</span><b>${when(r.first)}</b>
                    <span>Grows to</span><b>${inches(f.cm[1])}"</b>
                    <span>Takes</span><b>${f.baits.map((b) => BAIT_NAMES[b]).join(', ')}</b>
                    <span>Depth</span><b>${f.depth[0].toFixed(1)} – ${f.depth[1].toFixed(1)} m</b>
                    <span>Feeds</span><b>${TIME_NAME[f.time]}</b>
                    <span>On the line</span><b>${{ runner: 'Long runs', diver: 'Dives deep', jumper: 'Jumps', stubborn: 'Digs in', thrasher: 'Thrashes' }[f.fight.style] || 'Fights'}</b>` : `
                    <span>Status</span><b>Not caught yet</b>
                    <span>Feeds</span><b>${TIME_NAME[f.time]}</b>
                    <span>Depth</span><b>${f.depth[0] < 1.2 ? 'The shallows' : f.depth[0] < 2.4 ? 'Middling water' : 'Deep water'}</b>
                    <span>Takes</span><b>?</b>`}</div>`;
            drawFish(side.querySelector('canvas').getContext('2d'), f, 280, 130, 500, !r);
        };
        qEl.oninput = () => { F.q = qEl.value; fill(); };
        sort.onchange = () => { F.sort = sort.value; fill(); };
        for (const c of pane.querySelectorAll('.chip')) c.onclick = () => {
            if (c.dataset.show) F.show = c.dataset.show; else F.tier = F.tier === +c.dataset.tier ? -1 : +c.dataset.tier;
            for (const o of pane.querySelectorAll('.chip')) o.classList.toggle('on', o.dataset.show ? o.dataset.show === F.show : +o.dataset.tier === F.tier);
            fill();
        };
        grid.onclick = (e) => {
            const cell = e.target.closest('.cell');
            if (!cell) return;
            this.sel = +cell.dataset.id;
            for (const o of grid.querySelectorAll('.sel')) o.classList.remove('sel');
            cell.classList.add('sel');
            detail();
        };
        fill(); detail();
    }

    _creel(pane) {
        const S = this.game.save;
        if (!S.creel.length) { pane.innerHTML = '<div class="empty">The creel’s empty.<br>Keep a fish (left click when you land one) and it waits here to be sold.</div>'; return; }
        pane.innerHTML = '<div class="col"><div class="list"></div></div>';
        const list = pane.querySelector('.list');
        S.creel.forEach((c, i) => {
            const f = FISH[c.id], rar = RARITIES[f.tier], row = document.createElement('div');
            row.className = 'row';
            row.innerHTML = `<canvas width="192" height="88"></canvas><div class="nm" style="color:${rar.color}">${esc(f.name)}<small style="color:#e6f0f5">${rar.name} · ${inches(c.cm)}" · ${lbs(c.kg)} lb</small></div><div class="v">${money(c.value)}</div><button class="sell">Sell</button><button class="free">Let go</button>`;
            drawFish(row.querySelector('canvas').getContext('2d'), f, 96, 44, 170);
            row.querySelector('.sell').onclick = () => { this.game.sellCreel(i); this.render(); };
            row.querySelector('.free').onclick = () => { this.game.releaseCreel(i); this.render(); };
            list.appendChild(row);
        });
    }

    _tackle(pane) {
        pane.innerHTML = `<div class="baits">${BAITS.map((b) => `<div class="bait${this.game.bait === b ? ' on' : ''}" data-b="${b}">
            <h4><i style="background:${BAIT_COL[b]}"></i>${BAIT_NAMES[b]}${this.game.bait === b ? '<span style="margin-left:auto;font-size:10px;letter-spacing:.1em;color:var(--ui-fg)">ON THE HOOK</span>' : ''}</h4>
            <p>${BAIT_TEXT[b]}</p><div class="m"><b>${BAIT_INFO[b].n}</b> species take it<br>Mostly: ${BAIT_INFO[b].top.map(esc).join(', ')}</div></div>`).join('')}</div>`;
        for (const c of pane.querySelectorAll('.bait')) c.onclick = () => { this.game.setBait(c.dataset.b); this.render(); };
    }

    _stats(pane) {
        const S = this.game.save, ids = Object.keys(S.caught), found = ids.length;
        let heavy = null, long = null;
        for (const id of ids) { const r = S.caught[id]; if (!heavy || r.kg > S.caught[heavy].kg) heavy = id; if (!long || r.cm > S.caught[long].cm) long = id; }
        const per = RARITIES.map((r, i) => { const all = FISH.filter((f) => f.tier === i); return { r, n: all.filter((f) => S.caught[f.id]).length, of: all.length }; });
        const bar = (name, n, of, col) => `<div class="prog"><span style="color:${col}"><b>${name}</b></span><span style="float:right">${n} / ${of}</span><div class="trk"><i style="width:${(n / Math.max(1, of) * 100).toFixed(1)}%;background:${col}"></i></div></div>`;
        pane.innerHTML = `<div class="stat">
            <div><h4>The journal</h4>${bar('All species', found, FISH_COUNT, 'var(--ui-fg)')}${per.map((p) => bar(p.r.name, p.n, p.of, p.r.color)).join('')}</div>
            <div><h4>So far</h4><div class="big">
                <div><b>${S.total || 0}</b>fish landed</div><div><b>${S.lost || 0}</b>got away</div>
                <div><b>${money(S.earned || 0)}</b>earned at the market</div><div><b>${S.creel.length}</b>in the creel</div>
                <div><b>${heavy ? lbs(S.caught[heavy].kg) + ' lb' : '–'}</b>heaviest${heavy ? ': ' + esc(FISH[heavy].name) : ''}</div>
                <div><b>${long ? inches(S.caught[long].cm) + '"' : '–'}</b>longest${long ? ': ' + esc(FISH[long].name) : ''}</div>
            </div></div></div>`;
    }
}
