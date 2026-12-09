// Enemy AI state machine (HUNTING / APPROACHING / CLOSE_PURSUIT / SEARCHING / ATTACK).
import { playEnemyFootstep } from '../audio/effects.js';
import { onCaught } from '../audio/scream.js';
import { enemySpeedMult } from '../core/difficulty.js';
import { ai, enemyState, gfxState, runState } from '../core/state.js';
import {
    ATTACK_DIST,
    CLOSE_DIST,
    ENEMY_ACCEL,
    ENEMY_BASE_SPEED,
    ENEMY_CLOSE_MULT,
    ENEMY_MAX_CLOSE_SPEED,
    ENEMY_MAX_SPEED,
    ENEMY_RADIUS,
    ENEMY_RAMP,
    faceEnemyToPlayer,
    nearestFloorCell
} from './enemy.js';
import { findPath } from './pathfinding.js';
import { gameOver } from '../game/endings.js';
import { resetInputStates } from '../player/input-state.js';
import { clearLine, resolveHorizontalCollisions } from '../world/collision.js';
import { gridToWorldX, gridToWorldZ, isWallCell, worldToGridX, worldToGridZ } from '../world/grid.js';

// ============================================================================
// ENEMY AI — always knows where the player is, paths through the maze with A*
// States: HUNTING, APPROACHING, CLOSE_PURSUIT, SEARCHING, ATTACK
// ============================================================================
function repathEnemy() {
    const ex = worldToGridX(enemyState.enemy.position.x), ez = worldToGridZ(enemyState.enemy.position.z);
    const px = worldToGridX(gfxState.playerYawObject.position.x), pz = worldToGridZ(gfxState.playerYawObject.position.z);
    if (!isWallCell(px, pz)) ai.lastValidPlayerCell = [px, pz];

    let goal = [px, pz];
    ai.fallback = false;
    let path = findPath(ex, ez, goal[0], goal[1]);

    if (!path) {
        // SEARCHING: direct route failed -> aim for the nearest valid cell to the player's last good position
        ai.fallback = true;
        goal = nearestFloorCell(ai.lastValidPlayerCell[0], ai.lastValidPlayerCell[1]);
        path = findPath(ex, ez, goal[0], goal[1]);
    }
    if (!path) {
        // Enemy itself is on an invalid cell -> reposition at a valid nearby location and try again next frame
        snapEnemyToValidCell();
        ai.path = [];
        ai.repathTimer = 0.05;
        return;
    }

    // Look-ahead smoothing: skip waypoints that we can already reach in a straight, wall-free line
    let startIdx = 0;
    const maxLook = Math.min(path.length - 1, 8);
    for (let i = maxLook; i > 0; i--) {
        if (clearLine(enemyState.enemy.position.x, enemyState.enemy.position.z, gridToWorldX(path[i][0]), gridToWorldZ(path[i][1]), ENEMY_RADIUS + 0.2)) {
            startIdx = i;
            break;
        }
    }
    ai.path = path.slice(startIdx).map(c => ({ x: gridToWorldX(c[0]), z: gridToWorldZ(c[1]) }));
}

function snapEnemyToValidCell() {
    const c = nearestFloorCell(worldToGridX(enemyState.enemy.position.x), worldToGridZ(enemyState.enemy.position.z));
    enemyState.enemy.position.x = gridToWorldX(c[0]);
    enemyState.enemy.position.z = gridToWorldZ(c[1]);
}

// Last-resort unstick: move to a nearby valid cell that is not on top of the player
function relocateEnemyNearby() {
    const pp = gfxState.playerYawObject.position;
    const ex = worldToGridX(enemyState.enemy.position.x), ez = worldToGridZ(enemyState.enemy.position.z);
    let best = null, bestD = Infinity;
    for (let x = ex - 4; x <= ex + 4; x++) {
        for (let z = ez - 4; z <= ez + 4; z++) {
            if (isWallCell(x, z)) continue;
            const wx = gridToWorldX(x), wz = gridToWorldZ(z);
            if (Math.hypot(wx - pp.x, wz - pp.z) < 30) continue; // never pop in on the player
            const d = (x - ex) * (x - ex) + (z - ez) * (z - ez);
            if (d < bestD) { bestD = d; best = [x, z]; }
        }
    }
    if (!best) best = nearestFloorCell(ex, ez);
    enemyState.enemy.position.x = gridToWorldX(best[0]);
    enemyState.enemy.position.z = gridToWorldZ(best[1]);
    ai.relocations++;
}

function moveEnemyToward(tx, tz, speed, delta) {
    const p = enemyState.enemy.position;
    let dx = tx - p.x, dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.01) return 0;
    const total = Math.min(speed * delta, d);
    const steps = Math.max(1, Math.ceil(total / 2));
    const stepLen = total / steps;
    dx /= d; dz /= d;
    const sx = p.x, sz = p.z;
    for (let i = 0; i < steps; i++) {
        p.x += dx * stepLen;
        p.z += dz * stepLen;
        resolveHorizontalCollisions(p, ENEMY_RADIUS);
    }
    return Math.hypot(p.x - sx, p.z - sz);
}

export function updateEnemyAI(delta) {
    if (!enemyState.enemy) return;
    const pPos = gfxState.playerYawObject.position;
    const ePos = enemyState.enemy.position;

    // --- Caught: short freeze while the player is forced to look at him, then game over
    if (ai.caught) {
        ai.caughtTimer -= delta;
        const want = Math.atan2(-(ePos.x - pPos.x), -(ePos.z - pPos.z));
        let diff = want - gfxState.playerYawObject.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        gfxState.playerYawObject.rotation.y += diff * Math.min(1, delta * 7);
        gfxState.playerPitchObject.rotation.x += (0.05 - gfxState.playerPitchObject.rotation.x) * Math.min(1, delta * 6);
        faceEnemyToPlayer();
        if (ai.caughtTimer <= 0) gameOver();
        return;
    }

    // Safety net: never be inside a wall
    if (isWallCell(worldToGridX(ePos.x), worldToGridZ(ePos.z))) snapEnemyToValidCell();

    const dist = Math.hypot(pPos.x - ePos.x, pPos.z - ePos.z);
    ai.dist = dist;

    // --- ATTACK
    if (dist < ATTACK_DIST) {
        ai.state = 'ATTACK';
        ai.caught = true;
        ai.caughtTimer = 0.7;
        resetInputStates();
        onCaught();
        return;
    }

    // --- Line of sight (width-aware) ~10x / second
    ai.losTimer -= delta;
    if (ai.losTimer <= 0) {
        ai.losTimer = 0.1;
        ai.hasLOS = dist < 120 && clearLine(ePos.x, ePos.z, pPos.x, pPos.z, ENEMY_RADIUS + 0.2);
    }

    // --- Persistent path tracking: the enemy ALWAYS knows where the player is. Re-route ~4x / second.
    ai.repathTimer -= delta;
    if (ai.repathTimer <= 0) {
        ai.repathTimer = 0.25;
        repathEnemy();
    }

    // --- State + speed
    if (ai.fallback) ai.state = 'SEARCHING';
    else if (dist < CLOSE_DIST) ai.state = 'CLOSE_PURSUIT';
    else if (ai.hasLOS || dist < 80) ai.state = 'APPROACHING';
    else ai.state = 'HUNTING';

    let speed = ENEMY_BASE_SPEED + Math.min(runState.elapsedTime, 400) * ENEMY_RAMP;
    if (dist > 140) speed *= 1.25;                    // catch-up when very far, so the player meets him naturally
    if (ai.state === 'CLOSE_PURSUIT') speed *= ENEMY_CLOSE_MULT;   // lunges when close
    speed = Math.min(speed, ai.state === 'CLOSE_PURSUIT' ? ENEMY_MAX_CLOSE_SPEED : ENEMY_MAX_SPEED);
    // Difficulty only scales the final scalar speed. Pathfinding, line of sight and collision are untouched.
    const speedMult = enemySpeedMult();
    speed *= speedMult;
    ai.targetSpeed = speed;
    // Gradual, smooth acceleration/deceleration toward the target speed (scaled so a faster Kanye still eases in)
    const dv = ENEMY_ACCEL * speedMult * delta;
    ai.speed += Math.max(-dv * 1.5, Math.min(dv, speed - ai.speed));
    speed = ai.speed;

    // --- Choose where to step: straight at the player when it's a clear shot, else along the A* path
    let tx, tz;
    if (ai.hasLOS && dist < 90) {
        tx = pPos.x; tz = pPos.z;
    } else {
        while (ai.path.length > 0 && Math.hypot(ai.path[0].x - ePos.x, ai.path[0].z - ePos.z) < 3.0) ai.path.shift();
        if (ai.path.length > 0) { tx = ai.path[0].x; tz = ai.path[0].z; }
        else { tx = pPos.x; tz = pPos.z; }
    }
    const moved = moveEnemyToward(tx, tz, speed, delta);

    // --- Enemy footsteps (spatial) driven by real distance travelled
    ai.stepAccum += moved;
    if (ai.stepAccum >= 13.5) {
        ai.stepAccum -= 13.5;
        playEnemyFootstep();
    }

    // --- Stuck detection / recovery
    ai.stuckTimer += delta;
    ai.stuckMoved += moved;
    if (ai.stuckTimer >= 1.0) {
        const expected = speed * ai.stuckTimer;
        if (ai.stuckMoved < expected * 0.3) {
            ai.stuckCount++;
            ai.path = [];
            ai.speed = Math.max(ai.speed * 0.6, ENEMY_BASE_SPEED * 0.6 * speedMult);
            ai.repathTimer = 0;                          // 1) recalculate
            if (ai.stuckCount === 2) snapEnemyToValidCell();   // 2) re-centre on a valid cell
            if (ai.stuckCount >= 3) { relocateEnemyNearby(); ai.stuckCount = 0; } // 3) reposition nearby
        } else {
            ai.stuckCount = 0;
        }
        ai.stuckTimer = 0;
        ai.stuckMoved = 0;
    }

    faceEnemyToPlayer();
}
