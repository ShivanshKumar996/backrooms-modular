// Status line + default text for the Settings audio rows.
import { settings } from '../audio/audio-config.js';

export const settingsUI = {};           // refs to the dynamically built Settings controls
export function defaultStatus(kind) {
    return kind === 'music' ? 'Using the generated atmospheric music.'
         : kind === 'chase' ? 'Using the generated tension music.'
         : 'Using the generated scream.';
}

export function setAudioStatus(kind, msg, cls) {
    const ui = settingsUI[kind];
    if (!ui) return;
    ui.status.textContent = msg;
    ui.status.className = 'aud-status' + (cls ? ' ' + cls : '');
    ui.clear.style.display = settings[kind].url ? '' : 'none';
}
