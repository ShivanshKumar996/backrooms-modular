// Player movement, jumping, stamina, head-bob, footsteps.
import { playFootstep, playLandSound } from '../audio/effects.js';
import {
    ACCELERATION,
    EXHAUSTED_WALK_MULT,
    EYE_HEIGHT,
    FRICTION,
    GRAVITY,
    MAX_STAMINA,
    PLAYER_RADIUS,
    SPRINT_RESTART_FRACTION,
    SPRINT_SPEED,
    SPRINT_STRIDE,
    STAMINA_DRAIN,
    STAMINA_REGEN,
    STAMINA_REGEN_DELAY,
    WALK_SPEED,
    WALK_STRIDE,
    WALL_HEIGHT
} from '../core/constants.js';
import { uiStamina } from '../core/dom.js';
import { gfxState, playerState } from '../core/state.js';
import { keys, velocity } from './input-state.js';
import { resolveHorizontalCollisions } from '../world/collision.js';
import { gridToWorldX, gridToWorldZ } from '../world/grid.js';

export function resetPlayerTransform() {
    gfxState.playerYawObject.position.set(
        gridToWorldX(1),
        EYE_HEIGHT,
        gridToWorldZ(1)
    );
    gfxState.playerYawObject.rotation.set(0, 0, 0);
    gfxState.playerPitchObject.rotation.set(0, 0, 0);
    gfxState.camera.position.set(0, 0, 0);
    gfxState.camera.rotation.z = 0;
    velocity.set(0, 0, 0);
    playerState.isGrounded = true;
    playerState.canJump = true;
}

export function updatePlayerMovement(delta) {
    // 1. Determine local input vector (W/S = forward/back, A/D = strafe left/right)
    const inputForward = (keys.forward ? 1 : 0) - (keys.backward ? 1 : 0);
    const inputRight = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const isMoving = (inputForward !== 0 || inputRight !== 0);

    // 2. Stamina & Sprint Speed
    const activelySprinting = keys.sprint && isMoving && playerState.stamina > 0 && !playerState.sprintExhausted;
    if (activelySprinting) {
        playerState.stamina = Math.max(0, playerState.stamina - delta * STAMINA_DRAIN);
        playerState.staminaRegenDelay = STAMINA_REGEN_DELAY;
        if (playerState.stamina <= 0) { playerState.stamina = 0; playerState.sprintExhausted = true; }
    } else if (playerState.staminaRegenDelay > 0) {
        playerState.staminaRegenDelay = Math.max(0, playerState.staminaRegenDelay - delta);   // 1 s pause after sprinting
    } else {
        playerState.stamina = Math.min(MAX_STAMINA, playerState.stamina + delta * STAMINA_REGEN); // walking or standing still
    }
    if (playerState.sprintExhausted && playerState.stamina >= MAX_STAMINA * SPRINT_RESTART_FRACTION) playerState.sprintExhausted = false;
    playerState.stamina = Math.max(0, Math.min(MAX_STAMINA, playerState.stamina));
    // Eased HUD bar so it glides down and back up instead of jumping
    playerState.staminaDisplay += (playerState.stamina - playerState.staminaDisplay) * Math.min(1, delta * 10);
    uiStamina.style.width = (playerState.staminaDisplay / MAX_STAMINA * 100) + '%';
    uiStamina.className = (playerState.stamina / MAX_STAMINA > 0.2 && !playerState.sprintExhausted) ? 'bar-fill stamina-high' : 'bar-fill stamina-low';

    const targetSpeed = activelySprinting ? SPRINT_SPEED : WALK_SPEED * (playerState.sprintExhausted ? EXHAUSTED_WALK_MULT : 1);

    // 3. Calculate camera-relative horizontal basis vectors using playerYawObject.rotation.y
    const yaw = gfxState.playerYawObject.rotation.y;
    const forwardX = -Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    let moveDirX = forwardX * inputForward + rightX * inputRight;
    let moveDirZ = forwardZ * inputForward + rightZ * inputRight;

    // Normalize diagonal movement so diagonal speed equals straight speed
    const moveLen = Math.hypot(moveDirX, moveDirZ);
    if (moveLen > 0) {
        moveDirX /= moveLen;
        moveDirZ /= moveLen;
    }

    // 4. Smooth acceleration & deceleration in world XZ space
    const targetVelX = moveDirX * targetSpeed;
    const targetVelZ = moveDirZ * targetSpeed;
    const accelRate = isMoving ? ACCELERATION : FRICTION;
    const blend = Math.min(1, accelRate * delta);

    velocity.x += (targetVelX - velocity.x) * blend;
    velocity.z += (targetVelZ - velocity.z) * blend;

    // 5. Horizontal movement & independent axis + corner collision resolution
    const pos = gfxState.playerYawObject.position;
    const startX = pos.x, startZ = pos.z;

    // Step X and resolve
    const prevX = pos.x;
    pos.x += velocity.x * delta;
    resolveHorizontalCollisions(pos, PLAYER_RADIUS);
    if (Math.abs(pos.x - (prevX + velocity.x * delta)) > 0.001) {
        // Damp velocity along blocked axis
        velocity.x = (pos.x - prevX) / Math.max(delta, 0.0001);
    }

    // Step Z and resolve
    const prevZ = pos.z;
    pos.z += velocity.z * delta;
    resolveHorizontalCollisions(pos, PLAYER_RADIUS);
    if (Math.abs(pos.z - (prevZ + velocity.z * delta)) > 0.001) {
        velocity.z = (pos.z - prevZ) / Math.max(delta, 0.0001);
    }

    // 6. Vertical movement (Gravity, Jumping, Ground & Ceiling Collision)
    velocity.y -= GRAVITY * delta;
    pos.y += velocity.y * delta;

    // Ground collision
    const wasAirborne = !playerState.isGrounded;
    if (pos.y <= EYE_HEIGHT) {
        if (wasAirborne && velocity.y < -4) playLandSound(-velocity.y);
        pos.y = EYE_HEIGHT;
        velocity.y = 0;
        playerState.isGrounded = true;
        playerState.canJump = true;
    } else {
        playerState.isGrounded = false;
    }

    // Ceiling collision
    const maxEyeY = WALL_HEIGHT - 1.2;
    if (pos.y >= maxEyeY) {
        pos.y = maxEyeY;
        if (velocity.y > 0) velocity.y = 0;
    }

    // 7. Footsteps: driven by ACTUAL distance travelled while a movement key is held and the player is grounded.
    //    Stop pressing keys (or push into a wall) and no more steps are produced - there is no free-running timer.
    const movedDist = Math.hypot(pos.x - startX, pos.z - startZ);
    const movingForReal = isMoving && playerState.isGrounded && movedDist / Math.max(delta, 0.0001) > 4;
    if (movingForReal) {
        playerState.stepDist += movedDist;
        const stride = activelySprinting ? SPRINT_STRIDE : WALK_STRIDE;
        if (playerState.stepDist >= stride) {
            playerState.stepDist -= stride;
            if (playerState.stepDist > stride) playerState.stepDist = 0;
            playFootstep(activelySprinting);
        }
    } else if (!isMoving) {
        playerState.stepDist = WALK_STRIDE * 0.6; // first step after starting to walk again comes quickly
    }

    // 8. Subtle Camera Head-Bobbing (applied to inner camera.position.y so it doesn't affect collider)
    const horizSpeed = Math.hypot(velocity.x, velocity.z);
    if (playerState.isGrounded && horizSpeed > 1.5) {
        playerState.bobTimer += delta * (activelySprinting ? 13.0 : 8.5);
        gfxState.camera.position.y = Math.sin(playerState.bobTimer) * (activelySprinting ? 0.42 : 0.25);
    } else {
        gfxState.camera.position.y += (0 - gfxState.camera.position.y) * Math.min(1, 10 * delta);
    }
}
