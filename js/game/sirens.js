/**
 * js/game/sirens.js
 *
 * Getting out of the way of one: traffic.js and highwayTraffic.js ask, game.html lists who has theirs going.
 */
/**
 * Is there a siren this car should get out of the way of: behind it and coming up the same way, or coming at it along the
 * same road. `sirens`: [{ x, z, yaw, speed }]. Not one that has gone past, or is going along another street.
 */
export function sirenNear(v, sirens) {
    if (!sirens || !sirens.length) return false;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    for (const s of sirens) {
        const dx = s.x - v.position.x, dz = s.z - v.position.z, d = Math.hypot(dx, dz);
        if (d > 85 || s.speed < 3) continue;
        const sx = -Math.sin(s.yaw), sz = -Math.cos(s.yaw), same = sx * fx + sz * fz, along = dx * fx + dz * fz, across = Math.abs(dx * -fz + dz * fx);
        if (Math.abs(same) < 0.75 || across > 11) continue;
        if (same > 0 ? along < 7 && along > -85 : along > -5 && along < 60) return true;
    }
    return false;
}
