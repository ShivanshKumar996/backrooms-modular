// Per-frame audio runtime: listener, tension, scheduled events, stop / reset.
import { chaseEl, musicEl, settings } from './audio-config.js';
import {
    playDistantBuzz,
    playHeartbeat,
    playMusicEvent,
    playSpatialStep,
    playWatcher,
    startDistantWalk
} from './effects.js';
import { A, audioReady, audioTimers, cancelAudioSuspend, proceduralMusicOn, setPannerPos } from './engine.js';
import { customChaseOn } from './music.js';
import { stopScream } from './scream.js';
import { WALK_STRIDE } from '../core/constants.js';
import { ai, audioState, enemyState, gfxState, lightState, playerState } from '../core/state.js';
import { _camDir, _camPos, rand, smooth01 } from '../core/utils.js';

// Pause / main menu: stop the custom music and suspend the whole audio context
export function stopAudio() {
    cancelAudioSuspend();
    if (!musicEl.paused) musicEl.pause();
    if (!chaseEl.paused) chaseEl.pause();
    if (audioState.audioCtx && audioState.audioCtx.state === 'running') audioState.audioCtx.suspend().catch(() => {});
}

export function resetAudioState() {
    cancelAudioSuspend();
    stopScream();              // restart must never leave a previous scream playing
    audioState.screamPlayed = false;      // re-arm the once-per-catch guard
    audioState.musicFade = 1;
    audioState.musicRetryTimer = 0;
    audioState.chaseFade = 0;
    audioState.chaseActive = false;
    audioState.chaseRetryTimer = 0;
    chaseEl.pause();
    try { chaseEl.currentTime = 0; } catch (e) {}
    if (settings.music.url) { try { musicEl.currentTime = 0; } catch (e) {} }
    audioState.tensionSmooth = 0;
    playerState.stepDist = WALK_STRIDE * 0.6;
    audioState.distantWalk = null;
    audioTimers.music = 5; audioTimers.buzz = 14; audioTimers.distant = 24; audioTimers.watcher = 50; audioTimers.heart = 1; audioTimers.mood = 18;
    if (audioState.audioCtx && audioState.worldGain) {
        const t = audioState.audioCtx.currentTime;
        audioState.worldGain.gain.cancelScheduledValues(t);
        audioState.worldGain.gain.setValueAtTime(1, t);     // undo the capture / victory duck
    }
    if (audioState.audioCtx && A.tensionBus) {
        const t = audioState.audioCtx.currentTime;
        A.tensionBus.gain.cancelScheduledValues(t);
        A.tensionBus.gain.setValueAtTime(0, t);
        A.enemyGain.gain.cancelScheduledValues(t);
        A.enemyGain.gain.setValueAtTime(0, t);
    }
}

function updateListener() {
    gfxState.camera.updateMatrixWorld(true);
    gfxState.camera.getWorldPosition(_camPos);
    gfxState.camera.getWorldDirection(_camDir);
    const L = audioState.audioCtx.listener;
    if (L.positionX) {
        L.positionX.value = _camPos.x; L.positionY.value = _camPos.y; L.positionZ.value = _camPos.z;
        L.forwardX.value = _camDir.x; L.forwardY.value = _camDir.y; L.forwardZ.value = _camDir.z;
        L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else if (L.setPosition) {
        L.setPosition(_camPos.x, _camPos.y, _camPos.z);
        L.setOrientation(_camDir.x, _camDir.y, _camDir.z, 0, 1, 0);
    }
}

// Enemy proximity -> 0..1 tension (smooth, never a hard switch)
function computeTensionTarget() {
    if (!enemyState.enemy || ai.dist > 900) return 0;
    let t = smooth01((175 - ai.dist) / (175 - 12));
    if (ai.hasLOS) t = Math.min(1, t + 0.08);
    return t;
}

export function updateAudio(delta) {
    if (!audioReady()) return;
    const now = audioState.audioCtx.currentTime;
    updateListener();

    // --- Smooth tension: rises fast enough to feel him coming, falls slowly
    const target = computeTensionTarget();
    const tau = target > audioState.tensionSmooth ? 0.9 : 3.0;
    audioState.tensionSmooth += (target - audioState.tensionSmooth) * (1 - Math.exp(-delta / tau));
    const t = audioState.tensionSmooth;

    // --- Layer 2 parameters
    A.tensionBus.gain.setTargetAtTime(Math.min(1, t * 1.6) * 0.85 * (customChaseOn() ? 0.2 : 1), now, 0.3);
    A.padFilter.frequency.setTargetAtTime(110 + t * t * 1200, now, 0.3);
    A.padLfo.frequency.setTargetAtTime(0.25 + t * 3.2, now, 0.5);
    A.shrillGain.gain.setTargetAtTime(Math.max(0, (t - 0.55) / 0.45) * 0.05, now, 0.3);
    A.windGain.gain.setTargetAtTime(t * 0.05, now, 0.3);
    A.windFilter.frequency.setTargetAtTime(300 + t * 1800, now, 0.3);

    // --- Directional enemy emitter
    if (enemyState.enemy) {
        setPannerPos(A.enemyPanner, enemyState.enemy.position.x, 6, enemyState.enemy.position.z);
        const prox = smooth01((135 - ai.dist) / (135 - 8));
        A.enemyGain.gain.setTargetAtTime(prox * 0.34, now, 0.2);
    }

    // --- Fluorescent buzz follows the lighting flicker
    A.buzzBus.gain.setTargetAtTime(0.004 * (0.35 + 0.65 * Math.min(1.2, lightState.flick)), now, 0.05);

    // --- Custom background music is driven by updateMusic() (volume follows enemy proximity there)

    // --- Heartbeat that quickens as he gets close
    audioTimers.heart -= delta;
    if (t > 0.28 && audioTimers.heart <= 0) {
        playHeartbeat(0.12 + 0.5 * t);
        audioTimers.heart = 1.5 - 1.0 * t;
    }

    // --- Slow "mood" changes: long stretches of near-silence with occasional swells
    audioTimers.mood -= delta;
    if (audioTimers.mood <= 0) {
        audioTimers.mood = rand(18, 45);
        const level = Math.random() < 0.35 ? rand(0.015, 0.03) : rand(0.05, 0.13);
        A.droneBus.gain.setTargetAtTime(level, now, 7);
        A.droneFilter.frequency.setTargetAtTime(rand(120, 260), now, 8);
    }

    // --- Distant distorted tones (more frequent as tension rises)
    audioTimers.music -= delta * (1 + t * 2);
    if (audioTimers.music <= 0) {
        audioTimers.music = rand(14, 38);
        if (proceduralMusicOn()) playMusicEvent();
    }

    audioTimers.buzz -= delta;
    if (audioTimers.buzz <= 0) {
        audioTimers.buzz = rand(16, 42);
        playDistantBuzz();
    }

    audioTimers.watcher -= delta;
    if (audioTimers.watcher <= 0) {
        audioTimers.watcher = rand(35, 85);
        playWatcher();
    }

    // --- Distant footsteps (not the player's, not necessarily the enemy's)
    audioTimers.distant -= delta;
    if (audioTimers.distant <= 0 && !audioState.distantWalk) {
        audioTimers.distant = rand(22, 60);
        startDistantWalk();
    }
    if (audioState.distantWalk) {
        audioState.distantWalk.timer -= delta;
        if (audioState.distantWalk.timer <= 0) {
            const pp = gfxState.playerYawObject.position;
            const d = Math.hypot(audioState.distantWalk.x - pp.x, audioState.distantWalk.z - pp.z);
            playSpatialStep(audioState.distantWalk.x, 1, audioState.distantWalk.z, 0.7, false, 2200 / (1 + d / 45));
            audioState.distantWalk.x += audioState.distantWalk.dx; audioState.distantWalk.z += audioState.distantWalk.dz;
            audioState.distantWalk.timer = audioState.distantWalk.interval;
            if (--audioState.distantWalk.remaining <= 0) audioState.distantWalk = null;
        }
    }
}
