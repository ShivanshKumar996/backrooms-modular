// Enemy photo loading (local file, upload, remote, placeholder).
import { uiPhotoStatus } from '../core/dom.js';
import { enemyState } from '../core/state.js';
import { createListeners } from '../core/listeners.js';

const L = createListeners();

// (Audio uploads, sliders and toggles are built into #audio-rows by buildSettingsUI() at the bottom of this file.)

// Optional: pick the enemy photo manually (works even when the game is opened from file://)
const enemyUploadEl = document.getElementById('enemy-upload');

function setPhotoStatus(text, ok) {
    if (!uiPhotoStatus) return;
    uiPhotoStatus.innerText = text;
    uiPhotoStatus.style.color = ok ? '#b9d98a' : '#d9a06a';
}

// ============================================================================
// ENEMY PHOTO LOADING (robust: tries local file, uploaded file, remote, then placeholder)
// ============================================================================
const ENEMY_PHOTO_CANDIDATES = [
    'kanye.jpg', 'Kanye.jpg', 'kanye.jpeg', 'kanye.png', 'kanye_west.jpg',
    'assets/kanye.jpg', 'images/kanye.jpg', 'img/kanye.jpg'
];
const ENEMY_PHOTO_REMOTE = 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/18/Kanye_West_at_the_2009_Tribeca_Film_Festival.jpg/320px-Kanye_West_at_the_2009_Tribeca_Film_Festival.jpg';
export const ENEMY_HEIGHT = 12.5;

function loadImageElement(url, cors) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        if (cors) img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('load failed: ' + url));
        img.src = url;
    });
}

// Copies the image into a canvas. If the image is "tainted" (e.g. file:// origin) WebGL would throw
// a SecurityError while uploading it, so we detect that here and reject instead of breaking rendering.
function imageToCanvas(img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) throw new Error('empty image');
    const maxSide = 1024;
    const k = Math.min(1, maxSide / Math.max(iw, ih));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(iw * k));
    c.height = Math.max(1, Math.round(ih * k));
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.getImageData(0, 0, 1, 1); // throws if tainted
    return c;
}

export async function preloadEnemyPhoto() {
    const attempts = ENEMY_PHOTO_CANDIDATES.map(u => ({ url: u, cors: false }))
        .concat([{ url: ENEMY_PHOTO_REMOTE, cors: true }]);
    for (const a of attempts) {
        try {
            const img = await loadImageElement(a.url, a.cors);
            const canvas = imageToCanvas(img);
            enemyState.enemyPhotoData = { canvas, source: a.url };
            applyEnemyPhotoToEnemy();
            setPhotoStatus('Enemy photo: loaded (' + (a.cors ? 'online fallback' : a.url) + ') ✓', true);
            return;
        } catch (err) { /* try next */ }
    }
    setPhotoStatus('Enemy photo: "kanye.jpg" not found next to index.html (or blocked by file://). Pick it below, or serve the folder over http.', false);
}

// Placeholder shown only when no photo could be loaded, so the enemy is never invisible.
function createPlaceholderCanvas() {
    const c = document.createElement('canvas');
    c.width = 384; c.height = 512;
    const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 0, 512);
    bg.addColorStop(0, '#1a1410'); bg.addColorStop(1, '#050403');
    g.fillStyle = bg; g.fillRect(0, 0, 384, 512);
    g.fillStyle = '#2b241c';
    g.beginPath(); g.ellipse(192, 190, 92, 118, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(40, 512); g.quadraticCurveTo(60, 330, 192, 320); g.quadraticCurveTo(324, 330, 344, 512); g.fill();
    g.strokeStyle = '#a83232'; g.lineWidth = 6; g.strokeRect(6, 6, 372, 500);
    g.fillStyle = '#d8c9a0'; g.font = 'bold 30px Courier New'; g.textAlign = 'center';
    g.fillText('PHOTO MISSING', 192, 440);
    g.font = '20px Courier New';
    g.fillText('add kanye.jpg', 192, 472);
    return c;
}

export function applyEnemyPhotoToEnemy() {
    if (!enemyState.enemy) return;
    const src = enemyState.enemyPhotoData ? enemyState.enemyPhotoData.canvas : createPlaceholderCanvas();
    const u = enemyState.enemy.userData;
    if (u.photoMat.map) u.photoMat.map.dispose();
    const tex = new THREE.CanvasTexture(src);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.anisotropy = 4;
    u.photoMat.map = tex;
    u.photoMat.needsUpdate = true;

    // Keep aspect ratio, never distort
    const aspect = src.width / src.height;
    const h = ENEMY_HEIGHT;
    const w = Math.max(5, Math.min(20, h * aspect));
    u.photo.geometry.dispose();
    u.photo.geometry = new THREE.PlaneGeometry(w, h);
    u.back.geometry.dispose();
    u.back.geometry = new THREE.PlaneGeometry(w * 1.07, h * 1.04);
    u.photo.position.y = h / 2 + 0.2;
    u.back.position.y = h / 2 + 0.2;
    u.width = w;
}

export function bindEnemyUpload() {
    if (enemyUploadEl) {
        L.on(enemyUploadEl, 'change', function(e) {
            if (e.target.files.length > 0) {
                const url = URL.createObjectURL(e.target.files[0]);
                loadImageElement(url, false).then((img) => {
                    const canvas = imageToCanvas(img);
                    URL.revokeObjectURL(url);
                    enemyState.enemyPhotoData = { canvas, source: 'uploaded file' };
                    applyEnemyPhotoToEnemy();
                    setPhotoStatus('Enemy photo: loaded from your file ✓', true);
                }).catch(() => {
                    URL.revokeObjectURL(url);
                    setPhotoStatus('Enemy photo: that file could not be read as an image.', false);
                });
            }
            e.target.blur();
        });
    }
}

export function unbindPhoto() { L.removeAll(); }
