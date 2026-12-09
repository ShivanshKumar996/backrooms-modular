// Cutscene audio (its own bus into masterGain).
import { burst, thump } from '../audio/effects.js';
import { distortionCurve, mkFilter, mkGain, mkNoise, mkOsc } from '../audio/engine.js';
import { audioState, cutsceneState } from '../core/state.js';
import { rand } from '../core/utils.js';
import { cutEase, cutLightMul, cutSeg } from './cutscene-util.js';

// ---------- audio: its own bus into masterGain; everything procedural, nothing shared with the in-game layers ----------
function cutAudioBuild() {
    if (cutsceneState.cut.au || !audioState.audioCtx || audioState.audioCtx.state !== 'running' || !audioState.noiseBuffer || !audioState.masterGain) return;
    const au = { stop: [], bus: mkGain(1) };
    au.bus.connect(audioState.masterGain);
    const go = (n) => { n.start(); au.stop.push(n); return n; };
    // tape: hiss and mains hum (gone when the tape "breaks")
    const hiss = mkNoise(true), hf = mkFilter('highpass', 3200, 0.5);
    au.hissG = mkGain(0); hiss.connect(hf); hf.connect(au.hissG); au.hissG.connect(au.bus); go(hiss);
    au.humG = mkGain(0); const hl = mkFilter('lowpass', 400, 0.7); hl.connect(au.humG); au.humG.connect(au.bus);
    [[60, 1], [120, 0.5], [180, 0.25]].forEach(([fr, g]) => { const o = mkOsc('sine', fr), og = mkGain(g); o.connect(og); og.connect(hl); go(o); });
    // the world: room tone, fluorescent buzz, sub - through a low-pass that opens as the player comes round
    au.wake = mkFilter('lowpass', 9000, 0.7); au.wake.connect(au.bus);
    const rt = mkNoise(true), rf = mkFilter('lowpass', 230, 0.5);
    au.roomG = mkGain(0); rt.connect(rf); rf.connect(au.roomG); au.roomG.connect(au.wake); go(rt);
    au.buzzG = mkGain(0); const bf = mkFilter('bandpass', 380, 0.7); bf.connect(au.buzzG); au.buzzG.connect(au.wake);
    [[100, 1], [200, 0.6], [300, 0.35], [400, 0.2]].forEach(([fr, g]) => { const o = mkOsc('sawtooth', fr), og = mkGain(g); o.connect(og); og.connect(bf); go(o); });
    au.subG = mkGain(0); au.subG.connect(au.wake);
    [[41, 1], [43.4, 0.8]].forEach(([fr, g]) => { const o = mkOsc('sine', fr), og = mkGain(g); o.connect(og); og.connect(au.subG); go(o); });
    au.shrG = mkGain(0); au.shrG.connect(au.bus);
    [1760, 1864.7].forEach((fr) => { const o = mkOsc('sine', fr), og = mkGain(0.5); o.connect(og); og.connect(au.shrG); go(o); });
    // tinnitus after the impact: goes straight to master so it survives the bus cut-out
    au.tinG = mkGain(0); au.tinG.connect(audioState.masterGain);
    go(mkOsc('sine', 4400)).connect(au.tinG);
    cutsceneState.cut.au = au;
}

function cutOnce(key, time, fn) {
    if (cutsceneState.cut.t >= time && !cutsceneState.cut.fired[key]) { cutsceneState.cut.fired[key] = 1; fn(); }
}

function cutStep(left) {                                              // hard soles on linoleum
    const pan = audioState.audioCtx.createStereoPanner ? audioState.audioCtx.createStereoPanner() : null;
    let out = cutsceneState.cut.au.bus;
    if (pan) { pan.pan.value = left ? -0.15 : 0.15; pan.connect(cutsceneState.cut.au.bus); out = pan; }
    burst(out, 'bandpass', 1700 * rand(0.9, 1.1), 0.9, 0.09, 0.002, 0.05);
    burst(out, 'lowpass', 700, 0.6, 0.08, 0.004, 0.09);
    thump(out, rand(90, 105), 55, 0.13, 0.08);
}

function cutWhoosh(dur) {
    const t = audioState.audioCtx.currentTime, bus = cutsceneState.cut.au.bus;
    const s = mkNoise(false), fl = mkFilter('bandpass', 2600, 1.4);
    fl.frequency.setValueAtTime(2600, t); fl.frequency.exponentialRampToValueAtTime(260, t + dur);
    const g = audioState.audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.3, t + dur * 0.7); g.gain.linearRampToValueAtTime(0.45, t + dur);
    s.connect(fl); fl.connect(g); g.connect(bus); s.start(t, Math.random() * 2, dur + 0.1);
    const o = mkOsc('sawtooth', 520), sh = audioState.audioCtx.createWaveShaper(), og = audioState.audioCtx.createGain();
    sh.curve = distortionCurve(25);
    o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(70, t + dur);
    og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(0.06, t + dur * 0.8);
    o.connect(sh); sh.connect(og); og.connect(bus); o.start(t); o.stop(t + dur + 0.05);
}

function cutBreath(vol) {
    const t = audioState.audioCtx.currentTime, s = mkNoise(false), f = mkFilter('bandpass', 520, 1.1), g = audioState.audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.0);
    s.connect(f); f.connect(g); g.connect(cutsceneState.cut.au.wake); s.start(t, Math.random() * 2, 2.1);
}

export function cutAudioTick(t) {
    if (!audioState.audioCtx) return;                                            // no Web Audio: the cutscene simply plays silent
    if (!cutsceneState.cut.au) { cutAudioBuild(); if (!cutsceneState.cut.au) return; }            // built on the first frame the context is actually running
    if (audioState.audioCtx.state !== 'running') return;                         // autoplay-blocked: retried every frame, unlocked by any click / key
    const au = cutsceneState.cut.au, now = audioState.audioCtx.currentTime, bus = au.bus;
    const S = (p, v, tau) => p.setTargetAtTime(v, now, tau === undefined ? 0.1 : tau);
    const fl = Math.max(0.05, cutLightMul(t));

    // continuous layers
    S(au.hissG.gain, t < 5 ? 0.016 : t < 12.45 ? 0.006 : t < 14 ? 0 : 0.0022 + 0.002 * cutSeg(t, 26.5, 27.5), 0.05);
    S(au.humG.gain, t < 12.45 ? 0.01 : 0, 0.05);
    S(au.roomG.gain, t >= 5 && t < 12.45 ? 0.028 : t >= 14 ? 0.034 : 0, 0.15);
    S(au.buzzG.gain, t < 5 ? 0 : t < 12.45 ? 0.0012 * fl : t < 14.2 ? 0 : 0.0065 * fl * cutSeg(t, 14.2, 15.5), 0.04);
    S(au.subG.gain, t < 27 ? 0.1 * cutEase(cutSeg(t, 21, 26.6)) : 0, 0.5);
    S(au.shrG.gain, t >= 22 && t < 23.5 ? 0.009 * cutSeg(t, 22, 23) : 0, t >= 23.5 ? 0.02 : 0.3);
    S(au.wake.frequency, t < 14 ? 9000 : 220 * Math.pow(9000 / 220, cutSeg(t, 14, 19)), 0.12);
    S(au.tinG.gain, t >= 12.55 && t < 14 ? 0.004 * (1 - cutSeg(t, 12.55, 14)) : 0, 0.05);
    if (t >= 26.5) S(bus.gain, 1 - cutSeg(t, 26.5, 29.8), 0.25);

    // footsteps on the same clock as the camera bob (one every 0.56 s from 5.56 s to 10 s)
    if (t >= 5.56 && t < 10.05) {
        const k = Math.floor((Math.min(t, 10) - 5) / 0.56);
        if (cutsceneState.cut.steps < k - 2) cutsceneState.cut.steps = k - 1;                     // never machine-gun after a lag spike
        while (cutsceneState.cut.steps < k) { cutsceneState.cut.steps++; cutStep(cutsceneState.cut.steps & 1); }
    }
    // 10-14: the floor, the fall, the cut-out
    cutOnce('crack', 10.05, () => {
        thump(bus, 70, 35, 0.5, 0.5); burst(bus, 'bandpass', 900, 1, 0.3, 0.004, 0.25);
        const o = mkOsc('sawtooth', 180), sh = audioState.audioCtx.createWaveShaper(), g = audioState.audioCtx.createGain(), tt = audioState.audioCtx.currentTime;
        sh.curve = distortionCurve(30); o.frequency.exponentialRampToValueAtTime(90, tt + 0.8);
        g.gain.setValueAtTime(0.0001, tt); g.gain.linearRampToValueAtTime(0.08, tt + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.8);
        o.connect(sh); sh.connect(g); g.connect(bus); o.start(tt); o.stop(tt + 0.85);
    });
    cutOnce('fall', 10.55, () => cutWhoosh(1.9));
    cutOnce('impact', 12.35, () => { thump(bus, 60, 25, 1.0, 0.6); burst(bus, 'lowpass', 500, 0.7, 0.6, 0.004, 0.4); });
    cutOnce('cutout', 12.5, () => { bus.gain.cancelScheduledValues(audioState.audioCtx.currentTime); bus.gain.setValueAtTime(0, audioState.audioCtx.currentTime); });   // sudden, total silence
    cutOnce('restore', 14.0, () => {
        const tt = audioState.audioCtx.currentTime;
        bus.gain.cancelScheduledValues(tt); bus.gain.setValueAtTime(0, tt); bus.gain.linearRampToValueAtTime(1, tt + 0.6);
    });
    // 14-20: coming round
    cutOnce('breath1', 15.0, () => cutBreath(0.035));
    cutOnce('breath2', 17.0, () => cutBreath(0.03));
    cutOnce('rustle', 17.3, () => burst(au.wake, 'lowpass', 1200, 0.6, 0.07, 0.15, 0.5));
    // 20-26: something at the end of the hall
    cutOnce('step1', 22.3, () => thump(bus, 55, 32, 0.22, 0.2));
    cutOnce('step2', 22.9, () => thump(bus, 55, 32, 0.26, 0.2));
    [[23.2, 0.05], [23.38, 0.05], [23.52, 0.07], [23.86, 0.06], [23.95, 0.04]].forEach(([tm, v], i) => cutOnce('pop' + i, tm, () => burst(bus, 'highpass', 1800, 0.7, v, 0.002, 0.02)));
    // 26-30
    cutOnce('hit', 27.0, () => { thump(bus, 62, 28, 0.8, 1.2); burst(bus, 'lowpass', 600, 0.7, 0.3, 0.01, 1.0); });
}

export function cutAudioFade(sec) {
    if (!audioState.audioCtx || !cutsceneState.cut || !cutsceneState.cut.au) return;
    try { cutsceneState.cut.au.bus.gain.cancelScheduledValues(audioState.audioCtx.currentTime); cutsceneState.cut.au.bus.gain.setTargetAtTime(0, audioState.audioCtx.currentTime, sec / 3); cutsceneState.cut.au.tinG.gain.setTargetAtTime(0, audioState.audioCtx.currentTime, sec / 3); } catch (e) { /* ignore */ }
}

// stops and disconnects every node the cutscene created
export function cutAudioDispose(c) {
    const au = c.au;
    if (!au) return;
    c.au = null;
    try { const t = audioState.audioCtx.currentTime; au.bus.gain.cancelScheduledValues(t); au.bus.gain.setTargetAtTime(0, t, 0.03); au.tinG.gain.setTargetAtTime(0, t, 0.03); } catch (e) { /* ignore */ }
    setTimeout(() => {
        au.stop.forEach((n) => { try { n.stop(); } catch (e) { /* ignore */ } try { n.disconnect(); } catch (e) { /* ignore */ } });
        try { au.bus.disconnect(); au.tinG.disconnect(); au.wake.disconnect(); } catch (e) { /* ignore */ }
    }, 250);
}
