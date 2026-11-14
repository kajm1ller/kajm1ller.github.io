/**
 * Delivering for DoorDash (the DoorDash app on the phone; game.html DOORDASH wires it up). Online, an offer comes now
 * and then: a real restaurant near you, a home some way from it, a small payout and how the customer wants it left.
 * Accept it or decline it (or let it run out); one order at a time. Drive to the restaurant, pick it up on foot once
 * it's made (it's cooked while you drive there), drive to the door, then take a photo of it there or hand it to the
 * customer, and you're paid and waiting for the next one. No three.js / DOM.
 */
export const DASH = {
    OFFER_GAP: [15, 50],     // s online between offers
    OFFER_TIME: 25,          // s to take an offer before it's gone
    STORE_RANGE: 1800,       // m: restaurants this near you are offered
    DROP_MIN: 450, DROP_MAX: 2200,   // m from the restaurant to the customer
    PREP: [5, 40],           // s from accepting until the food's ready
    AT_STORE: 10,            // m from the restaurant's walls to pick up
    AT_DOOR: 7,              // m from the door to drop off
    BASE: 2, PER_KM: 0.6, TIP: [0, 2.5], MIN_PAY: 2.5,   // dollars: small
    HAND_SHARE: 0.35,        // how many customers want it handed to them
};

/** Distance from (x, z) to a place: its box [minX, minZ, maxX, maxZ] if it has one, else its point. */
export function distTo(p, x, z) {
    if (!p.box) return Math.hypot(p.x - x, p.z - z);
    const [x0, z0, x1, z1] = p.box;
    return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}

/** What a run of `km` (store to door, plus `toStoreKm` to get there) pays: base + mileage + a tip, to the quarter. */
export function offerPay(km, toStoreKm, rand = Math.random) {
    const tip = DASH.TIP[0] + rand() * (DASH.TIP[1] - DASH.TIP[0]);
    const pay = DASH.BASE + DASH.PER_KM * (km + toStoreKm * 0.5) + tip;
    return Math.max(DASH.MIN_PAY, Math.round(pay * 4) / 4);
}

const between = (r, [a, b]) => a + r() * (b - a);

export class Dasher {
    /**
     * stores()  [{ name, x, z, box? }] restaurants
     * homeNear(x, z, min, max)  a home door { x, z } in that ring, or null
     */
    constructor({ stores, homeNear, rand = Math.random }) {
        Object.assign(this, { stores, homeNear, rand });
        this.online = false;
        this.state = 'offline';      // offline | waiting | offer | toStore | toDoor
        this.offer = null;           // the offer on the screen, or the order being run
        this.t = 0;
        this.nextOffer = 0;
        this.deliveries = 0;
        this.earned = 0;
    }

    setOnline(on) {
        if (this.state === 'toStore' || this.state === 'toDoor') return false;   // (finish the order first)
        this.online = on;
        this.offer = null;
        this.state = on ? 'waiting' : 'offline';
        this.nextOffer = this.t + between(this.rand, [4, 12]);   // (the first one comes soon)
        return true;
    }

    /** Each step. Returns 'offer' when one comes in, 'expired' when one ran out, else null. */
    update(dt, x, z) {
        this.t += dt;
        if (this.state === 'waiting' && this.t >= this.nextOffer) {
            this.offer = this._makeOffer(x, z);
            if (this.offer) { this.state = 'offer'; return 'offer'; }
            this.nextOffer = this.t + 10;   // (nothing near: try again shortly)
        } else if (this.state === 'offer' && this.t >= this.offer.until) {
            this.decline();
            return 'expired';
        }
        return null;
    }

    _makeOffer(x, z) {
        const near = this.stores().filter((s) => distTo(s, x, z) < DASH.STORE_RANGE);
        if (!near.length) return null;
        const store = near[(this.rand() * near.length) | 0];
        const home = this.homeNear(store.x, store.z, DASH.DROP_MIN, DASH.DROP_MAX);
        if (!home) return null;
        const km = Math.hypot(home.x - store.x, home.z - store.z) / 1000, toKm = distTo(store, x, z) / 1000;
        return {
            store, home, km: km + toKm,
            pay: offerPay(km, toKm, this.rand),
            drop: this.rand() < DASH.HAND_SHARE ? 'hand' : 'photo',
            until: this.t + DASH.OFFER_TIME,
            readyAt: 0,
        };
    }

    accept() {
        if (this.state !== 'offer') return false;
        this.offer.readyAt = this.t + between(this.rand, DASH.PREP);
        this.state = 'toStore';
        return true;
    }

    decline() {
        if (this.state !== 'offer') return false;
        this.offer = null;
        this.state = 'waiting';
        this.nextOffer = this.t + between(this.rand, DASH.OFFER_GAP);
        return true;
    }

    atStore(x, z) { return this.state === 'toStore' && distTo(this.offer.store, x, z) <= DASH.AT_STORE; }
    atDoor(x, z) { return this.state === 'toDoor' && distTo(this.offer.home, x, z) <= DASH.AT_DOOR; }
    /** Seconds until the food's ready (0: it is). */
    waitLeft() { return this.offer ? Math.max(0, this.offer.readyAt - this.t) : 0; }

    /** Picking the order up at the restaurant: null if done, else why not. */
    pickUp(x, z) {
        if (this.state !== 'toStore') return 'No order to pick up';
        if (!this.atStore(x, z)) return 'Go to ' + this.offer.store.name;
        if (this.waitLeft() > 0) return `Still being made (${Math.ceil(this.waitLeft())} s)`;
        this.state = 'toDoor';
        return null;
    }

    /** Leaving it at the door (photo) or handing it over: { pay } if done, else { why }. */
    dropOff(x, z) {
        if (this.state !== 'toDoor') return { why: 'No order to drop off' };
        if (!this.atDoor(x, z)) return { why: 'Go to the customer\'s door' };
        const pay = this.offer.pay;
        this.deliveries++;
        this.earned += pay;
        this.offer = null;
        this.state = 'waiting';
        this.nextOffer = this.t + between(this.rand, DASH.OFFER_GAP);
        return { pay };
    }

    /** Where to go now ({ x, z, label, kind: 'store' | 'home' }), or null. */
    target() {
        if (this.state === 'toStore') return { x: this.offer.store.x, z: this.offer.store.z, label: this.offer.store.name, kind: 'store' };
        if (this.state === 'toDoor') return { x: this.offer.home.x, z: this.offer.home.z, label: 'Customer', kind: 'home' };
        return null;
    }
}
