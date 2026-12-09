// Custom audio uploads (music / scream / chase) and their lifecycle.
import { AUDIO_EXT_OK, AUDIO_MIME_OK, audioElFor, chaseEl, musicEl, screamEl, settings } from './audio-config.js';
import { applyAudioSettings } from './engine.js';
import { applyChaseAuto } from './music.js';
import { audioState } from '../core/state.js';
import { defaultStatus, setAudioStatus } from '../ui/audio-status.js';
import { createListeners } from '../core/listeners.js';

const L = createListeners();

function isAcceptedAudio(file) {
    return AUDIO_EXT_OK.test(file.name || '') || AUDIO_MIME_OK.test(file.type || '') || file.type === 'application/ogg';
}

// Validate the file by actually decoding its metadata before it replaces anything
export function handleAudioFile(kind, file, inputEl) {
    if (!file) return;
    if (!isAcceptedAudio(file)) {
        setAudioStatus(kind, 'Unsupported file type. Use MP3, WAV or OGG.', 'err');
        inputEl.value = '';
        return;
    }
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    let done = false;
    let timer = null;
    const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        probe.removeAttribute('src');
        if (ok) {
            applyCustomAudio(kind, url, file.name);
        } else {
            URL.revokeObjectURL(url);
            setAudioStatus(kind, '"' + file.name + '" could not be read as audio. Keeping the previous setting.', 'err');
        }
        inputEl.value = '';
    };
    timer = setTimeout(() => finish(false), 8000);
    probe.preload = 'metadata';
    probe.addEventListener('loadedmetadata', () => finish(true), { once: true });
    probe.addEventListener('error', () => finish(false), { once: true });
    probe.src = url;
}

function applyCustomAudio(kind, url, name) {
    const s = settings[kind];
    const el = audioElFor(kind);
    const old = s.url;
    el.pause();
    el.src = url;
    el.load();
    s.url = url;
    s.name = name;
    if (old) URL.revokeObjectURL(old);          // replaced file: release the old object URL
    if (kind === 'chase') audioState.chasePrimed = false;
    setAudioStatus(kind, 'Custom file loaded: ' + name, 'ok');
    applyAudioSettings();
}

export function clearCustomAudio(kind) {
    const s = settings[kind];
    const el = audioElFor(kind);
    const old = s.url;
    s.url = null;                               // set first so the element's resulting 'error' event is ignored
    s.name = '';
    el.pause();
    el.removeAttribute('src');
    el.load();
    if (old) URL.revokeObjectURL(old);
    setAudioStatus(kind, defaultStatus(kind), '');
    applyAudioSettings();
    if (kind === 'chase' && audioState.chaseAuto && old !== audioState.chaseAuto.src) applyChaseAuto();   // fall back to the Olive Delights file
}

function onCustomAudioError(kind) {
    if (!settings[kind].url) return;            // error caused by clearing the element
    clearCustomAudio(kind);
    setAudioStatus(kind, 'That file failed to play. Switched back to the generated audio.', 'err');
}

export function bindCustomAudioErrors() {
    L.on(musicEl, 'error', () => onCustomAudioError('music'));
    L.on(screamEl, 'error', () => onCustomAudioError('scream'));
    L.on(chaseEl, 'error', () => onCustomAudioError('chase'));
}

export function bindUnloadCleanup() {
    L.on(window, 'beforeunload', () => {
        ['music', 'scream', 'chase'].forEach(k => { if (settings[k].url) URL.revokeObjectURL(settings[k].url); });
    });
}

export function unbindCustomAudio() { L.removeAll(); }
