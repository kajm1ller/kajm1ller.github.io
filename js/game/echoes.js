/**
 * js/game/echoes.js
 *
 * A gunshot back off the buildings round you: which walls, how late and how loud. In a street between shopfronts it slaps back
 * at once from both sides; in the open there's nothing.
 *
 *   echoes(x, z, items) -> [[seconds, level], ...]   items: static boxes near (SpatialGrid.queryRadius)
 */
export const ECHO = { RANGE: 95, MIN: 7, TALL: 2.6, MOST: 4 };

export function echoes(x, z, y, items) {
    // the nearest wall in each of eight directions
    const near = new Array(8).fill(null);
    for (const it of items) {
        if (it.minX === undefined) continue;
        const b = it.box;
        if (b && b.max && b.min && (b.max.y - y < ECHO.TALL || b.max.y - b.min.y < ECHO.TALL)) continue;
        const px = Math.max(it.minX, Math.min(x, it.maxX)), pz = Math.max(it.minZ, Math.min(z, it.maxZ)), dx = px - x, dz = pz - z, d = Math.hypot(dx, dz), wide = Math.max(it.maxX - it.minX, it.maxZ - it.minZ);
        if (d < ECHO.MIN || d > ECHO.RANGE || wide < 3.5) continue;
        const k = Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) & 7;
        if (!near[k] || d < near[k][0]) near[k] = [d, wide];
    }
    return near.filter(Boolean).sort((a, b) => a[0] - b[0]).slice(0, ECHO.MOST)
        .map(([d, w]) => [2 * d / 343, 0.34 * Math.min(1, w / 14) / (1 + d / 24)]);
}
