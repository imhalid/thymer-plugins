/**
 * Bookmarks
 *
 * The code of the Bookmarks collection: a custom view, also called Bookmarks, that lays the saved sites out as cards under
 * their category. Each card shows the record's banner as its cover, fading into the card; without one, a cover drawn for
 * the site: soft shapes placed by its domain, ordered-dithered in the category's colour. Under the cover: the favicon and
 * the title on one line, the domain (left out when the title already says it) and two lines of description. Each card takes
 * a tone from its cover (the cover's most vivid colour, or the category's): the card is tinted with it, and its edge takes
 * it under the pointer. A click opens the site; the page button in the cover's corner (or a Cmd/Ctrl-click) opens the
 * record in the other panel, and the trash button beside it asks, in a small dialog, before moving the bookmark to Thymer's trash.
 *
 * Above the cards: one chip per category with its count (a click shows only that category) and the Add bookmark button;
 * Thymer's own search bar above the view filters the cards. The button (or `Bookmarks: add bookmark`) opens a dialog: the
 * link (a link on the clipboard is filled in) and what it is, one tile per category, Other among them; nothing is saved
 * until both are given, so a bookmark never lands in Other by accident. The chosen category chip, if any, is the tile
 * chosen beforehand. The link becomes a record: the page is read for its title, description and preview image
 * (og:image), which become the record's title, Description and banner; a site that does not let itself be read (CORS) is
 * saved with its domain as the title. A link already saved is not added twice.
 *
 * The fields are found by label: URL (url), Description (text), Category (choice). The view must exist in the collection's
 * configuration with "type": "custom" and the label in VIEW.
 */

const VIEW = 'Bookmarks';
const FIELD = { url: 'URL', description: 'Description', category: 'Category', title: 'Title' };
const ENUM = ['red', 'orange', 'green', 'cyan', 'blue', 'purple', 'pink', 'fuchsia', 'rose', 'stone', 'teal', 'sky', 'indigo', 'zinc', 'yellow'];
const OTHER_CHIP = '-other';   // the chosen chip when it is Other's, which has no id ('' is All)
const OTHER = { id: '', label: 'Other', icon: 'ti-bookmark', color: '13' };   // records without a category
const READ_MS = 8000;   // reading a pasted link gives up after this long
const JEV_MS = 10000;
const MICROLINK_URL = 'https://api.microlink.io/?url=';

// ---- TypeSafe Jev classifier (questions, criteria, thresholds in one place) -----------------------------------------
const JEV = {
	endpoint: 'http://127.0.0.1:13109/v1/systemone',
	model: 'jev-latest',
	storageKey: 'bm:jev-api-key',
	endpointKey: 'bm:jev-endpoint',
	relayKey: 'bm:jev-relay',   // '1' once the local relay was found to have a key of its own
	thresholds: { fitYes: 0.7, fitNo: 0.3 },
	categoryCriteria: {
		components: 'Reusable UI component libraries, design systems, widget kits, or React/CSS/HTML interface building blocks (not standalone generators or pure visual shaders).',
		effects: 'Visual effects, animations, WebGL/GLSL shaders, motion libraries, particle demos, or interactive graphics techniques.',
		generators: 'Interactive web apps that generate design or code artifacts such as gradients, color palettes, SVG waves, patterns, meshes, or CSS snippets.',
		assets: 'Downloadable creative assets such as stock photos, icon packs, SVGs, illustrations, 3D models, textures, or audio files (not typography or fonts).',
		fonts: 'Type foundries, font libraries, variable fonts, font pairing tools, or typography showcases.',
		inspiration: 'Design galleries, curated website showcases, portfolios, moodboards, or UI/UX pattern directories for visual inspiration.',
		tools: 'General-purpose web utilities, productivity apps, whiteboards, converters, optimizers, or workflow tools (not code-only developer libraries or single-purpose visual generators).',
		dev: 'Software engineering libraries, APIs, frameworks, documentation, package registries, Git repositories, or programming resources (not AI-specific model platforms).',
		ai: 'Artificial intelligence models, LLM platforms, AI agents, inference APIs, prompt or evaluation tools, or machine learning research hubs.',
		books: 'Books, reading lists, e-book libraries, publishers, bookshops, or technical and non-fiction book catalogs.',
		fun: 'Games, creative web toys, interactive curiosities, comics, music, entertainment, or playful experiments.',
	},
	buildPayload({ url, title, description }, cats, model = 'jev-latest') {
		const active = cats.filter((c) => c.id);
		const labels = active.map((c) => c.label);
		const choiceCriteria = {};
		for (const c of active) {
			choiceCriteria[c.label] = JEV.categoryCriteria[c.id.toLowerCase()]
				|| JEV.categoryCriteria[c.label.toLowerCase()]
				|| `Websites primarily about ${c.label}.`;
		}
		const bookmark = { url, domain: hostOf(url) };
		if (title && title.trim()) bookmark.title = title.trim().slice(0, 240);
		if (description && description.trim()) bookmark.description = description.trim().slice(0, 500);
		return {
			model,
			state: { bookmark },
			questions: {
				fits_listed_category: {
					type: 'noul',
					instructions: 'Does the website in `bookmark` clearly fit one of the user\'s listed bookmark categories?',
					criteria: {
						true: `The website clearly belongs in one of these categories: ${labels.join(', ')}.`,
						false: 'The website is about an unrelated topic outside all listed categories (for example news, recipes, personal blog, travel booking, or government), or there is not enough information to tell what it is.',
					},
				},
				category: {
					type: 'choice',
					instructions: 'Which category best describes what the website in `bookmark` primarily is?',
					criteria: choiceCriteria,
				},
			},
		};
	},
	decide(answers, cats) {
		const fits = typeof answers?.fits_listed_category?.noul === 'number' ? answers.fits_listed_category.noul : null;
		const pick = answers?.category?.choice;
		const probs = answers?.category?.probabilities || {};
		const topProb = typeof probs[pick] === 'number' ? probs[pick] : null;
		const matched = pick ? cats.find((c) => c.id && (c.label.toLowerCase() === String(pick).toLowerCase() || c.id.toLowerCase() === String(pick).toLowerCase())) : null;
		const pct = (v) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '');

		if (fits !== null && fits < JEV.thresholds.fitNo) {
			return { categoryId: '', label: OTHER.label, source: 'jev', fits, topProb, sure: true, badge: `Jev ${pct(1 - fits)}` };
		}
		if (matched && (fits === null || fits >= JEV.thresholds.fitYes)) {
			return { categoryId: matched.id, label: matched.label, source: 'jev', fits, topProb, sure: true, badge: `Jev ${pct(topProb ?? fits)}` };
		}
		if (matched) {
			return { categoryId: matched.id, label: matched.label, source: 'jev', fits, topProb, sure: false, badge: `Jev ~${pct(topProb ?? fits)}` };
		}
		return null;
	},
};

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const normalizeUrl = (s) => {
	s = (s || '').trim();
	if (!s) return null;
	if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
	try { const u = new URL(s); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null; } catch { return null; }
};
const faviconSources = (host) => host ? [
	`https://${host}/favicon.ico`,
	`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`,
	`https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`,
] : [];

/** Domain + keyword heuristics to suggest a matching active category id when adding a link. */
const CAT_RULES = [
	['ai', /openai|anthropic|claude\.ai|chatgpt|huggingface|replicate|midjourney|perplexity|mistral|deepseek|gemini|ollama|langchain|\bllm\b|\bai\b/i],
	['fonts', /fonts\.google|fontshare|fontsource|typewolf|dafont|myfonts|pangrampangram|velvetyne|atipo|fontspring|typography|typeface|\bfonts?\b/i],
	['components', /shadcn|radix-ui|headlessui|aceternity|magicui|reactbits|daisyui|mantine|chakra-ui|mui\.com|ariakit|ark-ui|tailwindui|uiverse|component/i],
	['effects', /shadertoy|threejs|glsl|webgl|gsap|framer\.com\/motion|motion\.dev|rive\.app|spline\.design|lottie|codepen|codrops|shader|animation/i],
	['generators', /generator|haikei|meshgradient|coolors|realtimecolors|svgwaves|neumorphism|glassmorphism|cssgradient|blobmaker|palette|qr-?code/i],
	['assets', /unsplash|pexels|lucide|tabler\.io|heroicons|phosphoricons|iconify|svgrepo|undraw|storyset|iconscout|freepik|polyhaven|textures|icons?/i],
	['inspiration', /dribbble|behance|awwwards|mobbin|godly\.website|siteinspire|land-book|minimal\.gallery|layers\.to|pinterest|cosmos\.so|are\.na|curated|showcase/i],
	['dev', /github\.com|gitlab|npmjs|crates\.io|pypi|stackoverflow|developer\.mozilla|mdn|vercel|netlify|cloudflare|docker|rust-lang|python\.org|typescriptlang|dev\.to|docs\./i],
	['books', /goodreads|openlibrary|gutenberg|amazon\.[^/]+\/.*book|oreilly|manning|pragprog|annas-archive|libgen|bookshop|kitap|ebook/i],
	['tools', /excalidraw|figma|linear|notion|raycast|obsproject|regex101|caniuse|transform\.tools|squoosh|tinypng|ray\.so|carbon\.now|tldraw|calculator|converter/i],
	['fun', /neal\.fun|itch\.io|steampowered|xkcd|youtube|youtu\.be|spotify|twitch|reddit|hackernews|news\.ycombinator|game|music|radio/i],
];
function suggestCategory(url, title, desc, cats) {
	const text = `${hostOf(url)} ${url || ''} ${title || ''} ${desc || ''}`;
	for (const [id, re] of CAT_RULES) {
		if (!re.test(text)) continue;
		const hit = cats.find((c) => c.id && (c.id.toLowerCase() === id || c.label.toLowerCase() === id));
		if (hit) return hit.id;
	}
	return null;
}
const colorVars = (color) => {
	const name = ENUM[Number(color)] || 'zinc';
	return `--bm-fg: var(--enum-${name}-fg); --bm-bg: var(--enum-${name}-bg); --bm-border: var(--enum-${name}-border);`;
};

/** The title already names the site: "druk" for druk.sh, "binthere.gaury.dev" for itself. */
const titleSaysHost = (name, host) => {
	const n = name.toLowerCase().replace(/^www\./, '').replace(/\s+/g, '');
	return !host || n === host || n === host.split('.')[0];
};

/** Any CSS colour (rgb, oklch, a theme variable resolved by the browser) as [r, g, b]. */
const rgbOf = (css) => {
	const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
	g.fillStyle = css;
	g.fillRect(0, 0, 1, 1);
	return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
};

/**
 * A cover's tone: the average of its pixels, each weighted by how vivid it is (saturated, neither dark nor pale), turned
 * into a clear mid-light colour. Null for a cover with almost no colour (a black or white page), which keeps the category's.
 */
const toneOf = (img) => {
	try {
		const N = 24, c = document.createElement('canvas');
		c.width = c.height = N;
		const g = c.getContext('2d', { willReadFrequently: true });
		g.drawImage(img, 0, 0, N, N);
		const d = g.getImageData(0, 0, N, N).data;
		let r = 0, gr = 0, b = 0, w = 0, sat = 0;
		for (let i = 0; i < d.length; i += 4) {
			const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
			const s = (mx - mn) / 255, l = (mx + mn) / 510;
			const k = s * s * Math.max(0, 1 - Math.abs(l - 0.5) * 1.6) + 1e-4;
			r += d[i] * k; gr += d[i + 1] * k; b += d[i + 2] * k; w += k; sat += s;
		}
		if (sat / (N * N) < 0.07) return null;
		r /= w; gr /= w; b /= w;
		const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b), dl = mx - mn || 1;
		const h = mx === r ? ((gr - b) / dl + 6) % 6 : mx === gr ? (b - r) / dl + 2 : (r - gr) / dl + 4;
		return `hsl(${Math.round(h * 60)} ${Math.round(Math.max(55, (dl / 255) * 100))}% 62%)`;
	} catch {
		return null;   // an image from another origin taints the canvas
	}
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const seedOf = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const rng = (seed) => () => {   // mulberry32
	seed = (seed + 0x6D2B79F5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/**
 * The cover of a site that has none: a few soft blobs and a faint wave, placed by the site's domain (so each site keeps its
 * own), ordered-dithered (Bayer 4x4) into two strengths of the category's colour over the card. Drawn at 96x54 and shown
 * pixelated.
 */
const paintDither = (canvas, key) => {
	const W = 96, H = 54;
	canvas.width = W;
	canvas.height = H;
	const [cr, cg, cb] = rgbOf(getComputedStyle(canvas).color);
	const rand = rng(seedOf(key));
	const blobs = Array.from({ length: 3 + Math.floor(rand() * 3) }, () => ({ x: rand() * W, y: rand() * H, r: (0.2 + rand() * 0.4) * W, w: 0.45 + rand() * 0.6 }));
	const angle = rand() * Math.PI, freq = 0.1 + rand() * 0.15, wave = 0.1 + rand() * 0.2;
	const field = new Float32Array(W * H);
	let lo = Infinity, hi = -Infinity;
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		let v = wave * Math.sin((x * Math.cos(angle) + y * Math.sin(angle)) * freq);
		for (const b of blobs) v += b.w * Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2) / (b.r * b.r));
		field[y * W + x] = v;
		lo = Math.min(lo, v); hi = Math.max(hi, v);
	}
	// spread over the whole range, so every cover has empty ground, a dithered middle and solid hearts
	const g = canvas.getContext('2d');
	const img = g.createImageData(W, H), d = img.data;
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		const v = ((field[y * W + x] - lo) / (hi - lo || 1)) ** 1.3;
		const level = Math.floor(v * 2.6 + (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.3);
		if (level <= 0) continue;
		const i = (y * W + x) * 4;
		d[i] = cr; d[i + 1] = cg; d[i + 2] = cb; d[i + 3] = level === 1 ? 70 : 215;
	}
	g.putImageData(img, 0, 0);
};

class Plugin extends CollectionPlugin {

	onLoad() {
		this.covers = new Map();   // blob guid -> Promise of an object URL
		this.tones = new Map();    // cover URL -> its tone (or null), once its image has loaded
		this.favCache = new Map(); // host -> working favicon URL (or null when all sources failed)
		this.category = '';        // the chosen chip, kept while switching to another view and back
		this.lastRecords = [];     // what the view showed last, drawn at once when it opens again
		this.views.register(VIEW, (ctx) => this.createView(ctx));
		this.dialog = null;        // the open Add / Edit / Confirm / Key dialog
		this.cmds = [
			this.ui.addCommandPaletteCommand({ label: 'Bookmarks: add bookmark', icon: 'ti-bookmark', onSelected: () => this.openBookmarkDialog({ mode: 'add', category: this.category }) }),
			this.ui.addCommandPaletteCommand({ label: 'Bookmarks: set Jev API key', icon: 'ti-key', onSelected: () => this.openJevKeyDialog() }),
			this.ui.addCommandPaletteCommand({ label: 'Bookmarks: auto-categorize uncategorized (Jev)', icon: 'ti-sparkles', onSelected: () => this.autoCategorizeUncategorized() }),
		];
	}

	onUnload() {
		for (const c of this.cmds || []) c?.remove?.();
		this.dialog?.close(true);
		for (const p of this.covers.values()) p.then((u) => u && URL.revokeObjectURL(u));
	}

	jevApiKey() {
		try {
			const local = (localStorage.getItem(JEV.storageKey) || '').trim();
			if (local) return local;
		} catch { /* private window */ }
		const cfg = this.getConfiguration()?.custom?.jevApiKey;
		return typeof cfg === 'string' ? cfg.trim() : '';
	}

	setJevApiKey(key) {
		const clean = (key || '').trim();
		try {
			if (clean) localStorage.setItem(JEV.storageKey, clean);
			else localStorage.removeItem(JEV.storageKey);
		} catch { /* ignore */ }
	}

	jevEndpoint() {
		try {
			const local = (localStorage.getItem(JEV.endpointKey) || '').trim();
			if (local) return local;
		} catch { /* private window */ }
		const cfg = this.getConfiguration()?.custom?.jevEndpoint;
		return (typeof cfg === 'string' && cfg.trim()) || JEV.endpoint;
	}

	/** Whether links can be sent to Jev: with a key kept here, or through a relay that has its own (TYPESAFE_API_KEY). */
	jevOn() {
		if (this.jevApiKey()) return true;
		try { return localStorage.getItem(JEV.relayKey) === '1'; } catch { return false; }
	}

	/** Asks the relay on this computer whether it has a key of its own; only when Jev was asked for by hand, never unasked. */
	async findRelay() {
		const endpoint = this.jevEndpoint();
		let has = false;
		try {
			if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(endpoint).hostname)) return false;
			const res = await fetch(endpoint, { signal: AbortSignal.timeout(1500) });
			has = res.ok && (await res.json())?.key === true;
		} catch { /* not running */ }
		this.keepRelay(has);
		return has;
	}
	keepRelay(on) {
		try { if (on) localStorage.setItem(JEV.relayKey, '1'); else localStorage.removeItem(JEV.relayKey); } catch { /* private window */ }
	}

	/** Calls TypeSafe Jev (Choice + companion Noul) via local CORS proxy and maps probabilities in code. */
	async classifyWithJev({ url, title, description }, cats) {
		const apiKey = this.jevApiKey();
		if (!apiKey && !this.jevOn()) return { skipped: true };
		const custom = this.getConfiguration()?.custom || {};
		const endpoint = this.jevEndpoint();
		const model = (typeof custom.jevModel === 'string' && custom.jevModel.trim()) || JEV.model;
		const payload = JEV.buildPayload({ url, title, description }, cats, model);
		if (!Object.keys(payload.questions.category.criteria).length) return { skipped: true };
		try {
			const res = await fetch(endpoint, {
				method: 'POST',
				headers: { ...(apiKey ? { 'Authorization': `Bearer ${apiKey}` } : {}), 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(JEV_MS),
			});
			if (!res.ok) {
				let detail = '';
				try { const j = await res.json(); detail = typeof j?.detail === 'string' ? j.detail : JSON.stringify(j?.detail || ''); } catch { /* ignore */ }
				if (!apiKey && res.status === 401) this.keepRelay(false);      // started without its key this time
				const msg = res.status === 401 || res.status === 403
					? `Jev API key rejected (${res.status})`
					: res.status === 429
						? 'Jev rate limit reached (429)'
						: `Jev error (${res.status})`;
				console.warn('Bookmarks Jev:', msg, detail, payload);
				return { error: msg, status: res.status };
			}
			const data = await res.json();
			const decision = JEV.decide(data?.answers, cats);
			if (!decision) return { error: 'Jev returned an unexpected answer' };
			return { ...decision, model: data?.model || model };
		} catch (e) {
			console.warn('Bookmarks Jev request failed:', e, payload);
			return { error: 'Jev proxy not running (run: python3 plugins/bookmarks/jev_proxy.py)' };
		}
	}

	/** Small dialog to store or clear the TypeSafe Jev API key in localStorage on this device. */
	openJevKeyDialog(onDone = null) {   // onDone: called when the user leaves it, whichever way
		const prevDialog = this.dialog;
		if (prevDialog) prevDialog.close(true);
		const opener = document.activeElement;
		const current = this.jevApiKey();
		const overlay = document.createElement('div');
		overlay.className = 'bm-overlay';
		overlay.innerHTML = `<form class="bm-dialog bm-key-dlg" role="dialog" aria-modal="true" aria-labelledby="bm-key-title" novalidate>` +
			`<div class="bm-dlg-top-btns"><button type="button" class="bm-dlg-x" title="Close" aria-label="Close"><i class="ti ti-x"></i></button></div>` +
			`<h2 id="bm-key-title">TypeSafe Jev API Key</h2>` +
			`<p class="bm-dlg-sub">Used to classify bookmarks into your categories with calibrated probabilities. Saved only in this device's browser storage.</p>` +
			`<div class="bm-dlg-label">API Key</div>` +
			`<div class="bm-dlg-url"><span class="bm-dlg-lead"><i class="ti ti-key"></i></span>` +
			`<input class="bm-in-key" type="password" placeholder="Paste your TypeSafe API key" spellcheck="false" autocomplete="off" value="${this.ui.htmlEscape(current)}"></div>` +
			`<div class="bm-dlg-foot">` +
			(current ? `<button type="button" class="bm-dlg-cancel bm-key-clear">Clear key</button>` : '') +
			`<button type="button" class="bm-dlg-cancel bm-key-cancel">Cancel</button>` +
			`<button type="submit" class="bm-dlg-go">Save key</button></div></form>`;

		const input = overlay.querySelector('.bm-in-key');
		const close = (now) => {
			if (this.dialog?.overlay !== overlay) return;
			this.dialog = null;
			document.removeEventListener('keydown', onKey, true);
			if (now) overlay.remove();
			else { overlay.classList.add('out'); setTimeout(() => overlay.remove(), 140); }
			if (opener?.isConnected && opener.focus) opener.focus();
		};
		const leave = () => { if (this.dialog?.overlay !== overlay) return; close(); onDone?.(); };
		const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); } };
		overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) leave(); });
		for (const type of ['keydown', 'keyup', 'keypress']) overlay.addEventListener(type, (e) => e.stopPropagation());
		overlay.querySelector('.bm-dlg-x').addEventListener('click', leave);
		overlay.querySelector('.bm-key-cancel').addEventListener('click', leave);
		overlay.querySelector('.bm-key-clear')?.addEventListener('click', () => {
			this.setJevApiKey('');
			this.ui.addToaster({ title: 'Jev API key cleared', dismissible: true, autoDestroyTime: 2000 });
			leave();
		});
		overlay.querySelector('form').addEventListener('submit', (e) => {
			e.preventDefault();
			const val = input.value.trim();
			this.setJevApiKey(val);
			this.ui.addToaster({ title: val ? 'Jev API key saved' : 'Jev API key cleared', dismissible: true, autoDestroyTime: 2200 });
			leave();
		});

		const css = getComputedStyle(document.body);
		const surface = css.getPropertyValue('--panel-bg-color').trim() || (css.backgroundColor !== 'rgba(0, 0, 0, 0)' ? css.backgroundColor : '');
		if (surface) overlay.style.setProperty('--bm-surface', surface);
		document.addEventListener('keydown', onKey, true);
		document.body.appendChild(overlay);
		this.dialog = { overlay, focus: () => input.focus(), close };
		input.focus();
	}

	/** Classifies all bookmarks currently without a category (Other) using Jev. */
	async autoCategorizeUncategorized() {
		if (!this.jevOn() && !(await this.findRelay())) {
			this.ui.addToaster({ title: 'Set your Jev API key first', message: 'Opening API key dialog…', dismissible: true, autoDestroyTime: 2500 });
			this.openJevKeyDialog();
			return;
		}
		const cats = this.categories();
		const records = await this.collection.getAllRecords();
		const uncat = records.filter((r) => !r.prop(FIELD.category)?.choice() && normalizeUrl(r.text(FIELD.url)));
		if (!uncat.length) {
			this.ui.addToaster({ title: 'All bookmarks are categorized', dismissible: true, autoDestroyTime: 2200 });
			return;
		}
		this.ui.addToaster({ title: `Classifying ${uncat.length} bookmark${uncat.length > 1 ? 's' : ''} with Jev…`, dismissible: true, autoDestroyTime: 2500 });
		let moved = 0, errors = 0;
		for (const rec of uncat) {
			const url = normalizeUrl(rec.text(FIELD.url));
			let title = rec.getName() || '';
			let description = rec.text(FIELD.description) || '';
			if (!description && titleSaysHost(title, hostOf(url))) {
				const meta = await this.readPage(url);
				if (meta.title) title = meta.title;
				if (meta.description) description = meta.description;
			}
			const res = await this.classifyWithJev({ url, title, description }, cats);
			if (res.error) {
				errors++;
				if (res.status === 401 || res.status === 403) {
					this.ui.addToaster({ title: res.error, dismissible: true, autoDestroyTime: 4000 });
					return;
				}
				continue;
			}
			if (res.sure && res.categoryId) {
				if (this.applyCategory(rec, res.label)) moved++;
			}
		}
		this.ui.addToaster({
			title: `Jev categorized ${moved} of ${uncat.length}`,
			message: errors ? `${errors} failed — check console` : (moved < uncat.length ? 'Remaining stayed in Other' : undefined),
			dismissible: true,
			autoDestroyTime: 3500,
		});
	}

	/** Loads a site's favicon with automatic fallbacks (/favicon.ico -> Google S2 -> DuckDuckGo -> monogram). */
	bindFavicon(img, host, onLoad) {
		const wrap = img.parentElement;
		if (!host) { wrap?.classList.add('none'); img.remove(); return; }
		if (this.favCache.has(host)) {
			const cached = this.favCache.get(host);
			if (!cached) { wrap?.classList.add('none'); img.remove(); return; }
			img.onload = () => onLoad?.();
			img.src = cached;
			return;
		}
		const list = faviconSources(host);
		let idx = 0;
		const tryNext = () => {
			if (idx >= list.length) {
				this.favCache.set(host, null);
				wrap?.classList.add('none');
				return;
			}
			const src = list[idx++];
			img.onload = () => {
				if (img.naturalWidth < 2 && idx < list.length) { tryNext(); return; }
				this.favCache.set(host, src);
				onLoad?.();
			};
			img.onerror = tryNext;
			img.src = src;
		};
		tryNext();
	}

	/** Assigns a record's Category choice (or clears it to Other when label is empty). */
	applyCategory(record, categoryLabel) {
		const prop = record.prop(FIELD.category);
		if (!prop) return !categoryLabel;
		if (!categoryLabel) {
			try { prop.set(null); } catch { /* fallback */ }
			if (prop.choice()) { try { prop.removeValueAt(0); } catch { /* ignore */ } }
			return true;
		}
		return !!prop.setChoice(categoryLabel);
	}

	/** The categories in the order the Category field lists them, then Other. */
	categories() {
		const field = (this.getConfiguration().fields || []).find((f) => f.label === FIELD.category);
		const list = (field?.choices || []).filter((c) => c.active !== false);
		return [...list, OTHER];
	}

	createView(ctx) {
		const esc = (s) => this.ui.htmlEscape(s || '');
		const state = { category: this.category, records: [] };
		let root, chips, groups;

		// the section a card is in: its category, or Other when it has none (or one that is no longer there)
		const groupOf = (r, cats) => (cats.some((c) => c.id && c.id === r.category) ? r.category : '');
		const matches = (r, cats) => !state.category || (groupOf(r, cats) || OTHER_CHIP) === state.category;
		const keepChip = () => {      // back to All when the last card of the chosen chip has gone
			const cats = this.categories();
			if (state.category && !state.records.some((r) => matches(r, cats))) state.category = this.category = '';
		};

		const read = (record) => {
			const url = record.text(FIELD.url) || '';
			const prop = record.prop(FIELD.category);
			return {
				guid: record.guid, record, url, host: hostOf(url),
				name: record.getName() || hostOf(url) || 'Untitled',
				description: record.text(FIELD.description) || '',
				category: prop?.choice() || '',
			};
		};

		const renderChips = (cats, showAllForDrag = false) => {
			const count = (id) => state.records.filter((r) => groupOf(r, cats) === id).length;
			const visibleCats = showAllForDrag ? cats : cats.filter((c) => count(c.id));
			chips.innerHTML = `<button class="bm-chip${state.category ? '' : ' on'}" data-cat="" data-all="1">All <span>${state.records.length}</span></button>` +
				visibleCats.map((c) => `<button class="bm-chip${state.category === (c.id || OTHER_CHIP) ? ' on' : ''}${!count(c.id) ? ' empty-drop' : ''}" data-cat="${esc(c.id)}" style="${colorVars(c.color)}">` +
					`<i class="ti ${esc(c.icon)}"></i>${esc(c.label)} <span>${count(c.id)}</span></button>`).join('');
		};

		const dither = (el, r) => {
			const canvas = document.createElement('canvas');
			canvas.className = 'bm-dither';
			el.querySelector('.bm-cover').prepend(canvas);
			if (el.isConnected) paintDither(canvas, r.host || r.name);   // otherwise painted once its section is in the page
		};

		const card = (r, cat) => {
			const el = document.createElement('a');
			el.className = 'bm-card';
			el.href = r.url || '#';
			el.dataset.guid = r.guid;
			el.draggable = true;
			el.style.cssText = colorVars(cat.color);
			const letter = esc((r.name.match(/[\p{L}\p{N}]/u) || [''])[0]);
			el.innerHTML = `<div class="bm-cover"><div class="bm-actions">` +
				`<button class="bm-act bm-copy" title="Copy link" type="button"><i class="ti ti-copy"></i></button>` +
				`<button class="bm-act bm-edit" title="Edit bookmark" type="button"><i class="ti ti-pencil"></i></button>` +
				`<button class="bm-act bm-del" title="Delete bookmark" type="button"><i class="ti ti-trash"></i></button>` +
				`<button class="bm-act bm-page" title="Open page" type="button"><i class="ti ti-file-text"></i></button>` +
				`</div></div>` +
				`<div class="bm-text"><div class="bm-head"><span class="bm-fav${r.host ? '' : ' none'}">` +
				(r.host ? `<img alt="">` : '') + `<b>${letter}</b></span>` +
				`<span class="bm-title">${esc(r.name)}</span></div>` +
				(titleSaysHost(r.name, r.host) ? '' : `<div class="bm-host">${esc(r.host)}</div>`) +
				`<div class="bm-desc">${esc(r.description)}</div></div>`;
			const fav = el.querySelector('.bm-fav img');
			if (fav) this.bindFavicon(fav, r.host);

			const fv = r.record.getBanner();
			if (!(fv && (fv.guid || fv.imgUrl))) dither(el, r);
			else this.coverUrl(r.record).then((src) => {
				if (ctx.isDestroyed()) return;
				if (!src) { dither(el, r); return; }
				const cover = el.querySelector('.bm-cover');
				const img = new Image();
				img.className = 'bm-img';
				img.alt = '';
				// a cover seen before is in the image cache: shown at once, in its tone, without fading in
				if (this.tones.has(src)) {
					const tone = this.tones.get(src);
					if (tone) el.style.setProperty('--bm-tone', tone);
					cover.classList.add('has-img', 'seen');
				}
				img.onload = () => {
					if (!this.tones.has(src)) {
						this.tones.set(src, toneOf(img));
						const tone = this.tones.get(src);
						if (tone) el.style.setProperty('--bm-tone', tone);
					}
					cover.classList.add('has-img');
				};
				img.onerror = () => { img.remove(); dither(el, r); };
				img.src = src;
				el.querySelector('.bm-cover').prepend(img);
			});
			return el;
		};

		const renderGroups = () => {
			const cats = this.categories();
			renderChips(cats, false);
			const shown = state.records.filter((r) => matches(r, cats));
			groups.replaceChildren();
			if (!shown.length) {
				groups.innerHTML = `<div class="bm-empty">${state.records.length ? 'Nothing matches.' : 'No bookmarks yet. Paste a link above.'}</div>`;
				return;
			}
			for (const cat of cats) {
				const inCat = shown.filter((r) => groupOf(r, cats) === cat.id);
				if (!inCat.length) continue;
				const section = document.createElement('section');
				section.className = 'bm-group';
				section.dataset.cat = cat.id;
				section.style.cssText = colorVars(cat.color);
				section.innerHTML = `<h3><i class="ti ${esc(cat.icon)}"></i>${esc(cat.label)}<span>${inCat.length}</span></h3><div class="bm-grid"></div>`;
				const grid = section.querySelector('.bm-grid');
				for (const r of inCat.sort((a, b) => a.name.localeCompare(b.name))) grid.append(card(r, cat));
				groups.append(section);
				for (const canvas of section.querySelectorAll('.bm-dither')) {
					const r = state.records.find((x) => x.guid === canvas.closest('.bm-card').dataset.guid);
					paintDither(canvas, r.host || r.name);
				}
			}
		};

		const moveCategory = (guid, targetCatId) => {
			const r = state.records.find((x) => x.guid === guid);
			if (!r || r.category === targetCatId) return;
			const cat = this.categories().find((c) => c.id === targetCatId) || OTHER;
			const ok = this.applyCategory(r.record, cat.id ? cat.label : '');
			if (!ok) {
				this.ui.addToaster({ title: 'Could not move bookmark', dismissible: true, autoDestroyTime: 3000 });
				return;
			}
			r.category = cat.id;
			keepChip();
			renderGroups();
			this.ui.addToaster({ title: `Moved to ${cat.label}`, message: r.name, dismissible: true, autoDestroyTime: 2000 });
		};

		const copyLink = async (btn, guid) => {
			const r = state.records.find((x) => x.guid === guid);
			if (!r?.url) {
				this.ui.addToaster({ title: 'No URL on this bookmark', dismissible: true, autoDestroyTime: 2000 });
				return;
			}
			try {
				await navigator.clipboard.writeText(r.url);
				const ic = btn.querySelector('.ti');
				if (ic) { ic.className = 'ti ti-check'; setTimeout(() => { ic.className = 'ti ti-copy'; }, 1200); }
				this.ui.addToaster({ title: 'Link copied', message: r.host || r.url, dismissible: true, autoDestroyTime: 1800 });
			} catch {
				this.ui.addToaster({ title: 'Could not copy link', dismissible: true, autoDestroyTime: 2500 });
			}
		};

		const editCard = (guid) => {
			const r = state.records.find((x) => x.guid === guid);
			if (!r) return;
			this.openBookmarkDialog({
				mode: 'edit',
				item: r,
				onSaved: (updated) => {
					Object.assign(r, updated);
					keepChip();
					renderGroups();
				},
			});
		};

		// the cards are drawn again only when a record has changed (the first onRefresh brings what onLoad drew)
		let drawn = null;
		const show = (records) => {
			const sig = records.map((r) => r.guid + ':' + (r.getUpdatedAt()?.getTime() ?? '')).join(',');
			if (sig === drawn) return;
			drawn = sig;
			this.lastRecords = records;
			state.records = records.map(read);
			renderGroups();
		};

		// asks first, then the card goes at once (Thymer's own list follows with the next refresh)
		const remove = (guid) => {
			const r = state.records.find((x) => x.guid === guid);
			if (!r) return;
			this.confirmDelete(r, () => {
				state.records = state.records.filter((x) => x.guid !== guid);
				this.lastRecords = this.lastRecords.filter((x) => x.guid !== guid);
				keepChip();
				renderGroups();
			});
		};

		const openCard = (el, e) => {
			const r = state.records.find((x) => x.guid === el.dataset.guid);
			if (!r) return;
			if (e && (e.metaKey || e.ctrlKey) || !r.url) ctx.openRecordInOtherPanel(r.guid);
			else window.open(r.url, '_blank', 'noopener');
		};

		return {
			onLoad: () => {
				ctx.makeWideLayout();
				root = ctx.getElement();
				root.classList.add('bm');
				root.innerHTML = `<div class="bm-bar"><div class="bm-chips"></div>` +
					`<button class="bm-add" type="button"><i class="ti ti-plus"></i>Add bookmark</button>` +
					`</div><div class="bm-groups"></div>`;
				chips = root.querySelector('.bm-chips');
				groups = root.querySelector('.bm-groups');
				root.querySelector('.bm-add').addEventListener('click', () => this.openBookmarkDialog({ mode: 'add', category: state.category }));
				chips.addEventListener('click', (e) => {
					const chip = e.target.closest('.bm-chip');
					if (!chip) return;
					const want = chip.dataset.all ? '' : chip.dataset.cat || OTHER_CHIP;
					state.category = this.category = state.category === want ? '' : want;
					renderGroups();
				});
				groups.addEventListener('click', (e) => {
					const el = e.target.closest('.bm-card');
					if (!el) return;
					e.preventDefault();
					const copyBtn = e.target.closest('.bm-copy');
					if (copyBtn) copyLink(copyBtn, el.dataset.guid);
					else if (e.target.closest('.bm-edit')) editCard(el.dataset.guid);
					else if (e.target.closest('.bm-page')) ctx.openRecordInOtherPanel(el.dataset.guid);
					else if (e.target.closest('.bm-del')) remove(el.dataset.guid);
					else openCard(el, e);
				});

				// Drag-and-drop cards onto any category chip or category section to recategorize
				let draggingGuid = null;
				const clearDropOver = () => root.querySelectorAll('.drop-over').forEach((n) => n.classList.remove('drop-over'));
				groups.addEventListener('dragstart', (e) => {
					const el = e.target.closest('.bm-card');
					if (!el) return;
					draggingGuid = el.dataset.guid;
					e.dataTransfer.effectAllowed = 'move';
					e.dataTransfer.setData('text/plain', draggingGuid);
					el.classList.add('bm-dragging');
					root.classList.add('bm-drag-active');
					renderChips(this.categories(), true);
				});
				groups.addEventListener('dragend', () => {
					draggingGuid = null;
					root.querySelectorAll('.bm-dragging').forEach((n) => n.classList.remove('bm-dragging'));
					root.classList.remove('bm-drag-active');
					clearDropOver();
					renderChips(this.categories(), false);
				});
				const bindDropZone = (container, selector) => {
					container.addEventListener('dragover', (e) => {
						if (!draggingGuid) return;
						const target = e.target.closest(selector);
						if (!target || target.dataset.all === '1') return;
						e.preventDefault();
						e.dataTransfer.dropEffect = 'move';
						clearDropOver();
						target.classList.add('drop-over');
					});
					container.addEventListener('dragleave', (e) => {
						const target = e.target.closest(selector);
						if (target && !target.contains(e.relatedTarget)) target.classList.remove('drop-over');
					});
					container.addEventListener('drop', (e) => {
						if (!draggingGuid) return;
						const target = e.target.closest(selector);
						if (!target || target.dataset.all === '1') return;
						e.preventDefault();
						const guid = draggingGuid;
						draggingGuid = null;
						root.classList.remove('bm-drag-active');
						clearDropOver();
						moveCategory(guid, target.dataset.cat ?? '');
					});
				};
				bindDropZone(chips, '.bm-chip');
				bindDropZone(groups, '.bm-group');
				// draw at once, not a frame later in the first onRefresh: what the view holds, or else what it showed last time
				const records = ctx.getAllRecords();
				if (records.length || this.lastRecords.length) show(records.length ? records : this.lastRecords);
			},
			onRefresh: ({ records }) => show(records),
			onKeyboardNavigation: () => {},
			onPanelResize: () => {},
			onFocus: () => {},
			onBlur: () => {},
			onDestroy: () => {},
		};
	}

	/** A record's banner as an image URL, or null when it has none of its own (a built-in banner class is drawn as a tile). */
	coverUrl(record) {
		const fv = record.getBanner();
		if (!fv) return Promise.resolve(null);
		if (fv.imgUrl) return Promise.resolve(fv.imgUrl);
		if (!fv.guid) return Promise.resolve(null);
		if (!this.covers.has(fv.guid)) {
			this.covers.set(fv.guid, (async () => {
				const blob = await this.data.getBlobFromPropertyFileValue(fv);
				const data = blob && await blob.download();
				return data ? URL.createObjectURL(new Blob([data], { type: blob.contentType || 'image/jpeg' })) : null;
			})().catch(() => null));
		}
		return this.covers.get(fv.guid);
	}

	/** The record that already holds this link, if any. */
	async findSaved(url) {
		return (await this.collection.getAllRecords()).find((r) => normalizeUrl(r.text(FIELD.url)) === url) || null;
	}

	/** Save a link as a record, using prefetched/edited metadata when provided. */
	async addBookmark(url, categoryLabel, override = null) {
		const existing = await this.findSaved(url);
		if (existing) {
			this.ui.addToaster({ title: 'Already saved', message: existing.getName(), dismissible: true, autoDestroyTime: 3000 });
			return existing;
		}
		const meta = override?.fetched ? override : { ...(await this.readPage(url)), ...(override || {}) };
		const title = (override?.title || '').trim() || meta.title || hostOf(url);
		const description = (override?.description ?? meta.description ?? '').trim();
		const guid = this.collection.createRecord(title);
		const record = guid && await this.waitForRecord(guid);
		if (!record) { this.ui.addToaster({ title: 'Could not save the link', dismissible: true, autoDestroyTime: 4000 }); return null; }
		record.prop(FIELD.url)?.set(url);
		if (description) record.prop(FIELD.description)?.set(description);
		const filed = this.applyCategory(record, categoryLabel);
		if (meta.image) await this.setCover(record, meta.image);
		this.ui.addToaster(filed
			? { title: 'Bookmark saved', message: title, dismissible: true, autoDestroyTime: 2500 }
			: { title: 'Bookmark saved without a category', message: `No category is called “${categoryLabel}”`, dismissible: true, autoDestroyTime: 5000 });
		return record;
	}

	/** Backwards-compatible entry point. */
	openAddDialog(category = '') { this.openBookmarkDialog({ mode: 'add', category }); }

	/**
	 * Unified Add / Edit bookmark dialog: link with live CORS-resilient metadata fetch & thumbnail preview,
	 * editable title & description, and category tiles with automatic category suggestion.
	 */
	openBookmarkDialog({ mode = 'add', category = '', item = null, onSaved = null, draft = null } = {}) {   // draft: what was in it, when it comes back
		if (this.dialog) { this.dialog.focus(); return; }
		const isEdit = mode === 'edit' && !!item;
		const esc = (s) => this.ui.htmlEscape(s || '');
		const cats = this.categories();
		let chosen = isEdit
			? (cats.some((c) => c.id === item.category) ? item.category : '')
			: category === OTHER_CHIP ? '' : (cats.some((c) => c.id && c.id === category) ? category : null);
		let userPickedCat = isEdit || chosen !== null;
		let suggestedCat = null;
		let suggestedBadge = 'Auto';
		let busy = false, fetching = false, shownHost = '', fetchSeq = 0, fetchTimer = 0;
		let fetchedMeta = null;   // { url, title, description, image }
		let fromClipboard = false;   // the link was filled in from the clipboard and not taken up yet: no server hears of it until it is
		let titleDirty = isEdit, descDirty = isEdit;
		const opener = document.activeElement;
		const hasJev = this.jevOn();

		const overlay = document.createElement('div');
		overlay.className = 'bm-overlay';
		overlay.innerHTML = `<form class="bm-dialog" role="dialog" aria-modal="true" aria-labelledby="bm-dlg-title" novalidate>` +
			`<div class="bm-dlg-top-btns">` +
			`<button type="button" class="bm-dlg-key${hasJev ? ' active' : ''}" title="${hasJev ? 'Jev API key configured (click to change)' : 'Set TypeSafe Jev API key'}" aria-label="Jev API key"><i class="ti ti-key"></i></button>` +
			`<button type="button" class="bm-dlg-x" title="Close" aria-label="Close"><i class="ti ti-x"></i></button></div>` +
			`<h2 id="bm-dlg-title">${isEdit ? 'Edit bookmark' : 'Add bookmark'}</h2>` +
			`<p class="bm-dlg-sub">${isEdit ? 'Update details, refresh metadata, or classify with Jev.' : 'Paste a link — title, description, cover and category are filled automatically.'}</p>` +
			`<div class="bm-dlg-label">Link</div>` +
			`<div class="bm-dlg-url"><span class="bm-dlg-lead"><i class="ti ti-link"></i><img alt=""></span>` +
			`<input class="bm-in-url" type="text" inputmode="url" placeholder="Paste a link, like example.com" spellcheck="false" autocomplete="off" aria-label="Link" value="${esc(isEdit ? item.url : '')}">` +
			`<button type="button" class="bm-dlg-ref" title="Fetch title, description & cover"><i class="ti ti-refresh"></i></button></div>` +
			`<div class="bm-dlg-meta"><div class="bm-dlg-thumb"><img alt=""><i class="ti ti-photo"></i></div>` +
			`<div class="bm-dlg-fields">` +
			`<input class="bm-in-title" type="text" placeholder="Title (auto-filled)" aria-label="Title" value="${esc(isEdit ? item.name : '')}">` +
			`<input class="bm-in-desc" type="text" placeholder="Short description (optional)" aria-label="Description" value="${esc(isEdit ? item.description : '')}">` +
			`</div></div>` +
			`<div class="bm-dlg-label bm-dlg-label-row"><span>Category</span>` +
			`<button type="button" class="bm-dlg-jev" title="${hasJev ? 'Ask TypeSafe Jev to pick the category' : 'Set Jev API key to auto-classify'}"><i class="ti ti-sparkles"></i><span>Ask Jev</span></button></div>` +
			`<div class="bm-dlg-tiles" role="radiogroup" aria-label="Category">` +
			cats.map((c) => `<button type="button" class="bm-tile" role="radio" aria-checked="false" data-cat="${esc(c.id)}" style="${colorVars(c.color)}">` +
				`<span class="bm-tile-ic"><i class="ti ${esc(c.icon)}"></i></span><span class="bm-tile-name">${esc(c.label)}</span>` +
				`<span class="bm-tile-sug">Auto</span><i class="ti ti-check bm-tile-tick"></i></button>`).join('') +
			`</div>` +
			`<div class="bm-dlg-note" role="status" aria-live="polite"></div>` +
			`<div class="bm-dlg-foot"><span class="bm-dlg-keys"><kbd>Esc</kbd> close <kbd>\u2318\u21b5</kbd> ${isEdit ? 'save' : 'add'}</span>` +
			`<button type="button" class="bm-dlg-cancel">Cancel</button>` +
			`<button type="submit" class="bm-dlg-go"><span class="bm-spin"></span><span class="bm-dlg-go-text">${isEdit ? 'Save changes' : 'Add bookmark'}</span></button></div></form>`;

		const $ = (sel) => overlay.querySelector(sel);
		const form = $('.bm-dialog'), input = $('.bm-in-url'), titleIn = $('.bm-in-title'), descIn = $('.bm-in-desc');
		const urlBox = $('.bm-dlg-url'), lead = $('.bm-dlg-lead'), fav = $('.bm-dlg-lead img'), refBtn = $('.bm-dlg-ref');
		const keyBtn = $('.bm-dlg-key'), jevBtn = $('.bm-dlg-jev');
		const thumbWrap = $('.bm-dlg-thumb'), thumbImg = $('.bm-dlg-thumb img');
		const tilesEl = $('.bm-dlg-tiles'), note = $('.bm-dlg-note'), go = $('.bm-dlg-go'), goText = $('.bm-dlg-go-text');
		const tiles = [...overlay.querySelectorAll('.bm-tile')];

		const setNote = (text, kind) => { note.textContent = text || ''; note.className = 'bm-dlg-note' + (text ? ' on ' + (kind || '') : ''); };

		const setThumb = (src) => {
			if (!src) { thumbWrap.classList.remove('has-img'); thumbImg.removeAttribute('src'); return; }
			thumbImg.onload = () => thumbWrap.classList.add('has-img');
			thumbImg.onerror = () => thumbWrap.classList.remove('has-img');
			thumbImg.src = src;
		};

		// the tiles, the colour glowing from the top and what the button says all follow the chosen category
		const paint = () => {
			for (const t of tiles) {
				const on = chosen !== null && t.dataset.cat === chosen;
				const isSug = !userPickedCat && suggestedCat !== null && t.dataset.cat === suggestedCat;
				t.classList.toggle('on', on);
				t.classList.toggle('suggested', isSug);
				const sugEl = t.querySelector('.bm-tile-sug');
				if (sugEl && isSug) sugEl.textContent = suggestedBadge;
				t.setAttribute('aria-checked', String(on));
				t.tabIndex = on || (chosen === null && t === tiles[0]) ? 0 : -1;
			}
			const cat = chosen === null ? null : cats.find((c) => c.id === chosen);
			form.style.cssText = cat ? colorVars(cat.color) : '';
			form.classList.toggle('tinted', !!cat);
			goText.textContent = busy
				? 'Saving\u2026'
				: isEdit
					? 'Save changes'
					: cat ? `Add to ${cat.label}` : 'Add bookmark';
		};

		/** Asks for the API key, then this dialog comes back as it was. */
		const askKey = () => {
			const kept = { url: input.value, title: titleIn.value, desc: descIn.value, thumb: thumbImg.getAttribute('src'), chosen, userPickedCat, suggestedCat, suggestedBadge, fetchedMeta, fromClipboard, titleDirty, descDirty };
			this.openJevKeyDialog(() => this.openBookmarkDialog({ mode, category, item, onSaved, draft: kept }));
		};

		const applyHeuristic = (url, title, desc) => {
			if (userPickedCat) return;
			const sug = suggestCategory(url, title, desc, cats);
			if (sug) { suggestedCat = sug; suggestedBadge = 'Auto'; chosen = sug; }
			paint();
		};

		const runJev = async (seq, explicit = false) => {
			const url = normalizeUrl(input.value);
			if (!url) { if (explicit) setNote('Paste a link first.', 'warn'); return; }
			if (!this.jevOn()) {
				if (!explicit) return;
				const found = await this.findRelay();
				if (this.dialog?.overlay !== overlay) return;
				if (!found) { askKey(); return; }
			}
			if (!explicit && userPickedCat) return;
			jevBtn.classList.add('loading');
			setNote('Asking Jev for category\u2026');
			const res = await this.classifyWithJev({ url, title: titleIn.value, description: descIn.value }, cats);
			if (this.dialog?.overlay !== overlay || (!explicit && seq !== fetchSeq)) return;
			jevBtn.classList.remove('loading');
			if (res.skipped) return;
			if (res.error) {
				setNote(`${res.error}${!explicit ? ' — using local match.' : '.'}`, 'warn');
				if (!explicit) applyHeuristic(url, titleIn.value, descIn.value);
				return;
			}
			if (explicit || !userPickedCat) {
				userPickedCat = false;
				suggestedCat = res.categoryId;
				suggestedBadge = res.badge || 'Jev';
				chosen = res.categoryId;
				paint();
				setNote(res.sure
					? `Jev chose ${res.label} (${res.badge.replace(/^Jev\s*/, '')}).`
					: `Jev leans toward ${res.label} (${res.badge.replace(/^Jev\s*/, '')}) — confirm or pick another.`,
					res.sure ? 'ok' : '');
			}
		};

		const runFetch = async (force = false) => {
			const url = normalizeUrl(input.value);
			if (!url) return;
			const seq = ++fetchSeq;
			fetching = true;
			refBtn.classList.add('spinning');
			if (force) setNote('Reading page metadata\u2026');
			const meta = await this.readPage(url);
			if (seq !== fetchSeq || this.dialog?.overlay !== overlay) return;
			fetching = false;
			refBtn.classList.remove('spinning');
			fetchedMeta = { url, ...meta, fetched: true, refreshCover: force || !isEdit };
			if ((force || !titleDirty) && meta.title) titleIn.value = meta.title;
			if ((force || !descDirty) && meta.description) descIn.value = meta.description;
			if (meta.image) setThumb(meta.image);
			if (this.jevOn() && !userPickedCat) {
				await runJev(seq, false);
			} else {
				applyHeuristic(url, meta.title || titleIn.value, meta.description || descIn.value);
				if (force) setNote(meta.title || meta.image ? 'Metadata refreshed.' : 'Site did not expose metadata; edit manually.', meta.title || meta.image ? 'ok' : 'warn');
			}
		};

		const scheduleFetch = () => {
			clearTimeout(fetchTimer);
			const url = normalizeUrl(input.value);
			if (!url || isEdit) return;
			if (!this.jevOn()) applyHeuristic(url, titleIn.value, descIn.value);
			fetchTimer = setTimeout(() => runFetch(false), 450);
		};

		/** The user goes on with the link from the clipboard: from here on it is read like a pasted one. */
		const takeUp = () => {
			if (!fromClipboard) return;
			fromClipboard = false;
			setNote('');
			syncUrl();
			scheduleFetch();
		};

		// the favicon of the site stands where the link icon is, once the field holds a link
		const syncUrl = () => {
			const url = normalizeUrl(input.value) || '';
			const host = hostOf(url);
			if (host === shownHost) return;
			shownHost = host;
			lead.classList.remove('fav');
			fav.removeAttribute('src');
			if (!host) return;
			this.bindFavicon(fav, host, () => { if (shownHost === host) lead.classList.add('fav'); });
		};

		const choose = (t, fromKeys) => {
			takeUp();
			chosen = t.dataset.cat;
			userPickedCat = true;
			suggestedCat = null;
			paint();
			setNote('');
			if (fromKeys) { t.focus(); return; }
			(normalizeUrl(input.value) ? go : input).focus();
		};

		const setBusy = (on) => {
			busy = on;
			form.classList.toggle('busy', on);
			for (const el of form.querySelectorAll('input, .bm-tile, .bm-dlg-cancel, .bm-dlg-x, .bm-dlg-ref, .bm-dlg-jev, .bm-dlg-key')) el.disabled = on;
			go.disabled = on;
			paint();
		};

		const close = (now) => {
			if (this.dialog?.overlay !== overlay) return;
			clearTimeout(fetchTimer);
			fetchSeq++;
			this.dialog = null;
			document.removeEventListener('keydown', onKey, true);
			if (now) overlay.remove();
			else { overlay.classList.add('out'); setTimeout(() => overlay.remove(), 140); }
			if (opener?.isConnected && opener.focus) opener.focus();
		};

		const submit = async () => {
			if (busy) return;
			const url = normalizeUrl(input.value);
			if (!url) { setNote('Paste a link to a site, like example.com.', 'warn'); this.ui.bounce(urlBox); input.focus(); return; }
			if (chosen === null) { setNote('Choose a category.', 'warn'); this.ui.bounce(tilesEl); tiles[0].focus(); return; }
			setBusy(true);
			try {
				const cat = cats.find((c) => c.id === chosen);
				const catLabel = cat?.id ? cat.label : '';
				const cleanTitle = titleIn.value.trim();
				const cleanDesc = descIn.value.trim();

				if (isEdit) {
					const rec = item.record;
					if (url !== item.url) rec.prop(FIELD.url)?.set(url);
					const finalTitle = cleanTitle || hostOf(url) || item.name;
					if (finalTitle !== item.name) rec.prop(FIELD.title)?.set(finalTitle);
					if (cleanDesc !== item.description) rec.prop(FIELD.description)?.set(cleanDesc);
					this.applyCategory(rec, catLabel);
					if (fetchedMeta?.refreshCover && fetchedMeta.image) await this.setCover(rec, fetchedMeta.image);
					onSaved?.({ url, host: hostOf(url), name: finalTitle, description: cleanDesc, category: cat?.id || '' });
					this.ui.addToaster({ title: 'Bookmark updated', message: finalTitle, dismissible: true, autoDestroyTime: 2200 });
					close();
					return;
				}

				const saved = await this.findSaved(url);
				if (saved) { setNote(`Already saved as \u201c${saved.getName()}\u201d.`, 'warn'); setBusy(false); input.focus(); return; }
				const metaOverride = fetchedMeta && fetchedMeta.url === url
					? { ...fetchedMeta, title: cleanTitle || fetchedMeta.title, description: descDirty ? cleanDesc : (cleanDesc || fetchedMeta.description) }
					: { title: cleanTitle, description: cleanDesc };
				const record = await this.addBookmark(url, catLabel, metaOverride);
				if (record) { close(); return; }
			} catch (e) { console.error('Bookmarks: could not save', e); }
			setBusy(false);
			setNote('The link could not be saved. Try again.', 'warn');
		};

		const onKey = (e) => {
			if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
		};

		overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
		for (const type of ['keydown', 'keyup', 'keypress']) overlay.addEventListener(type, (e) => e.stopPropagation());
		overlay.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); return; }
			if (e.key !== 'Tab') return;
			const order = [$('.bm-dlg-x'), input, refBtn, titleIn, descIn, tiles.find((t) => t.tabIndex === 0), $('.bm-dlg-cancel'), go].filter((el) => el && !el.disabled);
			const at = order.indexOf(document.activeElement);
			const next = order[(at + (e.shiftKey ? -1 : 1) + order.length) % order.length];
			if (next) { e.preventDefault(); next.focus(); }
		});
		form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
		$('.bm-dlg-x').addEventListener('click', () => close());
		$('.bm-dlg-cancel').addEventListener('click', () => close());
		keyBtn.addEventListener('click', askKey);
		jevBtn.addEventListener('click', () => { takeUp(); runJev(++fetchSeq, true); });
		refBtn.addEventListener('click', () => { takeUp(); clearTimeout(fetchTimer); runFetch(true); });
		input.addEventListener('input', () => { fromClipboard = false; syncUrl(); setNote(''); scheduleFetch(); });
		titleIn.addEventListener('input', () => { titleDirty = true; takeUp(); });
		descIn.addEventListener('input', () => { descDirty = true; takeUp(); });
		tilesEl.addEventListener('click', (e) => { const t = e.target.closest('.bm-tile'); if (t) choose(t, false); });
		tilesEl.addEventListener('keydown', (e) => {
			const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
			const at = tiles.indexOf(document.activeElement);
			if (!step || at < 0) return;
			e.preventDefault();
			choose(tiles[(at + step + tiles.length) % tiles.length], true);
		});

		const css = getComputedStyle(document.body);
		const surface = css.getPropertyValue('--panel-bg-color').trim() || (css.backgroundColor !== 'rgba(0, 0, 0, 0)' ? css.backgroundColor : '');
		if (surface) overlay.style.setProperty('--bm-surface', surface);
		if (draft) {
			input.value = draft.url; titleIn.value = draft.title; descIn.value = draft.desc;
			({ chosen, userPickedCat, suggestedCat, suggestedBadge, fetchedMeta, fromClipboard, titleDirty, descDirty } = draft);
		}
		paint();
		if (!fromClipboard) syncUrl();
		if (fromClipboard) setNote('From your clipboard. Choose a category or press refresh to read the page.');
		if (draft?.thumb) setThumb(draft.thumb);
		else if (isEdit) this.coverUrl(item.record).then((src) => { if (src && this.dialog?.overlay === overlay) setThumb(src); });
		document.addEventListener('keydown', onKey, true);
		document.body.appendChild(overlay);
		this.dialog = { overlay, focus: () => (isEdit ? titleIn : input).focus(), close };
		(isEdit ? titleIn : input).focus();

		if (draft && !isEdit && !fromClipboard && !fetchedMeta) scheduleFetch();      // it was still being read
		if (!isEdit && !draft) {
			// A link on the clipboard is what is usually being saved: filled in, selected, so typing replaces it. It may also be
			// there for something else, and private: the page and the metadata service are only asked once it is taken up.
			navigator.clipboard.readText().then((text) => {
				const url = normalizeUrl(text);
				if (!url || input.value || this.dialog?.overlay !== overlay) return;
				fromClipboard = true;
				input.value = text.trim();
				input.select();
				if (!this.jevOn()) applyHeuristic(url, '', '');
				setNote('From your clipboard. Choose a category or press refresh to read the page.');
			}).catch(() => { /* no permission, or the window is not focused */ });
		}
	}

	/** The dialog that asks before a bookmark goes to the trash; `done` is called once it has. Cancel is where the focus starts. */
	confirmDelete(r, done) {
		if (this.dialog) return;
		const esc = (t) => this.ui.htmlEscape(t || '');
		const opener = document.activeElement;
		const overlay = document.createElement('div');
		overlay.className = 'bm-overlay';
		overlay.innerHTML = `<div class="bm-dialog bm-confirm" role="alertdialog" aria-modal="true" aria-labelledby="bm-del-title">` +
			`<span class="bm-confirm-ic"><i class="ti ti-trash"></i></span>` +
			`<h2 id="bm-del-title">Delete this bookmark?</h2>` +
			`<p class="bm-dlg-sub">\u201c${esc(r.name)}\u201d will be moved to Thymer\u2019s trash.</p>` +
			`<div class="bm-dlg-foot"><button type="button" class="bm-dlg-cancel">Cancel</button>` +
			`<button type="button" class="bm-dlg-go bm-danger"><i class="ti ti-trash"></i>Delete</button></div></div>`;
		const cancel = overlay.querySelector('.bm-dlg-cancel'), go = overlay.querySelector('.bm-dlg-go');

		const close = (now) => {
			if (this.dialog?.overlay !== overlay) return;
			this.dialog = null;
			document.removeEventListener('keydown', onKey, true);
			if (now) overlay.remove();
			else { overlay.classList.add('out'); setTimeout(() => overlay.remove(), 140); }
			if (opener?.isConnected && opener.focus) opener.focus();
		};
		const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };

		go.addEventListener('click', () => {
			try { r.record.trash(); } catch (e) {
				console.error('Bookmarks: could not delete', e);
				this.ui.addToaster({ title: 'Could not delete the bookmark', dismissible: true, autoDestroyTime: 4000 });
				close();
				return;
			}
			done?.();
			this.ui.addToaster({ title: 'Bookmark deleted', message: r.name, dismissible: true, autoDestroyTime: 2500 });
			close();
		});
		cancel.addEventListener('click', () => close());
		overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
		for (const type of ['keydown', 'keyup', 'keypress']) overlay.addEventListener(type, (e) => e.stopPropagation());
		overlay.addEventListener('keydown', (e) => {
			if (e.key !== 'Tab') return;
			e.preventDefault();
			(document.activeElement === cancel ? go : cancel).focus();
		});

		const css = getComputedStyle(document.body);
		const surface = css.getPropertyValue('--panel-bg-color').trim() || (css.backgroundColor !== 'rgba(0, 0, 0, 0)' ? css.backgroundColor : '');
		if (surface) overlay.style.setProperty('--bm-surface', surface);
		document.addEventListener('keydown', onKey, true);
		document.body.appendChild(overlay);
		this.dialog = { overlay, focus: () => cancel.focus(), close };
		cancel.focus();
	}

	async waitForRecord(guid) {
		for (let i = 0; i < 40; i++) {
			const r = this.data.getRecord(guid);
			if (r) return r;
			await new Promise((ok) => setTimeout(ok, 50));
		}
		return null;
	}

	/** Reads title, description and preview image: tries direct fetch first, falls back to Microlink API on CORS. */
	async readPage(url) {
		const out = { title: '', description: '', image: '' };
		try {
			const res = await fetch(url, { signal: AbortSignal.timeout(READ_MS) });
			if (res.ok && /html/.test(res.headers.get('content-type') || '')) {
				const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
				const meta = (...keys) => {
					for (const k of keys) {
						const v = doc.querySelector(`meta[property="${k}"], meta[name="${k}"]`)?.getAttribute('content');
						if (v && v.trim()) return v.trim();
					}
					return '';
				};
				const image = meta('og:image', 'og:image:url', 'twitter:image');
				out.title = meta('og:title', 'twitter:title') || doc.title.trim();
				out.description = meta('og:description', 'description', 'twitter:description');
				out.image = image ? new URL(image, res.url || url).href : '';
			}
		} catch { /* CORS or network error: try Microlink fallback below */ }

		if (!out.title || !out.image || !out.description) {
			try {
				const res = await fetch(MICROLINK_URL + encodeURIComponent(url), { signal: AbortSignal.timeout(READ_MS) });
				if (res.ok) {
					const data = (await res.json())?.data || {};
					if (!out.title && typeof data.title === 'string') out.title = data.title.trim();
					if (!out.description && typeof data.description === 'string') out.description = data.description.trim();
					const img = data.image?.url || data.logo?.url || '';
					if (!out.image && img) out.image = img;
				}
			} catch { /* offline or rate-limited */ }
		}
		return out;
	}

	async setCover(record, imageUrl) {
		if (!imageUrl) return;
		try {
			const res = await fetch(imageUrl, { signal: AbortSignal.timeout(READ_MS) });
			const type = res.headers.get('content-type') || '';
			if (res.ok && type.startsWith('image/')) {
				const file = new File([await res.blob()], 'cover.' + (type.split('/')[1] || 'jpg').split(/[;+]/)[0], { type });
				const blob = await this.data.uploadBlob(file);
				if (blob) { record.setBannerFromBlob(blob); return; }
			}
		} catch { /* image host blocked CORS; fall back to external URL banner */ }
		try {
			record.setBanner({ name: 'cover', error: null, guid: null, imgData: null, imgUrl: imageUrl });
		} catch { /* keep dither cover */ }
	}
}
