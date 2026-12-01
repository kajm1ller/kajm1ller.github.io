/**
 * Kaj Simulator - Snag: delivery drivers on electric scooters, and orders from the Snag app on the phone.
 *
 *  - Drivers are real pedestrians (PedestrianSystem.spawnControlled, so they can be shot, punched, run over and
 *    ragdolled) riding a scooter along the walk graph (sidewalks, and the road at crossings), a bulky square backpack
 *    on, a little red party bag for each house. At the door they hop off, walk the bag up, leave it and ride off.
 *  - A few ride round wherever you are (from the Snag building when you're near it); `placeOrder(items, dest, total)` sends one
 *    from the Snag building (SNAG_CONFIG.HQ) to your door with your order, its status and ETA for the app.
 *  - Knocked off (a car, a punch...): the scooter goes flying and they're an ordinary person after that. `isSnag`
 *    lets game.html score the hit; an order's driver lost on the way is replaced by another from the Snag building.
 * Debug: window.__SNAG__ (game.html).
 */
import * as THREE from 'three';
import { resetRig, poseWalk } from './avatarPose.js';
import { DOOR_KIND } from './districts.js';
import { CONFIG } from './config.js';

export const SNAG_CONFIG = {
    HQ: { x: -1267, z: -604 },     // the street in front of the Snag building (OSM 189103443)
    SPEED: 7,                      // m/s on the scooter (about 25 km/h)
    WALK: 1.6,                     // m/s up the path with the bag
    AMBIENT: 4,                    // drivers about near you
    SPAWN_MIN: 160, SPAWN_MAX: 420,
    DESPAWN: 650,                  // further than this from you (and not on your order): gone
    NEAR_HQ: 500,                  // closer than this to the Snag building: new drivers come out of it
    PACK_TIME: 8,                  // s before your order's driver sets off
    BAG_LIFE: 120,                 // s a bag left at someone else's door stays
    DECK: 0.155,                   // the top of the scooter's deck
    FEE: 3.99,
    POINTS: 100
};

/** What the app sells (DRUGS ids) and for how much; each comes as a full item (all its uses). */
export const SNAG_MENU = [
    { cat: 'Frozen food', items: [['frozenpizza', 6.99], ['burrito', 2.49], ['nuggets', 7.49], ['icecream', 4.99]] },
    { cat: 'Candy', items: [['candybar', 2.29], ['gummies', 2.99], ['lollipop', 1.29]] },
    { cat: 'Drinks', items: [['soda', 2.49], ['energy', 3.99], ['beer', 11.99], ['whiskey', 24.99], ['vodka', 21.99]] },
    { cat: 'Galaxy Gas', items: [['gas_blueraz', 29.99], ['gas_watermelon', 29.99], ['gas_strawberry', 29.99], ['gas_cottoncandy', 29.99], ['gas_mango', 29.99]] },
    { cat: 'Smoke shop', items: [['cigarettes', 9.49], ['vape', 16.99], ['joint', 12.0], ['dabpen', 34.99]] },
    { cat: 'After dark', items: [['cocaine', 80], ['psilocybin', 35], ['lsd', 25], ['ketamine', 60], ['lean', 45]] }
];
export const SNAG_PRICES = Object.fromEntries(SNAG_MENU.flatMap((c) => c.items));

/** An order's money: { subtotal, fee, total } for a cart ({ id: count }). */
export function snagTotals(cart) {
    let sub = 0;
    for (const [id, n] of Object.entries(cart)) sub += (SNAG_PRICES[id] || 0) * n;
    sub = Math.round(sub * 100) / 100;
    return { subtotal: sub, fee: sub > 0 ? SNAG_CONFIG.FEE : 0, total: sub > 0 ? Math.round((sub + SNAG_CONFIG.FEE) * 100) / 100 : 0 };
}

/** A route's remaining length (m) from point index i (and the rider at x, z). */
export function routeLeft(route, i, x, z) {
    if (!route || i >= route.length) return 0;
    let d = Math.hypot(route[i][0] - x, route[i][1] - z);
    for (let k = i; k < route.length - 1; k++) d += Math.hypot(route[k + 1][0] - route[k][0], route[k + 1][1] - route[k][1]);
    return d;
}

// ---- the look: scooter, backpack, party bag (vertex-free boxes and cylinders, shared materials)
let M = null;
function mats() {
    if (M) return M;
    const S = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6 }, o));
    let label = null;
    if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = 128; c.height = 128;
        const g = c.getContext('2d');
        g.fillStyle = '#d6322b'; g.fillRect(0, 0, 128, 128);
        g.fillStyle = '#fff'; g.font = 'bold 44px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('Snag', 64, 66);
        label = new THREE.CanvasTexture(c);
        label.colorSpace = THREE.SRGBColorSpace;
    }
    M = {
        deck: S(0x1d1e20), metal: S(0x9ea2a8, { metalness: 0.7, roughness: 0.35 }), tyre: S(0x111111, { roughness: 0.9 }),
        grip: S(0x2a2a2a), light: new THREE.MeshBasicMaterial({ color: 0xfff2c0 }),
        pack: S(0x151517, { roughness: 0.85 }), packFront: S(0xffffff, { map: label, roughness: 0.7 }), strap: S(0x2b2b2e),
        bag: S(0xd6322b, { roughness: 0.55 }), tissue: S(0xffffff, { roughness: 0.9 })
    };
    return M;
}
const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; return o; };
const cyl = (r, h, m, x = 0, y = 0, z = 0, rx = 0, rz = 0) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 14), m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; return o; };

/** An electric scooter, front (+z), its deck on the ground at y 0 .. DECK. */
export function buildScooter() {
    const m = mats(), g = new THREE.Group();
    g.name = 'snag_scooter';
    // a stand-up kick-scooter: a long low deck on two small wheels, a tall stem up to a T-bar at waist height
    g.add(box(0.2, 0.05, 0.72, m.deck, 0, 0.115, -0.02));
    g.add(box(0.21, 0.012, 0.6, m.grip, 0, 0.146, -0.03));                     // (grip tape)
    for (const z of [0.4, -0.42]) g.add(cyl(0.1, 0.06, m.tyre, 0, 0.1, z, 0, Math.PI / 2));
    g.add(box(0.12, 0.02, 0.16, m.deck, 0, 0.21, -0.42));                         // rear fender
    g.add(box(0.06, 0.14, 0.06, m.metal, 0, 0.19, 0.4));                          // the fork's neck
    const stem = cyl(0.022, 0.92, m.metal, 0, 0.66, 0.44, -0.08, 0);
    g.add(stem);
    g.add(cyl(0.016, 0.56, m.metal, 0, 1.1, 0.48, 0, Math.PI / 2));
    for (const x of [-0.25, 0.25]) g.add(cyl(0.024, 0.11, m.grip, x, 1.1, 0.48, 0, Math.PI / 2));
    g.add(box(0.08, 0.05, 0.035, m.light, 0, 0.98, 0.5));
    return g;
}
/** The bulky square delivery backpack (on the torso joint: its back against theirs). */
function buildPack() {
    const m = mats(), g = new THREE.Group();
    g.add(box(0.46, 0.46, 0.34, m.pack, 0, 0.32, -0.32));
    const front = box(0.462, 0.3, 0.005, m.packFront, 0, 0.32, -0.493);
    front.rotation.y = Math.PI;
    g.add(front);
    for (const x of [-0.13, 0.13]) g.add(box(0.05, 0.42, 0.04, m.strap, x, 0.3, -0.13));
    return g;
}
/** A little red party bag with handles and tissue paper. */
export function buildPartyBag() {
    const m = mats(), g = new THREE.Group();
    g.name = 'snag_bag';
    g.add(box(0.2, 0.24, 0.12, m.bag, 0, 0.12, 0));
    for (const x of [-0.05, 0.05]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.005, 6, 12, Math.PI), m.bag); h.position.set(x, 0.24, 0); g.add(h); }
    for (const [x, r] of [[-0.04, 0.3], [0.03, -0.25], [0.0, 0.05]]) { const t = box(0.07, 0.07, 0.004, m.tissue, x, 0.27, 0); t.rotation.z = r; g.add(t); }
    return g;
}

/** Standing up on the deck, one foot ahead of the other, a hand on each grip of the T-bar, leaning into turns. */
function poseRide(rig, lean = 0) {
    resetRig(rig);
    rig.body.position.y = SNAG_CONFIG.DECK;
    rig.body.rotation.z = lean * 0.25;
    // feet in line on the narrow deck: the front one ahead, the back one behind, knees soft
    rig.legL.rotation.set(-0.16, 0, -0.06); rig.kneeL.rotation.x = 0.12;
    rig.legR.rotation.set(0.2, 0, 0.06); rig.kneeR.rotation.x = 0.18;
    rig.torso.rotation.x = 0.1;
    // arms forward and down to the grips, a little wider than the shoulders
    rig.shoulderL.rotation.set(-0.75, 0, 0.12); rig.elbowL.rotation.x = -0.35;
    rig.shoulderR.rotation.set(-0.75, 0, -0.12); rig.elbowR.rotation.x = -0.35;
    rig.neck.rotation.x = -0.08;
}

/**
 * Routes over the drivable street graph (CityNav roadNodeX / roadNodeZ / roads, each road a polyline from node a to b),
 * two ways round (a scooter turns round where a car couldn't), as a list of points along the right-hand side of the road.
 */
export class RoadRouter {
    constructor(nav) {
        this.nav = nav;
        const n = nav.roadNodeX.length;
        this.adj = Array.from({ length: n }, () => []);
        for (const r of nav.roads) {
            let len = 0;
            for (let k = 2; k < r.pts.length; k += 2) len += Math.hypot(r.pts[k] - r.pts[k - 2], r.pts[k + 1] - r.pts[k - 1]);
            this.adj[r.a].push({ to: r.b, len, r, rev: false });
            this.adj[r.b].push({ to: r.a, len, r, rev: true });
        }
        // a grid of the nodes (only ones that have roads)
        this.cell = 80;
        this.grid = new Map();
        for (let i = 0; i < n; i++) {
            if (!this.adj[i].length) continue;
            const k = Math.floor(nav.roadNodeX[i] / this.cell) + ',' + Math.floor(nav.roadNodeZ[i] / this.cell);
            if (!this.grid.has(k)) this.grid.set(k, []);
            this.grid.get(k).push(i);
        }
    }

    nearest(x, z) {
        const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell), X = this.nav.roadNodeX, Z = this.nav.roadNodeZ;
        let best = -1, bd = Infinity;
        for (let ring = 0; ring <= 4 && best < 0; ring++) {
            for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
                if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
                for (const nd of this.grid.get((cx + i) + ',' + (cz + j)) || []) { const d = Math.hypot(X[nd] - x, Z[nd] - z); if (d < bd) { bd = d; best = nd; } }
            }
        }
        return best;
    }

    /**
     * The nearest point on any road to (x, z): { r (the road), k (its segment), t, x, z, toA, toB (metres along the road
     * from the point to its a and b ends) }, or null. Only roads with a node within a few grid cells are looked at.
     */
    closestOnRoad(x, z) {
        const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell), seen = new Set();
        let best = null, bd = Infinity;
        for (let ring = 0; ring <= 3 && (!best || ring <= 1); ring++) {
            for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
                if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
                for (const nd of this.grid.get((cx + i) + ',' + (cz + j)) || []) {
                    for (const e of this.adj[nd]) {
                        const r = e.r;
                        if (seen.has(r)) continue;
                        seen.add(r);
                        const P = r.pts;
                        for (let k = 0; k + 3 < P.length; k += 2) {
                            const ax = P[k], az = P[k + 1], dx = P[k + 2] - ax, dz = P[k + 3] - az, l2 = dx * dx + dz * dz || 1e-9;
                            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
                            const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
                            if (d < bd) { bd = d; best = { r, k: k / 2, t, x: px, z: pz }; }
                        }
                    }
                }
            }
        }
        if (!best) return null;
        // how far along the road the point is from each end
        const P = best.r.pts, n = P.length / 2;
        let toA = 0, total = 0;
        for (let k = 0; k < n - 1; k++) {
            const l = Math.hypot(P[k * 2 + 2] - P[k * 2], P[k * 2 + 3] - P[k * 2 + 1]);
            if (k < best.k) toA += l; else if (k === best.k) toA += l * best.t;
            total += l;
        }
        best.toA = toA;
        best.toB = total - toA;
        return best;
    }

    /** The road's points from the point on it (c) to its a end (toward 'a') or its b end. */
    _legFrom(c, toward) {
        const P = c.r.pts, n = P.length / 2, out = [[c.x, c.z]];
        if (toward === 'a') for (let i = c.k; i >= 0; i--) out.push([P[i * 2], P[i * 2 + 1]]);
        else for (let i = c.k + 1; i < n; i++) out.push([P[i * 2], P[i * 2 + 1]]);
        return out;
    }

    /**
     * Points [[x, z], ...] along the roads from the point on a road nearest (x0, z0) to the point on a road nearest
     * (x1, z1), kept to the right-hand side; null if there's no way round.
     */
    route(x0, z0, x1, z1) {
        const S = this.closestOnRoad(x0, z0), E = this.closestOnRoad(x1, z1);
        if (!S || !E) return null;
        let pts;
        if (S.r === E.r) {
            // the same street: just along it, between the two points
            const P = S.r.pts, forward = S.k < E.k || (S.k === E.k && S.t <= E.t);
            pts = [[S.x, S.z]];
            if (forward) for (let i = S.k + 1; i <= E.k; i++) pts.push([P[i * 2], P[i * 2 + 1]]);
            else for (let i = S.k; i > E.k; i--) pts.push([P[i * 2], P[i * 2 + 1]]);
            pts.push([E.x, E.z]);
        } else {
            const X = this.nav.roadNodeX, Z = this.nav.roadNodeZ;
            const goals = new Map([[E.r.a, E.toA], [E.r.b, E.toB]]);
            const ex = E.x, ez = E.z;
            const g = new Map(), from = new Map(), heap = [], closed = new Set();
            const push = (e) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
            const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
            // set off from either end of the start's street (the ride along it to that end first)
            for (const [nd, d0, side] of [[S.r.a, S.toA, 'a'], [S.r.b, S.toB, 'b']]) {
                if (d0 < (g.has(nd) ? g.get(nd) : Infinity)) { g.set(nd, d0); from.set(nd, { start: side }); push([d0 + Math.hypot(X[nd] - ex, Z[nd] - ez), nd]); }
            }
            let bestEnd = -1, bestCost = Infinity, expanded = 0;
            while (heap.length) {
                const [f, cur] = pop();
                if (f >= bestCost) break;
                if (closed.has(cur)) continue;
                closed.add(cur);
                if (goals.has(cur)) { const c = g.get(cur) + goals.get(cur); if (c < bestCost) { bestCost = c; bestEnd = cur; } }
                if (++expanded > 60000) break;
                for (const e of this.adj[cur]) {
                    const ng = g.get(cur) + e.len;
                    if (ng < (g.has(e.to) ? g.get(e.to) : Infinity)) {
                        g.set(e.to, ng);
                        from.set(e.to, { prev: cur, e });
                        push([ng + Math.hypot(X[e.to] - ex, Z[e.to] - ez), e.to]);
                    }
                }
            }
            if (bestEnd < 0) return null;
            // back from the end node to where it set off
            const legs = [];
            let c = bestEnd, startSide = null;
            for (;;) { const f = from.get(c); if (f.start) { startSide = f.start; break; } legs.push(f.e); c = f.prev; }
            legs.reverse();
            pts = this._legFrom(S, startSide);
            for (const e of legs) {
                const P = e.r.pts, n = P.length / 2;
                for (let k = 1; k < n; k++) { const i = e.rev ? n - 1 - k : k; pts.push([P[i * 2], P[i * 2 + 1]]); }
            }
            // and along the door's street from its end to the point nearest the door
            const tail = this._legFrom(E, bestEnd === E.r.a ? 'a' : 'b').reverse();
            for (let k = 1; k < tail.length; k++) pts.push(tail[k]);
        }
        // kept to the right-hand side (a bit off the middle, by the roads' widths)
        const keep = Math.max(1.2, Math.min(Math.max(S.r.halfWidth, E.r.halfWidth) * 0.62, 3.5));
        return pts.map(([x, z], i) => {
            const [px, pz] = pts[Math.max(0, i - 1)], [nx, nz] = pts[Math.min(pts.length - 1, i + 1)];
            const dx = nx - px, dz = nz - pz, l = Math.hypot(dx, dz) || 1;
            return [x - (dz / l) * keep, z + (dx / l) * keep];
        });
    }
}

const LOOKS = ['snag'];   // (pedestrians.js makeLook: red hoodie, black pants, red bike helmet)

export class SnagService {
    /**
     * @param {object} o { scene, peds (PedestrianSystem), nav: () => CityNav, groundAt(x, z) }
     */
    constructor(o) {
        this.o = o;
        this.scene = o.scene;
        this.drivers = [];
        this.bags = [];              // { mesh, t, order }
        this.order = null;           // your order: { items, total, status, t, driver, dest, eta, lost }
        this.onDelivered = null;     // (order) the bag's at your door
        this.onPickedUp = null;      // (order) you've got it: add the items
        this.onLoot = null;          // ({ items, cash }) you've picked up what a driver you robbed dropped
        this.onRobbed = null;        // (x, y, z) a driver's been held up (the police hear about it)
        this._spawnT = 0;
        this._v = new THREE.Vector3();
        this._m = new THREE.Matrix4();
        // (their state 'bar': SnagService moves them itself; the pose goes on again from inside PedestrianSystem's own
        // update, which otherwise poses them standing / walking after we have)
        this.ctl = { updatePed: (ped) => { const d = ped.snag && ped.snag.driver; if (d) this._pose(d); }, onPanic: () => {} };
    }

    /** Is this person one of ours (still on the job)? */
    isSnag(ped) { return !!(ped && ped.snag && ped.snag.active); }

    // ---------------------------------------------------------------- routes
    /** Over the walk graph (sidewalks, crossings): the last stretch to a door, or the whole way if there's no road route. */
    _walkRoute(fromX, fromZ, toX, toZ, maxExpand = 80000) {
        const nav = this.o.nav && this.o.nav();
        const a = nav ? nav.nearestWalkNode(fromX, fromZ, 80) : -1, b = nav ? nav.nearestWalkNode(toX, toZ, 60) : -1;
        const path = a >= 0 && b >= 0 ? nav.findPath(a, b, maxExpand) : null;
        if (!path) return [[fromX, fromZ], [toX, toZ]];
        const pts = path.map((n) => [nav.nodeX[n], nav.nodeZ[n]]);
        pts.unshift([fromX, fromZ]);
        return pts;
    }

    /**
     * The way there: along the roads (on the right-hand side of each) to the street nearest the destination, then (with
     * \`toDoor\`) up onto the sidewalk for the last stretch to the door; the walk graph the whole way if the roads fail.
     */
    _route(fromX, fromZ, toX, toZ, toDoor = true) {
        const nav = this.o.nav && this.o.nav();
        if (nav && nav.roads && !this._roads) this._roads = new RoadRouter(nav);
        const road = this._roads ? this._roads.route(fromX, fromZ, toX, toZ) : null;
        if (!road) return this._walkRoute(fromX, fromZ, toX, toZ);
        road.unshift([fromX, fromZ]);
        if (!toDoor) return road;
        const [ex, ez] = road[road.length - 1];
        const walk = this._walkRoute(ex, ez, toX, toZ, 4000);
        return road.concat(walk.slice(1));
    }

    _doorNear(x, z, min, max) {
        const nav = this.o.nav && this.o.nav();
        if (!nav) return null;
        const out = nav.doorsInRing(x, z, min, max, []);
        const homes = out.filter((i) => nav.doorKind[i] === DOOR_KIND.HOUSE || nav.doorKind[i] === DOOR_KIND.APARTMENT);
        if (!homes.length) return null;
        const i = homes[(Math.random() * homes.length) | 0];
        return { x: nav.doorX[i], z: nav.doorZ[i] };
    }

    // ---------------------------------------------------------------- drivers
    _spawn(x, z, route, job) {
        const peds = this.o.peds;
        const y = this.o.groundAt(x, z);
        const ped = peds.spawnControlled(x, z, y, 0, LOOKS[(Math.random() * LOOKS.length) | 0], this.ctl);
        const d = { ped, route, ri: 1, phase: 'ride', job, t: 0, speed: SNAG_CONFIG.SPEED * (0.85 + Math.random() * 0.3), lean: 0, yaw: 0 };
        ped.snag = { active: true, driver: d };
        d.scooter = buildScooter();
        d.pack = buildPack();
        d.pack.matrixAutoUpdate = false;
        d.held = buildPartyBag();
        d.held.visible = false;
        this.scene.add(d.scooter, d.pack, d.held);
        this.drivers.push(d);
        return d;
    }

    _remove(d, keepPed = false) {
        this.scene.remove(d.scooter, d.pack, d.held);
        if (!keepPed && d.ped && !d.ped.isDead && d.ped.snag) this.o.peds.removePed(d.ped);
        if (d.ped) d.ped.snag = null;
        this.drivers.splice(this.drivers.indexOf(d), 1);
    }

    /** Off the scooter for good (a car, a punch, a gun): the scooter goes flying, they're just a person now. */
    _lose(d) {
        d.lost = true;
        d.ped.snag.active = false;
        d.ped.barCtl = null;
        const sp = d.ped.impactSpeed || 4, yaw = d.yaw + (Math.random() - 0.5);
        d.flyT = 0;
        d.fly = { vx: Math.sin(yaw) * sp * 0.7, vz: Math.cos(yaw) * sp * 0.7, vy: 2 + sp * 0.2, spin: (Math.random() - 0.5) * 12 };
        this.scene.remove(d.pack, d.held);
        if (this.order && this.order.driver === d) { this.order.driver = null; this.order.lost = (this.order.lost || 0) + 1; this.order.status = 'lost'; this.order.t = 0; }
    }

    // ---------------------------------------------------------------- your order
    /** Sends a driver with `items` ({ id: count }) to `dest` { x, z, y, nx, nz } (your door). */
    placeOrder(items, dest, total) {
        this.order = { items, total, dest, status: 'packing', t: 0, eta: 0, driver: null, lost: 0 };
        return this.order;
    }

    _dispatch() {
        const O = this.order, H = SNAG_CONFIG.HQ;
        const route = this._route(H.x, H.z, O.dest.x, O.dest.z);
        const d = this._spawn(H.x, H.z, route, { order: O, door: O.dest });
        O.driver = d;
        O.status = 'enroute';
    }

    /** The order's state for the app: { status, eta (s), driver { x, z } | null, dest, total, items }. */
    tracking() {
        const O = this.order;
        if (!O) return null;
        const d = O.driver, p = d && d.ped.position;
        return { status: O.status, eta: O.eta, driver: p ? { x: p.x, z: p.z } : null, dest: O.dest, total: O.total, items: O.items, lost: O.lost };
    }

    // ---------------------------------------------------------------- each frame
    update(dt, player) {
        const C = SNAG_CONFIG;
        // your order
        const O = this.order;
        if (O) {
            O.t += dt;
            if (O.status === 'packing' && O.t > C.PACK_TIME) this._dispatch();
            else if (O.status === 'lost' && O.t > 10) this._dispatch();      // (another driver)
            const d = O.driver;
            if (d && O.status === 'enroute') {
                const left = routeLeft(d.route, d.ri, d.ped.position.x, d.ped.position.z);
                O.eta = left / d.speed + 6;
                if (left < 60) O.status = 'arriving';
            } else if (d && O.status === 'arriving') O.eta = Math.max(0, routeLeft(d.route, d.ri, d.ped.position.x, d.ped.position.z) / d.speed + 4);
        }
        // the ones about near you
        this._spawnT -= dt;
        const ambient = this.drivers.filter((d) => !d.job.order && !d.lost).length;
        // (Snag only runs in Bowling Green: none about out in the rest of Ohio)
        const B = CONFIG.WORLD.BG_BOUNDS, inBG = player && player.x > B.MIN_X && player.x < B.MAX_X && player.z > B.MIN_Z && player.z < B.MAX_Z;
        if (this._spawnT <= 0 && ambient < C.AMBIENT && inBG) {
            this._spawnT = 3 + Math.random() * 4;
            const door = this._doorNear(player.x, player.z, 40, C.SPAWN_MAX);
            if (door) {
                const H = C.HQ, nearHq = Math.hypot(player.x - H.x, player.z - H.z) < C.NEAR_HQ;
                let sx = H.x, sz = H.z;
                if (!nearHq) {
                    // already on their way: start out of sight in the ring round you
                    const a = Math.random() * Math.PI * 2, r = C.SPAWN_MIN + Math.random() * (C.SPAWN_MAX - C.SPAWN_MIN);
                    sx = player.x + Math.cos(a) * r; sz = player.z + Math.sin(a) * r;
                    // (on the nearest street, not in someone's back yard)
                    const nav = this.o.nav && this.o.nav();
                    if (nav && nav.roads && !this._roads) this._roads = new RoadRouter(nav);
                    const c = this._roads && this._roads.closestOnRoad(sx, sz);
                    if (c) { sx = c.x; sz = c.z; }
                }
                this._spawn(sx, sz, this._route(sx, sz, door.x, door.z), { door });
            }
        }
        for (const d of this.drivers.slice()) this._step(d, dt, player);
        // bags left at doors
        for (const b of this.bags.slice()) {
            b.t += dt;
            if (b.order) {
                if (player && Math.hypot(player.x - b.mesh.position.x, player.z - b.mesh.position.z) < 1.6 && Math.abs((player.y ?? b.mesh.position.y) - b.mesh.position.y) < 2) {
                    this.scene.remove(b.mesh);
                    this.bags.splice(this.bags.indexOf(b), 1);
                    if (this.onPickedUp) this.onPickedUp(b.order);
                    if (this.order === b.order) this.order = null;
                }
            } else if (b.loot) {
                if (player && Math.hypot(player.x - b.mesh.position.x, player.z - b.mesh.position.z) < 1.6) {
                    this.scene.remove(b.mesh);
                    this.bags.splice(this.bags.indexOf(b), 1);
                    if (this.onLoot) this.onLoot(b.loot);
                } else if (b.t > C.BAG_LIFE * 2) { this.scene.remove(b.mesh); this.bags.splice(this.bags.indexOf(b), 1); }
            } else if (b.t > C.BAG_LIFE) { this.scene.remove(b.mesh); this.bags.splice(this.bags.indexOf(b), 1); }
        }
    }

    _step(d, dt, player) {
        const ped = d.ped, C = SNAG_CONFIG;
        d.t += dt;
        // knocked off / scared off / dead: no longer delivering
        if (!d.lost && (ped.isDead || ped.state !== 'bar')) this._lose(d);
        if (!d.lost && d.phase === 'held') { this._stepHeld(d, dt); return; }
        if (d.lost) {
            // the scooter tumbles down the road and lies there; then it's all cleared away once you're gone
            const s = d.scooter, f = d.fly;
            if (f) {
                d.flyT += dt;
                f.vy -= 9.8 * dt;
                s.position.x += f.vx * dt; s.position.z += f.vz * dt; s.position.y += f.vy * dt;
                s.rotation.x += f.spin * dt * 0.5; s.rotation.z += f.spin * dt;
                const gy = this.o.groundAt(s.position.x, s.position.z);
                if (s.position.y <= gy && f.vy < 0) {
                    s.position.y = gy;
                    if (Math.abs(f.vy) < 2 || d.flyT > 2) { d.fly = null; s.rotation.set(0, s.rotation.y, Math.PI / 2); s.position.y = gy + 0.05; }
                    else { f.vy *= -0.3; f.vx *= 0.6; f.vz *= 0.6; }
                }
            }
            if (!player || Math.hypot(player.x - s.position.x, player.z - s.position.z) > C.DESPAWN || d.t > 600) this._remove(d, true);
            return;
        }
        const rig = ped.mesh.userData.rig, p = ped.position;
        if (d.phase === 'ride') {
            if (d.ri >= d.route.length) { this._arrive(d); return; }
            const [tx, tz] = d.route[d.ri], dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz);
            if (dist < 0.6) { d.ri++; return; }
            const step = Math.min(dist, d.speed * dt);
            p.x += dx / dist * step; p.z += dz / dist * step;
            p.y = this.o.groundAt(p.x, p.z);
            const yaw = Math.atan2(dx, dz);
            let dy = yaw - d.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            d.yaw += dy * Math.min(1, dt * 6);
            d.lean += (THREE.MathUtils.clamp(-dy * 2, -0.5, 0.5) - d.lean) * Math.min(1, dt * 4);
            ped.ai.yaw = d.yaw;
            ped.mesh.rotation.set(0, d.yaw, 0);
            d.pose = 'ride';
            this._pose(d);
            d.scooter.position.set(p.x, p.y, p.z);
            d.scooter.rotation.set(0, d.yaw, -d.lean * 0.3);
        } else if (d.phase === 'walkTo' || d.phase === 'walkBack') {
            const [tx, tz] = d.phase === 'walkTo' ? d.doorAt : [d.scooter.position.x, d.scooter.position.z];
            const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz);
            if (dist < 0.35) {
                if (d.phase === 'walkTo') { d.phase = 'drop'; d.t = 0; }
                else { this._leave(d); }
                return;
            }
            const step = Math.min(dist, C.WALK * dt);
            p.x += dx / dist * step; p.z += dz / dist * step;
            p.y = this.o.groundAt(p.x, p.z);
            d.yaw = Math.atan2(dx, dz);
            ped.ai.yaw = d.yaw;
            ped.mesh.rotation.set(0, d.yaw, 0);
            d.walkPh = (d.walkPh || 0) + dt * 6.5;
            d.pose = 'walk';
            this._pose(d);
            d.held.visible = d.phase === 'walkTo';
        } else if (d.phase === 'drop') {
            d.pose = 'drop';
            this._pose(d);
            if (d.t > 1.2) {
                // the bag on the step
                const bag = buildPartyBag();
                bag.position.set(d.doorAt[0], this.o.groundAt(d.doorAt[0], d.doorAt[1]), d.doorAt[1]);
                bag.rotation.y = Math.random() * Math.PI * 2;
                this.scene.add(bag);
                const order = d.job.order || null;
                this.bags.push({ mesh: bag, t: 0, order });
                d.held.visible = false;
                if (order) { order.status = 'delivered'; order.eta = 0; if (this.onDelivered) this.onDelivered(order); }
                d.phase = 'walkBack';
            }
        }
        // the backpack rides on their back; the bag in hand at their side
        ped.mesh.updateMatrixWorld(true);
        if (rig && rig.torso) {
            d.pack.matrix.copy(rig.torso.matrixWorld);
            d.pack.matrixWorldNeedsUpdate = true;
            d.pack.updateMatrixWorld(true);
            if (d.held.visible) {
                this._v.set(-0.3, 0.75, 0.08).applyMatrix4(rig.body.matrixWorld);
                d.held.position.copy(this._v);
                d.held.rotation.set(0, d.yaw, 0);
            }
        }
        // far from you and not on your order: gone (they've delivered somewhere you'll never see)
        if (!d.job.order && player && Math.hypot(player.x - p.x, player.z - p.z) > C.DESPAWN) this._remove(d);
    }

    /** Puts the rider's rig in its pose: on the scooter, walking the bag up, or bending to leave it. */
    _pose(d) {
        const rig = d.ped && d.ped.mesh.userData.rig;
        if (!rig || d.lost) return;
        if (d.pose === 'walk') poseWalk(rig, d.walkPh || 0, SNAG_CONFIG.WALK);
        else if (d.pose === 'drop') { resetRig(rig); rig.torso.rotation.x = 0.5; rig.shoulderR.rotation.x = -0.9; }
        else if (d.pose === 'hands') {
            resetRig(rig);
            rig.shoulderL.rotation.set(-2.85, 0, 0.3); rig.elbowL.rotation.x = -0.35;
            rig.shoulderR.rotation.set(-2.85, 0, -0.3); rig.elbowR.rotation.x = -0.35;
            rig.neck.rotation.x = 0.1;
        } else poseRide(rig, d.lean);
    }

    /**
     * A gun on them (from x, z): they stop, step off, put their hands up, drop a bag of what they're carrying (your order
     * if they're yours, else a few things off the menu and some cash), then run for it.
     */
    holdUp(d, x, z) {
        if (!d || d.lost || d.phase === 'held') return false;
        d.phase = 'held';
        d.t = 0;
        d.from = { x, z };
        d.dropped = false;
        d.held.visible = false;
        const p = d.ped.position;
        if (this.onRobbed) this.onRobbed(p.x, p.y, p.z);
        return true;
    }

    _stepHeld(d, dt) {
        const ped = d.ped, p = ped.position;
        // facing whoever has the gun
        d.yaw = Math.atan2(d.from.x - p.x, d.from.z - p.z);
        ped.ai.yaw = d.yaw;
        ped.mesh.rotation.set(0, d.yaw, 0);
        if (d.t < 0.4) { p.x += Math.cos(d.yaw) * dt * 1.2; p.z -= Math.sin(d.yaw) * dt * 1.2; }   // (off the scooter)
        p.y = this.o.groundAt(p.x, p.z);
        d.pose = 'hands';
        this._pose(d);
        if (d.t > 1.2 && !d.dropped) {
            d.dropped = true;
            const bag = buildPartyBag();
            const bx = p.x + Math.sin(d.yaw) * 0.8, bz = p.z + Math.cos(d.yaw) * 0.8;
            bag.position.set(bx, this.o.groundAt(bx, bz), bz);
            this.scene.add(bag);
            const O = d.job.order;
            if (O) {
                // your own driver: it's your order anyway
                O.status = 'robbed';
                this.bags.push({ mesh: bag, t: 0, order: O });
            } else {
                const all = SNAG_MENU.flatMap((c) => c.items.map(([id]) => id)), items = {};
                for (let k = 1 + ((Math.random() * 3) | 0); k > 0; k--) { const id = all[(Math.random() * all.length) | 0]; items[id] = (items[id] || 0) + 1; }
                this.bags.push({ mesh: bag, t: 0, loot: { items, cash: Math.round(15 + Math.random() * 50) } });
            }
        }
        if (d.t > 2.2) {
            // and off they run (an ordinary scared person now); the scooter lies where they left it
            d.lost = true;
            d.fly = null;
            ped.snag.active = false;
            ped.barCtl = null;
            const ax = p.x - d.from.x, az = p.z - d.from.z, l = Math.hypot(ax, az) || 1;
            ped.state = 'fleeing';
            ped.fleeTimer = 600;
            if (ped.velocity) ped.velocity.set((ax / l) * 0.11, 0, (az / l) * 0.11);
            ped.ai.pose = 'run';
            this.scene.remove(d.pack, d.held);
            const s = d.scooter;
            s.rotation.set(0, s.rotation.y, Math.PI / 2);
            s.position.y = this.o.groundAt(s.position.x, s.position.z) + 0.05;
            if (this.order && this.order.driver === d) this.order.driver = null;
        }
    }

    /** At the end of the ride: park, take the bag up to the door. */
    _arrive(d) {
        const door = d.job.door;
        if (!door || d.job.done) { this._remove(d); return; }
        // a step out from the door, on the outside: the door's facing (your house's), else towards where they parked
        let nx = door.nx, nz = door.nz;
        if (nx === undefined) {
            const ax = d.ped.position.x - door.x, az = d.ped.position.z - door.z, l = Math.hypot(ax, az) || 1;
            nx = ax / l; nz = az / l;
        }
        d.doorAt = [door.x + nx * 0.7, door.z + nz * 0.7];
        d.phase = 'walkTo';
        d.ped.position.x += Math.cos(d.yaw) * 0.5;      // (step off beside the scooter)
        d.ped.position.z -= Math.sin(d.yaw) * 0.5;
    }

    /** Back on the scooter and away (towards the Snag building; removed once out of your way). */
    _leave(d) {
        d.job.done = true;
        const H = SNAG_CONFIG.HQ, p = d.ped.position;
        d.route = this._route(p.x, p.z, H.x, H.z, false);
        d.ri = 1;
        d.phase = 'ride';
        if (d.job.order) d.job.order = null;   // (your order's done with them)
    }

    stats() {
        return { drivers: this.drivers.length, riding: this.drivers.filter((d) => d.phase === 'ride' && !d.lost).length, bags: this.bags.length, order: this.order ? this.order.status : null };
    }
}
