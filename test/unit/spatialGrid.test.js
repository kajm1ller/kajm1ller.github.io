import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialGrid } from '../../js/game/spatialGrid.js';
import { CONFIG } from '../../js/game/config.js';

test('SpatialGrid initialization dimensions and cell counts', () => {
    const mapGrid = new SpatialGrid(CONFIG.GRID.WORLD_HALF_SIZE, CONFIG.GRID.CELL_SIZE, CONFIG.GRID.BOUNDS);
    assert.equal(mapGrid.cols, CONFIG.GRID.COLS);
    assert.equal(mapGrid.rows, CONFIG.GRID.ROWS);
    assert.equal(mapGrid.totalCells, CONFIG.GRID.TOTAL_CELLS);
    assert.equal(mapGrid.cells.size, 0, 'sparse: no cells until something is put in');

    const grid = new SpatialGrid(300, 15);
    assert.equal(grid.cols, 40);
    assert.equal(grid.rows, 40);
    assert.equal(grid.totalCells, 1600);
    assert.equal(grid.cells.size, 0);

    // Untouched cells are the shared empty placeholder until something is inserted
    assert.equal(grid.cellAt(0).staticItems.length, 0);
    assert.equal(grid.cellAt(0).dynamicCount, 0);

    // Verify cell 0 extents
    const cell0 = grid._getOrCreateCell(0);
    assert.equal(grid.cellAt(0), cell0);
    assert.equal(cell0.col, 0);
    assert.equal(cell0.row, 0);
    assert.equal(cell0.minX, -300);
    assert.equal(cell0.maxX, -285);
    assert.equal(cell0.minZ, -300);
    assert.equal(cell0.maxZ, -285);
});

test('SpatialGrid coordinate clamping beyond world extents', () => {
    const grid = new SpatialGrid(300, 15);
    assert.equal(grid._getCol(-1000), 0);
    assert.equal(grid._getCol(1000), 39);
    assert.equal(grid._getRow(-500), 0);
    assert.equal(grid._getRow(500), 39);
    assert.equal(grid._getCol(0), 20);
    assert.equal(grid._getRow(0), 20);
});

test('SpatialGrid static insertion and single deduplication', () => {
    const grid = new SpatialGrid(300, 15);
    const box = {
        min: { x: -5, y: 0, z: -5 },
        max: { x: 5, y: 3, z: 5 }
    };
    grid.insertStatic('center_tree', box, { height: 3 });

    const scratch = [];
    grid.queryRadius(0, 0, 15, scratch);

    // Spans across cell borders at (0, 0), but should only appear ONCE in scratch
    assert.equal(scratch.length, 1);
    assert.equal(scratch[0].id, 'center_tree');
    assert.equal(scratch[0].isStatic, true);
    assert.equal(scratch[0].userData.height, 3);
});

test('SpatialGrid dynamic insertion, pooling, and query', () => {
    const grid = new SpatialGrid(300, 15);
    const mockVehicle = { id: 'veh_1', x: 10, z: 10, radius: 2.25 };

    const entry1 = grid.insertDynamic(mockVehicle.id, mockVehicle.x, mockVehicle.z, mockVehicle.radius, mockVehicle);
    assert.equal(entry1.id, 'veh_1');
    assert.equal(entry1.isStatic, false);

    const scratch = [];
    grid.queryRadius(10, 10, 5, scratch);
    assert.equal(scratch.length, 1);
    assert.equal(scratch[0].id, 'veh_1');

    // Move vehicle and re-insert: must reuse existing entry object without new allocation
    grid.clearDynamic();
    mockVehicle.x = 25;
    mockVehicle.z = 25;
    const entry2 = grid.insertDynamic(mockVehicle.id, mockVehicle.x, mockVehicle.z, mockVehicle.radius, mockVehicle);
    assert.equal(entry1, entry2, 'Dynamic entry should be pooled and reused');

    // Previous location should now be empty
    grid.queryRadius(10, 10, 5, scratch);
    assert.equal(scratch.length, 0);

    // New location should find it
    grid.queryRadius(25, 25, 5, scratch);
    assert.equal(scratch.length, 1);
    assert.equal(scratch[0].id, 'veh_1');
});

test('SpatialGrid clearDynamic leaves static items untouched', () => {
    const grid = new SpatialGrid(300, 15);
    grid.insertStatic('rock_1', { min: { x: 50, y: 0, z: 50 }, max: { x: 52, y: 2, z: 52 } });
    grid.insertDynamic('player', 50, 50, 0.4, {});

    const scratch = [];
    grid.queryRadius(50, 50, 10, scratch);
    assert.equal(scratch.length, 2);

    grid.clearDynamic();

    grid.queryRadius(50, 50, 10, scratch);
    assert.equal(scratch.length, 1);
    assert.equal(scratch[0].id, 'rock_1');
});

test('SpatialGrid filter modes ALL, STATIC, DYNAMIC', () => {
    const grid = new SpatialGrid(300, 15);
    grid.insertStatic('rock', { min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 2, z: 2 } });
    grid.insertDynamic('car', 1, 1, 2, {});

    const scratch = [];
    grid.queryRadius(1, 1, 5, scratch, 'ALL');
    assert.equal(scratch.length, 2);

    grid.queryRadius(1, 1, 5, scratch, 'STATIC');
    assert.equal(scratch.length, 1);
    assert.equal(scratch[0].id, 'rock');

    grid.queryRadius(1, 1, 5, scratch, 'DYNAMIC');
    assert.equal(scratch.length, 1);
    assert.equal(scratch[0].id, 'car');
});

test('SpatialGrid queryBox accurately bounds candidate shapes', () => {
    const grid = new SpatialGrid(300, 15);
    grid.insertStatic('near_box', { min: { x: 5, y: 0, z: 5 }, max: { x: 10, y: 2, z: 10 } });
    grid.insertStatic('far_box', { min: { x: 100, y: 0, z: 100 }, max: { x: 110, y: 2, z: 110 } });

    const scratch = [];
    grid.queryBox({ min: { x: 0, z: 0 }, max: { x: 20, z: 20 } }, scratch);
    assert.equal(scratch.length, 1);
    assert.equal(scratch[0].id, 'near_box');
});

test('SpatialGrid 1,000-frame stress benchmark (150 static + 50 dynamic entities)', () => {
    const grid = new SpatialGrid(300, 15);
    // Populate 150 static obstacles
    for (let i = 0; i < 150; i++) {
        const x = ((i * 17) % 500) - 250;
        const z = ((i * 31) % 500) - 250;
        grid.insertStatic(`obs_${i}`, { min: { x: x - 1, y: 0, z: z - 1 }, max: { x: x + 1, y: 3, z: z + 1 } });
    }

    // Populate 50 vehicles
    const vehicles = [];
    for (let i = 0; i < 50; i++) {
        vehicles.push({
            id: `v_${i}`,
            x: ((i * 23) % 400) - 200,
            z: ((i * 37) % 400) - 200,
            radius: 2.25,
            scratch: []
        });
    }

    const FRAMES = 1000;
    const t0 = performance.now();

    for (let f = 0; f < FRAMES; f++) {
        grid.clearDynamic();
        for (let i = 0; i < 50; i++) {
            const v = vehicles[i];
            v.x += 0.05;
            v.z += 0.05;
            grid.insertDynamic(v.id, v.x, v.z, v.radius, v);
        }
        for (let i = 0; i < 50; i++) {
            const v = vehicles[i];
            grid.queryRadius(v.x, v.z, 15, v.scratch);
        }
    }

    const elapsedMs = performance.now() - t0;
    const avgPerFrame = elapsedMs / FRAMES;

    assert.ok(avgPerFrame < 1.0, `SpatialGrid 50-entity frame time too high: ${avgPerFrame.toFixed(4)}ms (limit: 1.0ms)`);
});
test('SpatialGrid over a rectangle (Bowling Green + Toledo) and removeStatic', () => {
    const grid = new SpatialGrid(10000, 15, CONFIG.GRID.BOUNDS);
    // downtown Toledo, 32 km north of the origin, and Kaj's street both land in their own cells
    const toledo = { min: { x: 7560, y: 0, z: -31640 }, max: { x: 7590, y: 20, z: -31610 } };
    const home = { min: { x: -130, y: 0, z: 40 }, max: { x: -118, y: 8, z: 60 } };
    const a = grid.insertStatic('toledo', toledo);
    const b = grid.insertStatic('home', home);
    const out = [];
    grid.queryRadius(7575, -31625, 5, out, 'STATIC');
    assert.deepEqual(out.map((e) => e.id), ['toledo']);
    grid.queryRadius(-124, 50, 5, out, 'STATIC');
    assert.deepEqual(out.map((e) => e.id), ['home']);
    const cell = grid._getOrCreateCell(grid._getRow(-31625) * grid.cols + grid._getCol(7575));
    assert.ok(cell.minX <= 7575 && cell.maxX > 7575 && cell.minZ <= -31625 && cell.maxZ > -31625);
    // a streamed cell unloading takes its colliders out of every cell they were in
    grid.removeStatic(a);
    grid.queryRadius(7575, -31625, 40, out, 'STATIC');
    assert.equal(out.length, 0);
    grid.queryRadius(-124, 50, 5, out, 'STATIC');
    assert.equal(out.length, 1);
    grid.removeStatic(b);
    grid.removeStatic(null);
    grid.queryRadius(-124, 50, 5, out, 'STATIC');
    assert.equal(out.length, 0);
});
