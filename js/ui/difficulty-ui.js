// Difficulty selection screen, persistence and Begin.
import { DEFAULT_DIFFICULTY, DIFFICULTY_KEY, GAME_STATE } from '../core/constants.js';
import { DIFFICULTIES, fullBattery } from '../core/difficulty.js';
import { uiDifficultyCards, uiDifficultyScreen, uiMenu } from '../core/dom.js';
import { playerState, runState } from '../core/state.js';
import { setText } from '../core/utils.js';
import { playOpeningCutscene } from '../cutscene/cutscene.js';
import { startGame } from '../game/flow.js';
import { createListeners } from '../core/listeners.js';

const L = createListeners();

export function loadSavedDifficulty() {
    try {
        const k = localStorage.getItem(DIFFICULTY_KEY);
        if (k && DIFFICULTIES[k]) runState.activeDifficultyKey = k;     // only used to preselect a card; nothing starts without a click on Begin
    } catch (e) { /* storage unavailable: the default is fine */ }
}

// Commits a difficulty for the session. It stays in force through restarts, pause, continue and the end screens.
function setDifficulty(key) {
    if (!DIFFICULTIES[key]) key = DEFAULT_DIFFICULTY;
    runState.activeDifficultyKey = key;
    try { localStorage.setItem(DIFFICULTY_KEY, key); } catch (e) { /* ignore */ }
    playerState.battery = fullBattery();
    playerState.batteryDepleted = false;
    playerState.batteryLowShown = false;
}

// ----- selection screen -----
let pendingDifficulty = DEFAULT_DIFFICULTY;

// Human-readable "what changes" rows, derived from the config so the screen can never disagree with the game
function difficultyRows(d) {
    const speedPct = Math.round((d.enemySpeedMult - 1) * 100);
    return [
        { label: 'Kanye', value: speedPct === 0 ? 'Base speed' : '+' + speedPct + '% faster' },
        { label: 'Flashlight', value: d.battery.enabled ? d.battery.max + ' s battery' : 'Unlimited' },
        { label: 'Batteries', value: d.battery.enabled ? d.battery.count + ' hidden, +' + d.battery.pickupSeconds + ' s each' : 'None needed' }
    ];
}

export function buildDifficultyUI() {
    if (!uiDifficultyCards) return;
    uiDifficultyCards.innerHTML = '';
    const list = Object.values(DIFFICULTIES);
    const baseRows = difficultyRows(list[0]);
    list.forEach((d) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'diff-card d-' + d.id;
        card.dataset.diff = d.id;
        card.setAttribute('role', 'radio');
        card.setAttribute('aria-checked', 'false');
        card.tabIndex = -1;

        const name = document.createElement('span');
        name.className = 'diff-name';
        name.textContent = d.name;
        const tier = document.createElement('span');
        tier.className = 'diff-tier';
        tier.textContent = d.tier;

        const pips = document.createElement('span');
        pips.className = 'diff-pips';
        pips.setAttribute('aria-label', 'Threat ' + d.threat + ' of 4');
        for (let i = 1; i <= 4; i++) {
            const pip = document.createElement('i');
            if (i <= d.threat) pip.className = 'on';
            pips.appendChild(pip);
        }

        const blurb = document.createElement('span');
        blurb.className = 'diff-blurb';
        blurb.textContent = d.blurb;

        const rowsEl = document.createElement('span');
        rowsEl.className = 'diff-rows';
        difficultyRows(d).forEach((r, i) => {
            const row = document.createElement('span');
            row.className = 'diff-row' + (r.value !== baseRows[i].value ? ' changed' : '');   // highlights what differs from Level 1
            const l = document.createElement('span');
            l.className = 'diff-label';
            l.textContent = r.label;
            const v = document.createElement('span');
            v.className = 'diff-value';
            v.textContent = r.value;
            row.appendChild(l);
            row.appendChild(v);
            rowsEl.appendChild(row);
        });

        card.appendChild(name);
        card.appendChild(tier);
        card.appendChild(pips);
        card.appendChild(blurb);
        card.appendChild(rowsEl);
        card.addEventListener('click', () => selectDifficultyCard(d.id));
        uiDifficultyCards.appendChild(card);
    });
}

function selectDifficultyCard(key, focus) {
    if (!DIFFICULTIES[key]) return;
    pendingDifficulty = key;
    uiDifficultyCards.querySelectorAll('.diff-card').forEach((c) => {
        const on = c.dataset.diff === key;
        c.setAttribute('aria-checked', on ? 'true' : 'false');
        c.tabIndex = on ? 0 : -1;
        if (on && focus) c.focus();
    });
    setText('diff-chosen', DIFFICULTIES[key].name);
}

export function openDifficultyScreen() {
    uiMenu.classList.add('hidden');
    uiDifficultyScreen.classList.remove('hidden');
    selectDifficultyCard(runState.activeDifficultyKey, true);     // the current level is preselected; picking another one is always explicit
}

// Begin: commit the difficulty, play the opening cutscene, and only when it ends (or is skipped) start the run.
function beginNewGame() {
    if (runState.currentState === GAME_STATE.CUTSCENE) return;       // a second click can never start a second cutscene / game
    const chosen = pendingDifficulty;
    setDifficulty(chosen);
    playOpeningCutscene(() => {
        setDifficulty(chosen);                               // (re)initialise the selected level right before gameplay
        startGame();
    });
}

function closeDifficultyScreen() {
    uiDifficultyScreen.classList.add('hidden');
    uiMenu.classList.remove('hidden');
}

export function bindDifficultyScreen() {
    if (uiDifficultyScreen) {
        L.on(document.getElementById('btn-diff-begin'), 'click', (e) => {
            e.currentTarget.blur();
            beginNewGame();
        });
        L.on(document.getElementById('btn-diff-back'), 'click', (e) => {
            e.currentTarget.blur();
            closeDifficultyScreen();
        });
        // Arrow keys move between the cards (radio-group behaviour); Space selects the focused card
        L.on(uiDifficultyScreen, 'keydown', (e) => {
            const keys4 = Object.keys(DIFFICULTIES);
            const i = keys4.indexOf(pendingDifficulty);
            let next = null;
            if (e.code === 'ArrowRight' || e.code === 'ArrowDown') next = keys4[(i + 1) % keys4.length];
            else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') next = keys4[(i - 1 + keys4.length) % keys4.length];
            else if (e.code === 'Space' && e.target.classList && e.target.classList.contains('diff-card')) next = e.target.dataset.diff;
            if (next) { e.preventDefault(); selectDifficultyCard(next, true); }
        });
    }
}

export function unbindDifficultyUi() { L.removeAll(); }
