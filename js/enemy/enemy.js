// Enemy tuning constants, spawn, spawn-cell selection, billboard visual.
import { MAP_HEIGHT, MAP_WIDTH } from '../core/constants.js';
import { enemySpeedMult } from '../core/difficulty.js';
import { ai, enemyState, gfxState, lightState, playerState, worldState } from '../core/state.js';
import { _camDir, _camPos } from '../core/utils.js';
import { findPath } from './pathfinding.js';
import { ENEMY_HEIGHT, applyEnemyPhotoToEnemy } from './photo.js';
import { gridToWorldX, gridToWorldZ, isWallCell, worldToGridX, worldToGridZ } from '../world/grid.js';

// ============================================================================
// ENEMY (billboard photo)
// ============================================================================
export const ENEMY_RADIUS = 3.5;
export const ATTACK_DIST = 7.2;
export const ENEMY_BASE_SPEED = 14.4;   // hunting speed: 20% slower than before (was 18)
export const ENEMY_RAMP = 0.04;         // +speed per second survived (was 0.05, scaled -20% so the reduction holds all game)
export const ENEMY_MAX_SPEED = 32.0;    // hunting cap (was 40, -20%)
export const ENEMY_CLOSE_MULT = 1.17;   // close-pursuit lunge; total close speed ends up ~15% below the old value
export const ENEMY_MAX_CLOSE_SPEED = 34.0; // close-pursuit cap (was 40, -15%)
export const ENEMY_ACCEL = 9.0;         // units/s^2 - speed eases toward its target instead of snapping
export const CLOSE_DIST = 36;

export function spawnEnemy() {
    const group = new THREE.Group();

    // Opaque photo plane: no transparency, depth test + depth write on, never culled, ignores fog,
    // so it can't vanish at close range or get swallowed by the darkness.
    const photoMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        transparent: false,
        depthTest: true,
        depthWrite: true,
        fog: false
    });
    const photo = new THREE.Mesh(new THREE.PlaneGeometry(9, ENEMY_HEIGHT), photoMat);
    const backMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, fog: false });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(9.6, ENEMY_HEIGHT * 1.04), backMat);
    back.position.z = -0.08;
    photo.renderOrder = 11;
    back.renderOrder = 10;
    photo.frustumCulled = false;
    back.frustumCulled = false;
    group.add(back);
    group.add(photo);

    // faint sickly glow so the area around him reads in the dark
    const glow = new THREE.PointLight(0x7a1c12, 0.8, 36, 2);
    glow.position.set(0, 8, 2.5);
    group.add(glow);

    group.frustumCulled = false;
    group.userData = { photo, back, photoMat, glow, width: 9 };
    enemyState.enemy = group;
    gfxState.scene.add(enemyState.enemy);
    applyEnemyPhotoToEnemy();
    placeEnemyAtSpawn();
}

// BFS (4-connected) distances in cells from a start cell. -1 = unreachable
export function bfsDistances(sx, sz) {
    const dist = new Int32Array(MAP_WIDTH * MAP_HEIGHT).fill(-1);
    if (isWallCell(sx, sz)) return dist;
    const queue = [sx + sz * MAP_WIDTH];
    dist[sx + sz * MAP_WIDTH] = 0;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let qi = 0; qi < queue.length; qi++) {
        const idx = queue[qi];
        const cx = idx % MAP_WIDTH, cz = Math.floor(idx / MAP_WIDTH);
        for (const [dx, dz] of dirs) {
            const nx = cx + dx, nz = cz + dz;
            if (isWallCell(nx, nz)) continue;
            const ni = nx + nz * MAP_WIDTH;
            if (dist[ni] !== -1) continue;
            dist[ni] = dist[idx] + 1;
            queue.push(ni);
        }
    }
    return dist;
}

export function nearestFloorCell(gx, gz) {
    if (!isWallCell(gx, gz)) return [gx, gz];
    for (let r = 1; r < Math.max(MAP_WIDTH, MAP_HEIGHT); r++) {
        let best = null, bestD = Infinity;
        for (let x = gx - r; x <= gx + r; x++) {
            for (let z = gz - r; z <= gz + r; z++) {
                if (Math.max(Math.abs(x - gx), Math.abs(z - gz)) !== r) continue;
                if (isWallCell(x, z)) continue;
                const d = (x - gx) * (x - gx) + (z - gz) * (z - gz);
                if (d < bestD) { bestD = d; best = [x, z]; }
            }
        }
        if (best) return best;
    }
    return [1, 1];
}

// Pick a floor cell far (by walking distance) from the player, never next to the exit, never in a wall.
function chooseEnemySpawnCell() {
    const pcx = worldToGridX(gfxState.playerYawObject.position.x);
    const pcz = worldToGridZ(gfxState.playerYawObject.position.z);
    const dist = bfsDistances(pcx, pcz);
    let maxD = 0;
    for (let i = 0; i < dist.length; i++) if (dist[i] > maxD) maxD = dist[i];
    const minD = Math.min(22, Math.floor(maxD * 0.55));
    const ex = worldState.exitDoor && worldState.exitDoor.userData.cell ? worldState.exitDoor.userData.cell : [-99, -99];
    // Keep him off the player's fastest route to the exit so the exit run is a fair race, not a head-on ambush
    const route = findPath(pcx, pcz, ex[0], ex[1]) || [];
    const farFromRoute = (x, z, minGap) => route.every(c => Math.max(Math.abs(x - c[0]), Math.abs(z - c[1])) >= minGap);
    let cands = [];
    for (let x = 1; x < MAP_WIDTH - 1; x++) {
        for (let z = 1; z < MAP_HEIGHT - 1; z++) {
            const d = dist[x + z * MAP_WIDTH];
            if (d < minD || isWallCell(x, z)) continue;
            if (Math.max(Math.abs(x - ex[0]), Math.abs(z - ex[1])) <= 3) continue;
            cands.push([x, z]);
        }
    }
    const offRoute = cands.filter(c => farFromRoute(c[0], c[1], 5));
    if (offRoute.length > 0) cands = offRoute;
    if (cands.length === 0) {
        // Fallback: farthest reachable cell
        let best = [pcx, pcz], bd = -1;
        for (let x = 1; x < MAP_WIDTH - 1; x++) for (let z = 1; z < MAP_HEIGHT - 1; z++) {
            const d = dist[x + z * MAP_WIDTH];
            if (d > bd) { bd = d; best = [x, z]; }
        }
        return best;
    }
    return cands[Math.floor(Math.random() * cands.length)];
}

export function placeEnemyAtSpawn() {
    const cell = chooseEnemySpawnCell();
    enemyState.enemy.position.set(gridToWorldX(cell[0]), 0, gridToWorldZ(cell[1]));
    resetEnemyAI();
    faceEnemyToPlayer();
}

function resetEnemyAI() {
    ai.state = 'HUNTING';
    ai.path = [];
    ai.repathTimer = 0;      // forces an immediate path on the first frame -> hunting starts at once
    ai.losTimer = 0;
    ai.hasLOS = false;
    ai.fallback = false;
    ai.dist = 999;
    ai.speed = ENEMY_BASE_SPEED * 0.6 * enemySpeedMult();   // eases up to full pace right after spawning
    ai.stuckTimer = 0;
    ai.stuckMoved = 0;
    ai.stuckCount = 0;
    ai.stepAccum = 0;
    ai.caught = false;
    ai.caughtTimer = 0;
    ai.relocations = 0;
    ai.lastValidPlayerCell = [worldToGridX(gfxState.playerYawObject.position.x), worldToGridZ(gfxState.playerYawObject.position.z)];
}

export function faceEnemyToPlayer() {
    if (!enemyState.enemy) return;
    const dx = gfxState.playerYawObject.position.x - enemyState.enemy.position.x;
    const dz = gfxState.playerYawObject.position.z - enemyState.enemy.position.z;
    enemyState.enemy.rotation.y = Math.atan2(dx, dz); // plane faces +Z, so this makes the photo look at the player
}
export function updateEnemyVisual(delta) {
    if (!enemyState.enemy) return;
    const u = enemyState.enemy.userData;
    gfxState.camera.getWorldPosition(_camPos);
    gfxState.camera.getWorldDirection(_camDir);
    const tx = enemyState.enemy.position.x - _camPos.x;
    const ty = (ENEMY_HEIGHT * 0.5) - _camPos.y;
    const tz = enemyState.enemy.position.z - _camPos.z;
    const d = Math.max(0.001, Math.hypot(tx, ty, tz));
    const cosA = (tx * _camDir.x + ty * _camDir.y + tz * _camDir.z) / d;

    let b = 0.24 + 0.5 * Math.max(0, Math.min(1, 1 - d / 120));   // distance-based base brightness
    if (playerState.flashlightOn && cosA > 0.8 && d < 115) b += 0.3;           // inside the flashlight beam
    if (d < 40) b = Math.max(b, 0.78);                             // never dark at close range
    b = Math.min(1, b) * (0.9 + 0.1 * Math.min(1.2, lightState.flick));
    u.photoMat.color.setScalar(b);

    // Slight uneasy sway
    const t = lightState.lightClock;
    u.photo.position.y = ENEMY_HEIGHT / 2 + 0.2 + Math.sin(t * 1.7) * 0.12;
    u.back.position.y = u.photo.position.y;
    u.glow.intensity = 0.6 + 0.3 * Math.sin(t * 3.1);
}
