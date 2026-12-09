// Settings screen (volumes, toggles, uploads).
import { saveSettings, settings } from '../audio/audio-config.js';
import { clearCustomAudio, handleAudioFile } from '../audio/custom-audio.js';
import { applyAudioSettings } from '../audio/engine.js';
import { previewChase, previewMusic } from '../audio/music.js';
import { previewScream } from '../audio/scream.js';
import { clamp01 } from '../core/utils.js';
import { defaultStatus, setAudioStatus, settingsUI } from './audio-status.js';

function makeAudioRow(kind, title, previewLabel) {
    const s = settings[kind];
    const row = document.createElement('div');
    row.className = 'aud-row';

    const head = document.createElement('div');
    head.className = 'aud-head';
    const name = document.createElement('span');
    name.className = 'aud-name';
    name.textContent = title;
    const toggle = document.createElement('label');
    toggle.className = 'aud-toggle';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = kind + '-enabled';
    cb.checked = s.enabled;
    toggle.appendChild(cb);
    toggle.appendChild(document.createTextNode('Enabled'));
    head.appendChild(name);
    head.appendChild(toggle);

    const ctrl = document.createElement('div');
    ctrl.className = 'aud-ctrl';
    const fileLbl = document.createElement('label');
    fileLbl.className = 'file-btn';
    fileLbl.appendChild(document.createTextNode('Choose audio'));
    const file = document.createElement('input');
    file.type = 'file';
    file.id = kind + '-upload';
    file.accept = '.mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/x-wav,audio/ogg';
    fileLbl.appendChild(file);
    const vol = document.createElement('input');
    vol.type = 'range';
    vol.id = kind + '-volume';
    vol.min = 0; vol.max = 100;
    vol.value = Math.round(s.volume * 100);
    vol.title = title + ' volume';
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.className = 'mini-btn';
    preview.textContent = previewLabel;
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'mini-btn';
    clear.textContent = 'Use default';
    clear.style.display = 'none';
    ctrl.appendChild(fileLbl);
    ctrl.appendChild(vol);
    ctrl.appendChild(preview);
    ctrl.appendChild(clear);

    const status = document.createElement('div');
    status.className = 'aud-status';
    status.id = kind + '-status';

    row.appendChild(head);
    row.appendChild(ctrl);
    row.appendChild(status);

    settingsUI[kind] = { status, clear };

    cb.addEventListener('change', () => { s.enabled = cb.checked; applyAudioSettings(); saveSettings(); });
    vol.addEventListener('input', () => { s.volume = clamp01(vol.value / 100); applyAudioSettings(); saveSettings(); });
    file.addEventListener('change', () => handleAudioFile(kind, file.files && file.files[0], file));
    clear.addEventListener('click', (e) => { e.currentTarget.blur(); clearCustomAudio(kind); });
    preview.addEventListener('click', (e) => { e.currentTarget.blur(); ({ music: previewMusic, scream: previewScream, chase: previewChase })[kind](); });

    setAudioStatus(kind, defaultStatus(kind), '');
    return row;
}

export function buildSettingsUI() {
    const masterEl = document.getElementById('vol-master');
    if (masterEl) {
        masterEl.value = Math.round(settings.master * 100);
        masterEl.addEventListener('input', () => {
            settings.master = clamp01(masterEl.value / 100);
            applyAudioSettings();
            saveSettings();
        });
    }
    const host = document.getElementById('audio-rows');
    if (!host) return;
    host.innerHTML = '';
    host.appendChild(makeAudioRow('music', 'Background music', 'Preview'));
    host.appendChild(makeAudioRow('chase', 'Chase song (monster nearby)', 'Preview'));
    host.appendChild(makeAudioRow('scream', 'Caught scream', 'Test'));
}
