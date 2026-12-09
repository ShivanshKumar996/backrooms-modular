// Circle-vs-wall collision, line-of-sight clearance and horizontal collision resolution.
import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE } from '../core/constants.js';
import { gridToWorldX, gridToWorldZ, isWallCell } from './grid.js';

const _tmpV = new THREE.Vector3();
// True if a circle of radius r can slide in a straight line from A to B without touching a wall
export function clearLine(ax, az, bx, bz, r) {
    const dx = bx - ax, dz = bz - az;
    const d = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(d / 2.5));
    for (let i = 1; i <= steps; i++) {
        _tmpV.set(ax + dx * i / steps, 0, az + dz * i / steps);
        if (checkCollision(_tmpV, r)) return false;
    }
    return true;
}

// Accurate Circle-vs-Tile AABB Collision & Smooth Corner Sliding Resolution
// Note: Wall tile (gx, gz) is centered at ((gx - MAP_WIDTH/2)*TILE_SIZE, (gz - MAP_HEIGHT/2)*TILE_SIZE)
// spanning [-TILE_SIZE/2, +TILE_SIZE/2] around its center.
function checkCollision(pos, radius) {
    const centerGX = Math.floor(pos.x / TILE_SIZE + MAP_WIDTH / 2 + 0.5);
    const centerGZ = Math.floor(pos.z / TILE_SIZE + MAP_HEIGHT / 2 + 0.5);

    for (let gx = centerGX - 1; gx <= centerGX + 1; gx++) {
        for (let gz = centerGZ - 1; gz <= centerGZ + 1; gz++) {
            if (!isWallCell(gx, gz)) continue;

            const wallCenterX = gridToWorldX(gx);
            const wallCenterZ = gridToWorldZ(gz);
            const half = TILE_SIZE / 2;

            const closestX = Math.max(wallCenterX - half, Math.min(pos.x, wallCenterX + half));
            const closestZ = Math.max(wallCenterZ - half, Math.min(pos.z, wallCenterZ + half));

            const dx = pos.x - closestX;
            const dz = pos.z - closestZ;

            if (dx * dx + dz * dz < radius * radius) {
                return true;
            }
        }
    }
    return false;
}

// Push a circular collider out of any intersecting wall AABBs so it smoothly slides along walls and corners
export function resolveHorizontalCollisions(pos, radius) {
    for (let iter = 0; iter < 3; iter++) {
        const centerGX = Math.floor(pos.x / TILE_SIZE + MAP_WIDTH / 2 + 0.5);
        const centerGZ = Math.floor(pos.z / TILE_SIZE + MAP_HEIGHT / 2 + 0.5);

        for (let gx = centerGX - 1; gx <= centerGX + 1; gx++) {
            for (let gz = centerGZ - 1; gz <= centerGZ + 1; gz++) {
                if (!isWallCell(gx, gz)) continue;

                const wallCenterX = gridToWorldX(gx);
                const wallCenterZ = gridToWorldZ(gz);
                const half = TILE_SIZE / 2;

                const minX = wallCenterX - half;
                const maxX = wallCenterX + half;
                const minZ = wallCenterZ - half;
                const maxZ = wallCenterZ + half;

                const closestX = Math.max(minX, Math.min(pos.x, maxX));
                const closestZ = Math.max(minZ, Math.min(pos.z, maxZ));

                let dx = pos.x - closestX;
                let dz = pos.z - closestZ;
                const distSq = dx * dx + dz * dz;

                if (distSq < radius * radius) {
                    const dist = Math.sqrt(distSq);
                    if (dist > 0.0001) {
                        const overlap = radius - dist;
                        pos.x += (dx / dist) * overlap;
                        pos.z += (dz / dist) * overlap;
                    } else {
                        // Deep inside AABB fallback: push out along nearest face
                        const penLeft = Math.abs(pos.x - minX);
                        const penRight = Math.abs(maxX - pos.x);
                        const penTop = Math.abs(pos.z - minZ);
                        const penBottom = Math.abs(maxZ - pos.z);
                        const minPen = Math.min(penLeft, penRight, penTop, penBottom);
                        if (minPen === penLeft) pos.x = minX - radius;
                        else if (minPen === penRight) pos.x = maxX + radius;
                        else if (minPen === penTop) pos.z = minZ - radius;
                        else pos.z = maxZ + radius;
                    }
                }
            }
        }
    }
}
