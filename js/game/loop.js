// The animation loop.
import { updateAudio } from '../audio/audio.js';
import { updateChase, updateMusic } from '../audio/music.js';
import { GAME_STATE } from '../core/constants.js';
import { uiTime } from '../core/dom.js';
import { ai, gfxState, runState, worldState } from '../core/state.js';
import { formatTime } from '../core/utils.js';
import { updateEnemyAI } from '../enemy/ai.js';
import { updateEnemyVisual } from '../enemy/enemy.js';
import { winGame } from './endings.js';
import { updateBatteries, updateBattery } from '../player/battery.js';
import { updatePlayerMovement } from '../player/movement.js';
import { updateDebug } from '../ui/hud.js';
import { updateAtmosphere } from '../world/lighting.js';

let rafId = 0;     // handle of the pending animation frame (so stopLoop() can cancel it)

export function animate() {
    rafId = requestAnimationFrame(animate);

    const time = performance.now();
    // Clamp delta to avoid large physics jumps after tab switches or pauses
    const rawDelta = (time - runState.prevTime) / 1000;
    const delta = Math.min(rawDelta, 0.1);
    runState.prevTime = time;

    if (runState.currentState === GAME_STATE.PLAYING) {
        // Timer only advances while actively playing
        runState.elapsedTime += delta;
        uiTime.innerText = formatTime(Math.floor(runState.elapsedTime));

        // Player Movement & Collision (frozen while being caught)
        if (!ai.caught) updatePlayerMovement(delta);

        // Exit Check
        if (!ai.caught && gfxState.playerYawObject.position.distanceTo(worldState.exitDoor.position) < 11) {
            winGame();
            return;
        }

        // Enemy AI (hunts from the very first frame)
        updateEnemyAI(delta);
        if (runState.currentState !== GAME_STATE.PLAYING) { gfxState.renderer.render(gfxState.scene, gfxState.camera); return; }
        updateEnemyVisual(delta);
        updateBattery(delta);
        updateBatteries(delta);
        updateAtmosphere(delta);
        updateAudio(delta);
        updateMusic(delta);
        updateChase(delta);
        updateDebug();
    }

    if (gfxState.renderer && gfxState.scene && gfxState.camera) {
        gfxState.renderer.render(gfxState.scene, gfxState.camera);
    }
}

// ---- cleanup (new): lets a host stop the animation frame loop ----
export function stopLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    runState.loopStarted = false;
}
