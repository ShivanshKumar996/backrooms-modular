// Audio settings object, the three <audio> elements, settings persistence (localStorage).
import { clamp01 } from '../core/utils.js';

// ---------------------------------------------------------------------------
// Audio settings + custom audio. Background music and the caught scream are two fully separate systems:
// each has its own <audio> element, its own file, volume and enable toggle.
// ---------------------------------------------------------------------------
export const AUDIO_EXT_OK = /\.(mp3|wav|ogg)$/i;
export const AUDIO_MIME_OK = /^audio\/(mpeg|mp3|wav|x-wav|wave|vnd\.wave|ogg|x-ogg)$/i;
export const settings = {
    master: 0.9,
    music:  { enabled: true, volume: 0.7, url: null, name: '' },
    scream: { enabled: true, volume: 0.9, url: null, name: '' },
    chase:  { enabled: true, volume: 0.8, url: null, name: '' }
};
export const musicEl = new Audio();     // custom background music (the default music is generated)
musicEl.loop = true;
musicEl.preload = 'auto';
export const screamEl = new Audio();    // custom caught scream (the default scream is generated)
screamEl.loop = false;
screamEl.preload = 'auto';
export const chaseEl = new Audio();     // custom song that plays while the monster is near (default = generated tension music)
chaseEl.loop = true;
chaseEl.preload = 'auto';

// ============================================================================
// SETTINGS (volumes, toggles) + CUSTOM AUDIO UPLOADS
// ============================================================================
const SETTINGS_KEY = 'backrooms.settings.v1';

export function loadSettings() {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (!raw) return;
        const s = JSON.parse(raw);
        if (typeof s.master === 'number') settings.master = clamp01(s.master);
        ['music', 'scream', 'chase'].forEach(k => {
            if (!s[k]) return;
            if (typeof s[k].volume === 'number') settings[k].volume = clamp01(s[k].volume);
            if (typeof s[k].enabled === 'boolean') settings[k].enabled = s[k].enabled;
        });
    } catch (e) { /* storage unavailable: defaults are fine */ }
}

export function saveSettings() {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({
            master: settings.master,
            music: { enabled: settings.music.enabled, volume: settings.music.volume },
            scream: { enabled: settings.scream.enabled, volume: settings.scream.volume },
            chase: { enabled: settings.chase.enabled, volume: settings.chase.volume }
        }));
    } catch (e) { /* ignore */ }
}

export function audioElFor(kind) { return kind === 'music' ? musicEl : (kind === 'scream' ? screamEl : chaseEl); }
