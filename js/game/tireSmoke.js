import * as THREE from 'three';

const _scratchTireOffset = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _wheelWorld = new THREE.Vector3();

/**
 * Where tyre `name` ('rearLeft', 'frontRight'...) meets the road, in world space: under the model's own wheel pivot
 * (carModels.js wheels) when the car is drawn with its own mesh, else a guess from the car's position.
 */
function contactPatch(vehicle, name, fallback, out) {
    // (carModels.js: every wheel's roller sits on its axle; only the front ones have steering pivots)
    const piv = (vehicle.wheels && vehicle.wheels[name]) || (vehicle.wheelPivots && vehicle.wheelPivots[name]);
    if (piv && vehicle.mesh && vehicle.mesh.parent) {
        piv.updateWorldMatrix(true, false);
        out.setFromMatrixPosition(piv.matrixWorld);
        out.y -= (vehicle.wheelRadius || 0.33) - 0.08;   // (the pivot is the axle: down to just above the tread's contact)
        return out;
    }
    const yaw = vehicle.yaw || 0;
    return out.set(fallback[0], 0.1, fallback[1]).applyAxisAngle(_upAxis, yaw).add(vehicle.position);
}

/**
 * High-performance, zero-garbage-collection tire smoke particle system.
 * Emits billowing white/grey smoke puffs from tires when drifting with Space / handbrake.
 */
export class TireSmokeSystem {
    /**
     * @param {THREE.Scene} scene
     * @param {number} [maxParticles=80]
     */
    constructor(scene, maxParticles = 80) {
        this.scene = scene;
        this.maxParticles = maxParticles;
        this.pool = [];
        this.totalSpawned = 0;
        this.isEmitting = false;
        this.emitCooldown = 0;

        // Shared geometry and individual low-overhead materials for per-particle opacity
        const geo = new THREE.SphereGeometry(0.26, 6, 5);

        for (let i = 0; i < maxParticles; i++) {
            const mat = new THREE.MeshBasicMaterial({
                color: 0xefefef,
                transparent: true,
                opacity: 0.65,
                depthWrite: false
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = `tire_smoke_particle_${i}`;
            mesh.visible = false;
            this.scene.add(mesh);

            this.pool.push({
                mesh,
                active: false,
                life: 0,
                maxLife: 0.6,
                velocity: new THREE.Vector3(),
                initialScale: 0.35,
                baseOpacity: 0.65
            });
        }
    }

    /**
     * Spawns or recycles a smoke particle at the given world coordinates.
     */
    emitAt(x, y, z, vx = 0, vy = 0.5, vz = 0) {
        let p = null;
        for (let i = 0; i < this.pool.length; i++) {
            if (!this.pool[i].active) {
                p = this.pool[i];
                break;
            }
        }

        // If pool is fully active, recycle the oldest particle
        if (!p) {
            let maxLife = -1;
            p = this.pool[0];
            for (let i = 0; i < this.pool.length; i++) {
                if (this.pool[i].life > maxLife) {
                    maxLife = this.pool[i].life;
                    p = this.pool[i];
                }
            }
        }

        p.active = true;
        p.life = 0;
        p.maxLife = 0.45 + Math.random() * 0.3;
        p.initialScale = 0.32 + Math.random() * 0.15;
        p.baseOpacity = 0.65 + Math.random() * 0.15;

        p.mesh.position.set(
            x + (Math.random() - 0.5) * 0.12,
            Math.max(0.08, y + (Math.random() - 0.5) * 0.04),
            z + (Math.random() - 0.5) * 0.12
        );
        p.mesh.scale.set(p.initialScale, p.initialScale, p.initialScale);
        p.mesh.material.opacity = p.baseOpacity;
        p.mesh.visible = true;

        p.velocity.set(
            vx + (Math.random() - 0.5) * 0.4,
            vy + Math.random() * 0.35,
            vz + (Math.random() - 0.5) * 0.4
        );

        this.totalSpawned++;
        return p;
    }

    /**
     * Updates smoke emission and active particle simulation.
     * @param {number} dt Timestep
     * @param {Vehicle|null} vehicle Active player vehicle
     * @param {boolean} isSpacePressed Space key status
     */
    update(dt, vehicle, isSpacePressed = false) {
        this.isEmitting = false;

        if (vehicle) {
            const isHandbrake = !!(vehicle.inputHandbrake || isSpacePressed);
            const rawSpd = typeof vehicle.getSpeed === 'function' ? vehicle.getSpeed() : (vehicle.speed || 0);
            const speed = Math.abs(rawSpd);
            const isThrottling = !!(vehicle.inputThrottle > 0.05);

            // Emit smoke when handbrake/space is held and car is moving or doing a burnout
            if (isHandbrake && (speed > 0.4 || isThrottling)) {
                this.isEmitting = true;
                this.emitCooldown -= dt;

                if (this.emitCooldown <= 0) {
                    this.emitCooldown = 0.032; // ~30 puffs/second

                    const yaw = typeof vehicle.getYaw === 'function' ? vehicle.getYaw() : (vehicle.yaw || 0);

                    // Skid momentum / tire kickback
                    const sinYaw = Math.sin(yaw);
                    const cosYaw = Math.cos(yaw);
                    const fwdX = -sinYaw;
                    const fwdZ = -cosYaw;
                    const kickX = -fwdX * Math.sign(rawSpd || 1) * 0.35;
                    const kickZ = -fwdZ * Math.sign(rawSpd || 1) * 0.35;

                    // the rear tyres' contact patches
                    contactPatch(vehicle, 'rearLeft', [-0.85, 1.3], _scratchTireOffset);
                    this.emitAt(_scratchTireOffset.x, _scratchTireOffset.y, _scratchTireOffset.z, kickX, 0.65, kickZ);

                    contactPatch(vehicle, 'rearRight', [0.85, 1.3], _scratchTireOffset);
                    this.emitAt(_scratchTireOffset.x, _scratchTireOffset.y, _scratchTireOffset.z, kickX, 0.65, kickZ);

                    // Hard drift or high-speed skid: also emit smoke from front tires
                    const steerAngle = Math.abs(vehicle.steerAngle || 0);
                    if (steerAngle > 0.18 || speed > 6.0) {
                        contactPatch(vehicle, 'frontLeft', [-0.85, -1.3], _scratchTireOffset);
                        this.emitAt(_scratchTireOffset.x, _scratchTireOffset.y, _scratchTireOffset.z, kickX * 0.6, 0.5, kickZ * 0.6);

                        contactPatch(vehicle, 'frontRight', [0.85, -1.3], _scratchTireOffset);
                        this.emitAt(_scratchTireOffset.x, _scratchTireOffset.y, _scratchTireOffset.z, kickX * 0.6, 0.5, kickZ * 0.6);
                    }
                }
            }
        }

        // Advance active particles
        for (let i = 0; i < this.pool.length; i++) {
            const p = this.pool[i];
            if (!p.active) continue;

            p.life += dt;
            if (p.life >= p.maxLife) {
                p.active = false;
                p.mesh.visible = false;
                continue;
            }

            const progress = p.life / p.maxLife;

            // Integrate position
            p.mesh.position.x += p.velocity.x * dt;
            p.mesh.position.y += p.velocity.y * dt;
            p.mesh.position.z += p.velocity.z * dt;

            // Atmospheric drag
            p.velocity.x *= 0.95;
            p.velocity.y *= 0.97;
            p.velocity.z *= 0.95;

            // Scale expansion (billowing cloud effect)
            const currentScale = p.initialScale * (1.0 + progress * 2.4);
            p.mesh.scale.set(currentScale, currentScale, currentScale);

            // Opacity fadeout
            p.mesh.material.opacity = p.baseOpacity * (1.0 - progress);
        }
    }

    /**
     * @returns {Array<object>} All currently active smoke particles
     */
    getActiveParticles() {
        return this.pool.filter(p => p.active);
    }

    /**
     * @returns {number} Count of active particles
     */
    getActiveCount() {
        let count = 0;
        for (let i = 0; i < this.pool.length; i++) {
            if (this.pool[i].active) count++;
        }
        return count;
    }

    /**
     * Resets all particles to inactive state.
     */
    reset() {
        for (let i = 0; i < this.pool.length; i++) {
            this.pool[i].active = false;
            this.pool[i].mesh.visible = false;
        }
        this.totalSpawned = 0;
        this.isEmitting = false;
    }
}
