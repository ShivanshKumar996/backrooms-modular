// Caught scream (custom file or generated): plays exactly once per catch.
import { screamEl, settings } from './audio-config.js';
import { playCatchSting } from './effects.js';
import { A, distortionCurve, initAudioCore, mkFilter, mkGain, mkNoise, mkOsc, resumeAudio } from './engine.js';
import { uiCatchFx } from '../core/dom.js';
import { audioState, gfxState } from '../core/state.js';
import { clamp01 } from '../core/utils.js';
import { setAudioStatus } from '../ui/audio-status.js';

let screamNodes = [];            // live nodes of the generated scream, so a restart can cut it off

// ============================================================================
// CAUGHT SCREAM (custom file or generated) - plays exactly once per catch
// ============================================================================
export function onCaught() {
    playCatchSting();
    playScream();
    // everything in the world (footsteps, ambience, generated music) drops away; the scream has its own channel
    if (audioState.audioCtx && audioState.worldGain) audioState.worldGain.gain.setTargetAtTime(0, audioState.audioCtx.currentTime, 0.12);
    if (uiCatchFx) {
        uiCatchFx.classList.remove('hidden', 'run');
        void uiCatchFx.offsetWidth;                // restart the CSS animation
        uiCatchFx.classList.add('run');
    }
    if (gfxState.renderer) gfxState.renderer.domElement.classList.add('catch-zoom');
}

function playScream() {
    if (audioState.screamPlayed) return;                      // repeated collision / state updates can never re-trigger it
    audioState.screamPlayed = true;
    const s = settings.scream;
    if (!s.enabled) return;
    if (s.url) {
        try {
            screamEl.currentTime = 0;
            screamEl.volume = clamp01(settings.master * s.volume);
            const p = screamEl.play();
            if (p && p.catch) p.catch(() => playDefaultScream());   // blocked / undecodable: fall back to the generated one
            return;
        } catch (e) { /* fall through to the generated scream */ }
    }
    playDefaultScream();
}

export function stopScream() {
    screamEl.pause();
    try { screamEl.currentTime = 0; } catch (e) {}
    screamNodes.forEach(n => { try { n.stop(); } catch (e) {} });
    screamNodes = [];
    if (audioState.audioCtx && A.screamBus) {
        A.screamBus.gain.cancelScheduledValues(audioState.audioCtx.currentTime);
        A.screamBus.gain.setTargetAtTime(0, audioState.audioCtx.currentTime, 0.02);
    }
}

// Generated fallback: distorted, gliding saw voices through a sweeping formant + a noise burst
function playDefaultScream() {
    if (!audioState.audioCtx || !A.screamBus) return;
    const t = audioState.audioCtx.currentTime + 0.01;
    const dur = 2.1;
    A.screamBus.gain.cancelScheduledValues(t);
    A.screamBus.gain.setValueAtTime(settings.scream.volume * 0.8, t);
    const shaper = audioState.audioCtx.createWaveShaper();
    shaper.curve = distortionCurve(60);
    shaper.oversample = '2x';
    const formant = mkFilter('bandpass', 700, 3);
    formant.frequency.setValueAtTime(700, t);
    formant.frequency.linearRampToValueAtTime(2200, t + 0.25);
    formant.frequency.linearRampToValueAtTime(1100, t + dur);
    const env = audioState.audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(1.0, t + 0.04);
    env.gain.setValueAtTime(1.0, t + 0.9);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    shaper.connect(formant);
    formant.connect(env);
    env.connect(A.screamBus);

    const vib = mkOsc('sine', 11);
    const vibG = mkGain(60);
    vib.connect(vibG);
    vib.start(t); vib.stop(t + dur + 0.1);
    screamNodes.push(vib);
    [[1, 0.4], [1.012, 0.4], [0.5, 0.25]].forEach(([ratio, level]) => {
        const o = mkOsc('sawtooth', 380 * ratio);
        o.frequency.setValueAtTime(380 * ratio, t);
        o.frequency.exponentialRampToValueAtTime(1500 * ratio, t + 0.22);
        o.frequency.exponentialRampToValueAtTime(820 * ratio, t + dur);
        vibG.connect(o.detune);
        const g = mkGain(level);
        o.connect(g); g.connect(shaper);
        o.start(t); o.stop(t + dur + 0.1);
        screamNodes.push(o);
    });
    const n = mkNoise(false);
    const nf = mkFilter('bandpass', 2800, 0.8);
    const ng = audioState.audioCtx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.5, t + 0.05);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    n.connect(nf); nf.connect(ng); ng.connect(A.screamBus);
    n.start(t, 0, 1.5);
    screamNodes.push(n);
}

// "Test" button in Settings (uses the same code path as the real catch, minus the once-only guard)
export function previewScream() {
    initAudioCore();
    resumeAudio();
    stopScream();
    const s = settings.scream;
    if (s.url) {
        try {
            screamEl.currentTime = 0;
            screamEl.volume = clamp01(settings.master * s.volume);
            const p = screamEl.play();
            if (p && p.catch) p.catch(() => setAudioStatus('scream', 'Could not play this file.', 'err'));
        } catch (e) { /* ignore */ }
    } else {
        playDefaultScream();
    }
}
