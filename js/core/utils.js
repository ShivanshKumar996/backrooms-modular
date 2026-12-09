// Small shared helpers (math, time formatting, text setter) and two scratch vectors shared by enemy + audio.

// Keep the photo clearly visible in the dark: brighter when close and inside the flashlight beam.
export const _camPos = new THREE.Vector3();
export const _camDir = new THREE.Vector3();
export function rand(a, b) { return a + Math.random() * (b - a); }
export function clamp01(v) { return Math.max(0, Math.min(1, v)); }
export function smooth01(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

export function formatTime(sec) {
    let m = Math.floor(sec / 60).toString().padStart(2, '0');
    let s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
}

// ============================================================================
// DIFFICULTY: selection screen, HUD adaptation, persistence
// ============================================================================
export function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}
