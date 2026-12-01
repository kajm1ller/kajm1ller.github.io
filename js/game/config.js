/**
 * js/game/config.js
 * 
 * Central configuration and tuning constants for Kaj Simulator.
 * Provides immutable defaults for world layout, fixed-timestep simulation,
 * 2D spatial hash grid broadphase, player kinematics, and vehicle physics.
 */

export const CONFIG = Object.freeze({
    // World Dimensions & Boundaries
    WORLD: Object.freeze({
        SIZE: 20000,           // Bowling Green's extent (20km x 20km)
        HALF_SIZE: 10000,      // Extent in [-10000, 10000]
        // Where you can go: the box round all of Ohio (ohiomap/index.json's state line: x -99540 .. 259752, z -107139 ..
        // 322990), inset a little. Bowling Green's /mapfinal and Toledo's streamed /mapohio have the map; the ground is
        // everywhere (terrain.bin, then terrain/ohio's tiles over the whole box, its corners in the states round Ohio too).
        SAFE_BOUNDS: Object.freeze({
            MIN_X: -99500,
            MAX_X: 259700,
            MIN_Z: -107100,
            MAX_Z: 322950
        }),
        // Bowling Green's own map, the part loaded up front (the rest streams in: mapStream.js)
        BG_BOUNDS: Object.freeze({
            MIN_X: -9969,
            MAX_X: 5920,
            MIN_Z: -8963,
            MAX_Z: 7467
        }),
        PLAY_RADIUS: 120       // Active procedural generation radius
    }),

    // Spatial Hash Grid Broadphase
    GRID: Object.freeze({
        CELL_SIZE: 15,           // Cell width/depth in meters
        WORLD_HALF_SIZE: 10000,  // (Bowling Green's half size; the grid covers BOUNDS)
        // All of Ohio (ohiomap/index.json bounds x -99540..259752, z -107139..322990, plus a margin). The grid is sparse
        // (spatialGrid.js): only cells holding something exist, so its size costs nothing.
        BOUNDS: Object.freeze({ minX: -105000, maxX: 275000, minZ: -115000, maxZ: 335000 }),
        COLS: 25334,             // Math.ceil(380000 / 15)
        ROWS: 30000,             // Math.ceil(450000 / 15)
        TOTAL_CELLS: 760020000
    }),

    // Fixed Timestep Game Loop
    SIMULATION: Object.freeze({
        FIXED_DELTA: 1 / 60,   // 60Hz fixed physics timestep (~0.0166667s)
        MAX_SUB_STEPS: 5,      // Maximum sub-steps per frame to prevent spiral of death
        FRAME_TIME_CLAMP: 0.1  // Maximum real-time dt per RAF tick (100ms)
    }),

    // Player Configuration
    PLAYER: Object.freeze({
        RADIUS: 0.4,           // Collision cylinder radius (m)
        EYE_HEIGHT: 1.7,       // Camera height above ground (m)
        MOVE_SPEED: 7.2,       // Horizontal walk speed in m/s (0.12 * 60)
        SPRINT_SPEED: 12.0,    // Sprint speed in m/s
        INTERACTION_RADIUS: 3.5 // Maximum distance to board a vehicle
    }),

    // Vehicle Baseline Parameters (for Milestone 2 / 3)
    VEHICLE: Object.freeze({
        LENGTH: 4.5,
        WIDTH: 2.2,
        HEIGHT: 1.4,
        RADIUS: 2.25,          // Bounding circle radius for broadphase
        MAX_SPEED: 25.0,       // Max forward speed in m/s (~90 km/h)
        MAX_REVERSE_SPEED: 8.0,// Max reverse speed in m/s
        ACCEL: 8.0,            // Forward engine acceleration in m/s^2
        BRAKE_DECEL: 14.0,     // Braking deceleration in m/s^2
        ROLLING_FRICTION: 0.5, // Rolling resistance coefficient
        MAX_STEER_ANGLE: 0.55  // Max wheel turn angle in radians (~31.5 deg)
    })
});
