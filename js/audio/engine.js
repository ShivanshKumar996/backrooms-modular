// Web Audio engine: context, node helpers, init / suspend / resume, ambience, tension layer, enemy emitter.
import { chaseEl, musicEl, settings } from './audio-config.js';
import { GAME_STATE } from '../core/constants.js';
import { audioState, runState } from '../core/state.js';
import { createListeners } from '../core/listeners.js';

const L = createListeners();

export const A = {};                       // named audio nodes
export const audioTimers = { music: 5, buzz: 14, distant: 24, watcher: 50, heart: 1, mood: 18 };
export const SCALE_RATIOS = [1, 16 / 15, 6 / 5, 45 / 32, 3 / 2, 8 / 5, 15 / 8]; // phrygian/locrian colours, tritone included

export function audioReady() { return !!(audioState.audioCtx && audioState.worldGain && audioState.audioCtx.state === 'running'); }

export function mkOsc(type, freq, detune) {
    const o = audioState.audioCtx.createOscillator();
    o.type = type; o.frequency.value = freq; o.detune.value = detune || 0;
    return o;
}
export function mkGain(v) { const g = audioState.audioCtx.createGain(); g.gain.value = v; return g; }
export function mkFilter(type, freq, q) {
    const f = audioState.audioCtx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q === undefined ? 0.7 : q;
    return f;
}
export function mkNoise(loop) {
    const s = audioState.audioCtx.createBufferSource();
    s.buffer = audioState.noiseBuffer; s.loop = !!loop;
    return s;
}
export function mkPanner(x, y, z, ref, rolloff) {
    const p = audioState.audioCtx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = ref || 14;
    p.maxDistance = 700;
    p.rolloffFactor = rolloff || 1.15;
    setPannerPos(p, x, y, z);
    return p;
}
export function setPannerPos(p, x, y, z) {
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else if (p.setPosition) p.setPosition(x, y, z);
}
export function distortionCurve(k) {
    const n = 512, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
    return c;
}
function makeImpulse(seconds, decay) {
    const sr = audioState.audioCtx.sampleRate, len = Math.floor(sr * seconds);
    const buf = audioState.audioCtx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
}

// Core graph: master -> compressor -> speakers.  worldGain carries everything in the world (ambience, music,
// footsteps, enemy) so it can be ducked at the moment of capture; the scream and the catch sting bypass it.
let audioLayersBuilt = false;
export function initAudioCore() {
    if (audioState.audioCtx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
        audioState.audioCtx = new AC();
        audioState.masterGain = audioState.audioCtx.createGain();
        audioState.masterGain.gain.value = settings.master;
        const comp = audioState.audioCtx.createDynamicsCompressor();
        comp.threshold.value = -18; comp.ratio.value = 5; comp.attack.value = 0.01; comp.release.value = 0.25;
        audioState.masterGain.connect(comp);
        comp.connect(audioState.audioCtx.destination);
        audioState.worldGain = audioState.audioCtx.createGain();
        audioState.worldGain.gain.value = 1;
        audioState.worldGain.connect(audioState.masterGain);

        // 3 s of white noise reused by every noise-based sound
        const sr = audioState.audioCtx.sampleRate;
        audioState.noiseBuffer = audioState.audioCtx.createBuffer(1, sr * 3, sr);
        const nd = audioState.noiseBuffer.getChannelData(0);
        for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

        // Big dark reverb shared by music / spatial sounds
        const reverb = audioState.audioCtx.createConvolver();
        reverb.buffer = makeImpulse(4.2, 2.4);
        audioState.reverbSend = mkGain(0.5);
        audioState.reverbSend.connect(reverb);
        const reverbRet = mkGain(0.8);
        reverb.connect(reverbRet);
        reverbRet.connect(audioState.worldGain);

        // Generated background music bus (drone, tension pad, distant tones). Volume/enable come from Settings.
        A.musicBus = mkGain(0);
        A.musicBus.connect(audioState.worldGain);
        const musicSend = mkGain(0.4); A.musicBus.connect(musicSend); musicSend.connect(audioState.reverbSend);
        A.musicWet = mkGain(0);
        A.musicWet.connect(audioState.reverbSend);

        // Generated caught-scream bus: its own channel straight to master (independent of music / world ducking)
        A.screamBus = mkGain(0);
        A.screamBus.connect(audioState.masterGain);

        applyAudioSettings();
    } catch (err) {
        console.warn('Audio init failed', err);
        audioState.audioCtx = null;
    }
}

export function initAudio() {
    initAudioCore();
    if (!audioState.audioCtx || audioLayersBuilt) return;
    try {
        buildAmbience();
        buildTensionLayer();
        buildEnemyEmitter();
        audioLayersBuilt = true;
    } catch (err) {
        console.warn('Audio init failed', err);
    }
}

let audioSuspendTimer = null;
export function cancelAudioSuspend() {
    if (audioSuspendTimer) { clearTimeout(audioSuspendTimer); audioSuspendTimer = null; }
}
// Suspend the context shortly after game over / victory so the scream and sting can finish first.
export function suspendAudioLater(ms) {
    cancelAudioSuspend();
    audioSuspendTimer = setTimeout(() => {
        audioSuspendTimer = null;
        const s = runState.currentState;
        if ((s === GAME_STATE.GAME_OVER || s === GAME_STATE.VICTORY || s === GAME_STATE.MENU) && audioState.audioCtx && audioState.audioCtx.state === 'running') {
            audioState.audioCtx.suspend().catch(() => {});
        }
    }, ms);
}

export function resumeAudio() {
    cancelAudioSuspend();
    if (audioState.audioCtx && audioState.audioCtx.state === 'suspended') audioState.audioCtx.resume().catch(() => {});
}

// ---- Layer 0: drone, room tone, fluorescent buzz -------------------------------------------------
function buildAmbience() {
    // Low drone: slightly detuned stack, lowpassed, slowly breathing
    A.droneBus = mkGain(0.06);
    A.droneFilter = mkFilter('lowpass', 170, 0.8);
    A.droneBus.connect(A.droneFilter);
    A.droneFilter.connect(A.musicBus);
    [[36.71, 'sine', 0.55, 0], [73.42, 'sine', 0.35, 0], [55.0, 'triangle', 0.3, -5], [55.7, 'triangle', 0.28, 6], [110.4, 'triangle', 0.1, 0]].forEach(([f, t, g, d]) => {
        const o = mkOsc(t, f, d); const og = mkGain(g);
        o.connect(og); og.connect(A.droneBus); o.start();
    });
    const lfo = mkOsc('sine', 0.045); const lfoG = mkGain(0.022);
    lfo.connect(lfoG); lfoG.connect(A.droneBus.gain); lfo.start();
    const lfo2 = mkOsc('sine', 0.031); const lfo2G = mkGain(60);
    lfo2.connect(lfo2G); lfo2G.connect(A.droneFilter.frequency); lfo2.start();

    // Room tone
    const rt = mkNoise(true);
    const rtf = mkFilter('lowpass', 230, 0.5);
    const rtg = mkGain(0.035);
    rt.connect(rtf); rtf.connect(rtg); rtg.connect(audioState.worldGain); rt.start();

    // Fluorescent buzz (100 Hz mains harmonic + overtones) + faint high hiss
    A.buzzBus = mkGain(0.004);
    const bf = mkFilter('bandpass', 380, 0.7);
    A.buzzBus.connect(audioState.worldGain);
    [[100, 1], [200, 0.6], [300, 0.35], [400, 0.2]].forEach(([f, g]) => {
        const o = mkOsc('sawtooth', f); const og = mkGain(g);
        o.connect(og); og.connect(bf); o.start();
    });
    bf.connect(A.buzzBus);
    const hiss = mkNoise(true); const hf = mkFilter('highpass', 4500, 0.5); const hg = mkGain(0.0018);
    hiss.connect(hf); hf.connect(hg); hg.connect(A.buzzBus); hiss.start();
}

// ---- Layer 2: tension (grows as the enemy approaches) --------------------------------------------
function buildTensionLayer() {
    A.tensionBus = mkGain(0);
    A.tensionBus.connect(A.musicBus);

    // dissonant cluster pad (minor seconds / tritone)
    A.padFilter = mkFilter('lowpass', 110, 3);
    A.padAmp = mkGain(0.6);
    [49.0, 51.9, 73.4, 77.8, 98.0, 103.8].forEach((f, i) => {
        const o = mkOsc('sawtooth', f, (i % 2 ? 7 : -7)); const og = mkGain(0.11);
        o.connect(og); og.connect(A.padFilter); o.start();
    });
    A.padFilter.connect(A.padAmp); A.padAmp.connect(A.tensionBus);
    A.padLfo = mkOsc('sine', 0.3); const padLfoG = mkGain(0.35);
    A.padLfo.connect(padLfoG); padLfoG.connect(A.padAmp.gain); A.padLfo.start();

    // shrill, wavering high pair (only audible when he is really close)
    A.shrillGain = mkGain(0);
    const sf = mkFilter('lowpass', 4200, 0.5);
    const vib = mkOsc('sine', 5.3); const vibG = mkGain(14);
    [1760, 1864.7, 2489].forEach((f, i) => {
        const o = mkOsc('sine', f); const og = mkGain(i === 2 ? 0.25 : 0.5);
        vib.connect(vibG); vibG.connect(o.frequency);
        o.connect(og); og.connect(sf); o.start();
    });
    vib.start();
    sf.connect(A.shrillGain); A.shrillGain.connect(A.tensionBus);

    // rising wind / breath
    A.windGain = mkGain(0);
    A.windFilter = mkFilter('bandpass', 400, 1.2);
    const w = mkNoise(true);
    w.connect(A.windFilter); A.windFilter.connect(A.windGain); A.windGain.connect(A.tensionBus); w.start();
}

// ---- Enemy emitter: continuous 3D sound that lives at the enemy's position ----------------------
function buildEnemyEmitter() {
    A.enemyPanner = mkPanner(0, 6, 0, 12, 1.0);
    A.enemyGain = mkGain(0);
    A.enemyGain.connect(A.enemyPanner);
    A.enemyPanner.connect(audioState.worldGain);
    const es = mkGain(0.3); A.enemyPanner.connect(es); es.connect(audioState.reverbSend);

    // distorted growl
    const shaper = audioState.audioCtx.createWaveShaper(); shaper.curve = distortionCurve(40); shaper.oversample = '2x';
    const gl = mkFilter('lowpass', 260, 1);
    const am = mkGain(0.5);
    [[55, 0], [56.8, 0], [82.5, 9]].forEach(([f, d]) => { const o = mkOsc('sawtooth', f, d); const og = mkGain(0.3); o.connect(og); og.connect(shaper); o.start(); });
    shaper.connect(gl); gl.connect(am); am.connect(A.enemyGain);
    const amL = mkOsc('sine', 0.33); const amG = mkGain(0.35); amL.connect(amG); amG.connect(am.gain); amL.start();

    // breath
    const br = mkNoise(true); const brf = mkFilter('bandpass', 650, 0.9); const brg = mkGain(0.35);
    br.connect(brf); brf.connect(brg); brg.connect(A.enemyGain); br.start();
    const brL = mkOsc('sine', 0.21); const brLG = mkGain(0.3); brL.connect(brLG); brLG.connect(brg.gain); brL.start();

    // whisper-ish hiss
    const wh = mkNoise(true); const whf = mkFilter('bandpass', 2400, 12); const whg = mkGain(0.12);
    wh.connect(whf); whf.connect(whg); whg.connect(A.enemyGain); wh.start();
    const whL = mkOsc('sine', 0.13); const whLG = mkGain(0.1); whL.connect(whLG); whLG.connect(whg.gain); whL.start();
}

// Generated music only plays when music is enabled AND no custom track has been loaded
export function proceduralMusicOn() { return settings.music.enabled && !settings.music.url; }

export function applyAudioSettings() {
    if (audioState.audioCtx && audioState.masterGain) {
        const now = audioState.audioCtx.currentTime;
        audioState.masterGain.gain.setTargetAtTime(settings.master, now, 0.03);
        const mv = proceduralMusicOn() ? settings.music.volume / 0.7 : 0;   // 70% slider = the original mix level
        if (A.musicBus) A.musicBus.gain.setTargetAtTime(mv, now, 0.08);
        if (A.musicWet) A.musicWet.gain.setTargetAtTime(mv, now, 0.08);
    }
    if (!settings.music.enabled && !musicEl.paused) musicEl.pause();
    if (!settings.chase.enabled && !chaseEl.paused) chaseEl.pause();
}

export function bindAudioUnlock() {
    // Autoplay policy: the first real interaction unlocks audio
    ['pointerdown', 'keydown', 'touchstart'].forEach(ev => L.on(window, ev, () => {
        if (runState.currentState === GAME_STATE.PLAYING) resumeAudio();
    }, { passive: true }));
}

export function unbindEngine() { L.removeAll(); }
