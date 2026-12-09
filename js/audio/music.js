// Background music fade + chase song (incl. Olive Delights auto-detection).
import { chaseEl, musicEl, settings } from './audio-config.js';
import { applyAudioSettings } from './engine.js';
import { GAME_STATE } from '../core/constants.js';
import { ai, audioState, runState } from '../core/state.js';
import { clamp01, smooth01 } from '../core/utils.js';
import { defaultStatus, setAudioStatus } from '../ui/audio-status.js';
import { createListeners } from '../core/listeners.js';

const L = createListeners();

// ============================================================================
// BACKGROUND MUSIC (custom track) - completely separate from the scream
// ============================================================================
export function updateMusic(delta) {
    const m = settings.music;
    if (!(m.enabled && m.url && runState.currentState === GAME_STATE.PLAYING)) {
        if (!musicEl.paused && runState.currentState !== GAME_STATE.MENU) musicEl.pause();
        return;
    }
    // Fade out the instant he catches you so the scream owns the soundscape
    audioState.musicFade += ((ai.caught ? 0 : 1) - audioState.musicFade) * Math.min(1, delta * (ai.caught ? 14 : 4));
    // Dynamic: swells a little as the enemy closes in (70% .. 100% of the slider)
    const prox = (0.7 + 0.3 * audioState.tensionSmooth) * (1 - 0.65 * audioState.chaseFade);   // steps back while the chase song plays
    musicEl.volume = clamp01(settings.master * m.volume * prox * audioState.musicFade);
    if (ai.caught && audioState.musicFade < 0.02) {
        if (!musicEl.paused) musicEl.pause();
        return;
    }
    if (musicEl.paused && !ai.caught) {
        audioState.musicRetryTimer -= delta;
        if (audioState.musicRetryTimer <= 0) {
            audioState.musicRetryTimer = 1.0;                 // throttle retries if the browser still blocks playback
            const p = musicEl.play();
            if (p && p.catch) p.catch(() => {});
        }
    }
}

// ============================================================================
// CHASE SONG (custom) - fades in as the monster gets near, fades out when it is far, restarts each approach
// ============================================================================
const CHASE_FAR = 110;    // distance where the song starts to fade in
const CHASE_NEAR = 35;    // distance where it reaches full volume
export function customChaseOn() { return settings.chase.enabled && !!settings.chase.url; }

// Auto-load: if an Olive Delights file sits next to the game (like kanye.jpg), it becomes the chase song.
// A song the player uploads in Settings always takes priority over it.
const CHASE_AUTO_NAMES = ['olive-delights', 'Olive Delights', 'olive_delights', 'olive delights'];
const CHASE_AUTO_EXTS = ['mp3', 'ogg', 'wav'];
const CHASE_EXIT_MARGIN = 12;

export function applyChaseAuto() {
    if (!audioState.chaseAuto) return;
    const s = settings.chase;
    chaseEl.pause();
    chaseEl.src = audioState.chaseAuto.src;
    chaseEl.load();
    s.url = audioState.chaseAuto.src;
    s.name = audioState.chaseAuto.name;
    audioState.chasePrimed = false;
    setAudioStatus('chase', 'Auto-loaded from the game folder: ' + audioState.chaseAuto.name, 'ok');
    applyAudioSettings();
}

export function autoLoadChaseSong() {
    const cands = [];
    CHASE_AUTO_NAMES.forEach(n => CHASE_AUTO_EXTS.forEach(e => cands.push(n + '.' + e)));
    let i = 0;
    const next = () => {
        if (settings.chase.url) return;                      // the player already chose a file
        if (i >= cands.length) {
            setAudioStatus('chase', defaultStatus('chase') + ' Put olive-delights.mp3 next to the game to auto-load it.', '');
            return;
        }
        const file = cands[i++];
        const probe = new Audio();
        let settled = false;
        let timer = null;
        const fail = () => {
            if (settled) return;
            settled = true; clearTimeout(timer);
            probe.removeAttribute('src');
            next();
        };
        timer = setTimeout(fail, 4000);
        probe.preload = 'metadata';
        probe.addEventListener('loadedmetadata', () => {
            if (settled) return;
            settled = true; clearTimeout(timer);
            probe.removeAttribute('src');
            if (!settings.chase.url) { audioState.chaseAuto = { src: encodeURI(file), name: file }; applyChaseAuto(); }
        }, { once: true });
        probe.addEventListener('error', fail, { once: true });
        probe.src = encodeURI(file);
    };
    next();
}

// Browsers only allow script-started playback after a user gesture (Safari is the strictest, per element).
// On the first click / key press we "prime" the chase element with a silent play+pause so the later,
// proximity-triggered play() is always allowed. Never touches the scream element.
function primeChaseAudio() {
    if (audioState.chasePrimed || !settings.chase.url || !chaseEl.paused || runState.currentState === GAME_STATE.PLAYING) return;
    audioState.chasePrimed = true;
    const vol = chaseEl.volume;
    chaseEl.volume = 0;
    const p = chaseEl.play();
    if (p && p.then) {
        p.then(() => {
            if (runState.currentState !== GAME_STATE.PLAYING) { chaseEl.pause(); try { chaseEl.currentTime = 0; } catch (e) {} }
            chaseEl.volume = vol;
        }).catch(() => { audioState.chasePrimed = false; chaseEl.volume = vol; });
    }
}

export function updateChase(delta) {
    const c = settings.chase;
    if (!(customChaseOn() && runState.currentState === GAME_STATE.PLAYING)) {
        audioState.chaseFade = 0;
        audioState.chaseActive = false;
        if (!chaseEl.paused && runState.currentState !== GAME_STATE.MENU) chaseEl.pause();
        return;
    }
    if (!audioState.chaseActive && ai.dist < CHASE_FAR) { audioState.chaseActive = true; audioState.chaseRetryTimer = 0; }   // enters the proximity radius: start immediately
    else if (audioState.chaseActive && ai.dist > CHASE_FAR + CHASE_EXIT_MARGIN) audioState.chaseActive = false;
    const inRange = audioState.chaseActive && !ai.caught;
    const prox = inRange ? smooth01((CHASE_FAR - ai.dist) / (CHASE_FAR - CHASE_NEAR)) : 0;
    const rate = ai.caught ? 14 : (prox > audioState.chaseFade ? 2.5 : 0.8);     // quick in, slow out; instant cut when caught
    audioState.chaseFade += (prox - audioState.chaseFade) * Math.min(1, delta * rate);
    chaseEl.volume = clamp01(settings.master * c.volume * audioState.chaseFade);
    if (!inRange && audioState.chaseFade < 0.015) {                              // left the radius and fully faded: stop + rewind
        if (!chaseEl.paused) { chaseEl.pause(); try { chaseEl.currentTime = 0; } catch (e) {} }
        return;
    }
    // Started ONCE when he enters the radius; while it is already playing this branch is never taken again.
    if (inRange && chaseEl.paused) {
        audioState.chaseRetryTimer -= delta;
        if (audioState.chaseRetryTimer <= 0) {
            audioState.chaseRetryTimer = 1.0;                                    // if the browser blocks play(), retry once a second
            const p = chaseEl.play();
            if (p && p.catch) p.catch(() => {});
        }
    }
}

export function previewChase() {
    const s = settings.chase;
    if (!s.url) { setAudioStatus('chase', 'Choose a file first. The generated tension music plays by default.', ''); return; }
    if (!chaseEl.paused) { chaseEl.pause(); return; }
    try { chaseEl.currentTime = 0; } catch (e) {}
    chaseEl.volume = clamp01(settings.master * s.volume);
    const p = chaseEl.play();
    if (p && p.catch) p.catch(() => setAudioStatus('chase', 'Could not play this file.', 'err'));
}

export function previewMusic() {
    const s = settings.music;
    if (!s.url) { setAudioStatus('music', 'Choose a file first. The generated music only plays in-game.', ''); return; }
    if (!musicEl.paused) { musicEl.pause(); return; }   // second click stops the preview
    try { musicEl.currentTime = 0; } catch (e) {}
    musicEl.volume = clamp01(settings.master * s.volume);
    const p = musicEl.play();
    if (p && p.catch) p.catch(() => setAudioStatus('music', 'Could not play this file.', 'err'));
}

export function bindChasePriming() {
    ['pointerdown', 'keydown', 'touchstart'].forEach(ev => L.on(window, ev, primeChaseAudio, { passive: true }));
}

export function unbindMusic() { L.removeAll(); }
