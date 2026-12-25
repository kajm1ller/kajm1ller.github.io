/**
 * js/game/lampField.js
 *
 * Every street lamp and headlight round you lights what's near it, all the time. As three.js lights only the nearest few
 * could be (each costs every pixel, and all their numbers go to every material), so light jumped from lamp to lamp as you
 * moved. Here the lamps are in a texture: a grid of the ground round you, each square listing the lamps that reach it. The
 * lit materials' shaders look up the square a pixel is in and add those few. Nothing is handed over, so nothing pops.
 *
 *   installLampField()                       // patches three.js's shader chunks: before any material compiles
 *   const field = new LampField(scene)       // lights that scene only (not the hands' or space's)
 *   field.setLamps(key, list, eye)           // things that stand still: when they change or you've moved on
 *   field.begin(); field.add(lamp); field.end();   // each frame: things that move
 *
 * A lamp: { x, y, z, r, g, b, range, decay, dx, dz, cone, soft, flat } : where, colour times candela, how far, falloff, which
 * way it points (it points down or level: y is worked out), cosines of its cone and of where that starts to dim, and how far
 * over the ground it reaches at all.
 */
import * as THREE from 'three';

export const FIELD = {
    CELL: 16, N: 64,             // squares of so many metres, so many each way
    SLOTS: 12,                   // lamps a square can list
    FADE_FROM: 370, FADE_TO: 460 // m from the eye: lamplight on the ground fades out (well inside the grid, wherever you are in it)
};
const W = FIELD.N * FIELD.SLOTS / 4, ROWS = FIELD.N + 24, PER_ROW = Math.floor(W / 3);
export const MAX_LAMPS = (ROWS - FIELD.N) * PER_ROW;

/** Shared by every lit material, and the Photorealistic setting's rays (photoFx.js). */
export const LAMPS = { uLampMap: { value: null }, uLampEye: { value: new THREE.Vector4() } };   // the eye from the grid's middle; w: 1 lit

/** GLSL: lampCell(p) the square's column (-1: outside), lampId(cell, slot), lampLight(id, p, to, far). p: from the grid's middle. */
export const LAMP_GLSL = /* glsl */`
uniform highp sampler2D uLampMap;
uniform highp vec4 uLampEye;
ivec2 lampCell( highp vec3 p ) {
    ivec2 c = ivec2( floor( p.xz / ${FIELD.CELL.toFixed(1)} ) ) + ${FIELD.N / 2};
    return c.x < 0 || c.y < 0 || c.x >= ${FIELD.N} || c.y >= ${FIELD.N} ? ivec2( -1 ) : c;
}
highp vec4 lampIds( ivec2 c, int k ) { return texelFetch( uLampMap, ivec2( c.x * ${FIELD.SLOTS / 4} + k, c.y ), 0 ); }
vec3 lampLight( int id, highp vec3 p, out vec3 to, out float far ) {
    ivec2 at = ivec2( ( id - 1 ) % ${PER_ROW} * 3, ${FIELD.N} + ( id - 1 ) / ${PER_ROW} );
    highp vec4 a = texelFetch( uLampMap, at, 0 );
    highp vec3 v = a.xyz - p;
    far = max( length( v ), 0.001 );
    to = v / far;
    if ( far >= a.w ) return vec3( 0.0 );
    highp vec4 d = texelFetch( uLampMap, at + ivec2( 2, 0 ), 0 );
    float cone = smoothstep( d.z, d.w, dot( - to, vec3( d.x, - sqrt( max( 0.0, 1.0 - d.x * d.x - d.y * d.y ) ), d.y ) ) );
    if ( cone <= 0.0 ) return vec3( 0.0 );
    highp vec4 c = texelFetch( uLampMap, at + ivec2( 1, 0 ), 0 );
    float e = far / a.w; e *= e; e = 1.0 - e * e;
    return c.rgb * ( cone * e * e / max( pow( far, c.w ), 0.01 ) );
}
`;
const LOOP = /* glsl */`IncidentLight directLight;
#if defined( RE_Direct )
if ( uLampEye.w > 0.5 ) {
	vec3 lfP = geometryPosition * mat3( viewMatrix ) + uLampEye.xyz;
	float lfFade = 1.0 - smoothstep( ${FIELD.FADE_FROM.toFixed(1)}, ${FIELD.FADE_TO.toFixed(1)}, length( geometryPosition ) );
	ivec2 lfCell = lampCell( lfP );
	if ( lfCell.x >= 0 && lfFade > 0.0 ) {
		for ( int k = 0; k < ${FIELD.SLOTS / 4}; k ++ ) {
			vec4 ids = lampIds( lfCell, k );
			for ( int j = 0; j < 4; j ++ ) {
				int id = int( ids[ j ] + 0.5 );
				if ( id == 0 ) break;
				vec3 lfTo; float lfFar;
				directLight.color = lampLight( id, lfP, lfTo, lfFar ) * lfFade;
				if ( directLight.color.r <= 0.0 ) continue;
				directLight.direction = ( viewMatrix * vec4( lfTo, 0.0 ) ).xyz;
				directLight.visible = true;
				RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
			}
			if ( ids.w < 0.5 ) break;
		}
	}
}
#endif
`;

/** Patches three.js. Before any material compiles. Returns what it couldn't find its place in. */
export function installLampField(chunks = THREE.ShaderChunk, utils = THREE.UniformsUtils) {
    const missing = [];
    if (!chunks.lights_fragment_begin.includes('IncidentLight directLight;')) missing.push('lights_fragment_begin');
    chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace('IncidentLight directLight;', () => LOOP);
    chunks.lights_pars_begin = LAMP_GLSL + chunks.lights_pars_begin;
    // (three.js copies its own materials' uniforms with this as each is made: the lit ones get the lamps' too, shared)
    const clone = utils.clone;
    utils.clone = (src) => { const u = clone(src); return src && src.spotLights ? Object.assign(u, LAMPS) : u; };
    if (missing.length) console.warn('[lamps] three.js shader chunks changed, not patched:', missing.join(', '));
    return missing;
}

export class LampField {
    constructor(scene = null) {
        this.data = new Float32Array(W * ROWS * 4);
        this.base = new Float32Array(this.data.length);      // what stands still, laid out
        this.counts = new Uint8Array(FIELD.N * FIELD.N);
        this.baseCounts = new Uint8Array(FIELD.N * FIELD.N);
        this.x = 0; this.y = 0; this.z = 0;                  // the grid's middle
        this.n = 0; this.baseN = 0;
        this.sets = new Map();
        this.lit = false;
        this._stale = false;
        this.texture = new THREE.DataTexture(this.data, W, ROWS, THREE.RGBAFormat, THREE.FloatType);
        this.texture.needsUpdate = true;
        LAMPS.uLampMap.value = this.texture;
        if (scene) {
            const at = new THREE.Vector3();
            scene.onBeforeRender = (r, s, camera) => {
                at.setFromMatrixPosition(camera.matrixWorld);
                LAMPS.uLampEye.value.set(at.x - this.x, at.y - this.y, at.z - this.z, this.lit ? 1 : 0);
            };
            scene.onAfterRender = () => { LAMPS.uLampEye.value.w = 0; };
        }
    }

    /** The lamps of one kind that stand still, near `eye`. The list is kept: change it and call this again. */
    setLamps(key, list, eye) {
        this.sets.set(key, list);
        this._eye = eye;
        this._stale = true;
    }
    /** Lays the still ones out round where you are now. */
    _layBase() {
        this._stale = false;
        const C = FIELD.CELL, e = this._eye;
        this.x = Math.round(e.x / C) * C; this.y = Math.round(e.y); this.z = Math.round(e.z / C) * C;
        this.data.fill(0);
        this.counts.fill(0);
        this.n = 0;
        for (const list of this.sets.values()) for (const l of list) this.add(l);
        this.base.set(this.data);
        this.baseCounts.set(this.counts);
        this.baseN = this.n;
        this._laid = true;
    }

    begin() {
        if (this._stale) this._layBase();
        else if (this.n !== this.baseN || this._laid) {
            this.data.set(this.base);
            this.counts.set(this.baseCounts);
            this.n = this.baseN;
        }
    }

    add(l) {
        if (this.n >= MAX_LAMPS || !(l.r > 0)) return;
        const C = FIELD.CELL, N = FIELD.N, D = this.data;
        const x = l.x - this.x, y = l.y - this.y, z = l.z - this.z, flat = l.flat;
        const x0 = Math.max(0, Math.floor((x - flat) / C) + N / 2), x1 = Math.min(N - 1, Math.floor((x + flat) / C) + N / 2);
        const z0 = Math.max(0, Math.floor((z - flat) / C) + N / 2), z1 = Math.min(N - 1, Math.floor((z + flat) / C) + N / 2);
        if (x0 > x1 || z0 > z1) return;
        const i = this.n++, o = ((N + Math.floor(i / PER_ROW)) * W + i % PER_ROW * 3) * 4;
        D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = l.range;
        D[o + 4] = l.r; D[o + 5] = l.g; D[o + 6] = l.b; D[o + 7] = l.decay;
        D[o + 8] = l.dx; D[o + 9] = l.dz; D[o + 10] = l.cone; D[o + 11] = Math.max(l.soft, l.cone + 1e-4);
        const level = Math.hypot(l.dx, l.dz), half = C * 0.7072;
        for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
            // (how far the square's own nearest point is; and for a beam, whether the square's in it)
            const mx = (cx - N / 2 + 0.5) * C - x, mz = (cz - N / 2 + 0.5) * C - z;
            const near = Math.hypot(Math.max(0, Math.abs(mx) - C / 2), Math.max(0, Math.abs(mz) - C / 2));
            if (near > flat) continue;
            if (level > 0.7) {
                const along = (mx * l.dx + mz * l.dz) / level, side = Math.abs(mx * l.dz - mz * l.dx) / level;
                if (along < -half || side * l.cone - along * Math.sqrt(1 - l.cone * l.cone) > half) continue;
            }
            const cell = cz * N + cx, at = (cz * W + cx * FIELD.SLOTS / 4) * 4;
            if (this.counts[cell] < FIELD.SLOTS) { D[at + this.counts[cell]++] = i + 1; continue; }
            // full: the furthest off makes way
            let worst = -1, far = near;
            for (let k = 0; k < FIELD.SLOTS; k++) {
                const j = D[at + k] - 1, p = ((N + Math.floor(j / PER_ROW)) * W + j % PER_ROW * 3) * 4;
                const d = Math.hypot(Math.max(0, Math.abs(mx + x - D[p]) - C / 2), Math.max(0, Math.abs(mz + z - D[p + 2]) - C / 2));
                if (d > far) { far = d; worst = k; }
            }
            if (worst >= 0) D[at + worst] = i + 1;
        }
    }

    end(lit = true) {
        this.lit = lit;
        this._laid = false;
        if (lit) this.texture.needsUpdate = true;
    }
}
