/**
 * CaretFx-v2 (Slime-Man Edition)
 *
 * Focused, lightweight physics caret for Thymer featuring:
 *   - Slime-Man (default): Firm SDF Slime while typing & jumping, seamlessly morphing into
 *     Back-man to chomp & swallow deleted letters on Backspace/Delete.
 *   - Slime: Firm SDF liquid-gel caret with tunable firmness.
 *   - Back-man: Letter-eating caret on erase, with optional Jelly stretch.
 *
 * Shared modifiers:
 *   - Slime firmness (Soft -> Rigid live physics tuning, default Firm 68%)
 *   - Letter bounce (each typed letter stamps in with a subtle line ripple)
 *   - Sleepy caret (breathes and floats z's after 5s of rest, 0% CPU when settled)
 *   - Jelly stretch (two-face spring smear on Back-man)
 *   - Physical task-completion confetti + OKLCH per-caret colour tuner
 */

const CFX2_PAGE_TYPE = 'caretfx-v2';
const CFX2_CHOICES_KEY = 'caretfx-v2.choices';
const CFX2_NOTE_KEY = 'caretfx-v2.note';
const CFX2_SCHEMA_VER = 3;
const CFX2_NOTE_DEFAULT = [
	'Buraya yaz, satır atla ve Backspace / Delete ile silerek Slime-Man\'i dene.',
	'Kelime silmek için Ctrl+Backspace dene; (parantez) [köşeli] {süslü} şekilleri de destekler.',
	'',
];

const CARET_SEL = 'div.listview-caret-self, div.cfx2-pcaret';
const FOCUSED_PANEL_SEL = '.panel.focused-panel, .panel.has-focus';
const LISTITEM_SEL = '.listitem[data-guid], .cfx2-row[data-guid]';
const MODAL_SEL = '.cmdpal--dialog, .dropdown, .modal-container';   // not the small menu beside a link: the caret stays in the line under it
const HIGHLIGHT_NAME = 'cfx2-hide-glyphs';
// ---- Pure Math & Color Helpers ------------------------------------------------------

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sgn = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const smoothstep = (x) => { const c = clamp01(x); return c * c * (3 - 2 * c); };
const easeSine = (x) => -(Math.cos(Math.PI * clamp01(x)) - 1) / 2;
const easeInOutSine = (x) => -(Math.cos(Math.PI * x) - 1) / 2;
const easeOut = (x) => { const c = clamp01(x); return 1 - (1 - c) * (1 - c) * (1 - c); };
const degToRad = (d) => (d * Math.PI) / 180;
const rnd = () => Math.random();

function cubicBezier(x1, y1, x2, y2) {
	const bx = (t) => 3 * x1 * t * (1 - t) * (1 - t) + 3 * x2 * t * t * (1 - t) + t * t * t;
	const by = (t) => 3 * y1 * t * (1 - t) * (1 - t) + 3 * y2 * t * t * (1 - t) + t * t * t;
	const dbx = (t) => 3 * x1 * (1 - t) * (1 - t) + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
	return (x) => {
		if (x <= 0) return 0;
		if (x >= 1) return 1;
		let t = x;
		for (let i = 0; i < 8; i++) {
			const d = dbx(t);
			if (Math.abs(d) < 1e-6) break;
			t = clamp(t - (bx(t) - x) / d, 0, 1);
		}
		return by(t);
	};
}

function hexCol(str, a = 1) {
	let h = String(str || '').replace('#', '').trim();
	if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
	const n = parseInt(h.slice(0, 6), 16);
	if (!Number.isFinite(n)) return { r: 255, g: 255, b: 255, a };
	return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a };
}

const WHITE = { r: 255, g: 255, b: 255, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };

function rgbaCol(r, g, b, a = 1) {
	return { r: Math.round(clamp(r, 0, 255)), g: Math.round(clamp(g, 0, 255)), b: Math.round(clamp(b, 0, 255)), a: clamp01(a) };
}

function withAlpha(c, a) {
	return { r: c.r, g: c.g, b: c.b, a: clamp01(a * (c.a ?? 1)) };
}

function mixCol(a, b, t) {
	return {
		r: Math.round(a.r + (b.r - a.r) * t),
		g: Math.round(a.g + (b.g - a.g) * t),
		b: Math.round(a.b + (b.b - a.b) * t),
		a: 1,
	};
}

// Oklab color interpolation so contrasting gradients (like Mario red->blue) stay vibrant without grey midpoints.
function srgbToLin(u) { const s = u / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }
function linToSrgb(u) { const c = clamp01(u); return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255); }
function rgbToOklab(c) {
	const r = srgbToLin(c.r), g = srgbToLin(c.g), b = srgbToLin(c.b);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
	];
}
function oklabToRgb(L, a, b, alpha = 1) {
	const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
	const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
	const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
	return {
		r: linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		g: linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		b: linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
		a: alpha,
	};
}
function mixOklab(a, b, t) {
	const A = rgbToOklab(a), B = rgbToOklab(b);
	return oklabToRgb(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t), lerp(a.a ?? 1, b.a ?? 1, t));
}

function cssCol(c) {
	if (TUNE) c = tunedCol(c, TUNE);
	return `rgba(${c.r},${c.g},${c.b},${(c.a ?? 1).toFixed(4)})`;
}

// ---- Per-Caret Tune (OKLCH) -----------------------------------------------------------
// Each caret may be tuned from the gear on its tile: its hues turned (h, degrees), its chroma scaled (c), its lightness
// shifted (l) and its opacity scaled (a). The tune is relative, so a caret with a palette of its own (Mario, Marine, Mood
// Face, Ink) keeps it, turned as a whole. It is set only while that caret draws (withTune), and every colour it paints goes
// through cssCol, so that is where it is applied. Colours with next to no chroma (white gloss, black shadows, the text a
// caret redraws) keep their hue and lightness and change only in opacity.

const TUNE_ID = { h: 0, c: 1, l: 0, a: 1 };
const TUNE_RANGE = { h: [-180, 180], c: [0, 2], l: [-0.4, 0.4], a: [0.15, 1] };
let TUNE = null;
const TUNE_MEMO = new WeakMap();

/** A stored tune made safe, or null when it changes nothing. */
function cleanTune(t) {
	if (!t || typeof t !== 'object') return null;
	const out = {};
	for (const k of Object.keys(TUNE_ID)) {
		const v = Number(t[k]);
		out[k] = Number.isFinite(v) ? clamp(v, TUNE_RANGE[k][0], TUNE_RANGE[k][1]) : TUNE_ID[k];
	}
	return Object.keys(TUNE_ID).every((k) => Math.abs(out[k] - TUNE_ID[k]) < 1e-4) ? null : out;
}

/** The stored tunes (caret name -> tune), each made safe; carets whose tune changes nothing are left out. */
function cleanTunes(map) {
	const out = {};
	if (map && typeof map === 'object') {
		for (const [name, t] of Object.entries(map)) {
			const c = cleanTune(t);
			if (c && CARET_SPECS.some((sp) => sp.name === name)) out[name] = c;
		}
	}
	return out;
}

/** Runs fn with `tune` applied to every colour it paints. */
function withTune(tune, fn) {
	const prev = TUNE;
	TUNE = tune || null;
	try { return fn(); } finally { TUNE = prev; }
}

function oklabToLin(L, a, b) {
	const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
	const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
	const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
	return [
		+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
	];
}

/** An OKLCH colour as sRGB, its chroma lowered until it fits (rather than clipping each channel, which shifts the hue). */
function oklchToRgb(L, C, hRad, alpha = 1) {
	L = clamp01(L);
	const fits = (c) => oklabToLin(L, c * Math.cos(hRad), c * Math.sin(hRad)).every((v) => v >= -1e-4 && v <= 1 + 1e-4);
	let c = Math.max(0, C);
	if (!fits(c)) {
		let lo = 0, hi = c;
		for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
		c = lo;
	}
	const [r, g, b] = oklabToLin(L, c * Math.cos(hRad), c * Math.sin(hRad));
	return { r: linToSrgb(r), g: linToSrgb(g), b: linToSrgb(b), a: alpha };
}

/** A colour as OKLCH: [L, C, hue in degrees]. */
function colOklch(c) {
	const [L, a, b] = rgbToOklab(c);
	return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}

function tunedCol(c, t) {
	let memo = TUNE_MEMO.get(t);
	if (!memo) TUNE_MEMO.set(t, memo = new Map());
	const key = (Math.round(c.r) << 16) | (Math.round(c.g) << 8) | Math.round(c.b);
	let o = memo.get(key);
	if (!o) {
		o = c;
		if (t.h !== 0 || t.c !== 1 || t.l !== 0) {
			const [L, a, b] = rgbToOklab(c), C = Math.hypot(a, b);
			const w = smoothstep((C - 0.015) / 0.035);   // how colourful it is: neutrals are left alone
			if (w > 0) {
				const h = Math.atan2(b, a) + (t.h * Math.PI) / 180;
				const L2 = lerp(L, clamp01(L + t.l), w), C2 = lerp(C, C * t.c, w);
				const hm = Math.atan2(lerp(b / C, Math.sin(h), w), lerp(a / C, Math.cos(h), w));
				o = oklchToRgb(L2, C2, w >= 1 ? h : hm, 1);
			}
		}
		if (memo.size > 4096) memo.clear();
		memo.set(key, o);
	}
	return { r: o.r, g: o.g, b: o.b, a: (c.a ?? 1) * t.a };
}

/** A colour with a tune applied outside a draw (the confetti's tint, the tile's swatch). */
function applyTune(c, t) { return t ? tunedCol(c, t) : c; }

function hslCol(h, s, l) {
	h = ((h % 360) + 360) % 360;
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
	const m = l - c / 2;
	let r = 0, g = 0, b = 0;
	const sec = Math.floor(h / 60);
	if (sec === 0) { r = c; g = x; }
	else if (sec === 1) { r = x; g = c; }
	else if (sec === 2) { g = c; b = x; }
	else if (sec === 3) { g = x; b = c; }
	else if (sec === 4) { r = x; b = c; }
	else { r = c; b = x; }
	return rgbaCol((r + m) * 255, (g + m) * 255, (b + m) * 255, 1);
}

const cursorColor = (dark) => (dark ? hexCol('#31edae') : hexCol('#147133'));
const boxRadius = (w, h) => Math.min(w, h) * 0.25;
const textSize = (f) => f.r.h / 1.25;
const boxOf = (f) => ({ x: f.r.x, y: f.r.y, w: Math.max(f.cw || 6, 6), h: f.r.h });

// ---- Line Edit Diff Helper -----------------------------------------------------------

function lineEdit(before, after, caret) {
	if (before === after) return null;
	const d = after.length - before.length;
	if (d < 0 && caret >= 0 && before.slice(0, caret) + before.slice(caret - d) === after) {
		return { at: caret, removed: before.slice(caret, caret - d), inserted: '' };
	}
	if (d > 0 && caret >= d && after.slice(0, caret - d) + after.slice(caret) === before) {
		return { at: caret - d, removed: '', inserted: after.slice(caret - d, caret) };
	}
	const max = Math.min(before.length, after.length);
	let head = 0;
	while (head < max && before.charCodeAt(head) === after.charCodeAt(head)) head++;
	let tail = 0;
	while (tail < max - head && before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)) tail++;
	return { at: head, removed: before.slice(head, before.length - tail), inserted: after.slice(head, after.length - tail) };
}

// ---- Canvas 2D Painter Primitives (mirroring MyGo ui.Painter) ------------------------

function traceRRect(ctx, x, y, w, h, r) {
	r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
	ctx.beginPath();
	if (r < 0.1) {
		ctx.rect(x, y, w, h);
		return;
	}
	const k = 0.5523;
	ctx.moveTo(x + r, y);
	ctx.lineTo(x + w - r, y);
	ctx.bezierCurveTo(x + w - r + r * k, y, x + w, y + r - r * k, x + w, y + r);
	ctx.lineTo(x + w, y + h - r);
	ctx.bezierCurveTo(x + w, y + h - r + r * k, x + w - r + r * k, y + h, x + w - r, y + h);
	ctx.lineTo(x + r, y + h);
	ctx.bezierCurveTo(x + r - r * k, y + h, x, y + h - r + r * k, x, y + h - r);
	ctx.lineTo(x, y + r);
	ctx.bezierCurveTo(x, y + r - r * k, x + r - r * k, y, x + r, y);
	ctx.closePath();
}

function tracePill(ctx, x, y, w, h) {
	traceRRect(ctx, x, y, w, h, Math.min(w, h) / 2);
}

function fillRectR(ctx, x, y, w, h, col, r = 0) {
	if (w <= 0 || h <= 0 || (col.a ?? 1) <= 0.002) return;
	ctx.fillStyle = cssCol(col);
	traceRRect(ctx, x, y, w, h, r);
	ctx.fill();
}

function strokeRectR(ctx, x, y, w, h, col, r = 0, lw = 1) {
	if (w <= 0 || h <= 0 || (col.a ?? 1) <= 0.002) return;
	ctx.strokeStyle = cssCol(col);
	ctx.lineWidth = lw;
	traceRRect(ctx, x, y, w, h, r);
	ctx.stroke();
}

function bracketRadius(box, bracket) {
	if (bracket === '(') return Math.min(box.w, box.h) / 2;
	if (bracket === '[') return 0.6;
	return boxRadius(box.w, box.h);
}

function traceShapeBody(ctx, box, bracket) {
	const { x, y, w, h } = box;
	if (bracket === '{') {
		const c = Math.min(w, h) * 0.32;
		ctx.beginPath();
		ctx.moveTo(x + c, y);
		ctx.lineTo(x + w - c, y);
		ctx.lineTo(x + w, y + c);
		ctx.lineTo(x + w, y + h - c);
		ctx.lineTo(x + w - c, y + h);
		ctx.lineTo(x + c, y + h);
		ctx.lineTo(x, y + h - c);
		ctx.lineTo(x, y + c);
		ctx.closePath();
		return;
	}
	traceRRect(ctx, x, y, w, h, bracketRadius(box, bracket));
}

function styledDraw(ctx, f, box, drawFn) {
	if (f.style && f.style.strike) {
		const gap = box.h * 0.2;
		const half = (box.h - gap) / 2;
		for (const band of [
			[box.x - 40, box.y - 40, box.w + 80, half + 40],
			[box.x - 40, box.y + half + gap, box.w + 80, half + 40],
		]) {
			ctx.save();
			ctx.beginPath();
			ctx.rect(band[0], band[1], band[2], band[3]);
			ctx.clip();
			drawFn();
			ctx.restore();
		}
		return;
	}
	drawFn();
}

function glowAround(ctx, r, col, alpha) {
	if (alpha <= 0.002) return;
	for (const k of [10, 7.5, 5, 2.5]) {
		fillRectR(ctx, r.x - k, r.y - k, r.w + 2 * k, r.h + 2 * k, withAlpha(col, alpha * 0.12 * (1 - k / 12)), boxRadius(r.w, r.h) + k);
	}
}

function glassFill(ctx, traceFn, top, bottom, box, alpha = 1) {
	const light = mixCol(top, WHITE, 0.45);
	const mid = top === bottom ? top : mixOklab(top, bottom, 0.5);
	const g = ctx.createLinearGradient(0, box.y, 0, box.y + Math.max(1, box.h));
	g.addColorStop(0.0, cssCol(withAlpha(light, 0.62 * alpha)));
	g.addColorStop(0.4, cssCol(withAlpha(top, 0.40 * alpha)));
	g.addColorStop(0.5, cssCol(withAlpha(mid, 0.41 * alpha)));
	g.addColorStop(0.65, cssCol(withAlpha(bottom, 0.42 * alpha)));
	g.addColorStop(1.0, cssCol(withAlpha(bottom, 0.52 * alpha)));
	traceFn(ctx);
	ctx.fillStyle = g;
	ctx.fill();

	const sg = ctx.createLinearGradient(0, box.y, 0, box.y + Math.max(1, box.h));
	sg.addColorStop(0.3, cssCol(withAlpha(top, 0.95 * alpha)));
	sg.addColorStop(0.7, cssCol(withAlpha(bottom, 0.95 * alpha)));
	traceFn(ctx);
	ctx.lineWidth = 1.25;
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	ctx.strokeStyle = sg;
	ctx.stroke();
}

function glassGloss(ctx, box, dark, alpha = 1, gaze = 1, insetFrac = 0.22) {
	const a = dark ? 0.55 : 0.8;
	const u = clamp01(((gaze ?? 1) + 1) / 2);
	const inset = Math.min(box.w * 0.45, Math.max(1.4, box.w * insetFrac));
	const gx = lerp(box.x + inset, box.x + box.w - inset, u);
	ctx.save();
	ctx.beginPath();
	ctx.moveTo(gx, box.y + box.h * 0.14);
	ctx.lineTo(gx, box.y + box.h * 0.36);
	ctx.lineWidth = 1.4;
	ctx.lineCap = 'round';
	ctx.strokeStyle = cssCol(rgbaCol(255, 255, 255, a * alpha));
	ctx.stroke();
	ctx.restore();
}

function restBodyTrace(f, box) {
	if (f.jelly) return (c) => traceRoundedQuad(c, f.jelly.corners, f.jelly.r);
	return (c) => traceShapeBody(c, box, f.style?.bracket || '');
}

function glassBody(ctx, f, box, col, alpha = 1, glow = 1, gloss = true) {
	styledDraw(ctx, f, box, () => {
		const trace = restBodyTrace(f, box);
		if (!f.jelly) {
			glowAround(ctx, box, col, glow * 0.8);
		} else {
			ctx.save();
			ctx.lineJoin = 'round';
			ctx.lineCap = 'round';
			const alphas = [0.035, 0.06, 0.09];
			const widths = [9, 6, 3.5];
			for (let i = 0; i < 3; i++) {
				trace(ctx);
				ctx.lineWidth = widths[i];
				ctx.strokeStyle = cssCol(withAlpha(col, glow * alphas[i]));
				ctx.stroke();
			}
			ctx.restore();
		}
		glassFill(ctx, trace, col, col, box, alpha);
		if (gloss) glassGloss(ctx, box, f.dark, alpha, f.gaze ?? 1);
	});
}

function glassPath(ctx, traceFn, box, col, dark) {
	const glow = dark ? 1.0 : 0.6;
	ctx.save();
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	const alphas = [0.035, 0.06, 0.09];
	const widths = [9, 6, 3.5];
	for (let i = 0; i < 3; i++) {
		traceFn(ctx);
		ctx.lineWidth = widths[i];
		ctx.strokeStyle = cssCol(withAlpha(col, glow * alphas[i]));
		ctx.stroke();
	}
	const top = mixCol(col, WHITE, 0.45);
	const g = ctx.createLinearGradient(0, box.y, 0, box.y + Math.max(1, box.h));
	g.addColorStop(0.0, cssCol(withAlpha(top, 0.62)));
	g.addColorStop(0.55, cssCol(withAlpha(col, 0.38)));
	g.addColorStop(1.0, cssCol(withAlpha(col, 0.50)));
	traceFn(ctx);
	ctx.fillStyle = g;
	ctx.fill();
	traceFn(ctx);
	ctx.lineWidth = 1.25;
	ctx.strokeStyle = cssCol(withAlpha(col, 0.95));
	ctx.stroke();
	ctx.restore();
}

function glyphAt(ctx, s, cx, cy, size, col, bold = false, angleDeg = 0, sc = 1, fontFamily = 'system-ui, sans-serif') {
	if ((col.a ?? 1) <= 0.002) return;
	ctx.save();
	ctx.font = `${bold ? 750 : 400} ${size}px ${fontFamily}`;
	ctx.fillStyle = cssCol(col);
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.translate(cx, cy);
	if (angleDeg) ctx.rotate(degToRad(angleDeg));
	if (sc !== 1) ctx.scale(sc, sc);
	ctx.fillText(s, 0, 0);
	ctx.restore();
}

function traceRoundedQuad(ctx, corners, r) {
	const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
	const toward = (a, b, d) => {
		const l = dist(a, b);
		return l === 0 ? [a[0], a[1]] : [a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l];
	};
	ctx.beginPath();
	for (let i = 0; i < 4; i++) {
		const prev = corners[(i + 3) % 4], cur = corners[i], next = corners[(i + 1) % 4];
		const d = Math.min(r, Math.min(dist(prev, cur), dist(cur, next)) / 2);
		const [x0, y0] = toward(cur, prev, d);
		const [x1, y1] = toward(cur, next, d);
		if (i === 0) ctx.moveTo(x0, y0);
		else ctx.lineTo(x0, y0);
		ctx.quadraticCurveTo(cur[0], cur[1], x1, y1);
	}
	ctx.closePath();
}

function goneLetters(ctx, f, k) {
	if (k.goneCells && k.goneCells.length) return k.goneCells;
	const sz = textSize(f);
	ctx.save();
	ctx.font = `400 ${sz}px ${f.fontFamily || 'system-ui, sans-serif'}`;
	const out = [];
	let off = 0;
	for (const ch of String(k.gone || '')) {
		const w = Math.max(2, ctx.measureText(ch).width);
		if (ch.trim()) out.push({ ch, x: f.r.x + off, w });
		off += w;
	}
	ctx.restore();
	if (k.dir >= 0 && k.dir !== 0) return out;
	out.reverse();
	return out;
}

function drawFourStar(ctx, x, y, s, rot, col) {
	ctx.save();
	ctx.translate(x, y);
	ctx.rotate(rot);
	ctx.beginPath();
	ctx.moveTo(0, -s);
	ctx.quadraticCurveTo(0, 0, s, 0);
	ctx.quadraticCurveTo(0, 0, 0, s);
	ctx.quadraticCurveTo(0, 0, -s, 0);
	ctx.quadraticCurveTo(0, 0, 0, -s);
	ctx.closePath();
	ctx.fillStyle = cssCol(col);
	ctx.fill();
	ctx.restore();
}

// ---- Shared Jelly Body (Smear, caretfx_look.go) --------------------------------------

class SmearBody {
	constructor() {
		this.lx = 0; this.ly = 0; this.lvx = 0; this.lvy = 0;
		this.tx = 0; this.ty = 0;
		this.dx = 1; this.dy = 0;
		this.pcx = 0; this.pcy = 0;
		this.placed = false;
		this.last = 0;
	}
	reset() { this.placed = false; }
	shift(dy) {
		this.ly += dy; this.ty += dy; this.pcy += dy;
	}
	body(nowMs, f) {
		const dt = this.last ? Math.min(0.05, Math.max(0.001, (nowMs - this.last) / 1000)) : 0.016;
		this.last = nowMs;
		const T = f.r;
		const w = Math.max(f.cw || 6, 6), h = T.h;
		const tx = T.x, ty = T.y;
		const cx = tx + w / 2, cy = ty + h / 2;
		if (!this.placed) {
			this.lx = tx; this.ly = ty; this.tx = tx; this.ty = ty;
			this.lvx = 0; this.lvy = 0; this.pcx = cx; this.pcy = cy; this.placed = true;
		}
		const md = Math.hypot(cx - this.pcx, cy - this.pcy);
		if (md > 0.01) {
			this.dx = (cx - this.pcx) / md;
			this.dy = (cy - this.pcy) / md;
			this.pcx = cx; this.pcy = cy;
		}
		const stiff = 0.65, trailStiff = 0.15, damp = 0.4;
		const wL = 2 + stiff * 38;
		const wT = 2 + trailStiff * 38;
		const zeta = 0.15 + damp * 1.15;
		const steps = Math.min(16, Math.max(1, Math.ceil(dt * 240)));
		const hh = dt / steps;
		for (let i = 0; i < steps; i++) {
			this.lvx += (wL * wL * (tx - this.lx) - 2 * zeta * wL * this.lvx) * hh;
			this.lx += this.lvx * hh;
			this.lvy += (wL * wL * (ty - this.ly) - 2 * zeta * wL * this.lvy) * hh;
			this.ly += this.lvy * hh;
			const fexp = 1 - Math.exp(-wT * hh);
			this.tx += (this.lx - this.tx) * fexp;
			this.ty += (this.ly - this.ty) * fexp;
		}
		if (!Number.isFinite(this.lx) || !Number.isFinite(this.ly) || !Number.isFinite(this.tx) || !Number.isFinite(this.ty)) {
			this.lx = tx; this.ly = ty; this.tx = tx; this.ty = ty; this.lvx = 0; this.lvy = 0;
		}
		const capLen = 150;
		for (const q of [['lx', 'ly'], ['tx', 'ty']]) {
			const d = Math.hypot(this[q[0]] - tx, this[q[1]] - ty);
			if (d > capLen) {
				this[q[0]] = tx + ((this[q[0]] - tx) * capLen) / d;
				this[q[1]] = ty + ((this[q[1]] - ty) * capLen) / d;
			}
		}
		const offs = [[0, 0], [w, 0], [w, h], [0, h]];
		const corners = [[0, 0], [0, 0], [0, 0], [0, 0]];
		const lag = [0, 0, 0, 0];
		let maxLag = 0;
		const ax = Math.abs(this.dx), ay = Math.abs(this.dy);
		const hx = Math.pow(h * ax, 4), wy = Math.pow(w * ay, 4);
		const u = hx + wy > 0 ? hx / (hx + wy) : 0.5;
		for (let i = 0; i < 4; i++) {
			const o = offs[i];
			const sx = o[0] > 0 ? 1 : -1;
			const sy = o[1] > 0 ? 1 : -1;
			const front = sx * sgn(this.dx) * u + sy * sgn(this.dy) * (1 - u);
			const fr = (1 - front) / 2;
			corners[i] = [this.lx + (this.tx - this.lx) * fr + o[0], this.ly + (this.ty - this.ly) * fr + o[1]];
			lag[i] = Math.hypot(corners[i][0] - (tx + o[0]), corners[i][1] - (ty + o[1]));
			if (lag[i] > maxLag) maxLag = lag[i];
		}
		if (maxLag < 0.5 && Math.hypot(this.lvx, this.lvy) < 8) {
			this.lx = tx; this.ly = ty; this.tx = tx; this.ty = ty; this.lvx = 0; this.lvy = 0;
			return null;
		}
		const reach = clamp01((maxLag - 4) / 20);
		for (let i = 0; i < 4; i++) {
			const offx = corners[i][0] - cx, offy = corners[i][1] - cy;
			const along = offx * this.dx + offy * this.dy;
			const px = offx - along * this.dx, py = offy - along * this.dy;
			const k = maxLag > 0 ? (lag[i] / maxLag) * reach * 0.7 : 0;
			corners[i][0] -= px * k;
			corners[i][1] -= py * k;
		}
		return { corners, r: boxRadius(w, h) };
	}
}

// ---- Shared Sleeper (caretextras.go) -------------------------------------------------

const SLEEP_Z_LIFE = 3800;
const SLEEP_Z_GAP = 1600;
const SLEEP_FOR = 90000;
const SLEEP_BREATH = 4.0;
const CARET_LIVELY = 2000;

class Sleeper {
	constructor() {
		this.at = { x: 0, y: 0, w: 0, h: 0 };
		this.since = 0;
		this.zs = [];
		this.next = 0;
		this.seen = false;
		this.n = 0;
		this.amp = 0;
		this.sleepAfterMs = 5000;
	}
	wake() {
		this.seen = false; this.zs = []; this.next = 0; this.amp = 0;
	}
	shift(dy) {
		this.at.y += dy;
	}
	rested(nowMs) {
		return this.seen ? Math.max(0, nowMs - this.since) : 0;
	}
	caretRestsMs() {
		return this.sleepAfterMs + SLEEP_FOR + 3000;
	}
	observe(nowMs, f, k, scheduleAfterFn) {
		const moved = !this.seen || Math.abs(f.r.x - this.at.x) > 0.5 || Math.abs(f.r.y - this.at.y) > 0.5;
		if (moved || k.wrote > 0 || k.edited || k.erased > 0) {
			this.seen = true;
			this.at = { ...f.r };
			this.since = nowMs;
			this.zs = [];
			this.next = 0;
			this.amp = 0;
			scheduleAfterFn?.(this.sleepAfterMs + 30);
			return 'idle';
		}
		const rest = nowMs - this.since;
		if (rest < this.sleepAfterMs) {
			this.amp = 0;
			scheduleAfterFn?.(this.sleepAfterMs - rest + 30);
			return 'idle';
		}
		const asleep = rest - this.sleepAfterMs;
		this.amp = smoothstep(asleep / 1500) * (1 - smoothstep((asleep - SLEEP_FOR) / 3000));
		if (asleep < SLEEP_FOR && (!this.next || nowMs >= this.next)) {
			this.n++;
			this.zs.push({ t0: nowMs, seed: this.n * 1.7 });
			this.next = nowMs + SLEEP_Z_GAP;
		}
		return this.amp > 0 || this.zs.length > 0 ? '30' : 'idle';
	}
	breathe(nowMs, f) {
		if (this.amp <= 0.001) return null;
		const b = Math.sin((2 * Math.PI * ((nowMs - this.since) / 1000)) / SLEEP_BREATH);
		const sy = 1 - 0.16 * (0.5 - 0.5 * b) * this.amp;
		const box = boxOf(f);
		return { sx: 1, sy, px: box.x + box.w / 2, py: box.y + box.h };
	}
	draw(ctx, nowMs, f, ink) {
		if (!this.zs.length) return;
		const box = boxOf(f);
		const size = textSize(f);
		const out = [];
		ctx.save();
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		for (const z of this.zs) {
			const age = (nowMs - z.t0) / SLEEP_Z_LIFE;
			if (age >= 1) continue;
			out.push(z);
			const fade = smoothstep(age / 0.18) * (1 - smoothstep((age - 0.55) / 0.45));
			const x = Math.round(box.x + box.w + 3 + age * 30 + Math.sin(age * 5 + z.seed) * 3);
			const y = Math.round(box.y - 2 - age * 38);
			const sc = 0.6 + 0.8 * (Math.round(age * 7) / 7);
			const hs = size * 0.19 * sc;
			const tilt = -0.18 + 0.12 * Math.round(Math.sin(age * 4 + z.seed));
			const sin = Math.sin(tilt), cos = Math.cos(tilt);
			const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
			ctx.beginPath();
			for (let i = 0; i < 4; i++) {
				const px = pts[i][0] * hs, py = pts[i][1] * hs;
				const X = x + px * cos - py * sin;
				const Y = y + px * sin + py * cos;
				if (i === 0) ctx.moveTo(X, Y);
				else ctx.lineTo(X, Y);
			}
			ctx.lineWidth = Math.max(2, hs * 0.55);
			ctx.strokeStyle = cssCol(withAlpha(ink, 0.85 * fade));
			ctx.stroke();
		}
		ctx.restore();
		this.zs = out;
	}
}

// ---- Shared Base & Motes (caretfx_game.go) -------------------------------------------

function gazeWant(was, k) {
	if (k.erased > 0 && k.dir <= 0) return -1;
	if (k.erased > 0 || k.wrote > 0) return 1;
	return was;
}

class GazeTracker {
	constructor() { this.reset(); }
	reset() { this.look = 1; this.want = 1; this.last = 0; }
	step(nowMs, k) {
		const dt = this.last ? Math.min(0.1, Math.max(0.001, (nowMs - this.last) / 1000)) : 0.016;
		this.last = nowMs;
		this.want = gazeWant(this.want, k);
		this.look += (this.want - this.look) * (1 - Math.exp(-dt / 0.07));
		if (Math.abs(this.want - this.look) < 0.004) this.look = this.want;
		return this.look;
	}
	settling() { return Math.abs(this.want - this.look) >= 0.004; }
}

function idleRate(f) {
	if (f.rest < CARET_LIVELY) return 'raf';
	if (f.rest < f.caretRestsMs) return '30';
	return 'idle';
}

// ---- 1. Slime (Firm SDF + Smooth-Min + Marching Squares) -----------------------------

const SLIME_BREATHES = 60000;
const SLIME_STEP = 1 / 240;
const SLIME_FIRM_DEFAULT = 0.68;

function catmull(v, u) {
	const x = u * 3;
	const i = Math.min(Math.floor(x), 2);
	const t = x - i;
	const at = (k) => v[clamp(k, 0, 3)];
	const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
	return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

function roundBoxSdf(x, y, hx, hy, rc) {
	rc = Math.min(rc, Math.min(hx, hy));
	const qx = Math.abs(x) - hx + rc;
	const qy = Math.abs(y) - hy + rc;
	return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rc;
}

function smin(a, b, k) {
	const h = clamp01(0.5 + (0.5 * (b - a)) / k);
	return b + (a - b) * h - k * h * (1 - h);
}

class SlimeCaret {
	constructor() { this.reset(); }
	reset() {
		this.m = 0; this.vm = 0; this.j = 0; this.vj = 0; this.t = 0; this.vt = 0;
		this.sx = 1; this.vx = 0; this.sy = 1; this.vy = 0;
		this.ax = 0; this.ay = 0; this.avx = 0; this.avy = 0;
		this.bx = 0; this.by = 0; this.bvx = 0; this.bvy = 0;
		this.last = 0; this.prev = null; this.placed = false; this.flying = false; this.kicked = 0;
	}
	shift(dy) {
		if (this.prev) this.prev.y += dy;
	}
	tint(dark) { return hexCol(dark ? '#59f939' : '#2f9a1c'); }
	moved(prev, cur, firm, suppressJump = false) {
		const dx = cur.x - prev.x, dy = cur.y - prev.y;
		const dist = Math.hypot(dx, dy);
		if (dist < 0.2) return;
		const dir = dx < 0 ? -1 : 1;
		const h = cur.h;
		const kick = lerp(1.0, 0.42, firm);
		if (!suppressJump && (Math.abs(dy) > h * 0.6 || dist > h * 2.5)) {
			this.flying = true;
			this.vy += 2.5 * kick; this.vx -= 1.5 * kick;
			this.vm += dir * 110 * kick; this.vj += dir * 130 * kick; this.vt += dir * 160 * kick;
			this.ax -= dx; this.ay -= dy; this.bx -= dx; this.by -= dy;
			return;
		}
		this.vm += dir * 45 * kick; this.vj += dir * 60 * kick; this.vt += dir * 80 * kick;
		this.sx = Math.min(lerp(1.35, 1.14, firm), this.sx + 0.16 * kick);
		this.sy = Math.max(lerp(0.70, 0.88, firm), this.sy - 0.10 * kick);
	}
	step(nowMs, dt, idle, w, firm) {
		const idleAmp = lerp(1.0, 0.35, firm);
		const drive = idle * idleAmp * w * (0.13 * Math.sin(nowMs * 0.0057) + 0.05 * Math.sin(nowMs * 0.0093 + 1));
		const breathe = 1 + idle * idleAmp * 0.03 * Math.sin(nowMs * 0.0057 + 1);
		const wm = lerp(20, 36, firm);
		const zm = lerp(0.20, 0.56, firm);
		const wj = lerp(24, 40, firm);
		const wt = lerp(30, 48, firm);
		const zt = lerp(0.16, 0.52, firm);
		const ws = lerp(26, 44, firm);
		const zs = lerp(0.20, 0.58, firm);
		const wf = lerp(24, 42, firm);
		const wb = lerp(21, 37, firm);
		const zf = lerp(0.80, 0.96, firm);
		for (let left = Math.min(dt, 0.05); left > 1e-6;) {
			const h = Math.min(SLIME_STEP, left);
			left -= h;
			this.vm += (-wm * wm * (this.m - drive) - 2 * zm * wm * this.vm) * h; this.m += this.vm * h;
			this.vj += (-wj * wj * (this.j - this.m) - 2 * zt * wj * this.vj) * h; this.j += this.vj * h;
			this.vt += (-wt * wt * (this.t - this.j) - 2 * zt * wt * this.vt) * h; this.t += this.vt * h;
			this.vx += (-ws * ws * (this.sx - 1) - 2 * zs * ws * this.vx) * h; this.sx += this.vx * h;
			this.vy += (-ws * ws * (this.sy - breathe) - 2 * zs * ws * this.vy) * h; this.sy += this.vy * h;
			this.avx += (-wf * wf * this.ax - 2 * zf * wf * this.avx) * h; this.ax += this.avx * h;
			this.avy += (-wf * wf * this.ay - 2 * zf * wf * this.avy) * h; this.ay += this.avy * h;
			this.bvx += (-wb * wb * (this.bx - this.ax) - 2 * zf * wb * this.bvx) * h; this.bx += this.bvx * h;
			this.bvy += (-wb * wb * (this.by - this.ay) - 2 * zf * wb * this.bvy) * h; this.by += this.bvy * h;
		}
	}
	buildJelly(fx, fy, W, H, firm) {
		const hh = H * this.sy;
		const ws = clamp(this.sx * Math.sqrt(1 / Math.max(this.sy, 0.35)), lerp(0.75, 0.90, firm), lerp(1.60, 1.22, firm));
		const lim = W * lerp(1.10, 0.48, firm);
		const j = {
			fx: fx + this.ax, fy: fy + this.ay, hh, hw: (W * ws) / 2,
			bulge: clamp((1 - this.sy) * W * lerp(0.70, 0.32, firm), -W * lerp(0.30, 0.14, firm), W * lerp(0.45, 0.20, firm)),
			sway: [0, clamp(this.m, -lim, lim), clamp(this.j, -lim, lim), clamp(this.t, -lim, lim)],
			k: Math.max(1.8, H * lerp(0.18, 0.10, firm)),
			rb: 0, rt: 0, travel: false, a: null, b: null, ra: 0, rbk: 0, neck: 0, thw: 0, thh: 0,
		};
		j.rb = Math.min(2.5, j.hw * 0.5);
		j.rt = Math.min(j.hw * 0.85, hh * 0.3);
		let vx = this.bx - this.ax, vy = this.by - this.ay;
		let d = Math.hypot(vx, vy);
		const maxL = lerp(1.70, 0.95, firm) * H;
		if (d > maxL) { vx = (vx * maxL) / d; vy = (vy * maxL) / d; d = maxL; }
		if (d > 1) {
			const tail = clamp(1 / (1 + d / (2.5 * H)), 0.5, 1);
			j.travel = true;
			j.a = { x: j.fx + catmull(j.sway, 0.5), y: j.fy - hh / 2 };
			j.b = { x: j.a.x + vx, y: j.a.y + vy };
			j.thw = j.hw * tail; j.thh = (hh / 2) * tail;
			j.ra = Math.min(j.hw, hh / 2) * 0.95;
			j.rbk = Math.min(j.thw, j.thh) * 0.9;
			j.neck = clamp(d / (d + 2 * H), 0, 0.5);
		}
		return j;
	}
	fieldAt(j, x, y) {
		const u = clamp((j.fy - y) / j.hh, 0, 1);
		const cx = j.fx + catmull(j.sway, u);
		const hw = j.hw + j.bulge * Math.sin(Math.PI * u);
		const rc = y < j.fy - j.hh / 2 ? j.rt : j.rb;
		const d = roundBoxSdf(x - cx, y - (j.fy - j.hh / 2), hw, j.hh / 2, rc);
		if (!j.travel) return d;
		const drop = roundBoxSdf(x - j.b.x, y - j.b.y, j.thw, j.thh, Math.min(j.thw, j.thh) * 0.7);
		const ex = j.b.x - j.a.x, ey = j.b.y - j.a.y;
		const t = clamp(((x - j.a.x) * ex + (y - j.a.y) * ey) / (ex * ex + ey * ey), 0, 1);
		const rr = (j.ra + (j.rbk - j.ra) * t) * (1 - j.neck * Math.sin(Math.PI * t));
		const strand = Math.hypot(x - j.a.x - ex * t, y - j.a.y - ey * t) - Math.max(rr, 0.8);
		return smin(d, smin(strand, drop, j.k), j.k);
	}
	traceOutline(j) {
		const st = 1.0;
		const m = j.hw + Math.abs(j.bulge) + 4;
		let x0 = j.fx - m - Math.abs(j.sway[3]) - 2, x1 = j.fx + m + Math.abs(j.sway[3]) + 2;
		let y0 = j.fy - j.hh - 4, y1 = j.fy + 4;
		if (j.travel) {
			x0 = Math.min(x0, j.b.x - j.thw - 4); x1 = Math.max(x1, j.b.x + j.thw + 4);
			y0 = Math.min(y0, j.b.y - j.thh - 4); y1 = Math.max(y1, j.b.y + j.thh + 4);
		}
		const nx = Math.floor((x1 - x0) / st) + 1, ny = Math.floor((y1 - y0) / st) + 1;
		if (nx < 2 || ny < 2 || nx * ny > 120000) return null;
		const w = nx + 1;
		const g = new Float64Array(w * (ny + 1));
		for (let yi = 0; yi <= ny; yi++) {
			const py = y0 + yi * st;
			for (let xi = 0; xi <= nx; xi++) {
				g[yi * w + xi] = this.fieldAt(j, x0 + xi * st, py);
			}
		}
		const point = (key) => {
			const n = key >> 1, down = (key & 1) === 1;
			const xi = n % w, yi = Math.floor(n / w);
			const a = g[n], b = down ? g[n + w] : g[n + 1];
			const t = a / (a - b);
			return down ? [x0 + xi * st, y0 + (yi + t) * st] : [x0 + (xi + t) * st, y0 + yi * st];
		};
		const adj = new Map();
		const link = (a, b) => {
			let la = adj.get(a); if (!la) { la = []; adj.set(a, la); } la.push(b);
			let lb = adj.get(b); if (!lb) { lb = []; adj.set(b, lb); } lb.push(a);
		};
		for (let yi = 0; yi < ny; yi++) {
			for (let xi = 0; xi < nx; xi++) {
				const n = yi * w + xi;
				let c = 0;
				if (g[n] < 0) c |= 1;
				if (g[n + 1] < 0) c |= 2;
				if (g[n + w + 1] < 0) c |= 4;
				if (g[n + w] < 0) c |= 8;
				if (c === 0 || c === 15) continue;
				const top = 2 * n, bottom = 2 * (n + w), left = 2 * n + 1, right = 2 * (n + 1) + 1;
				const mid = (g[n] + g[n + 1] + g[n + w] + g[n + w + 1]) / 4 < 0;
				if (c === 1 || c === 14) link(left, top);
				else if (c === 2 || c === 13) link(top, right);
				else if (c === 3 || c === 12) link(left, right);
				else if (c === 4 || c === 11) link(right, bottom);
				else if (c === 6 || c === 9) link(top, bottom);
				else if (c === 7 || c === 8) link(left, bottom);
				else if (c === 5) { if (mid) { link(top, right); link(bottom, left); } else { link(left, top); link(right, bottom); } }
				else if (c === 10) { if (mid) { link(left, top); link(right, bottom); } else { link(top, right); link(bottom, left); } }
			}
		}
		const seen = new Set();
		const loops = [];
		for (const start of adj.keys()) {
			if (seen.has(start)) continue;
			const loop = [];
			let prev = -1, cur = start;
			while (!seen.has(cur)) {
				seen.add(cur);
				loop.push(point(cur));
				const nbrs = adj.get(cur);
				let next = -1;
				for (const q of nbrs) { if (q !== prev && !seen.has(q)) { next = q; break; } }
				if (next < 0) break;
				prev = cur; cur = next;
			}
			if (loop.length >= 4) loops.push(loop);
		}
		if (!loops.length) return null;
		let minY = Infinity, maxY = -Infinity;
		for (const lp of loops) for (const p of lp) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
		const traceFn = (ctx) => {
			ctx.beginPath();
			for (const loop of loops) {
				const n = loop.length;
				const m0x = (loop[n - 1][0] + loop[0][0]) / 2, m0y = (loop[n - 1][1] + loop[0][1]) / 2;
				ctx.moveTo(m0x, m0y);
				for (let i = 0; i < n; i++) {
					const q = loop[i], nxPt = loop[(i + 1) % n];
					ctx.quadraticCurveTo(q[0], q[1], (q[0] + nxPt[0]) / 2, (q[1] + nxPt[1]) / 2);
				}
				ctx.closePath();
			}
		};
		return { traceFn, box: { x: x0, y: minY, w: x1 - x0, h: Math.max(1, maxY - minY) } };
	}
	updatePhysics(nowMs, f, suppressJump = false) {
		const r = f.r;
		const firm = clamp01(f.firmness ?? SLIME_FIRM_DEFAULT);
		if (!this.placed) {
			this.prev = { ...r }; this.last = nowMs; this.placed = true; this.kicked = nowMs;
		} else if (r.x !== this.prev.x || r.y !== this.prev.y || r.h !== this.prev.h) {
			this.moved(this.prev, r, firm, suppressJump);
			this.prev = { ...r }; this.kicked = nowMs;
		}
		const dt = Math.max(0, (nowMs - this.last) / 1000);
		this.last = nowMs;
		const W = Math.max(f.cw || 0, 7), H = r.h;
		if (this.flying || nowMs - this.kicked < SLIME_BREATHES) {
			this.step(nowMs, dt, 1, W, firm);
		}
		if (this.flying && Math.hypot(this.ax, this.ay) < 0.25 * H) {
			this.flying = false;
			this.vy -= lerp(11, 4.5, firm);
			this.vx += lerp(8, 3.2, firm);
		}
		return { W, H, firm };
	}
	paint(ctx, nowMs, f, st, colOverride = null) {
		const r = f.r;
		const col = colOverride || this.tint(f.dark);
		const j = this.buildJelly(r.x + st.W / 2, r.y + st.H, st.W, st.H, st.firm);
		const out = this.traceOutline(j);
		if (out) {
			styledDraw(ctx, f, boxOf(f), () => {
				glassPath(ctx, out.traceFn, out.box, col, f.dark);
				if (j.hw >= 3 && j.hh >= 8) {
					ctx.save();
					ctx.beginPath();
					const gazeSide = f.gaze ?? 1;
					for (let i = 0; i <= 8; i++) {
						const u = 0.42 + (0.42 * i) / 8;
						const hw = j.hw + j.bulge * Math.sin(Math.PI * u);
						const gx = j.fx + catmull(j.sway, u) + gazeSide * hw * 0.5;
						const gy = j.fy - j.hh * u;
						if (i === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
					}
					ctx.lineCap = 'round';
					ctx.lineWidth = 1.4;
					ctx.strokeStyle = cssCol(rgbaCol(255, 255, 255, f.dark ? 0.55 : 0.8));
					ctx.stroke();
					ctx.restore();
				}
			});
		}
		const rest = nowMs - this.kicked;
		if (this.flying || rest < CARET_LIVELY) return 'raf';
		if (rest < SLIME_BREATHES) return '30';
		return 'idle';
	}
	draw(ctx, nowMs, f) {
		const st = this.updatePhysics(nowMs, f, false);
		return this.paint(ctx, nowMs, f, st);
	}
}

// ---- 2. Back-man (caretfx_delete.go) -------------------------------------------------

const BM_CHOMP = 140, BM_GULP = 220, BM_SQUINT = 420, BM_GROW = 0.18;
const BM_HZ = 6, BM_DAMP = 0.62, BM_KICK = 26, BM_MAX = 0.6, BM_SLIDE = 70, BM_GULP_AT = 0.6, BM_BIG_CHEW = 1.5;

function bmBite(tn, tk, big) {
	let ch = BM_CHOMP, gulp = BM_GULP, grow = BM_GROW, sq = BM_SQUINT;
	if (big) { ch *= BM_BIG_CHEW; gulp *= 1.4; grow *= 1.9; sq *= 1.4; }
	const end = Math.ceil((tk + 0.4 * ch) / ch) * ch;
	let open = 0;
	if (tn >= 0 && tn < end) open = Math.sin((Math.PI * (tn % ch)) / ch);
	const from = tn - (end - ch) - BM_GULP_AT * ch;
	const g = from / gulp, q = from / sq;
	const hump = (v, a, b) => (v <= a || v >= b ? 0 : Math.sin((Math.PI * (v - a)) / (b - a)));
	let squint = 0;
	if (q > 0 && q < 1) {
		if (q < 0.2) squint = smoothstep(q / 0.2);
		else if (q < 0.7) squint = 1;
		else squint = smoothstep((1 - q) / 0.3);
	}
	return { open, front: grow * hump(g, 0, 0.55), back: grow * hump(g, 0.35, 1), squint, end, done: g >= 1 && q >= 1 };
}

class BackmanCaret {
	constructor() { this.reset(); }
	reset() {
		this.t0 = 0; this.has = false; this.c0 = 0; this.t = 0; this.big = false;
		this.dir = 1; this.bend = 0; this.v = 0; this.at = 0; this.eye = 0; this.shut = false;
		this.meal = []; this.lastShape = [];
	}
	shift(dy) { for (const m of this.meal) m.cy += dy; }
	tint(dark) { return cursorColor(dark); }
	spring(dtMs) {
		const dt = Math.max(0, Math.min(dtMs / 1000, 2));
		const steps = Math.max(1, Math.ceil(dt * 480));
		const h = dt / steps;
		const w = 2 * Math.PI * BM_HZ;
		for (let i = 0; i < steps; i++) {
			this.v += (-w * w * this.bend - 2 * BM_DAMP * w * this.v) * h;
			this.bend += this.v * h;
			if (Math.abs(this.bend) > BM_MAX) {
				this.bend = Math.sign(this.bend) * BM_MAX;
				if (this.v * this.bend > 0) this.v = 0;
			}
		}
	}
	key(ctx, f, k, tn) {
		const big = k.erased > 1;
		const dir = k.dir || -1;
		let kk = dir * BM_KICK;
		if (big) kk *= 1.6;
		if (this.has) {
			this.spring(tn - this.at);
			for (const m of this.meal) m.t1 = Math.min(m.t1, tn);
			if (big || tn - this.c0 >= bmBite(0, this.t - this.c0, big).end) { this.c0 = tn; this.big = big; }
			this.t = tn; this.at = Math.max(this.at, tn); this.v += kk;
		} else {
			this.has = true; this.c0 = tn; this.t = tn; this.big = big;
			this.bend = 0; this.v = kk; this.at = tn; this.eye = 0; this.shut = false; this.meal = [];
		}
		this.dir = dir;
		let ch = BM_CHOMP;
		if (big) ch *= BM_BIG_CHEW;
		const t1 = this.c0 + Math.ceil((tn - this.c0 + 0.4 * ch) / ch) * ch;
		const size = textSize(f);
		const cy = f.r.y + f.r.h / 2;
		for (const l of goneLetters(ctx, f, k)) {
			this.meal.push({ ch: l.ch, cx: l.x + l.w / 2, cy, size, t0: tn, t1 });
		}
	}
	traceOutline(ctx, box, bt) {
		const w = box.w, h = box.h;
		const jaw = 0.36 * bt.open, depth = 0.78 * bt.open;
		const ps = [
			[0, 0, false], [1, 0, true], [1, 0.5 - jaw, true], [1 - depth, 0.5, true],
			[1, 0.5 + jaw, true], [1, 1, true], [0, 1, false], [0, 0.5, false],
		];
		const fdir = this.dir < 0 ? -1 : 1;
		const xy = ps.map(([qx, qy, front]) => {
			const mid = 1 - Math.abs(2 * qy - 1);
			const sx = fdir < 0 ? 1 - qx : qx;
			const grow = front ? fdir * bt.front : -fdir * bt.back;
			const X = sx + (this.bend + grow) * mid;
			return [box.x + X * w, box.y + qy * h];
		});
		this.lastShape = xy;
		const c = boxRadius(w, h), jawPx = jaw * h;
		const rad = [c, c, Math.min(0.24 * w, 0.5 * jawPx), Math.min(0.14 * w, 0.3 * jawPx), Math.min(0.24 * w, 0.5 * jawPx), c, c, 0];
		const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
		const unit = (a, b) => { const d = dist(a, b); return d === 0 ? [0, 0] : [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
		ctx.beginPath();
		ctx.moveTo((xy[0][0] + xy[1][0]) / 2, (xy[0][1] + xy[1][1]) / 2);
		for (let k = 1; k <= 8; k++) {
			const i = k % 8;
			const p0 = xy[(i + 7) % 8], p = xy[i], n = xy[(i + 1) % 8];
			const d = Math.min(rad[i], Math.min(dist(p0, p), dist(n, p)) / 2);
			if (d < 0.05) { ctx.lineTo(p[0], p[1]); continue; }
			const u1 = unit(p, p0), u2 = unit(p, n);
			ctx.lineTo(p[0] + u1[0] * d, p[1] + u1[1] * d);
			ctx.quadraticCurveTo(p[0], p[1], p[0] + u2[0] * d, p[1] + u2[1] * d);
		}
		ctx.closePath();
	}
	drawEye(ctx, f, box) {
		const w = box.w, h = box.h, fd = this.dir < 0 ? -1 : 1;
		const size = Math.min(0.6 * w, 0.24 * h);
		const cy = 0.05 * h + size / 2;
		let cx = fd < 0 ? w - 0.7 * w + size / 2 : 0.7 * w - size / 2;
		cx += this.bend * w * (1 - Math.abs((2 * cy) / h - 1));
		const ox = box.x, oy = box.y, s = this.eye, hole = f.bg;
		if (s >= 0.55) {
			const R = size / 2, a = 0.3 * size, t = Math.max(1, 0.22 * size);
			ctx.beginPath();
			ctx.moveTo(ox + cx - R, oy + cy + a);
			ctx.lineTo(ox + cx, oy + cy - a);
			ctx.lineTo(ox + cx + R, oy + cy + a);
			ctx.lineTo(ox + cx + R, oy + cy + a + t);
			ctx.lineTo(ox + cx, oy + cy - a + t);
			ctx.lineTo(ox + cx - R, oy + cy + a + t);
			ctx.closePath();
			ctx.fillStyle = cssCol(hole);
			ctx.fill();
			return;
		}
		const hh = (size * (1 - (0.75 * s) / 0.55)) / 2;
		fillRectR(ctx, ox + cx - size / 2, oy + cy - hh, size, 2 * hh, hole, 1);
		if (s < 0.25) {
			const g = Math.max(1, 0.28 * size), inset = 0.16 * size;
			const gx = fd < 0 ? cx - size / 2 + inset : cx + size / 2 - inset - g;
			fillRectR(ctx, ox + gx, oy + cy - size / 2 + inset, g, g, withAlpha(WHITE, 0.95), 0);
		}
	}
	stepAndDraw(ctx, nowMs, f, col, box, drawRest = true) {
		if (!this.t0) this.t0 = nowMs;
		const tn = nowMs - this.t0;
		const bt = bmBite(Math.max(0, tn - this.c0), this.t - this.c0, this.big);
		if (bt.squint >= 0.55) this.shut = true;
		const target = this.shut ? 1 : bt.squint;
		const tau = target > this.eye ? 30 : 80;
		this.eye = target + (this.eye - target) * Math.exp(-Math.max(0, tn - this.at) / tau);
		if (Math.abs(this.eye - target) < 0.005) this.eye = target;
		this.spring(tn - this.at);
		this.at = tn;
		this.meal = this.meal.filter((m) => tn < m.t1);
		if (bt.done && Math.abs(this.bend) < 0.004 && Math.abs(this.v) < 0.05 && this.meal.length === 0) {
			this.has = false; this.shut = false;
			if (drawRest) {
				styledDraw(ctx, f, box, () => {
					glassPath(ctx, restBodyTrace(f, box), box, col, f.dark);
					glassGloss(ctx, box, f.dark, 1, f.gaze ?? this.dir);
				});
				return 'idle';
			}
			return 'done';
		}
		this.traceOutline(ctx, box, bt);
		const textCol = f.theme?.text || (f.dark ? WHITE : BLACK);
		for (const m of this.meal) {
			const u = clamp01((tn - m.t0) / Math.max(1, Math.min(m.t1 - m.t0, BM_SLIDE)));
			const e = 1 - (1 - u) * (1 - u);
			const [mx, my] = this.lastShape[3];
			glyphAt(ctx, m.ch, m.cx + (mx - m.cx) * e, m.cy + (my - m.cy) * e, m.size, textCol, false, 0, Math.max(0.05, 1 - 0.8 * e), f.fontFamily);
		}
		styledDraw(ctx, f, box, () => glassPath(ctx, (c) => this.traceOutline(c, box, bt), box, col, f.dark));
		this.drawEye(ctx, f, box);
		return idleRate(f) === 'idle' && !this.has ? 'idle' : 'raf';
	}
	draw(ctx, nowMs, f, k) {
		if (k.wrote > 0 && k.erased === 0) this.dir = 1;
		if (!this.t0) this.t0 = nowMs;
		const tn = nowMs - this.t0;
		const box = boxOf(f);
		const col = this.tint(f.dark);
		if (k.erased > 0 && k.gone) this.key(ctx, f, k, tn);
		if (!this.has) {
			styledDraw(ctx, f, box, () => {
				glassPath(ctx, restBodyTrace(f, box), box, col, f.dark);
				glassGloss(ctx, box, f.dark, 1, f.gaze ?? this.dir);
			});
			return 'idle';
		}
		return this.stepAndDraw(ctx, nowMs, f, col, box, true);
	}
}

// ---- 3. Slime-Man (Unified Firm Slime + Back-man Eater) ------------------------------

class SlimeManCaret {
	constructor() {
		this.slime = new SlimeCaret();
		this.eater = new BackmanCaret();
	}
	reset() {
		this.slime.reset();
		this.eater.reset();
	}
	shift(dy) {
		this.slime.shift(dy);
		this.eater.shift(dy);
	}
	tint(dark) {
		return this.slime.tint(dark);
	}
	draw(ctx, nowMs, f, k) {
		const col = this.tint(f.dark);
		const erasing = k.erased > 0;
		const st = this.slime.updatePhysics(nowMs, f, this.eater.has || erasing);
		if (erasing && k.gone) {
			if (!this.eater.t0) this.eater.t0 = nowMs;
			this.eater.key(ctx, f, k, nowMs - this.eater.t0);
			const kick = lerp(1.0, 0.45, st.firm);
			this.slime.sx = Math.min(1.18, this.slime.sx + 0.06 * kick);
			this.slime.sy = Math.max(0.86, this.slime.sy - 0.04 * kick);
		} else if (k.wrote > 0 && !erasing) {
			this.eater.dir = 1;
		}
		if (this.eater.has) {
			const baseBox = boxOf(f);
			const chompBox = {
				x: baseBox.x + this.slime.ax * 0.35,
				y: baseBox.y + this.slime.ay * 0.35,
				w: baseBox.w,
				h: baseBox.h,
			};
			const rate = this.eater.stepAndDraw(ctx, nowMs, f, col, chompBox, false);
			if (rate !== 'done') return rate;
			// Chomp just finished: settle seamlessly back into firm slime with a subtle gulp
			this.slime.vy -= lerp(4.8, 2.0, st.firm);
			this.slime.vx += lerp(3.2, 1.4, st.firm);
			this.slime.kicked = nowMs;
		}
		return this.slime.paint(ctx, nowMs, f, st, col);
	}
}

// ---- Glyph Measurement & Letter Bounce ------------------------------------------------

function glyphFont(f, gl) { return gl.font || `400 ${gl.size}px ${f.fontFamily || 'system-ui, sans-serif'}`; }
// Where a font's baseline sits below the top of its text box, measured by the DOM itself: a zero-size inline-block
// sits on the baseline. Canvas font metrics can't be trusted for this (they may come from another font in the
// stack), and a letter drawn even a pixel off from the one it replaces is seen to jump.
const BASELINES = new Map();
function domBaseline(font) {
	let v = BASELINES.get(font);
	if (v !== undefined) return v;
	const box = document.createElement('div');
	box.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden;white-space:nowrap;line-height:normal';
	box.style.font = font;
	const text = document.createElement('span');
	text.textContent = 'Hg';
	const mark = document.createElement('span');
	mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
	box.append(text, mark);
	document.body.appendChild(box);
	v = mark.getBoundingClientRect().top - text.getBoundingClientRect().top;
	box.remove();
	if (!Number.isFinite(v)) v = 0;
	if (BASELINES.size > 64) BASELINES.clear();
	BASELINES.set(font, v);
	return v;
}
// a letter exactly where the DOM draws it, moved by dx, dy and scaled sx, sy about the middle of its baseline
function paintGlyph(ctx, f, gl, dx, dy, fill, alpha = 1, sx = 1, sy = 1) {
	const font = glyphFont(f, gl);
	const base = gl.r.y + domBaseline(font);
	ctx.save();
	ctx.font = font;
	ctx.fillStyle = fill;
	ctx.globalAlpha *= alpha;
	ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
	if (sx === 1 && sy === 1) ctx.fillText(gl.ch, gl.r.x + dx, base + dy);
	else {
		const cx = gl.r.x + gl.r.w / 2;
		ctx.translate(cx + dx, base + dy);
		ctx.scale(sx, sy);
		ctx.fillText(gl.ch, gl.r.x - cx, 0);
	}
	ctx.restore();
}
// the real letter goes while it is drawn moved (on a tile, where there is no range, it is painted over)
function hideGlyph(ctx, f, gl, hideRanges) {
	if (hideRanges && gl.range) hideRanges.push(gl.range);
	else fillRectR(ctx, gl.r.x - 0.5, gl.r.y - 0.5, gl.r.w + 1, gl.r.h + 1, f.bg, 0);
}

// ---- Letter bounce (the pastel style of typing-animations' zig/src/main.zig) --------
//
// A modifier for every caret that leaves the letters to the DOM (not Wind or Jelly Line, which move letters
// themselves). The letter just typed stamps in: a quick drop, stretched, then it lands, squashes and wobbles back to
// shape. A small jolt runs back along the line from it, bigger as typing speeds up, and a delete jolts it too. A letter
// is handed to the canvas only while it moves, drawn on the baseline the DOM measures, so it is given back exactly
// where it was. Offsets count letters back from the caret, so they follow the line as you type.
const BOUNCE_FALL = 0.05, BOUNCE_POP = 0.55, BOUNCE_WAVE = 0.55;
// the jolt is 2.5× the sample's: its ratios were set on 56 px type, and at a note's size it stayed under a pixel
const BOUNCE_JOLT = 2.5;

class LetterBounce {
	constructor() { this.reset(); }
	reset() { this.stamps = []; this.waves = []; this.last = 0; this.combo = 0; this.lastType = -1e9; this.prev = null; }
	alive() { return this.stamps.length > 0 || this.waves.length > 0; }
	shift(dy) { if (this.prev) this.prev.y += dy; }
	waveDy(off) {
		let dy = 0;
		for (const w of this.waves) {
			const d = Math.abs(off - w.off);
			if (d > 16) continue;
			const tt = w.t - d * 0.016;
			if (tt <= 0) continue;
			dy -= w.amp * Math.exp(-d * 0.2) * Math.exp(-tt * 11) * Math.sin(tt * 36);
		}
		return dy;
	}
	draw(ctx, nowMs, f, k, hideRanges) {
		const dt = this.last ? clamp((nowMs - this.last) / 1000, 0, 0.05) : 0.016;
		this.last = nowMs;
		const u = f.r.h / 68, was = this.prev;
		this.prev = { x: f.r.x, y: f.r.y };
		if (k.wrote > 0) {
			const runes = Array.from(k.typed || '');
			if (runes.includes('\n') || k.wrote > 3) { this.stamps = []; this.waves = []; }
			else {
				for (const s of this.stamps) s.off -= k.wrote;
				for (const w of this.waves) w.off -= k.wrote;
				this.combo = nowMs - this.lastType < 260 ? this.combo + 1 : 1;
				this.lastType = nowMs;
				const c = runes[runes.length - 1] || ' ';
				if (!/\s/.test(c)) {
					if (this.stamps.length >= 24) this.stamps.shift();
					this.stamps.push({ off: -1, t: 0 });
				}
				if (this.waves.length >= 6) this.waves.shift();
				this.waves.push({ off: -1, t: 0, amp: (c === ' ' ? 2.5 : 4 + Math.min(this.combo, 12) * 0.15) * u * BOUNCE_JOLT });
			}
		} else if (k.erased > 0) {
			if (k.dir < 0) {
				for (const s of this.stamps) s.off += k.erased;
				for (const w of this.waves) w.off += k.erased;
				this.stamps = this.stamps.filter((s) => s.off < 0);
			}
			if (this.waves.length >= 6) this.waves.shift();
			this.waves.push({ off: -1, t: 0, amp: 5 * u * BOUNCE_JOLT });
			this.combo = 0;
		} else if (was && !k.edited && (Math.abs(f.r.x - was.x) > 1 || Math.abs(f.r.y - was.y) > 1)) {
			this.stamps = []; this.waves = [];
		}
		for (const s of this.stamps) s.t += dt;
		for (const w of this.waves) w.t += dt;
		this.stamps = this.stamps.filter((s) => s.t < BOUNCE_POP);
		this.waves = this.waves.filter((w) => w.t < BOUNCE_WAVE);
		if (!this.alive() || !f.near) return false;
		for (const gl of f.near(20)) {
			const st = this.stamps.find((s) => s.off === gl.off);
			const dy = this.waves.length ? this.waveDy(gl.off) : 0;
			if (!st && Math.abs(dy) < 0.05) continue;
			let sx = 1, sy = 1, py = 0;
			if (st) {
				if (st.t < BOUNCE_FALL) {
					const kf = st.t / BOUNCE_FALL;
					py = -16 * u * (1 - kf) * (1 - kf); sx = 0.88; sy = 1.14;
				} else {
					const t = st.t - BOUNCE_FALL, e = Math.exp(-12 * t) * Math.cos(30 * t);
					sy = 1 - 0.24 * e; sx = 1 + 0.18 * e;
				}
			}
			hideGlyph(ctx, f, gl, hideRanges);
			const fill = gl.color || cssCol(f.theme?.text || (f.dark ? WHITE : BLACK));
			paintGlyph(ctx, f, gl, 0, py + dy, fill, 1, sx, sy);
		}
		return true;
	}
}

// ---- Caret Registry ------------------------------------------------------------------

const CARET_SPECS = [
	{ name: 'SlimeMan', label: 'Slime-Man', tag: 'Firm + Eater', make: () => new SlimeManCaret() },
	{ name: 'Slime', tag: 'Firm SDF', make: () => new SlimeCaret() },
	{ name: 'Back-man', tag: 'Eater', make: () => new BackmanCaret() },
];

function findCaretSpec(name) {
	const target = String(name || '').toLowerCase();
	return CARET_SPECS.find((s) => s.name.toLowerCase() === target || (s.label && s.label.toLowerCase() === target)) || CARET_SPECS[0];
}

// ---- Thymer DOM Text, Style & Color Reading ------------------------------------------

const lineDivOf = (row) => (row instanceof HTMLElement ? row.querySelector(':scope > .line-div, :scope > .cfx2-line') || row.querySelector('.line-div, .cfx2-line') : null);
const rowByGuid = (guid) => (guid ? document.querySelector(`.listitem[data-guid="${CSS.escape(guid)}"], .cfx2-row[data-guid="${CSS.escape(guid)}"]`) : null);

class LineText {
	constructor(row) {
		this.row = row;
		this.guid = row.getAttribute('data-guid') || '';
		this.el = lineDivOf(row);
		this.nodes = [];
		this.starts = [];
		let text = '';
		if (this.el) {
			const walk = document.createTreeWalker(this.el, NodeFilter.SHOW_TEXT);
			for (let n = walk.nextNode(); n; n = walk.nextNode()) {
				this.nodes.push(n);
				this.starts.push(text.length);
				text += n.data;
			}
		}
		this.text = text;
	}
	indexOf(node, off) {
		if (!this.el || !node || !this.el.contains(node)) return -1;
		try {
			const r = document.createRange();
			r.setStart(this.el, 0);
			r.setEnd(node, off);
			return r.toString().length;
		} catch (e) { return -1; }
	}
	indexAt(x, y) {
		let range = null;
		try {
			if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(x, y);
			else if (document.caretPositionFromPoint) {
				const pos = document.caretPositionFromPoint(x, y);
				if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); }
			}
		} catch (e) { return -1; }
		return range ? this.indexOf(range.startContainer, range.startOffset) : -1;
	}
	rects(i, j) {
		const out = [];
		for (let k = 0; k < this.nodes.length; k++) {
			const node = this.nodes[k], from = this.starts[k];
			const a = Math.max(i, from), b = Math.min(j, from + node.data.length);
			if (b <= a) continue;
			const r = document.createRange();
			r.setStart(node, a - from);
			r.setEnd(node, b - from);
			for (const c of r.getClientRects()) {
				if (c.width > 0.5 && c.height > 0.5) out.push({ x: c.left, y: c.top, w: c.width, h: c.height });
			}
		}
		return out;
	}
	charRange(i, len = 1) {
		let k = this.nodes.length - 1;
		while (k > 0 && this.starts[k] > i) k--;
		if (k < 0) return null;
		const node = this.nodes[k], off = i - this.starts[k];
		if (off < 0 || off + len > node.data.length) return null;
		const r = document.createRange();
		r.setStart(node, off);
		r.setEnd(node, off + len);
		return r;
	}
	charRect(i, n = 1) { return this.rects(i, i + n)[0] || null; }
	styleHost(i) {
		let k = this.nodes.length - 1;
		while (k > 0 && this.starts[k] > i) k--;
		return k >= 0 ? this.nodes[k].parentElement : this.el;
	}
}

let _pxCtx = null;
const pxCtx = () => _pxCtx || (_pxCtx = document.createElement('canvas').getContext('2d', { willReadFrequently: true }));

function parseCssCol(str) {
	if (!str || str === 'transparent') return null;
	const c = pxCtx();
	c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
	c.clearRect(0, 0, 1, 1);
	c.fillStyle = str;
	c.fillRect(0, 0, 1, 1);
	const px = c.getImageData(0, 0, 1, 1).data;
	c.restore();
	if (px[3] === 0) return null;
	return { r: px[0], g: px[1], b: px[2], a: px[3] / 255 };
}

function isDarkTheme() {
	const h = document.documentElement.classList, b = document.body.classList;
	if (h.contains('is-dark')) return true;
	if (h.contains('is-light')) return false;
	if (h.contains('theme-dark') || b.contains('theme-dark')) return true;
	if (h.contains('theme-light') || b.contains('theme-light')) return false;
	const bg = parseCssCol(getComputedStyle(document.body).backgroundColor);
	if (bg && bg.a > 0.05) {
		return 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b < 128;
	}
	return !(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
}

const isVisiblyRendered = (el) => {
	if (!el) return false;
	const cs = getComputedStyle(el);
	return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.01;
};

function resolveBgCol(el, dark) {
	for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
		const bg = parseCssCol(getComputedStyle(n).backgroundColor);
		if (bg && bg.a >= 0.96) return { r: bg.r, g: bg.g, b: bg.b, a: 1 };
	}
	return dark ? hexCol('#19191b') : hexCol('#ffffff');
}

function charRectAt(x, y) {
	let range = null;
	try {
		if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(x, y);
		else if (document.caretPositionFromPoint) {
			const pos = document.caretPositionFromPoint(x, y);
			if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); range.collapse(true); }
		}
	} catch (e) { return null; }
	const node = range && range.startContainer;
	if (!node || node.nodeType !== 3) return null;
	const off = range.startOffset, len = node.data.length;
	const probe = (a, b) => {
		try {
			const q = document.createRange(); q.setStart(node, a); q.setEnd(node, b);
			const c = q.getClientRects()[0];
			return c && c.height > 0.5 ? { top: c.top, height: c.height, left: c.left, width: c.width } : null;
		} catch (e) { return null; }
	};
	return (off < len && probe(off, off + 1)) || (off > 0 && probe(off - 1, off)) || null;
}

function rowForCaret(caretEl, r) {
	const midY = (r.top + r.bottom) / 2;
	const inRow = (row) => {
		if (!row) return false;
		const b = row.getBoundingClientRect();
		return b.height > 0 && midY >= b.top - 2 && midY <= b.bottom + 2;
	};
	const host = caretEl.closest(LISTITEM_SEL);
	if (inRow(host)) return host;
	for (const x of [r.left + 4, r.left - 4, r.left + 24]) {
		const hit = document.elementFromPoint(x, midY);
		const row = hit && hit.closest && hit.closest(LISTITEM_SEL);
		if (inRow(row)) return row;
	}
	const ed = caretEl.closest('listview-editor, .cfx2-note') || caretEl.parentElement;
	if (ed) {
		for (const row of ed.querySelectorAll(LISTITEM_SEL)) if (inRow(row)) return row;
	}
	return null;
}

function lineTextRect(row, midY) {
	if (!(row instanceof HTMLElement)) return null;
	const line = lineDivOf(row);
	if (!(line instanceof HTMLElement)) return null;
	const lineBox = line.getBoundingClientRect();
	if (lineBox.width < 1 && lineBox.height < 1) return null;
	try {
		const range = document.createRange();
		range.selectNodeContents(line);
		const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
		if (rects.length) {
			let anchor = rects.find((r) => midY >= r.top - 1 && midY <= r.bottom + 1);
			if (!anchor) anchor = rects.reduce((a, r) => (Math.abs((r.top + r.bottom) / 2 - midY) < Math.abs((a.top + a.bottom) / 2 - midY) ? r : a));
			let top = anchor.top, bottom = anchor.bottom;
			for (const r of rects) if (Math.abs(r.top - anchor.top) <= 1.25) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); }
			if (bottom - top >= 1) return { top, height: bottom - top };
		}
	} catch (e) { /* fall through */ }
	const cs = getComputedStyle(line);
	let lh = parseFloat(cs.lineHeight);
	if (!Number.isFinite(lh) || lh <= 0) { const fs = parseFloat(cs.fontSize); lh = Number.isFinite(fs) && fs > 0 ? fs * 1.45 : 20; }
	return { top: lineBox.top + Math.max(0, (lineBox.height - lh) / 2), height: lh };
}

function caretStyleAt(line, idx) {
	let strike = false;
	if (line && line.el) {
		let node = line.styleHost(Math.max(0, Math.min(idx, Math.max(0, line.text.length - 1))));
		if (!node && idx > 0) node = line.styleHost(idx - 1);
		for (let n = node; n && n !== line.row; n = n.parentElement) {
			if (n.tagName === 'S' || n.tagName === 'DEL' || n.tagName === 'STRIKE') { strike = true; break; }
			const td = getComputedStyle(n).textDecorationLine || '';
			if (td.includes('line-through')) { strike = true; break; }
		}
	}
	let bracket = '';
	if (line && idx > 0) {
		const pairs = { ')': '(', ']': '[', '}': '{' };
		const open = [];
		const prefix = line.text.slice(0, idx);
		for (const r of prefix) {
			if (r === '(' || r === '[' || r === '{') open.push(r);
			else if (r === ')' || r === ']' || r === '}') {
				if (open.length && open[open.length - 1] === pairs[r]) open.pop();
			}
		}
		if (open.length) bracket = open[open.length - 1];
	}
	return { strike, bracket };
}

function collectNearLetters(line, idx, caretY, caretH, n) {
	if (!line || !line.el) return [];
	const text = line.text;
	const out = [];
	const styleCache = new Map();
	// Map utf-16 offsets cleanly around idx
	let start = idx;
	for (let step = 0; step < n && start > 0; step++) {
		start--;
		const code = text.charCodeAt(start);
		if (code >= 0xdc00 && code <= 0xdfff && start > 0) start--;
	}
	let end = idx;
	for (let step = 0; step < n && end < text.length; step++) {
		const code = text.charCodeAt(end);
		end += code >= 0xd800 && code <= 0xdbff ? 2 : 1;
	}
	// Count visual character offset relative to idx
	const charOffsets = [];
	let pos = start, rel = 0;
	let beforeCount = 0;
	for (let p = start; p < idx;) {
		const c = text.charCodeAt(p);
		p += c >= 0xd800 && c <= 0xdbff ? 2 : 1;
		beforeCount++;
	}
	rel = -beforeCount;
	while (pos < end) {
		const code = text.charCodeAt(pos);
		const len = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
		const ch = text.slice(pos, pos + len);
		if (ch !== ' ' && ch !== '\t' && ch !== '\n') {
			const r = line.charRect(pos, len);
			if (r && Math.abs((r.y + r.h / 2) - (caretY + caretH / 2)) <= caretH * 0.7) {
				const host = line.styleHost(pos);
				let st = styleCache.get(host);
				if (!st) {
					const cs = getComputedStyle(host);
					st = { font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, color: cs.color };
					styleCache.set(host, st);
				}
				charOffsets.push({
					ch, r, off: rel, size: r.h / 1.25,
					font: st.font, color: st.color, range: line.charRange(pos, len),
				});
			}
		}
		pos += len;
		rel++;
	}
	return charOffsets;
}

// ---- Storage Helpers -----------------------------------------------------------------

function loadChoices() {
	try { return JSON.parse(localStorage.getItem(CFX2_CHOICES_KEY) || '{}') || {}; } catch (e) { return {}; }
}

function saveChoices(patch) {
	try { localStorage.setItem(CFX2_CHOICES_KEY, JSON.stringify({ ...loadChoices(), ...patch })); } catch (e) { /* ignore */ }
}

// ---- Live Tile Demo Loop -------------------------------------------------------------

const DEMO_SEQ = ['M', 'e', 'r', 'h', 'a', 'b', 'a', '!', ' ', 'y', 'a', 'z', 'i', ' '];
const DEMO_LOOP_S = 5.6;

function demoStepState(tSec) {
	const full = DEMO_SEQ.length;
	if (tSec < 1.9) return Math.min(full, Math.floor((tSec / 1.9) * full));
	if (tSec < 2.7) return full;
	if (tSec < 3.8) return full - Math.min(5, Math.floor(((tSec - 2.7) / 1.1) * 5));
	if (tSec < 4.7) return full - 5;
	return 0;
}

class CaretDemoTile {
	constructor(spec, canvas) {
		this.spec = spec;
		this.canvas = canvas;
		this.ctx = canvas.getContext('2d');
		this.caret = spec.make();
		this.jelly = new SmearBody();
		this.gaze = new GazeTracker();
		this.t0 = 0;
		this.n = 0;
	}
	render(nowMs, dark, theme, jellyOn, firmness = SLIME_FIRM_DEFAULT, tune = null) {
		if (!this.t0) this.t0 = nowMs;
		const dpr = window.devicePixelRatio || 1;
		const cwCss = this.canvas.clientWidth || 180;
		const chCss = this.canvas.clientHeight || 82;
		const tw = Math.round(cwCss * dpr), th = Math.round(chCss * dpr);
		if (this.canvas.width !== tw || this.canvas.height !== th) {
			this.canvas.width = tw; this.canvas.height = th;
		}
		const ctx = this.ctx;
		const bg = dark ? hexCol('#24252a') : hexCol('#e9eaee');
		ctx.save();
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.fillStyle = cssCol(bg);
		ctx.fillRect(0, 0, cwCss, chCss);

		const tSec = ((nowMs - this.t0) / 1000) % DEMO_LOOP_S;
		const n = demoStepState(tSec);
		const k = { wrote: 0, edited: false, erased: 0, dir: 0, gone: '', typed: '', style: { strike: false, bracket: '' } };
		const grew = n - this.n;
		if (grew > 0 && grew <= 3) {
			k.wrote = grew; k.typed = DEMO_SEQ.slice(this.n, n).join(''); k.edited = true;
		} else if (grew < 0 && grew >= -5) {
			k.erased = -grew; k.dir = -1; k.gone = DEMO_SEQ.slice(n, this.n).join(''); k.edited = true;
		} else if (grew !== 0) {
			k.edited = true;
		}
		this.n = n;

		const fontSize = 14;
		const font = `560 ${fontSize}px system-ui, sans-serif`;
		ctx.font = font;
		const shown = DEMO_SEQ.slice(0, n).join('');
		const pw = shown ? ctx.measureText(shown).width : 0;
		const lh = fontSize * 1.28;
		const x0 = 14, y0 = Math.round((chCss - lh) / 2) + 4;
		const textCol = theme.text;
		if (shown) {
			ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
			ctx.fillStyle = cssCol(textCol);
			ctx.fillText(shown, x0, y0 + lh / 2);
		}
		const nextCh = n < DEMO_SEQ.length ? DEMO_SEQ[n] : 'a';
		const charW = Math.max(7, ctx.measureText(nextCh === ' ' ? 'a' : nextCh).width);
		const r = { x: x0 + pw, y: y0, w: 1, h: lh };
		const bounds = { x: 0, y: 0, w: cwCss, h: chCss };

		const f = {
			r, cw: charW, dark, bg, bounds,
			theme, fontFamily: 'system-ui, sans-serif',
			gaze: this.gaze.step(nowMs, k),
			style: { strike: false, bracket: '' },
			firmness,
			jelly: null, rest: 0, caretRestsMs: 98000,
		};
		if (jellyOn && this.spec.name === 'Back-man') {
			f.jelly = this.jelly.body(nowMs, f);
		}
		ctx.beginPath(); ctx.rect(0, 0, cwCss, chCss); ctx.clip();
		withTune(tune, () => this.caret.draw(ctx, nowMs, f, k));
		ctx.restore();
	}
}

// ---- Physical Confetti System (3D aerodynamic paper, streamers & foil sparks) -------

const CONFETTI_COLORS = ['#ff4d6d', '#ffbe0b', '#06d6a0', '#3a86ff', '#b57bff', '#ff70a6', '#ffd166', '#4cc9f0'];
const CONFETTI_MAX_PIECES = 240;

class ConfettiSystem {
	constructor() {
		this.pieces = [];
		this.rings = [];
		this.pops = [];
		this.last = 0;
	}
	clear() {
		this.pieces = [];
		this.rings = [];
		this.pops = [];
		this.last = 0;
	}
	active() {
		return this.pieces.length > 0 || this.rings.length > 0 || this.pops.length > 0;
	}
	shift(dy) {
		if (!dy) return;
		for (const q of this.pieces) q.y += dy;
		for (const r of this.rings) r.y += dy;
		for (const p of this.pops) p.y += dy;
	}
	pushWake(cx, cy, dx, dy) {
		if (!this.pieces.length) return;
		const distMove = Math.hypot(dx, dy);
		if (distMove < 12) return;
		for (const q of this.pieces) {
			const d = Math.hypot(q.x - cx, q.y - cy);
			if (d < 95) {
				const f = (1 - d / 95) * 0.55;
				q.vx += clamp(dx * 1.1, -180, 180) * f;
				q.vy -= (18 + Math.min(45, distMove * 0.4)) * f;
				q.vTilt += (rnd() - 0.5) * 5 * f;
			}
		}
	}
	burst(x, y, h, nowMs, accentCol) {
		const u = clamp((h || 18) / 18, 0.75, 1.9);
		const palette = accentCol ? [accentCol, ...CONFETTI_COLORS.map((c) => hexCol(c))] : CONFETTI_COLORS.map((c) => hexCol(c));
		this.rings.push({ x, y, t0: nowMs, dur: 460, u, col: accentCol || hexCol('#3a86ff') });

		// Snappy radial micro-pops right at the checkbox
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2 + rnd() * 0.35;
			const sp = (95 + rnd() * 75) * u;
			const col = palette[i % palette.length];
			this.pops.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: (1.4 + rnd() * 1.1) * u, t0: nowMs, life: 280 + rnd() * 120, col });
		}

		// Physical paper strips, curly streamers & foil stars
		const count = 48;
		for (let i = 0; i < count && this.pieces.length < CONFETTI_MAX_PIECES; i++) {
			const sideSplash = i % 7 === 0;
			const ang = sideSplash
				? -Math.PI / 2 + (rnd() > 0.5 ? 1 : -1) * (1.05 + rnd() * 0.75)
				: -Math.PI / 2 + (rnd() - 0.5) * 2.15;
			const speed = (sideSplash ? 120 + rnd() * 190 : 210 + rnd() * 410) * u;
			const rKind = rnd();
			const kind = rKind < 0.60 ? 'rect' : rKind < 0.84 ? 'streamer' : 'spark';
			const front = palette[Math.floor(rnd() * palette.length)];
			const back = mixCol(front, BLACK, 0.34);
			this.pieces.push({
				kind,
				x: x + (rnd() - 0.5) * 6 * u,
				y: y + (rnd() - 0.5) * 4 * u,
				vx: Math.cos(ang) * speed,
				vy: Math.sin(ang) * speed - 25 * u,
				w: (kind === 'streamer' ? 2.4 + rnd() * 1.1 : 5.5 + rnd() * 5) * u,
				h: (kind === 'streamer' ? 11 + rnd() * 7 : 2.8 + rnd() * 2.4) * u,
				size: (2.2 + rnd() * 1.6) * u,
				rot: rnd() * Math.PI * 2,
				tilt: rnd() * Math.PI * 2,
				bank: rnd() * Math.PI * 2,
				vRot: (rnd() - 0.5) * 12,
				vTilt: (rnd() > 0.5 ? 1 : -1) * (6 + rnd() * 11),
				vBank: (rnd() - 0.5) * 8,
				mass: kind === 'spark' ? 1.15 : kind === 'streamer' ? 0.82 : 1.0,
				sway: rnd() * Math.PI * 2,
				u,
				front,
				back,
				t0: nowMs,
				life: 1650 + rnd() * 1150,
			});
		}
	}
	draw(ctx, nowMs, bounds) {
		if (!this.active()) { this.last = 0; return 'idle'; }
		const dt = this.last ? Math.min(0.05, Math.max(0.001, (nowMs - this.last) / 1000)) : 0.016;
		this.last = nowMs;

		ctx.save();
		if (bounds) {
			ctx.beginPath();
			ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
			ctx.clip();
		}

		// 1. Expanding checkbox pulse rings
		const nextRings = [];
		for (const r of this.rings) {
			const f = (nowMs - r.t0) / r.dur;
			if (f >= 1) continue;
			nextRings.push(r);
			const e = easeOut(f);
			const a = (1 - f) * 0.85;
			ctx.save();
			ctx.beginPath();
			ctx.arc(r.x, r.y, (5 + 26 * e) * r.u, 0, Math.PI * 2);
			ctx.lineWidth = Math.max(0.75, (1 - f) * 2.8 * r.u);
			ctx.strokeStyle = cssCol(withAlpha(r.col, a));
			ctx.stroke();

			if (f < 0.7) {
				const f2 = f / 0.7;
				ctx.beginPath();
				ctx.arc(r.x, r.y, (3 + 14 * easeOut(f2)) * r.u, 0, Math.PI * 2);
				ctx.lineWidth = Math.max(0.5, (1 - f2) * 1.4 * r.u);
				ctx.strokeStyle = cssCol(withAlpha(WHITE, (1 - f2) * 0.65));
				ctx.stroke();
			}
			ctx.restore();
		}
		this.rings = nextRings;

		// 2. Radial pop sparks
		const nextPops = [];
		for (const p of this.pops) {
			const f = (nowMs - p.t0) / p.life;
			if (f >= 1) continue;
			nextPops.push(p);
			const drag = Math.exp(-5.5 * dt);
			p.vx *= drag; p.vy *= drag;
			p.x += p.vx * dt; p.y += p.vy * dt;
			fillRectR(ctx, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2, withAlpha(p.col, 1 - f * f), p.r);
		}
		this.pops = nextPops;

		// 3. 3D aerodynamic paper pieces, streamers & foil stars
		const nextPieces = [];
		for (const q of this.pieces) {
			const ageMs = nowMs - q.t0;
			const f = ageMs / q.life;
			if (f >= 1) continue;
			nextPieces.push(q);

			const sinT = Math.sin(q.tilt), cosT = Math.cos(q.tilt);
			const area = 0.28 + 0.72 * Math.abs(sinT);
			const dragK = (q.kind === 'streamer' ? 3.2 : q.kind === 'spark' ? 1.8 : 2.35) * area;
			const drag = Math.exp(-dragK * dt);
			q.vx *= drag;
			q.vy *= drag;
			q.vy += 860 * q.u * q.mass * dt;

			// Aerodynamic glide & vortex-shedding flutter
			const speedY = Math.max(0, q.vy);
			const glide = -Math.sin(2 * q.tilt) * 1.35 * speedY;
			const flutter = Math.sin(q.sway + ageMs * 0.0075) * 155 * q.u * (q.kind === 'streamer' ? 1.3 : 0.9);
			q.vx += (glide + flutter) * dt;
			q.x += q.vx * dt;
			q.y += q.vy * dt;

			q.rot += q.vRot * dt;
			q.tilt += q.vTilt * dt;
			q.bank += q.vBank * dt;
			q.vRot *= Math.exp(-0.85 * dt);
			q.vTilt *= Math.exp(-0.55 * dt);
			q.vBank *= Math.exp(-0.75 * dt);

			const alpha = f < 0.72 ? 1 : 1 - smoothstep((f - 0.72) / 0.28);
			if (alpha <= 0.01) continue;

			const frontUp = cosT >= 0;
			const baseCol = frontUp ? q.front : q.back;
			const sheen = frontUp && Math.abs(cosT) > 0.22 && Math.abs(cosT) < 0.56 ? 0.35 : 0;
			const drawCol = sheen ? mixCol(baseCol, WHITE, sheen) : baseCol;

			ctx.save();
			ctx.translate(q.x, q.y);
			ctx.rotate(q.rot);

			if (q.kind === 'spark') {
				const pulse = 0.65 + 0.35 * Math.abs(cosT);
				drawFourStar(ctx, 0, 0, q.size * pulse, q.bank, withAlpha(drawCol, alpha));
			} else if (q.kind === 'streamer') {
				const sy = Math.max(0.18, Math.abs(cosT));
				const wave = Math.sin(q.sway + ageMs * 0.018) * q.w * 1.25;
				ctx.scale(1, sy);
				ctx.beginPath();
				ctx.moveTo(-q.h * 0.5, 0);
				ctx.quadraticCurveTo(-q.h * 0.16, wave, 0, 0);
				ctx.quadraticCurveTo(q.h * 0.16, -wave, q.h * 0.5, 0);
				ctx.lineWidth = q.w;
				ctx.lineCap = 'round';
				ctx.strokeStyle = cssCol(withAlpha(drawCol, alpha));
				ctx.stroke();
			} else {
				const sx = Math.max(0.28, Math.abs(Math.cos(q.bank)));
				const sy = Math.max(0.14, Math.abs(cosT));
				ctx.scale(sx, sy);
				ctx.fillStyle = cssCol(withAlpha(drawCol, alpha));
				ctx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h);
			}
			ctx.restore();
		}
		this.pieces = nextPieces;
		ctx.restore();
		return this.active() ? 'raf' : 'idle';
	}
}


// ---- Main Thymer AppPlugin -----------------------------------------------------------

function firmnessLabel(v) {
	if (v < 0.25) return 'Yumuşak';
	if (v < 0.55) return 'Dengeli';
	if (v < 0.85) return 'Katı';
	return 'Sert';
}

class Plugin extends AppPlugin {
	cfg = { caret: 'SlimeMan', firmness: SLIME_FIRM_DEFAULT, jelly: true, bounce: true, sleep: true, sleepAfterMs: 5000, tune: {} };
	canvas = null;
	ctx = null;
	caretStyle = null;
	caretEl = null;
	lastRect = null;
	dark = true;
	raf = 0;
	wakeTimer = 0;
	cleanup = [];
	eventIds = [];
	commands = [];

	carets = new Map();
	smear = new SmearBody();
	bounce = new LetterBounce();
	sleeper = new Sleeper();
	gaze = new GazeTracker();
	confetti = new ConfettiSystem();
	pendingKick = { wrote: 0, edited: false, erased: 0, dir: 0, gone: '', typed: '', goneCells: null };
	rowSnap = null;
	pendingKey = null;
	lastScrollTop = new WeakMap();
	scrollShift = { active: false, dy: 0, at: 0 };
	selecting = false;
	hiddenHighlightActive = false;

	clip = null;
	clipT = 0;
	page = null;
	demoTiles = [];
	demoRaf = 0;
	demoObserver = null;
	tunePop = null;

	onLoad() {
		this.readConfig();
		this.dark = isDarkTheme();
		this.mountCanvas();
		this.applyCaretStyle();

		const listen = (target, type, fn, opts) => {
			target.addEventListener(type, fn, opts);
			this.cleanup.push(() => target.removeEventListener(type, fn, opts));
		};
		const cap = { capture: true, passive: true };

		listen(document, 'keydown', (e) => {
			const key = e.key || '';
			if (!this.caretEl || document.querySelector(MODAL_SEL)) return;
			if (key === 'Backspace' || key === 'Delete') {
				this.capturePreDelete(e);
			} else if (key === 'Enter' && !e.ctrlKey && !e.metaKey) {
				this.pendingKey = { type: 'enter', at: performance.now() };
			} else if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
				this.pendingKey = { type: 'char', ch: key, at: performance.now() };
			}
			setTimeout(() => this.sample(true), 0);
		}, cap);

		listen(document, 'input', (e) => {
			if (this.page && this.page.note.contains(e.target)) this.noteInput();
			this.detectEditKick(true);
			requestAnimationFrame(() => this.sample(true));
		}, cap);

		listen(document, 'keyup', () => requestAnimationFrame(() => this.sample(false)), cap);
		listen(document, 'click', () => requestAnimationFrame(() => this.sample(false)), cap);
		listen(document, 'selectionchange', () => {
			this.placePageCaret();
			requestAnimationFrame(() => this.sample(false));
		});
		listen(document, 'scroll', (e) => {
			this.clipT = 0;
			const t = e.target;
			if (t instanceof Element && typeof t.scrollTop === 'number') {
				const prev = this.lastScrollTop.get(t);
				this.lastScrollTop.set(t, t.scrollTop);
				if (prev !== undefined && prev !== t.scrollTop) {
					this.scrollShift = { active: true, dy: prev - t.scrollTop, at: performance.now() };
				} else {
					this.scrollShift.at = performance.now();
				}
			} else {
				this.scrollShift.at = performance.now();
			}
			requestAnimationFrame(() => this.sample(false));
		}, cap);
		listen(window, 'resize', () => {
			this.resize(); this.clipT = 0; this.placePageCaret();
			requestAnimationFrame(() => this.sample(false));
		});

		this.installCaretObserver();
		this.installThemeObserver();
		this.installTaskObserver();

		this.ui.registerCustomPanelType(CFX2_PAGE_TYPE, (panel) => this.renderPage(panel));
		const addCmd = (opts) => {
			const h = this.ui.addCommandPaletteCommand(opts);
			if (h) this.commands.push(h);
		};
		addCmd({ label: 'CaretFx-v2: open settings', icon: 'ti-palette', onSelected: () => this.openPage() });
		addCmd({ label: 'CaretFx-v2: next caret', icon: 'ti-cursor-text', onSelected: () => this.nextCaret() });
		addCmd({ label: 'CaretFx-v2: toggle jelly (Back-man)', icon: 'ti-droplet', onSelected: () => this.update({ jelly: !this.cfg.jelly }) });
		addCmd({ label: 'CaretFx-v2: toggle letter bounce', icon: 'ti-letter-case', onSelected: () => this.update({ bounce: !this.cfg.bounce }) });
		addCmd({ label: 'CaretFx-v2: toggle sleepy caret', icon: 'ti-bed', onSelected: () => this.update({ sleep: !this.cfg.sleep }) });

		this.eventIds.push(this.events.on('global-plugin.updated', () => this.readConfig()));
		this.eventIds.push(this.events.on('panel.navigated', () => { this.resetCaret(); requestAnimationFrame(() => this.sample(false)); }));
		this.eventIds.push(this.events.on('panel.focused', () => { this.clipT = 0; requestAnimationFrame(() => this.sample(false)); }));

		this.sample(false);
	}

	onUnload() {
		cancelAnimationFrame(this.raf);
		cancelAnimationFrame(this.demoRaf);
		clearTimeout(this.wakeTimer);
		for (const f of this.cleanup) { try { f(); } catch (e) { /* ignore */ } }
		this.cleanup = [];
		for (const cmd of this.commands) { try { cmd?.remove?.(); } catch (e) { /* ignore */ } }
		this.commands = [];
		for (const id of this.eventIds) { try { this.events.off(id); } catch (e) { /* ignore */ } }
		this.eventIds = [];
		this.clearHiddenGlyphs();
		this.canvas?.remove();
		this.caretStyle?.remove();
		this.confetti.clear();
		document.body.classList.remove('cfx2-caret-off');
		this.closePage();
	}

	// ---- Configuration & Caret Switching -----------------------------------------------

	readConfig() {
		let custom = {};
		try { custom = this.getConfiguration()?.custom || {}; } catch (e) { custom = {}; }
		let choices = loadChoices();
		if (choices._v !== CFX2_SCHEMA_VER) {
			// Version 2 wrote its own defaults here as if they had been chosen, which hid the configuration's caret and
			// firmness for good; carets from before it are gone. What was really chosen since is kept.
			const { caret, firmness, ...rest } = choices;
			choices = { ...rest, _v: CFX2_SCHEMA_VER };
			if (rest._v === 2 && (caret !== 'SlimeMan' || firmness !== SLIME_FIRM_DEFAULT)) Object.assign(choices, { caret, firmness });
			try { localStorage.setItem(CFX2_CHOICES_KEY, JSON.stringify(choices)); } catch (e) { /* ignore */ }
		}
		const merged = {
			caret: 'SlimeMan',
			firmness: SLIME_FIRM_DEFAULT,
			jelly: true,
			bounce: true,
			sleep: true,
			sleepAfterMs: 5000,
			...custom,
			...choices,
		};
		const spec = findCaretSpec(merged.caret);
		const rawFirm = Number(merged.firmness);
		this.cfg = {
			caret: spec.name,
			firmness: Number.isFinite(rawFirm) ? clamp01(rawFirm) : SLIME_FIRM_DEFAULT,
			jelly: !!merged.jelly,
			bounce: merged.bounce !== false,
			sleep: merged.sleep !== false,
			sleepAfterMs: clamp(Number(merged.sleepAfterMs) || 5000, 1000, 120000),
			tune: cleanTunes(merged.tune),
		};
		this.sleeper.sleepAfterMs = this.cfg.sleepAfterMs;
		this.refreshPage();
		this.kick();
	}

	update(patch, toast = false, save = true) {
		const next = { ...this.cfg, ...patch };
		if (patch.caret !== undefined) next.caret = findCaretSpec(patch.caret).name;
		if (patch.firmness !== undefined) next.firmness = clamp01(Number(patch.firmness));
		this.cfg = next;
		this.sleeper.sleepAfterMs = this.cfg.sleepAfterMs;
		if (save) saveChoices({ ...patch, _v: CFX2_SCHEMA_VER });
		if (patch.caret !== undefined) {
			this.clearHiddenGlyphs();
			this.activeCaret().reset();
			this.smear.reset();
			this.bounce.reset();
			this.sleeper.wake();
			this.gaze.reset();
		}
		if (patch.sleep === false) this.sleeper.wake();
		this.refreshPage();
		this.kick();
		if (toast && patch.caret !== undefined) {
			const spec = findCaretSpec(this.cfg.caret);
			this.ui.addToaster({ title: 'CaretFx-v2', message: `Caret: ${spec.label || spec.name}`, dismissible: true, autoDestroyTime: 1400 });
		}
	}

	/** The tune of a caret (by its spec name), or null when it has none. */
	tuneFor(name) { return this.cfg.tune[name] || null; }

	/**
	 * Sets a caret's tune. While a slider is dragged only the live config changes (`save` false); the whole map is
	 * written to storage when it is let go, since saveChoices merges only the top level.
	 */
	setTune(name, t, save = true) {
		const tune = { ...this.cfg.tune };
		const clean = cleanTune(t);
		if (clean) tune[name] = clean; else delete tune[name];
		this.cfg = { ...this.cfg, tune };
		if (save) saveChoices({ tune, _v: CFX2_SCHEMA_VER });
		this.markTuned();
		this.kick();
	}

	activeCaret() {
		const spec = findCaretSpec(this.cfg.caret);
		let inst = this.carets.get(spec.name);
		if (!inst) { inst = spec.make(); this.carets.set(spec.name, inst); }
		return inst;
	}

	resetCaret() {
		this.clearHiddenGlyphs();
		for (const inst of this.carets.values()) inst.reset();
		this.smear.reset();
		this.bounce.reset();
		this.sleeper.wake();
		this.gaze.reset();
		this.rowSnap = null;
	}

	nextCaret() {
		const cur = findCaretSpec(this.cfg.caret);
		const idx = CARET_SPECS.findIndex((s) => s.name === cur.name);
		const next = CARET_SPECS[(idx + 1) % CARET_SPECS.length];
		this.update({ caret: next.name }, true);
	}

	// ---- Observers & Styling -----------------------------------------------------------

	applyCaretStyle() {
		if (!this.caretStyle) {
			this.caretStyle = document.createElement('style');
			document.head.appendChild(this.caretStyle);
		}
		this.caretStyle.textContent = `::highlight(${HIGHLIGHT_NAME}) { color: transparent !important; }`;
	}

	setCaretHidden(on) {
		document.body.classList.toggle('cfx2-caret-off', !!on);
	}

	installCaretObserver() {
		const attached = new WeakSet();
		const observers = [];
		let pending = false;
		const poke = () => {
			if (pending) return;
			pending = true;
			requestAnimationFrame(() => { pending = false; this.sample(false); });
		};
		const attach = (el) => {
			if (attached.has(el)) return;
			attached.add(el);
			const mo = new MutationObserver(poke);
			mo.observe(el, { attributes: true, attributeFilter: ['data-x', 'data-y', 'style', 'class'] });
			observers.push([mo, el]);
			poke();
		};
		const tree = new MutationObserver((muts) => {
			let gone = false;
			for (const m of muts) {
				for (const node of m.addedNodes) {
					if (!(node instanceof Element)) continue;
					if (node.matches(CARET_SEL)) attach(node);
					else node.querySelectorAll?.(CARET_SEL).forEach(attach);
				}
				if (m.removedNodes.length) gone = true;
			}
			if (!gone) return;
			for (let i = observers.length - 1; i >= 0; i--) {
				const [mo, el] = observers[i];
				if (el.isConnected) continue;
				mo.disconnect(); attached.delete(el); observers.splice(i, 1);
			}
			if (this.caretEl && !this.caretEl.isConnected) { this.caretEl = null; this.clipT = 0; poke(); }
		});
		tree.observe(document.body, { childList: true, subtree: true });
		document.querySelectorAll(CARET_SEL).forEach(attach);
		this.cleanup.push(() => { tree.disconnect(); observers.forEach(([o]) => o.disconnect()); observers.length = 0; });
	}

	taskBoxRect(el) {
		if (!(el instanceof Element)) return null;
		const boxEl = el.querySelector?.(':scope > .line-check-div, .line-check-div') || el;
		const b = boxEl.getBoundingClientRect();
		if (!(b.width > 0) || !(b.height > 0)) return null;
		return { x: b.left, y: b.top, w: b.width, h: b.height };
	}

	findTaskElByGuid(guid, cx, cy) {
		if (!guid || typeof CSS === 'undefined' || !CSS.escape) return null;
		const candidates = [...document.querySelectorAll(`.listitem-task[data-guid="${CSS.escape(guid)}"]`)]
			.filter((el) => !el.closest('.autocomplete--option-icon, .autocomplete--option, .cfx2-taskdemo, .bt-settings'));
		if (!candidates.length) return null;
		if (candidates.length === 1) return candidates[0];
		let best = candidates[0], bestScore = -1e9;
		for (const el of candidates) {
			const b = this.taskBoxRect(el);
			if (!b) continue;
			let score = el.closest(FOCUSED_PANEL_SEL) ? 5000 : 0;
			if (Number.isFinite(cx) && Number.isFinite(cy)) {
				score -= Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy);
			}
			if (score > bestScore) { bestScore = score; best = el; }
		}
		return best;
	}

	triggerConfettiAt(box) {
		if (!box || !(box.w > 0) || !(box.h > 0)) return;
		const raw = this.activeCaret().tint ? this.activeCaret().tint(this.dark) : cursorColor(this.dark);
		const tint = applyTune(raw, this.tuneFor(findCaretSpec(this.cfg.caret).name));
		this.confetti.burst(box.x + box.w / 2, box.y + box.h / 2, box.h, performance.now(), tint);
		this.kick();
	}

	installTaskObserver() {
		let gestureAt = -1e9;
		let lastX = NaN, lastY = NaN;
		const doneStateByGuid = new Map();
		const doneFiredAtByGuid = new Map();
		const doneElStamp = new WeakMap();

		const mark = (e) => {
			gestureAt = performance.now();
			if (e.type === 'pointerdown' && typeof e.clientX === 'number') {
				lastX = e.clientX;
				lastY = e.clientY;
			}
		};
		document.addEventListener('pointerdown', mark, { capture: true, passive: true });
		document.addEventListener('keydown', mark, { capture: true, passive: true });

		const isDoneTask = (el) => (
			el instanceof Element &&
			el.classList.contains('listitem-task') &&
			el.classList.contains('state-done') &&
			!el.closest('.autocomplete--option-icon, .autocomplete--option, .cfx2-taskdemo, .bt-settings')
		);

		const fireEl = (el) => {
			const rect = this.taskBoxRect(el);
			if (rect) this.triggerConfettiAt(rect);
		};

		const tryFireGuid = (guid, elHint = null) => {
			const now = performance.now();
			const lastAt = doneFiredAtByGuid.get(guid) || -1e9;
			if (doneStateByGuid.get(guid) === true) return false;
			if (now - lastAt < 1200) return false;
			doneStateByGuid.set(guid, true);
			doneFiredAtByGuid.set(guid, now);
			const el = elHint || this.findTaskElByGuid(guid, lastX, lastY);
			if (el) {
				fireEl(el);
			} else {
				requestAnimationFrame(() => {
					const delayed = this.findTaskElByGuid(guid, lastX, lastY);
					if (delayed && isDoneTask(delayed)) fireEl(delayed);
				});
			}
			return true;
		};

		const onLineUpdate = (ev) => {
			if (!ev?.source?.isLocal || !ev.lineItemGuid || ev.status == null) return;
			if (ev.status !== 'done') {
				doneStateByGuid.set(ev.lineItemGuid, false);
				return;
			}
			tryFireGuid(ev.lineItemGuid);
		};
		this.eventIds.push(this.events.on('lineitem.updated', onLineUpdate, { collection: '*' }));

		const mo = new MutationObserver((muts) => {
			const now = performance.now();
			for (const m of muts) {
				if (m.type !== 'attributes') continue;
				const el = m.target;
				if (!(el instanceof Element) || !el.classList.contains('listitem-task')) continue;
				if (el.closest('.autocomplete--option-icon, .autocomplete--option, .cfx2-taskdemo, .bt-settings')) continue;
				const guid = el.getAttribute('data-guid');
				const wasDone = /\bstate-done\b/.test(m.oldValue || '');
				const isDone = el.classList.contains('state-done');
				if (!isDone) {
					if (wasDone && guid) doneStateByGuid.set(guid, false);
					doneElStamp.delete(el);
					continue;
				}
				if (wasDone || now - gestureAt > 750) continue;
				if (guid) {
					tryFireGuid(guid, el);
				} else if (now - (doneElStamp.get(el) || -1e9) > 1200) {
					doneElStamp.set(el, now);
					fireEl(el);
				}
			}
		});
		mo.observe(document.body, { attributes: true, attributeFilter: ['class'], attributeOldValue: true, subtree: true });
		this.cleanup.push(() => {
			mo.disconnect();
			document.removeEventListener('pointerdown', mark, true);
			document.removeEventListener('keydown', mark, true);
		});
	}

	installThemeObserver() {
		const check = () => {
			const dark = isDarkTheme();
			if (dark === this.dark) return;
			this.dark = dark;
			this.refreshPage();
			this.kick();
		};
		const mo = new MutationObserver(check);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
		mo.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
		this.cleanup.push(() => mo.disconnect());
		const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
		if (mq && mq.addEventListener) {
			mq.addEventListener('change', check);
			this.cleanup.push(() => mq.removeEventListener('change', check));
		}
	}

	// ---- Caret Locating, Kick Detection & DOM Reading ----------------------------------

	caretInfo() {
		const panel = document.querySelector(FOCUSED_PANEL_SEL);
		const focusEl = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
		const focusEditor = focusEl && focusEl.closest ? focusEl.closest('listview-editor, .cfx2-note') : null;
		const focusBox = focusEl ? focusEl.getBoundingClientRect() : null;
		let best = null, bestRect = null, bestScore = -1e9;
		for (const n of document.querySelectorAll(CARET_SEL)) {
			if (n.classList.contains('caret-inactive')) continue;
			const b = n.getBoundingClientRect();
			if (!(b.height > 0.5)) continue;
			const cs = getComputedStyle(n);
			if (cs.display === 'none' || cs.visibility === 'hidden') continue;
			let score = 0;
			if (panel && panel.contains(n)) score += 2;
			if (focusEditor && focusEditor.contains(n)) score += 4;
			if (focusBox) {
				const dy = Math.max(0, focusBox.top - b.bottom, b.top - focusBox.bottom);
				score -= Math.min(dy, 5000) / 5000;
			}
			if (score > bestScore) { best = n; bestRect = b; bestScore = score; }
		}
		if (best !== this.caretEl) { this.caretEl = best; this.clipT = 0; }
		if (!best) return null;

		const midY = (bestRect.top + bestRect.bottom) / 2;
		const onLine = (lt) => lt && Math.abs(lt.top - bestRect.top) <= bestRect.height && lt.top <= midY + 1 && lt.top + lt.height >= midY - 1;
		let lt = charRectAt(bestRect.left + 1, midY);
		const row = rowForCaret(best, bestRect);
		if (!onLine(lt)) lt = lineTextRect(row, midY);
		if (!onLine(lt)) lt = null;
		const y = lt ? lt.top : bestRect.top, h = lt ? lt.height : bestRect.height;
		const cw = (lt && lt.width > 1 ? lt.width : 0) || Math.max(6, h * 0.5);

		const line = row ? new LineText(row) : null;
		let idx = -1, collapsed = true;
		if (line && line.el) {
			const sel = window.getSelection();
			if (sel && sel.rangeCount && sel.focusNode && line.el.contains(sel.focusNode)) {
				idx = line.indexOf(sel.focusNode, sel.focusOffset);
				collapsed = sel.isCollapsed;
			}
			if (idx < 0) idx = line.indexAt(bestRect.left + 1, midY);
			if (idx < 0) idx = line.text.length;
		}
		return { el: best, row, line, idx, collapsed, rect: { x: bestRect.left, y, w: 1, h }, cw };
	}

	capturePreDelete(e) {
		const info = this.caretInfo();
		if (!info || !info.line || info.idx < 0) return;
		const { line, idx } = info;
		const reach = info.collapsed && !e.ctrlKey && !e.altKey && !e.metaKey ? 2 : 40;
		const lo = Math.max(0, idx - reach), hi = Math.min(line.text.length, idx + reach);
		const cells = new Map();
		for (let i = lo; i < hi;) {
			const code = line.text.charCodeAt(i);
			const len = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
			const ch = line.text.slice(i, i + len);
			const r = line.charRect(i, len);
			if (r) cells.set(i, { ch, x: r.x, w: r.w });
			i += len;
		}
		this.pendingKey = {
			type: 'delete', dir: e.key === 'Backspace' ? -1 : 1,
			row: line.row, guid: line.guid, text: line.text, lo, cells, at: performance.now(),
		};
	}

	detectEditKick(fromInput = false) {
		const now = performance.now();
		if (this.pendingKey && now - this.pendingKey.at >= 350) this.pendingKey = null;
		const info = this.caretInfo();
		if (!info || !info.line) return;
		const { line, idx } = info;
		const pk = this.pendingKey;

		// Check pre-delete snapshot first (accurate deleted letter positions & direction)
		if (pk && pk.type === 'delete' && now - pk.at < 350) {
			const pkLine = pk.row.isConnected ? new LineText(pk.row) : (pk.guid ? (() => { const r = rowByGuid(pk.guid); return r ? new LineText(r) : null; })() : null);
			if (pkLine && pkLine.text !== pk.text) {
				this.pendingKey = null;
				const pkIdx = pkLine.guid === line.guid ? idx : pkLine.text.length;
				const edit = lineEdit(pk.text, pkLine.text, pkIdx);
				if (edit && edit.removed) {
					const goneCells = [];
					for (let i = 0; i < edit.removed.length;) {
						const code = edit.removed.charCodeAt(i);
						const len = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
						const ch = edit.removed.slice(i, i + len);
						const cell = pk.cells.get(edit.at + i);
						if (ch.trim() && cell) goneCells.push(cell);
						i += len;
					}
					if (pk.dir < 0) goneCells.reverse();
					this.pendingKick.erased += Array.from(edit.removed).length;
					this.pendingKick.dir = pk.dir;
					this.pendingKick.gone = edit.removed + this.pendingKick.gone;
					if (goneCells.length) this.pendingKick.goneCells = goneCells;
					this.pendingKick.edited = true;
					this.rowSnap = { guid: line.guid, text: line.text, idx };
					return;
				}
			} else if (!pkLine || pkLine.guid !== line.guid) {
				this.pendingKey = null;
				this.pendingKick.erased += 1;
				this.pendingKick.dir = pk.dir;
				this.pendingKick.edited = true;
				this.rowSnap = { guid: line.guid, text: line.text, idx };
				return;
			}
		}

		// Check Enter creating a new row
		if (pk && pk.type === 'enter' && now - pk.at < 300 && (fromInput || !this.rowSnap || this.rowSnap.guid !== line.guid || this.rowSnap.text !== line.text)) {
			this.pendingKey = null;
			this.pendingKick.wrote += 1;
			this.pendingKick.typed += '\n';
			this.pendingKick.edited = true;
			this.rowSnap = { guid: line.guid, text: line.text, idx };
			return;
		}

		// General edit diff against rowSnap
		if (this.rowSnap && this.rowSnap.guid === line.guid && this.rowSnap.text !== line.text) {
			this.pendingKey = null;
			const edit = lineEdit(this.rowSnap.text, line.text, idx);
			if (edit) {
				if (edit.inserted) {
					this.pendingKick.wrote += Array.from(edit.inserted).length;
					this.pendingKick.typed += edit.inserted;
				}
				if (edit.removed) {
					this.pendingKick.erased += Array.from(edit.removed).length;
					this.pendingKick.dir = edit.at === idx ? 1 : -1;
					this.pendingKick.gone = edit.removed + this.pendingKick.gone;
				}
				this.pendingKick.edited = true;
			}
		} else if (fromInput && pk && pk.type === 'char' && now - pk.at < 250 && (!this.rowSnap || this.rowSnap.guid !== line.guid)) {
			this.pendingKey = null;
			this.pendingKick.wrote += 1;
			this.pendingKick.typed += pk.ch;
			this.pendingKick.edited = true;
		}
		this.rowSnap = { guid: line.guid, text: line.text, idx };
	}

	clipRect() {
		const now = performance.now();
		if (this.clipT && now - this.clipT < 100) return this.clip;
		this.clipT = now;
		let top = 0, bottom = window.innerHeight, left = 0, right = window.innerWidth;
		const tb = document.querySelector('.title-bar');
		if (tb) { const b = tb.getBoundingClientRect(); if (b.height > 0 && b.top <= b.height) top = Math.max(top, b.bottom); }
		const sb = document.querySelector('.statusbar--status-bar');
		if (sb && isVisiblyRendered(sb)) { const b = sb.getBoundingClientRect(); if (b.height > 0) bottom = Math.min(bottom, b.top); }
		const panel = (this.caretEl && this.caretEl.closest('.panel')) || document.querySelector(FOCUSED_PANEL_SEL);
		const scroller = panel && (panel.querySelector('.panel-scroller-y, .cfx2-scroll') || panel);
		if (panel) {
			const pt = panel.getBoundingClientRect().top;
			for (const el of panel.querySelectorAll('.panel-bar, .panel-bar *')) {
				const b = el.getBoundingClientRect();
				if (b.height > 0 && b.width > 0 && b.top < pt + 90 && b.bottom < pt + 140) top = Math.max(top, b.bottom);
			}
		}
		if (scroller) {
			const b = scroller.getBoundingClientRect();
			top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom);
			left = Math.max(left, b.left); right = Math.min(right, b.right);
		}
		this.clip = bottom > top && right > left ? { x: left, y: top, w: right - left, h: bottom - top } : null;
		return this.clip;
	}

	sample() {
		if (document.querySelector(MODAL_SEL)) {
			this.setCaretHidden(false);
			this.clearHiddenGlyphs();
			this.lastRect = null;
			this.ctx?.clearRect(0, 0, window.innerWidth, window.innerHeight);
			return;
		}
		const info = this.caretInfo();
		if (!info) {
			this.setCaretHidden(false);
			this.clearHiddenGlyphs();
			this.lastRect = null;
			if (this.confetti.active()) {
				if (this.scrollShift.active && performance.now() - this.scrollShift.at < 150) {
					this.confetti.shift(this.scrollShift.dy);
					this.scrollShift.active = false;
				}
				this.kick();
			} else {
				this.ctx?.clearRect(0, 0, window.innerWidth, window.innerHeight);
			}
			return;
		}
		this.setCaretHidden(true);
		this.selecting = !info.collapsed;

		// Catch edits even when Thymer handles keys without firing a native DOM input event
		if (info.line && (this.pendingKey || (this.rowSnap && this.rowSnap.guid === info.line.guid && this.rowSnap.text !== info.line.text))) {
			this.detectEditKick();
		} else if (info.line && (!this.rowSnap || this.rowSnap.guid !== info.line.guid)) {
			this.rowSnap = { guid: info.line.guid, text: info.line.text, idx: info.idx };
		}

		const prev = this.lastRect;
		const cur = info.rect;
		this.lastRect = cur;
		this.lastInfo = info;

		if (prev && this.scrollShift.active && performance.now() - this.scrollShift.at < 150 && !this.pendingKick.edited) {
			const dy = cur.y - prev.y;
			if (Math.abs(dy) > 0.5) {
				this.activeCaret().shift(dy);
				this.smear.shift(dy);
				this.bounce.shift(dy);
				this.sleeper.shift(dy);
				this.confetti.shift(dy);
			}
			this.scrollShift.active = false;
		} else if (prev && !this.pendingKick.edited && Math.hypot(cur.x - prev.x, cur.y - prev.y) > 12) {
			this.confetti.pushWake(cur.x, cur.y + cur.h / 2, cur.x - prev.x, cur.y - prev.y);
		}
		this.kick();
	}

	// ---- Rendering Loop (0% CPU when settled) -----------------------------------------

	mountCanvas() {
		const cv = document.createElement('canvas');
		cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:500;';
		document.body.appendChild(cv);
		this.canvas = cv;
		this.ctx = cv.getContext('2d');
		this.resize();
	}

	resize() {
		if (!this.canvas || !this.ctx) return;
		const dpr = window.devicePixelRatio || 1;
		this.canvas.width = Math.round(window.innerWidth * dpr);
		this.canvas.height = Math.round(window.innerHeight * dpr);
		this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		if (this.lastRect) this.kick();
	}

	kick() {
		if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
	}

	scheduleAfter(ms) {
		clearTimeout(this.wakeTimer);
		this.wakeTimer = setTimeout(() => {
			this.wakeTimer = 0;
			if (this.lastRect) this.kick();
		}, Math.max(16, Math.round(ms)));
	}

	clearHiddenGlyphs() {
		if (this.hiddenHighlightActive && typeof CSS !== 'undefined' && CSS.highlights) {
			try { CSS.highlights.delete(HIGHLIGHT_NAME); } catch (e) { /* ignore */ }
			this.hiddenHighlightActive = false;
		}
	}

	applyHiddenGlyphs(ranges) {
		if (typeof Highlight === 'undefined' || typeof CSS === 'undefined' || !CSS.highlights) return;
		if (!ranges || !ranges.length) { this.clearHiddenGlyphs(); return; }
		try {
			CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges));
			this.hiddenHighlightActive = true;
		} catch (e) { this.clearHiddenGlyphs(); }
	}


	frame() {
		this.raf = 0;
		const ctx = this.ctx;
		if (!ctx) return;
		ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

		const nowMs = performance.now();
		const winBounds = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
		if (document.querySelector(MODAL_SEL)) {
			this.setCaretHidden(false);
			this.clearHiddenGlyphs();
			return;
		}
		const clip = this.clipRect();
		const info = this.caretInfo();
		if (!info) {
			this.clearHiddenGlyphs();
			this.setCaretHidden(false);
			if (this.confetti.active()) {
				if (this.confetti.draw(ctx, nowMs, clip || winBounds) === 'raf') this.kick();
			}
			return;
		}

		this.lastRect = info.rect;
		this.lastInfo = info;
		const bounds = clip || winBounds;

		const themeEl = info.line?.el || info.el;
		const themeCs = getComputedStyle(themeEl);
		const caretCs = getComputedStyle(info.el);
		const accentCol = parseCssCol(caretCs.borderLeftColor) || parseCssCol(caretCs.color) || cursorColor(this.dark);
		const textCol = parseCssCol(themeCs.color) || (this.dark ? WHITE : BLACK);
		const bgCol = resolveBgCol(themeEl, this.dark);
		const theme = { accent: accentCol, text: textCol };
		const fontFamily = themeCs.fontFamily || 'system-ui, sans-serif';

		if (!info.collapsed) {
			this.clearHiddenGlyphs();
			ctx.save();
			if (clip) { ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip(); }
			fillRectR(ctx, info.rect.x - 1, info.rect.y, 2, info.rect.h, accentCol, 1);
			ctx.restore();
			if (this.confetti.active() && this.confetti.draw(ctx, nowMs, clip || winBounds) === 'raf') this.kick();
			return;
		}

		const k = this.pendingKick;
		this.pendingKick = { wrote: 0, edited: false, erased: 0, dir: 0, gone: '', typed: '', goneCells: null };

		const spec = findCaretSpec(this.cfg.caret);
		const f = {
			r: info.rect,
			cw: info.cw,
			dark: this.dark,
			bg: bgCol,
			bounds,
			theme,
			fontFamily,
			gaze: this.gaze.step(nowMs, k),
			wrote: k.wrote,
			edited: k.edited,
			style: caretStyleAt(info.line, info.idx),
			firmness: this.cfg.firmness,
			jelly: null,
			near: (n) => collectNearLetters(info.line, info.idx, info.rect.y, info.rect.h, n),
			rest: 0,
			caretRestsMs: this.sleeper.caretRestsMs(),
		};

		if (this.cfg.jelly && spec.name === 'Back-man') {
			f.jelly = this.smear.body(nowMs, f);
		}

		let sleepRate = 'idle';
		if (this.cfg.sleep) {
			sleepRate = this.sleeper.observe(nowMs, f, k, (ms) => this.scheduleAfter(ms));
			f.rest = this.sleeper.rested(nowMs);
		} else {
			this.sleeper.wake();
		}

		const caret = this.activeCaret();
		const hideRanges = [];
		let fxRate = 'idle';

		ctx.save();
		if (clip) {
			ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip();
		}
		let bounceRate = 'idle';
		if (this.cfg.bounce) {
			if (this.bounce.draw(ctx, nowMs, f, k, hideRanges)) bounceRate = 'raf';
		} else {
			this.bounce.reset();
		}
		const breath = this.cfg.sleep ? this.sleeper.breathe(nowMs, f) : null;
		const tune = this.tuneFor(spec.name);
		const drawBody = () => {
			fxRate = withTune(tune, () => caret.draw(ctx, nowMs, f, k)) || 'idle';
		};
		if (breath) {
			ctx.save();
			ctx.translate(breath.px, breath.py);
			ctx.scale(breath.sx, breath.sy);
			ctx.translate(-breath.px, -breath.py);
			drawBody();
			ctx.restore();
		} else {
			drawBody();
		}
		if (this.cfg.sleep) {
			const tint = caret.tint ? caret.tint(this.dark, theme) : accentCol;
			withTune(tune, () => this.sleeper.draw(ctx, nowMs, f, tint));
		}
		ctx.restore();

		this.applyHiddenGlyphs(hideRanges);

		let confettiRate = 'idle';
		if (this.confetti.active()) {
			confettiRate = this.confetti.draw(ctx, nowMs, clip || winBounds);
		}

		const needRaf = f.jelly !== null || fxRate === 'raf' || bounceRate === 'raf' || confettiRate === 'raf' || this.gaze.settling();
		const need30 = fxRate === '30' || sleepRate === '30';
		if (needRaf) {
			this.kick();
		} else if (need30) {
			this.scheduleAfter(33);
		}
	}

	// ---- Settings Page with Scratch Pad & Live Tiles ---------------------------------

	async openPage() {
		const panel = this.ui.getActivePanel() || await this.ui.createPanel();
		panel?.navigateToCustomType(CFX2_PAGE_TYPE);
	}

	renderPage(panel) {
		const host = panel.getElement();
		if (!host) return;
		this.closePage();
		panel.setTitle?.('CaretFx-v2');
		const html = (h) => { const t = document.createElement('div'); t.innerHTML = h; return t.firstElementChild; };
		host.innerHTML = `<div class="cfx2-scroll"><div class="cfx2-page">
<div class="cfx2-hero">
  <div><h1>CaretFx-v2</h1><p>Slime-Man (birleşik), katı Slime ve Back-man. Karta tıkla, dişliden rengini ayarla veya aşağıda yazıp silerek dene.</p></div>
  <div class="cfx2-pill"><span class="cfx2-pill-dot"></span><span class="cfx2-pill-name"></span></div>
</div>
<div class="cfx2-label">Try it</div>
<div class="cfx2-notebox"><div class="cfx2-note" contenteditable="true" spellcheck="false"></div><div class="cfx2-pcaret"></div></div>
<div class="cfx2-hint">Yazarken katı Slime, Backspace / Delete ile silerken Back-man devreye girer.</div>
<div class="cfx2-label">Carets (${CARET_SPECS.length})</div>
<div class="cfx2-tiles"></div>
<div class="cfx2-label">Slime Firmness</div>
<div class="cfx2-firm">
  <div class="cfx2-firm-head">
    <div><span class="cfx2-opt-name">Slime katılığı</span><span class="cfx2-opt-note">Artırdıkça slime daha toplu, hızlı toparlanan ve az salınan bir his verir</span></div>
    <span class="cfx2-firm-val"></span>
  </div>
  <div class="cfx2-firm-row">
    <span class="cfx2-firm-end">Yumuşak</span>
    <input class="cfx2-firm-range" type="range" min="0" max="100" step="1" aria-label="Slime katılığı" />
    <span class="cfx2-firm-end">Sert</span>
  </div>
</div>
<div class="cfx2-label">Modifiers</div>
<div class="cfx2-opts"></div>
<button class="cfx2-taskdemo" type="button"><span class="cfx2-taskbox"></span><span class="cfx2-tasklabel">Tick this test task to launch Confetti</span></button>
</div></div>`;
		const root = host.querySelector('.cfx2-page');
		const note = root.querySelector('.cfx2-note');
		const box = root.querySelector('.cfx2-notebox');
		const caret = root.querySelector('.cfx2-pcaret');
		this.page = { root, note, box, caret, n: 0 };

		let saved = null;
		try { saved = localStorage.getItem(CFX2_NOTE_KEY); } catch (e) { /* ignore */ }
		this.fillNote(saved !== null ? saved.split('\n') : CFX2_NOTE_DEFAULT);
		note.addEventListener('paste', (e) => {
			e.preventDefault();
			document.execCommand('insertText', false, (e.clipboardData || window.clipboardData)?.getData('text/plain') || '');
		});
		note.addEventListener('focus', () => this.placePageCaret());
		note.addEventListener('blur', () => this.placePageCaret());

		const firmInput = root.querySelector('.cfx2-firm-range');
		firmInput.addEventListener('input', () => {
			this.update({ firmness: Number(firmInput.value) / 100 }, false, false);
		});
		firmInput.addEventListener('change', () => {
			this.update({ firmness: Number(firmInput.value) / 100 }, false, true);
		});
		firmInput.addEventListener('dblclick', () => {
			this.update({ firmness: SLIME_FIRM_DEFAULT }, false, true);
		});

		const opts = root.querySelector('.cfx2-opts');
		for (const [key, title, desc] of [
			['bounce', 'Letter bounce', 'Each letter stamps in and a little jolt runs back along the line'],
			['sleep', 'Sleepy caret', 'Breathes and floats z\'s after 5 seconds of rest'],
			['jelly', 'Jelly stretch (Back-man)', 'Two-face spring smear & tapered tail on standalone Back-man'],
		]) {
			const sw = html(`<button class="cfx2-opt" role="switch" data-key="${key}"><span><span class="cfx2-opt-name"></span><span class="cfx2-opt-note"></span></span><span class="cfx2-sw"></span></button>`);
			sw.querySelector('.cfx2-opt-name').textContent = title;
			sw.querySelector('.cfx2-opt-note').textContent = desc;
			sw.onclick = () => this.update({ [key]: !this.cfg[key] });
			opts.appendChild(sw);
		}

		const grid = root.querySelector('.cfx2-tiles');
		this.demoTiles = [];
		const visibleSet = new Set();
		if (typeof IntersectionObserver !== 'undefined') {
			this.demoObserver = new IntersectionObserver((entries) => {
				for (const e of entries) {
					if (e.isIntersecting) visibleSet.add(e.target);
					else visibleSet.delete(e.target);
				}
			}, { root: host.querySelector('.cfx2-scroll'), threshold: 0.05 });
		}
		for (const spec of CARET_SPECS) {
			const wrap = html(`<div class="cfx2-tilewrap" data-caret="${spec.name}"><button class="cfx2-tile" data-caret="${spec.name}"><canvas class="cfx2-tile-cv"></canvas><div class="cfx2-tile-meta"><span class="cfx2-tile-name"></span><span class="cfx2-tile-tag"></span></div></button><span class="cfx2-gear" role="button" tabindex="0" aria-haspopup="dialog"><i class="ti ti-settings"></i></span></div>`);
			const tile = wrap.querySelector('.cfx2-tile'), gear = wrap.querySelector('.cfx2-gear');
			tile.querySelector('.cfx2-tile-name').textContent = spec.label || spec.name;
			tile.querySelector('.cfx2-tile-tag').textContent = spec.tag || '';
			tile.onclick = () => this.update({ caret: spec.name });
			gear.setAttribute('aria-label', `Tune ${spec.label || spec.name}`);
			gear.title = 'Tune colour';
			const cv = tile.querySelector('canvas');
			const demo = new CaretDemoTile(spec, cv);
			const toggle = (e) => { e.preventDefault(); e.stopPropagation(); this.toggleTune(spec, wrap, demo); };
			gear.addEventListener('click', toggle);
			gear.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') toggle(e); });
			grid.appendChild(wrap);
			this.demoTiles.push({ tile, demo, cv, spec });
			this.demoObserver?.observe(cv);
		}

		const taskDemo = root.querySelector('.cfx2-taskdemo');
		taskDemo.onclick = () => {
			const done = taskDemo.classList.toggle('done');
			taskDemo.querySelector('.cfx2-taskbox').textContent = done ? '✓' : '';
			if (done) {
				const tb = taskDemo.querySelector('.cfx2-taskbox').getBoundingClientRect();
				this.triggerConfettiAt({ x: tb.left, y: tb.top, w: tb.width, h: tb.height });
			}
		};

		root.addEventListener('mousedown', (e) => {
			if (document.activeElement === note && e.target.closest('.cfx2-tile, .cfx2-gear, .cfx2-opt, .cfx2-taskdemo')) e.preventDefault();
		});

		const loopDemos = (now) => {
			if (!this.page || !this.page.root.isConnected) { this.closePage(); return; }
			const noteCs = getComputedStyle(this.page.note);
			const accent = parseCssCol(getComputedStyle(this.page.root).getPropertyValue('--c2')) || cursorColor(this.dark);
			const text = parseCssCol(noteCs.color) || (this.dark ? WHITE : BLACK);
			const theme = { accent, text };
			for (const item of this.demoTiles) {
				if (this.demoObserver && !visibleSet.has(item.cv)) continue;
				item.demo.render(now, this.dark, theme, this.cfg.jelly, this.cfg.firmness, this.tuneFor(item.spec.name));
			}
			this.demoRaf = requestAnimationFrame(loopDemos);
		};
		this.demoRaf = requestAnimationFrame(loopDemos);
		this.refreshPage();
	}

	refreshPage() {
		const pg = this.page;
		if (!pg) return;
		if (!pg.root.isConnected) { this.closePage(); return; }
		const active = findCaretSpec(this.cfg.caret);
		pg.root.querySelector('.cfx2-pill-name').textContent = active.label || active.name;
		pg.root.querySelectorAll('.cfx2-opt').forEach((b) => b.setAttribute('aria-checked', String(!!this.cfg[b.dataset.key])));
		pg.root.querySelectorAll('.cfx2-tile').forEach((b) => b.classList.toggle('on', b.dataset.caret === active.name));
		const firmPct = Math.round(this.cfg.firmness * 100);
		const firmInput = pg.root.querySelector('.cfx2-firm-range');
		const firmVal = pg.root.querySelector('.cfx2-firm-val');
		if (firmInput && Number(firmInput.value) !== firmPct) firmInput.value = String(firmPct);
		if (firmVal) firmVal.textContent = `${firmnessLabel(this.cfg.firmness)} · ${firmPct}%`;
		this.markTuned();
	}

	fillNote(lines) {
		const pg = this.page;
		const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
		pg.note.innerHTML = lines.map((l) => `<div class="cfx2-row" data-guid="cfx2-${++pg.n}"><span class="cfx2-line">${esc(l) || '<br>'}</span></div>`).join('');
	}

	noteInput() {
		const pg = this.page;
		if (!pg || !pg.root.isConnected) return;
		const { note } = pg, sel = window.getSelection();
		if (!note.children.length) {
			this.fillNote(['']);
			const r = document.createRange();
			r.setStart(note.querySelector('.cfx2-line'), 0);
			r.collapse(true);
			sel.removeAllRanges(); sel.addRange(r);
		}
		const seen = new Set();
		for (const row of Array.from(note.childNodes)) {
			if (!(row instanceof HTMLElement)) { row.remove(); continue; }
			row.classList.add('cfx2-row');
			const line = row.querySelector(':scope > .cfx2-line');
			if (!line || row.childNodes.length !== 1) {
				let at = -1;
				if (sel && sel.focusNode && row.contains(sel.focusNode)) {
					const r = document.createRange(); r.setStart(row, 0); r.setEnd(sel.focusNode, sel.focusOffset); at = r.toString().length;
				}
				const frag = document.createDocumentFragment();
				const take = (n) => {
					if (n.nodeType === 1 && n.classList.contains('cfx2-line')) { while (n.firstChild) take(n.firstChild); n.remove(); }
					else frag.appendChild(n);
				};
				for (const n of Array.from(row.childNodes)) take(n);
				const one = document.createElement('span');
				one.className = 'cfx2-line';
				one.appendChild(frag);
				if (one.textContent) one.querySelectorAll('br').forEach((br) => br.remove());
				if (!one.childNodes.length) one.appendChild(document.createElement('br'));
				one.normalize();
				row.appendChild(one);
				if (at >= 0) this.setCaretIn(one, at);
			}
			const g = row.getAttribute('data-guid');
			if (!g || seen.has(g)) row.setAttribute('data-guid', `cfx2-${++pg.n}`);
			seen.add(row.getAttribute('data-guid'));
		}
		try { localStorage.setItem(CFX2_NOTE_KEY, Array.from(note.querySelectorAll('.cfx2-line')).map((l) => l.textContent).join('\n')); } catch (e) { /* ignore */ }
		this.placePageCaret();
	}

	setCaretIn(el, index) {
		const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		let node = walk.nextNode(), left = index;
		while (node && left > node.data.length) { left -= node.data.length; node = walk.nextNode(); }
		const sel = window.getSelection();
		if (node) sel.collapse(node, left); else sel.collapse(el, 0);
	}

	placePageCaret() {
		const pg = this.page;
		if (!pg) return;
		if (!pg.root.isConnected) { this.closePage(); return; }
		const { note, caret, box } = pg, sel = window.getSelection();
		if (document.activeElement !== note || !sel || !sel.rangeCount || !sel.focusNode || !note.contains(sel.focusNode)) {
			caret.style.display = 'none';
			return;
		}
		const node = sel.focusNode, off = sel.focusOffset;
		const box1 = (a, b) => {
			try {
				const q = document.createRange(); q.setStart(node, a); q.setEnd(node, b);
				const c = q.getClientRects()[0];
				return c && c.height > 0.5 ? c : null;
			} catch (e) { return null; }
		};
		let r = null;
		if (node.nodeType === 3) {
			const c = off < node.data.length ? box1(off, off + 1) : null;
			if (c) r = { x: c.left, y: c.top, h: c.height };
			else { const d = off > 0 ? box1(off - 1, off) : null; if (d) r = { x: d.right, y: d.top, h: d.height }; }
		}
		if (!r) {
			const el = node.nodeType === 3 ? node.parentElement : node;
			const row = (el && el.closest && el.closest('.cfx2-row')) || el;
			const b = row.getBoundingClientRect(), cs = getComputedStyle(row), lh = parseFloat(cs.lineHeight);
			r = { x: b.left + (parseFloat(cs.paddingLeft) || 0), y: b.top + (parseFloat(cs.paddingTop) || 0), h: Number.isFinite(lh) && lh > 0 ? Math.min(lh, b.height || lh) : b.height };
		}
		const bb = box.getBoundingClientRect();
		Object.assign(caret.style, { display: 'block', left: `${r.x - bb.left}px`, top: `${r.y - bb.top}px`, height: `${r.h}px` });
	}

	// ---- Tune Popup (the gear on each tile) --------------------------------------------

	/** Marks the tiles whose caret is tuned, so their gear stays in sight. */
	markTuned() {
		if (!this.page) return;
		this.page.root.querySelectorAll('.cfx2-tilewrap').forEach((w) => w.classList.toggle('tuned', !!this.cfg.tune[w.dataset.caret]));
	}

	toggleTune(spec, wrap, demo) {
		const open = this.tunePop;
		this.closeTune();
		if (open && open.spec === spec) return;
		this.openTune(spec, wrap, demo);
	}

	closeTune() {
		const t = this.tunePop;
		if (!t) return;
		this.tunePop = null;
		t.off.forEach((f) => f());
		t.el.remove();
		t.wrap.classList.remove('tuning');
		t.wrap.style.removeProperty('anchor-name');
		t.gear.setAttribute('aria-expanded', 'false');
	}

	/**
	 * A small popup under the gear: the caret's colour in OKLCH (its hues turned, its chroma scaled, its lightness moved,
	 * each on a slider whose track is drawn in the colours it gives) and its opacity. Changes show at once on the tile and
	 * on the caret; double-click a slider to put it back, Reset puts all back.
	 */
	openTune(spec, wrap, demo) {
		const pg = this.page;
		if (!pg) return;
		const gear = wrap.querySelector('.cfx2-gear');
		const name = spec.label || spec.name;
		const el = document.createElement('div');
		el.className = 'cfx2-pop';
		el.setAttribute('role', 'dialog');
		el.setAttribute('aria-label', `Tune ${name}`);
		el.innerHTML = `<div class="cfx2-pop-head"><span class="cfx2-pop-sw"></span><span class="cfx2-pop-name"></span><button class="cfx2-pop-reset" type="button">Reset</button></div>
<div class="cfx2-pop-sec">Colour <span>OKLCH</span></div><div class="cfx2-pop-color"></div>
<div class="cfx2-pop-sec">Fine tune</div><div class="cfx2-pop-fine"></div>`;
		el.querySelector('.cfx2-pop-name').textContent = name;
		const bg = resolveBgCol(pg.root, this.dark);
		el.style.setProperty('--cfx2-pop-bg', cssCol(withAlpha(bg, 1)));
		const pcs = getComputedStyle(pg.root);   // what it would have inherited inside the page
		el.style.setProperty('--cfx2-pop-ink', pcs.color);
		el.style.setProperty('--c2', pcs.getPropertyValue('--c2'));
		el.style.fontFamily = pcs.fontFamily;
		document.body.appendChild(el);   // fixed, over the panel, so it is not cut off by the page's scroll box

		// the caret's own colour, which the sliders' tracks start from
		const accent = parseCssCol(getComputedStyle(pg.root).getPropertyValue('--c2')) || cursorColor(this.dark);
		const raw = demo.caret.tint ? demo.caret.tint(this.dark, { accent, text: WHITE }) : accent;
		const [bL, bC0, bH] = colOklch(raw || accent);
		const bC = Math.max(bC0, 0.06);   // a grey caret still shows hues on the tracks
		const cur = () => ({ ...TUNE_ID, ...(this.cfg.tune[spec.name] || {}) });
		const ok = (L, C, H, a = 1) => `oklch(${(clamp01(L) * 100).toFixed(1)}% ${Math.max(0, C).toFixed(3)} ${(((H % 360) + 360) % 360).toFixed(1)} / ${a})`;
		const now = () => { const t = cur(); return { t, L: bL + t.l, C: bC * t.c, H: bH + t.h }; };
		const steps = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n)).join(', ');

		const sliders = [];
		const slider = (box, key, label, fmt, track, thumb) => {
			const [min, max] = TUNE_RANGE[key];
			const step = key === 'h' ? 1 : 0.01;
			const row = document.createElement('div');
			row.className = 'cfx2-sl';
			row.innerHTML = `<span class="cfx2-sl-name"></span><div class="cfx2-sl-track" role="slider" tabindex="0"><div class="cfx2-sl-mid"></div><div class="cfx2-sl-thumb"></div></div><span class="cfx2-sl-val"></span>`;
			row.querySelector('.cfx2-sl-name').textContent = label;
			const tr = row.querySelector('.cfx2-sl-track'), th = row.querySelector('.cfx2-sl-thumb'), val = row.querySelector('.cfx2-sl-val');
			tr.setAttribute('aria-label', label);
			tr.setAttribute('aria-valuemin', String(min));
			tr.setAttribute('aria-valuemax', String(max));
			const mid = row.querySelector('.cfx2-sl-mid');
			mid.style.left = `${((TUNE_ID[key] - min) / (max - min)) * 100}%`;   // where the caret's own value is
			const set = (v, save) => {
				v = clamp(Math.round(v / step) * step, min, max);
				if (Math.abs(v - TUNE_ID[key]) < step * 0.5) v = TUNE_ID[key];
				this.setTune(spec.name, { ...cur(), [key]: v }, save);
				paint();
			};
			const fromX = (x) => { const r = tr.getBoundingClientRect(); return min + clamp01((x - r.left) / r.width) * (max - min); };
			let dragging = false;
			tr.addEventListener('pointerdown', (e) => {
				e.preventDefault();
				tr.focus({ preventScroll: true });
				try { tr.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
				dragging = true;
				tr.classList.add('drag');
				set(fromX(e.clientX), false);
			});
			tr.addEventListener('pointermove', (e) => { if (dragging) set(fromX(e.clientX), false); });
			const end = (e) => {
				if (!dragging) return;
				dragging = false;
				try { tr.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
				tr.classList.remove('drag');
				set(cur()[key], true);
			};
			tr.addEventListener('pointerup', end);
			tr.addEventListener('pointercancel', end);
			tr.addEventListener('dblclick', () => set(TUNE_ID[key], true));
			tr.addEventListener('keydown', (e) => {
				const big = e.shiftKey ? 10 : 1, v = cur()[key];
				const to = { ArrowRight: v + step * big, ArrowUp: v + step * big, ArrowLeft: v - step * big, ArrowDown: v - step * big, Home: min, End: max }[e.key];
				if (to === undefined) return;
				e.preventDefault(); e.stopPropagation();
				set(to, true);
			});
			sliders.push(() => {
				const v = cur()[key];
				const u = (v - min) / (max - min);
				th.style.left = `${u * 100}%`;
				tr.style.background = `linear-gradient(to right, ${track()})`;
				th.style.setProperty('--cfx2-thumb', thumb ? thumb() : 'transparent');
				val.textContent = fmt(v);
				tr.setAttribute('aria-valuenow', String(v));
				tr.setAttribute('aria-valuetext', fmt(v));
			});
			box.appendChild(row);
		};
		const color = el.querySelector('.cfx2-pop-color'), fine = el.querySelector('.cfx2-pop-fine');
		const sign = (v, d) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
		slider(color, 'h', 'Hue', (v) => `${sign(v, 0)}°`,
			() => { const n = now(); return steps(12, (u) => ok(n.L, Math.max(n.C, 0.1), bH - 180 + 360 * u)); },
			() => { const n = now(); return ok(n.L, n.C, n.H); });
		slider(color, 'c', 'Chroma', (v) => `×${v.toFixed(2)}`,
			() => { const n = now(); return steps(4, (u) => ok(n.L, bC * 2 * u, n.H)); },
			() => { const n = now(); return ok(n.L, n.C, n.H); });
		slider(color, 'l', 'Lightness', (v) => sign(v, 2),
			() => { const n = now(); return steps(6, (u) => ok(bL - 0.4 + 0.8 * u, n.C, n.H)); },
			() => { const n = now(); return ok(n.L, n.C, n.H); });
		slider(fine, 'a', 'Opacity', (v) => `${Math.round(v * 100)}%`,
			() => { const n = now(); return `${ok(n.L, n.C, n.H, 0)}, ${ok(n.L, n.C, n.H, 1)}`; },
			() => { const n = now(); return ok(n.L, n.C, n.H, n.t.a); });

		const sw = el.querySelector('.cfx2-pop-sw');
		const paint = () => {
			const n = now();
			sw.style.background = ok(n.L, n.C, n.H, n.t.a);
			sliders.forEach((f) => f());
			el.querySelector('.cfx2-pop-reset').disabled = !this.cfg.tune[spec.name];
		};
		el.querySelector('.cfx2-pop-reset').addEventListener('click', () => { this.setTune(spec.name, null, true); paint(); });

		// Beside the tile: on its right where the screen has room, else on its left; its top on the tile's, or its bottom
		// on the tile's near the foot of the screen. CSS anchor positioning does it (plugin.css: .cfx2-pop.anchored) and
		// keeps it there as the page scrolls; without it, the same is worked out here.
		wrap.style.setProperty('anchor-name', '--cfx2-tune');
		const anchored = CSS.supports?.('position-anchor: --cfx2-tune') && CSS.supports('position-try-fallbacks: flip-inline');
		const place = () => {
			if (anchored) return;
			const wr = wrap.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, gap = 10;
			const vw = window.innerWidth, vh = window.innerHeight;
			const right = wr.right + gap + w <= vw - 8 || wr.left - gap - w < 8;
			el.dataset.side = right ? 'right' : 'left';
			el.style.left = `${right ? wr.right + gap : wr.left - gap - w}px`;
			el.style.top = `${clamp(wr.top + h <= vh - 8 ? wr.top : wr.bottom - h, 8, Math.max(8, vh - h - 8))}px`;
		};
		el.classList.add(anchored ? 'anchored' : 'placed');
		paint();
		place();

		const off = [];
		const on = (t, type, fn, opts) => { t.addEventListener(type, fn, opts); off.push(() => t.removeEventListener(type, fn, opts)); };
		on(document, 'pointerdown', (e) => { if (!el.contains(e.target) && !gear.contains(e.target)) this.closeTune(); }, true);
		on(document, 'keydown', (e) => { if (e.key === 'Escape' && this.tunePop?.el === el) { e.stopPropagation(); this.closeTune(); gear.focus(); } }, true);
		on(window, 'resize', place);
		if (!anchored) on(pg.root.closest('.cfx2-scroll') || window, 'scroll', place, { passive: true });
		el.addEventListener('mousedown', (e) => { if (!e.target.closest('.cfx2-sl-track')) e.preventDefault(); });   // the scratch pad keeps its focus

		wrap.classList.add('tuning');
		gear.setAttribute('aria-expanded', 'true');
		this.tunePop = { el, spec, wrap, gear, off };
		requestAnimationFrame(() => el.classList.add('in'));
	}

	closePage() {
		this.closeTune();
		cancelAnimationFrame(this.demoRaf);
		this.demoRaf = 0;
		this.demoObserver?.disconnect();
		this.demoObserver = null;
		this.demoTiles = [];
		if (!this.page) return;
		this.page = null;
		if (this.caretEl && this.caretEl.classList.contains('cfx2-pcaret')) { this.caretEl = null; this.lastRect = null; this.clipT = 0; }
	}
}
