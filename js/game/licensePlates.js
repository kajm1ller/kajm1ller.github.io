/**
 * js/game/licensePlates.js
 *
 * Randomised license plates: an atlas of PLATE_COUNT Ohio plates ("Sunrise in Ohio": the sky and sunrise band
 * across the top, OHIO, three letters and four numbers, the county strip along the bottom; mostly WOOD, Bowling
 * Green's county), drawn once into one canvas texture. A car gets a random plate index when it's made
 * (vehicle.js) and wears it front and back: carModels.js `buildCarMesh` puts plate faces on the car's own mesh,
 * instancedFleet.js draws the traffic fleet's plates as one instanced batch reading the same atlas.
 */
import * as THREE from 'three';

export const PLATE = Object.freeze({ W: 0.305, H: 0.152 });   // 12 x 6 in
export const PLATE_COLS = 16, PLATE_ROWS = 16;
export const PLATE_COUNT = PLATE_COLS * PLATE_ROWS;
const CELL_W = 128, CELL_H = 64;
// (Ohio leaves out letters that read like numbers)
const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
const COUNTIES = ['WOOD', 'WOOD', 'WOOD', 'WOOD', 'WOOD', 'WOOD', 'LUCAS', 'LUCAS', 'HANCOCK', 'HENRY', 'SANDUSKY', 'FRANKLIN', 'CUYAHOGA', 'OTTAWA', 'SENECA', 'FULTON'];

function rng(seed) {
    let s = (seed * 2654435761) >>> 0 || 1;
    return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 4294967296);
}

/** The text and county of plate `i` (stable: the same index is always the same plate). */
export function plateInfo(i) {
    const r = rng(i + 1);
    const L = () => LETTERS[Math.floor(r() * LETTERS.length)];
    const D = () => Math.floor(r() * 10);
    return { text: `${L()}${L()}${L()} ${D()}${D()}${D()}${D()}`, county: COUNTIES[Math.floor(r() * COUNTIES.length)] };
}

/** A random plate index. */
export function randomPlateIndex(rand = Math.random) {
    return Math.floor(rand() * PLATE_COUNT) % PLATE_COUNT;
}

function drawPlate(g, x, y, i) {
    const { text, county } = plateInfo(i);
    const W = CELL_W, H = CELL_H;
    g.save();
    g.translate(x, y);
    // white plate with the sky across the top, the sunrise's rays coming up from the left
    g.fillStyle = '#f7f7f2';
    g.fillRect(0, 0, W, H);
    const sky = g.createLinearGradient(0, 0, 0, H * 0.42);
    sky.addColorStop(0, '#5f9bd6');
    sky.addColorStop(1, 'rgba(247,247,242,0)');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H * 0.42);
    g.strokeStyle = 'rgba(244,170,60,0.75)';
    g.lineWidth = 1.5;
    for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.moveTo(-6, H * 0.5);
        g.lineTo(W * (0.2 + k * 0.14), 0);
        g.stroke();
    }
    g.fillStyle = 'rgba(250,200,70,0.9)';
    g.beginPath();
    g.arc(-2, H * 0.48, 9, 0, Math.PI * 2);
    g.fill();
    // OHIO
    g.fillStyle = '#123a74';
    g.font = 'bold 12px Arial, Helvetica, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('OHIO', W / 2, 10);
    // the number
    g.font = 'bold 23px "Arial Narrow", Arial, Helvetica, sans-serif';
    g.save();
    g.translate(W / 2, H * 0.6);
    const tw = g.measureText(text).width;
    g.scale(Math.min(1, (W - 12) / tw), 1);
    g.fillStyle = '#10305f';
    g.fillText(text, 0, 0);
    g.restore();
    // county strip
    g.font = 'bold 8px Arial, Helvetica, sans-serif';
    g.fillStyle = '#123a74';
    g.fillText(county, W / 2, H - 6);
    // registration sticker, top right
    g.fillStyle = ['#d33', '#2a6', '#e6b21f', '#46c'][i % 4];
    g.fillRect(W - 22, 3, 16, 9);
    // edge
    g.strokeStyle = '#8a8f99';
    g.lineWidth = 2;
    g.strokeRect(1, 1, W - 2, H - 2);
    g.restore();
}

let _material = null;
/** The plates' shared material (the atlas), made on first use. */
export function getPlateMaterial() {
    if (_material) return _material;
    let map = null;
    if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = CELL_W * PLATE_COLS;
        c.height = CELL_H * PLATE_ROWS;
        const g = c.getContext('2d');
        for (let i = 0; i < PLATE_COUNT; i++) drawPlate(g, (i % PLATE_COLS) * CELL_W, Math.floor(i / PLATE_COLS) * CELL_H, i);
        map = new THREE.CanvasTexture(c);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 8;
    }
    _material = new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.45, metalness: 0.1 });
    _material.name = 'license_plate';
    return _material;
}

/** Atlas UV rectangle of plate i: [u0, v0, u1, v1] (the canvas texture is flipped, so row 0 is at the top). */
export function plateUvRect(i) {
    const col = i % PLATE_COLS, row = Math.floor(i / PLATE_COLS) % PLATE_ROWS;
    return [col / PLATE_COLS, 1 - (row + 1) / PLATE_ROWS, (col + 1) / PLATE_COLS, 1 - row / PLATE_ROWS];
}

/** A plate face (facing +z) showing plate i. */
export function plateGeometry(i) {
    const g = new THREE.PlaneGeometry(PLATE.W, PLATE.H);
    const [u0, v0, u1, v1] = plateUvRect(i);
    const uv = g.getAttribute('uv');
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
    return g;
}

/**
 * The fleet's plate material: the atlas, the plate per instance from the `plateIndex` instance attribute.
 */
export function createFleetPlateMaterial() {
    const base = getPlateMaterial();
    const mat = new THREE.MeshStandardMaterial({ map: base.map, color: 0xffffff, roughness: 0.45, metalness: 0.1 });
    mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float plateIndex;')
            .replace('#include <uv_vertex>', [
                '#include <uv_vertex>',
                '#ifdef USE_MAP',
                `    float plateCol = mod(plateIndex, ${PLATE_COLS.toFixed(1)});`,
                `    float plateRow = floor(plateIndex / ${PLATE_COLS.toFixed(1)} + 0.001);`,
                `    vMapUv = vec2((plateCol + uv.x) / ${PLATE_COLS.toFixed(1)}, 1.0 - (plateRow + 1.0 - uv.y) / ${PLATE_ROWS.toFixed(1)});`,
                '#endif'
            ].join('\n'));
    };
    mat.customProgramCacheKey = () => 'kaj_fleet_plate';
    return mat;
}
