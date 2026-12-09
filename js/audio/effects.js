// Generated one-shot sound effects (footsteps, clicks, stings, heartbeat, events).
import {
    A,
    SCALE_RATIOS,
    audioReady,
    distortionCurve,
    mkFilter,
    mkGain,
    mkNoise,
    mkOsc,
    mkPanner
} from './engine.js';
import { EYE_HEIGHT } from '../core/constants.js';
import { audioState, enemyState, gfxState, playerState } from '../core/state.js';
import { _camDir, clamp01, rand } from '../core/utils.js';

// ---- One-shot sounds --------------------------------------------------------------------------
export function burst(dest, type, freq, q, vol, attack, decay) {
    const t = audioState.audioCtx.currentTime;
    const s = mkNoise(false);
    const f = mkFilter(type, freq, q);
    const g = audioState.audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 2, attack + decay + 0.05);
    return g;
}
export function thump(dest, f0, f1, vol, dur) {
    const t = audioState.audioCtx.currentTime;
    const o = mkOsc('sine', f0);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = audioState.audioCtx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
}

// Player footstep on carpet: muffled low-passed noise + soft body thump. Called from real movement only.
export function playFootstep(sprinting) {
    if (!audioReady()) return;
    playerState.stepSide ^= 1;
    const pan = audioState.audioCtx.createStereoPanner ? audioState.audioCtx.createStereoPanner() : null;
    let out = audioState.worldGain;
    if (pan) { pan.pan.value = playerState.stepSide ? 0.12 : -0.12; pan.connect(audioState.worldGain); out = pan; }
    const v = (sprinting ? 0.5 : 0.3) * rand(0.85, 1.15);
    burst(out, 'lowpass', (sprinting ? 1500 : 950) * rand(0.85, 1.15), 0.6, v, 0.006, sprinting ? 0.085 : 0.12);   // carpet "fff"
    burst(out, 'highpass', 2600, 0.5, v * 0.12, 0.004, 0.05);                                                      // fibre rustle
    thump(out, rand(85, 105), 52, v * 0.9, 0.09);                                                                  // heel thud
}
export function playJumpSound() {
    if (!audioReady()) return;
    burst(audioState.worldGain, 'lowpass', 600, 0.5, 0.16, 0.01, 0.1);
    thump(audioState.worldGain, 120, 70, 0.14, 0.09);
}
export function playLandSound(impact) {
    if (!audioReady()) return;
    const k = clamp01(impact / 34);
    burst(audioState.worldGain, 'lowpass', 800, 0.6, 0.22 + 0.3 * k, 0.005, 0.16);
    thump(audioState.worldGain, 90, 40, 0.3 + 0.4 * k, 0.16);
}
export function playFlashlightClick(on) {
    if (!audioReady()) return;
    const t = audioState.audioCtx.currentTime;
    const o = mkOsc('triangle', on ? 900 : 500);
    const g = audioState.audioCtx.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    o.connect(g); g.connect(audioState.worldGain);
    o.start(t); o.stop(t + 0.05);
}
export function playLightPop() {
    if (!audioReady()) return;
    burst(audioState.worldGain, 'highpass', 1800, 0.7, 0.05, 0.002, 0.02);
}

export function playBatteryPickup() {
    if (!audioReady()) return;
    const t = audioState.audioCtx.currentTime;
    [523.25, 783.99].forEach((f, i) => {
        const o = mkOsc('triangle', f);
        const g = audioState.audioCtx.createGain();
        const s = t + i * 0.08;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.linearRampToValueAtTime(0.1, s + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.35);
        o.connect(g); g.connect(audioState.worldGain);
        o.start(s); o.stop(s + 0.4);
    });
    thump(audioState.worldGain, 140, 70, 0.12, 0.08);
}
export function playEmptyClick() {
    if (!audioReady()) return;
    const t = audioState.audioCtx.currentTime;
    const o = mkOsc('square', 210);
    const g = audioState.audioCtx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    o.connect(g); g.connect(audioState.worldGain);
    o.start(t); o.stop(t + 0.05);
}

// Spatial footstep at a world position (enemy steps, distant steps)
export function playSpatialStep(x, y, z, vol, heavy, lowpass) {
    if (!audioReady()) return;
    const p = mkPanner(x, y, z, 14, 1.2);
    const send = mkGain(0.35);
    p.connect(audioState.worldGain); p.connect(send); send.connect(audioState.reverbSend);
    burst(p, 'lowpass', lowpass * rand(0.85, 1.15), 0.6, vol, 0.006, heavy ? 0.16 : 0.11);
    thump(p, heavy ? rand(60, 72) : rand(80, 100), heavy ? 34 : 50, vol * (heavy ? 1.6 : 0.8), heavy ? 0.18 : 0.1);
}
export function playEnemyFootstep() {
    if (!enemyState.enemy) return;
    playSpatialStep(enemyState.enemy.position.x, 1, enemyState.enemy.position.z, 1.1, true, 520);
}

export function playCatchSting() {
    if (!audioReady()) return;
    const t = audioState.audioCtx.currentTime;
    // routed to the master bus directly so it survives the world-audio duck at the moment of capture
    thump(audioState.masterGain, 70, 28, 0.9, 1.4);
    burst(audioState.masterGain, 'lowpass', 700, 0.7, 0.5, 0.01, 1.2);
    [1760, 1864.7].forEach(f => {
        const o = mkOsc('sine', f); const g = audioState.audioCtx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.09, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
        o.connect(g); g.connect(audioState.masterGain); o.start(t); o.stop(t + 1.2);
    });
    if (A.tensionBus) A.tensionBus.gain.setTargetAtTime(0, t + 0.6, 0.15);
}

export function playHeartbeat(vol) {
    if (!audioReady()) return;
    thump(audioState.worldGain, 62, 38, vol, 0.2);
    setTimeout(() => { if (audioReady()) thump(audioState.worldGain, 54, 34, vol * 0.7, 0.2); }, 190);
}

// Distant, distorted, slowly swelling tone with a dissonant partner
export function playMusicEvent() {
    const t = audioState.audioCtx.currentTime;
    const base = [110, 110, 146.8, 164.8, 220][Math.floor(Math.random() * 5)];
    const f1 = base * SCALE_RATIOS[Math.floor(Math.random() * SCALE_RATIOS.length)];
    const freqs = [f1];
    if (Math.random() < 0.6) freqs.push(f1 * [16 / 15, 45 / 32, 15 / 8, 17 / 16][Math.floor(Math.random() * 4)]);
    if (Math.random() < 0.18) freqs.push(rand(1100, 2000)); // rare ghostly high partial
    const attack = rand(3, 6), hold = rand(2, 6), release = rand(6, 11);
    const peak = rand(0.025, 0.055);
    const end = t + attack + hold + release;
    freqs.forEach((f) => {
        const o = mkOsc(Math.random() < 0.5 ? 'sine' : 'triangle', f, rand(-14, 14));
        const sh = audioState.audioCtx.createWaveShaper(); sh.curve = distortionCurve(rand(8, 30));
        const lp = mkFilter('lowpass', rand(600, 1500), 0.7);
        const g = audioState.audioCtx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak * (f > 1000 ? 0.35 : 1), t + attack);
        g.gain.setValueAtTime(peak * (f > 1000 ? 0.35 : 1), t + attack + hold);
        g.gain.linearRampToValueAtTime(0.0001, end);
        const pan = audioState.audioCtx.createStereoPanner ? audioState.audioCtx.createStereoPanner() : null;
        const vib = mkOsc('sine', rand(0.1, 0.4)); const vibG = mkGain(rand(3, 9));
        vib.connect(vibG); vibG.connect(o.detune);
        if (Math.random() < 0.3) o.frequency.exponentialRampToValueAtTime(f * 0.94, end);
        o.connect(sh); sh.connect(lp); lp.connect(g);
        const dry = mkGain(0.5); g.connect(dry);
        if (pan) { pan.pan.value = rand(-0.85, 0.85); dry.connect(pan); pan.connect(A.musicBus); } else dry.connect(A.musicBus);
        const wet = mkGain(0.9); g.connect(wet); wet.connect(A.musicWet);
        o.start(t); vib.start(t); o.stop(end + 0.2); vib.stop(end + 0.2);
    });
}

// Distant fluorescent hum bursting in from somewhere else in the maze
export function playDistantBuzz() {
    const t = audioState.audioCtx.currentTime;
    const a = rand(0, Math.PI * 2), d = rand(40, 130);
    const pp = gfxState.playerYawObject.position;
    const p = mkPanner(pp.x + Math.cos(a) * d, 12, pp.z + Math.sin(a) * d, 14, 1.2);
    p.connect(audioState.worldGain);
    const bf = mkFilter('bandpass', 320, 0.8);
    const g = audioState.audioCtx.createGain();
    const dur = rand(3, 7);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.6);
    g.gain.setValueAtTime(0.05, t + dur);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 1.2);
    [100, 200, 300].forEach((f, i) => { const o = mkOsc('sawtooth', f); const og = mkGain(1 / (i + 1)); o.connect(og); og.connect(bf); o.start(t); o.stop(t + dur + 1.3); });
    bf.connect(g); g.connect(p);
}

// Something unseen breathing close behind you
export function playWatcher() {
    const t = audioState.audioCtx.currentTime;
    gfxState.camera.getWorldDirection(_camDir);
    const pp = gfxState.playerYawObject.position;
    const side = rand(-6, 6), back = rand(9, 16);
    const p = mkPanner(pp.x - _camDir.x * back - _camDir.z * side, EYE_HEIGHT, pp.z - _camDir.z * back + _camDir.x * side, 8, 1.4);
    p.connect(audioState.worldGain);
    const send = mkGain(0.5); p.connect(send); send.connect(audioState.reverbSend);
    const s = mkNoise(false); const f = mkFilter('bandpass', rand(1400, 2100), 9);
    const g = audioState.audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07, t + 1.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4.2);
    s.connect(f); f.connect(g); g.connect(p);
    s.start(t, 0, 4.3);
}

export function startDistantWalk() {
    const pp = gfxState.playerYawObject.position;
    const a = rand(0, Math.PI * 2), d = rand(75, 150);
    const dirA = rand(0, Math.PI * 2);
    audioState.distantWalk = {
        x: pp.x + Math.cos(a) * d, z: pp.z + Math.sin(a) * d,
        dx: Math.cos(dirA) * 8, dz: Math.sin(dirA) * 8,
        remaining: Math.floor(rand(4, 9)), timer: 0, interval: rand(0.55, 0.78)
    };
}
