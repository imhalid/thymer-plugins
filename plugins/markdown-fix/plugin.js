/**
 * Markdown Fix
 *
 * Thymer's Markdown import keeps what it has no block for as plain text: a GFM table arrives as lines that start with "|", and a
 * ```mermaid fence arrives as a code block with no language. The editor has no table block, so nothing here edits the notes: the
 * plugin draws over them. A run of pipe lines (header, separator, rows) is shown as a table, and a code block that holds a mermaid
 * diagram gets the diagram under (or instead of) its code. Both have a small button to show the source again, and the source is
 * what stays in the note, so search, export and the Markdown it came from are unchanged.
 *
 * The widgets are put inside the line's own element, never between the editor's rows, and every pass is idempotent (a pass over a
 * note that is already drawn changes nothing), so it can run whenever the editor changes.
 *
 * Lines being typed are left as they are: a table, callout or diagram typed by hand is drawn once the caret has left it.
 */

const MERMAID_SRC = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js';
// A diagram's first line is its type alone or with what mermaid allows after it ("graph TD", "pie title Pets"), so that code
// which only starts with the same word ("graph = {}", "timeline.play()") is left as code; something has to follow it, too.
const MERMAID_START = new RegExp('^\\s*(?:' + [
	'(?:flowchart(?:-elk)?|graph)(?:[ \\t]+(?:TB|TD|BT|RL|LR))?',
	'(?:sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|journey|mindmap|quadrantChart|requirementDiagram|C4Context|sankey-beta|block-beta)(?:[ \\t]+title\\b.*)?',
	'pie(?:[ \\t]+showData)?(?:[ \\t]+title\\b.*)?', 'timeline(?:[ \\t]+(?:LR|TD|title\\b.*))?', 'xychart-beta(?:[ \\t]+horizontal)?',
	'gitGraph(?:[ \\t]+(?:LR|TB|BT))?[ \\t]*:?',
].join('|') + ')[ \\t]*(?:;|%%.*)?[ \\t]*(?:\\n|(?<=;))\\s*\\S');

const ROW = /^\s*\|.*\|\s*$/;
const SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const CALLOUT_HEAD = /^\s*(?:>\s*)?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i;
const CALLOUT_META = {
	note: { label: 'Note', icon: 'ti-info-circle', cls: 'mf-c-note' },
	tip: { label: 'Tip', icon: 'ti-bulb', cls: 'mf-c-tip' },
	important: { label: 'Important', icon: 'ti-alert-circle', cls: 'mf-c-important' },
	warning: { label: 'Warning', icon: 'ti-alert-triangle', cls: 'mf-c-warning' },
	caution: { label: 'Caution', icon: 'ti-flame', cls: 'mf-c-caution' },
};

let mfColorProbe = null;
function mfIsDark() {
	const root = document.documentElement;
	if (root.classList.contains('basic-dark') || root.classList.contains('is-dark')) return true;
	if (root.classList.contains('basic-light') || root.classList.contains('is-light')) return false;
	const dt = (root.getAttribute('data-theme') || '').toLowerCase();
	if (dt.includes('light')) return false;
	if (dt.includes('dark')) return true;
	try {
		const bg = getComputedStyle(document.body).backgroundColor;
		if (!mfColorProbe) { mfColorProbe = document.createElement('canvas'); mfColorProbe.width = mfColorProbe.height = 1; }
		const g = mfColorProbe.getContext('2d', { willReadFrequently: true });
		g.fillStyle = '#010203';
		g.fillStyle = bg;
		if (g.fillStyle !== '#010203') {
			g.clearRect(0, 0, 1, 1);
			g.fillRect(0, 0, 1, 1);
			const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
			if (a > 12) return (0.2126 * r + 0.7152 * gr + 0.0722 * b) < 128;
		}
	} catch { /* fallback */ }
	return !matchMedia?.('(prefers-color-scheme: light)')?.matches;
}

const csvCell = (s) => {
	const t = String(s || '').replace(/\r?\n/g, ' ').trim();
	return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
function tableToCsv(table) {
	return [...table.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => csvCell(c.textContent)).join(',')).join('\n');
}

const lineText = (li) => (li.querySelector(':scope > .line-div') || li).textContent;

/** The editor row Thymer's caret is on: the row under the caret's middle; null when no caret is drawn. */
function caretRow() {
	let caret = null, best = -1;
	for (const n of document.querySelectorAll('div.listview-caret-self')) {
		if (n.classList.contains('caret-inactive') || !(n.getBoundingClientRect().height > 0.5) || !n.closest('listview-editor')) continue;
		const score = n.closest('.panel.focused-panel, .panel.has-focus') ? 1 : 0;
		if (score > best) { best = score; caret = n; }
	}
	if (!caret) return null;
	const b = caret.getBoundingClientRect(), y = b.top + b.height / 2;
	for (const row of [...caret.closest('listview-editor').querySelectorAll('.listitem[data-guid]')].reverse()) {
		const r = row.querySelector(':scope > .line-div')?.getBoundingClientRect();
		if (r && r.height > 0 && y >= r.top - 2 && y <= r.bottom + 2) return row;
	}
	return null;
}

/** One line's spans -> one list of nodes per cell, split at the pipes in its plain text. */
function splitLine(li) {
	const cells = [[]];
	const line = li.querySelector(':scope > .line-div');
	for (const n of line ? line.childNodes : []) {
		// pipes split bold and italic runs too (the import can let a bold run swallow the pipe after it); code is never split
		const plain = n.nodeType === 3 || (n.nodeType === 1 && !n.classList.contains('lineitem-code') && !n.children.length);
		if (!plain) { if (n.nodeType === 1) cells[cells.length - 1].push(n.cloneNode(true)); continue; }
		n.textContent.split(/(?<!\\)\|/).forEach((piece, i) => {
			if (i > 0) cells.push([]);
			if (!piece) return;
			const s = n.nodeType === 1 ? n.cloneNode(false) : document.createElement('span');
			s.textContent = piece.replace(/\\\|/g, '|');
			cells[cells.length - 1].push(s);
		});
	}
	const blank = (c) => c.every((n) => !n.textContent.trim());
	if (cells.length && blank(cells[0])) cells.shift();
	if (cells.length && blank(cells[cells.length - 1])) cells.pop();
	for (const c of cells) {
		if (c.length && c[0].nodeType === 1 && !c[0].children.length && !c[0].classList.contains('lineitem-code')) c[0].textContent = c[0].textContent.replace(/^\s+/, '');
		const l = c[c.length - 1];
		if (l && l.nodeType === 1 && !l.children.length && !l.classList.contains('lineitem-code')) l.textContent = l.textContent.replace(/\s+$/, '');
	}
	return cells;
}

const aligns = (li) => lineText(li).trim().replace(/^\||\|$/g, '').split('|').map((c) => {
	c = c.trim();
	return c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : '';
});

function buildTable(rows) {
	const al = aligns(rows[1]);
	const table = document.createElement('table');
	const add = (parent, tag, li) => {
		const tr = document.createElement('tr');
		splitLine(li).forEach((c, i) => {
			const cell = document.createElement(tag);
			if (al[i]) cell.style.textAlign = al[i];
			c.forEach((n) => cell.appendChild(n));
			tr.appendChild(cell);
		});
		parent.appendChild(tr);
	};
	const thead = table.createTHead(), tbody = table.createTBody();
	add(thead, 'th', rows[0]);
	rows.slice(2).forEach((li) => add(tbody, 'td', li));
	const origRows = [...tbody.rows];
	let sortCol = -1, sortDir = 0;
	[...thead.rows[0].cells].forEach((th, idx) => {
		th.classList.add('mf-sort');
		th.title = 'Click to sort column';
		th.addEventListener('mousedown', (e) => e.preventDefault());
		th.addEventListener('click', (e) => {
			e.preventDefault(); e.stopPropagation();
			if (sortCol === idx) sortDir = sortDir === 1 ? -1 : sortDir === -1 ? 0 : 1;
			else { sortCol = idx; sortDir = 1; }
			[...thead.rows[0].cells].forEach((h, i) => {
				h.removeAttribute('data-sort');
				if (i === sortCol && sortDir) h.setAttribute('data-sort', sortDir > 0 ? 'asc' : 'desc');
			});
			const list = sortDir === 0 ? origRows : [...origRows].sort((a, b) => {
				const ta = (a.cells[idx]?.textContent || '').trim(), tb = (b.cells[idx]?.textContent || '').trim();
				const na = Number(ta.replace(/,/g, '')), nb = Number(tb.replace(/,/g, ''));
				if (ta && tb && !Number.isNaN(na) && !Number.isNaN(nb)) return (na - nb) * sortDir;
				return ta.localeCompare(tb, undefined, { numeric: true, sensitivity: 'base' }) * sortDir;
			});
			tbody.replaceChildren(...list);
		});
	});
	return table;
}

class Plugin extends AppPlugin {
	mermaid = null;
	mermaidLoading = null;
	typed = new Set();       // guids of lines typed in, until the caret has left what they are part of
	shown = new Set();       // guids of a table's first line / a code block / a callout whose source the user chose to see
	seq = 0;
	raf = 0;
	observer = null;
	themeMo = null;
	lightbox = null;
	queue = null;

	onLoad() {
		// Only what changes the text of a page matters: not the caret and the selection, which Thymer moves with every key, nor
		// the sidebar, the menus or our own drawings.
		const EDITOR = '.listview-items, .block-container-div';
		const matters = (m) => {
			const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
			if (!el || el.closest('.mf-widget, .mf-lightbox, .listview-carets, .listview-selections')) return false;
			if (el.closest(EDITOR)) return [...m.addedNodes, ...m.removedNodes].some((n) => !n.classList?.contains('mf-widget')) || m.type === 'characterData';
			return [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches(EDITOR) || n.querySelector(EDITOR)));
		};
		this.observer = new MutationObserver((muts) => { if (muts.some(matters)) this.schedule(); });
		this.observer.observe(document.body, { childList: true, subtree: true, characterData: true });
		let themeTimer = 0;
		this.themeMo = new MutationObserver(() => { clearTimeout(themeTimer); themeTimer = setTimeout(() => this.schedule(), 40); });
		this.themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
		// What is being typed is noted by the line the caret is on; when the caret has left it, it can be drawn.
		this.onInput = () => {
			const guid = caretRow()?.dataset.guid;
			if (guid) this.typed.add(guid);
		};
		this.onCaret = () => {
			if (!this.typed.size) return;
			clearTimeout(this.caretTimer);
			this.caretTimer = setTimeout(() => this.schedule(), 60);   // Thymer moves its caret a moment after the event
		};
		document.addEventListener('input', this.onInput, true);
		for (const type of ['keyup', 'mouseup', 'focusin']) document.addEventListener(type, this.onCaret, true);
		this.schedule();
	}

	onUnload() {
		cancelAnimationFrame(this.raf);
		clearTimeout(this.caretTimer);
		document.removeEventListener('input', this.onInput, true);
		for (const type of ['keyup', 'mouseup', 'focusin']) document.removeEventListener(type, this.onCaret, true);
		if (this.observer) this.observer.disconnect();
		if (this.themeMo) this.themeMo.disconnect();
		this.closeLightbox();
		document.querySelectorAll('.mf-widget').forEach((w) => w.remove());
		document.querySelectorAll('.mf-src').forEach((e) => e.classList.remove('mf-src'));
		document.querySelectorAll('[data-mf]').forEach((e) => e.removeAttribute('data-mf'));
	}

	schedule() {
		if (this.raf) return;
		this.raf = requestAnimationFrame(() => { this.raf = 0; this.pass(); });
	}

	pass() {
		this.caret = this.typed.size ? caretRow() : null;
		this.live = new Set();       // the tables and callouts, and the lines under them, that this pass found
		// the lines of the page, list by list, with their text: read once for tables and callouts both; not what is in a code block
		const parents = new Set();
		document.querySelectorAll('.listview-items .listitem-text, .listview-items .listitem-quote').forEach((li) => parents.add(li.parentElement));
		this.lists = [...parents].filter((p) => !p.closest('.block-container-div')).map((p) => {
			const sibs = [...p.children].filter((e) => e.classList.contains('listitem'));
			return { sibs, texts: sibs.map(lineText) };
		});
		try { this.tables(); } catch (e) { console.warn('Markdown Fix: tables', e); }
		try { this.callouts(); } catch (e) { console.warn('Markdown Fix: callouts', e); }
		try { this.diagrams(); } catch (e) { console.warn('Markdown Fix: diagrams', e); }
		// a drawing whose lines have gone, or are something else now, goes with them, and no line stays hidden without one
		document.querySelectorAll('.mf-table, .mf-callout').forEach((w) => { if (!this.live.has(w)) w.remove(); });
		document.querySelectorAll('.listitem.mf-src').forEach((r) => { if (!this.live.has(r)) r.classList.remove('mf-src'); });
		// lines typed in count only while the caret is on what they are part of
		if (this.caret) for (const guid of this.typed) if (guid !== this.caret.dataset.guid && !this.editing?.has(guid)) this.typed.delete(guid);
		this.editing = this.lists = null;
	}

	/**
	 * Whether these lines are being typed: one of them was typed in and the caret is still on them, or on the line under them,
	 * where the next row goes. While no caret is drawn (another window has the focus) it stays as it was.
	 */
	isTyped(rows) {
		if (!rows.some((r) => this.typed.has(r.dataset.guid))) return false;
		if (this.caret && !rows.includes(this.caret)) {
			let next = rows[rows.length - 1].nextElementSibling;
			while (next && !next.classList.contains('listitem')) next = next.nextElementSibling;
			if (next !== this.caret || !/^\s*(?:[|>].*)?$/.test(lineText(next))) return false;
		}
		this.editing ||= new Set();
		for (const r of [...rows, this.caret]) if (r) this.editing.add(r.dataset.guid);
		return true;
	}

	/** Marks a drawing and its lines as found by this pass, and shows one or the other. */
	keep(w, rows, show) {
		this.live.add(w);
		for (const r of rows) { this.live.add(r); r.classList.toggle('mf-src', !show); }   // the first row hides its own line; the widget is its child
		w.classList.toggle('mf-off', show);
	}

	actionBtn(label, title, onClick) {
		const b = document.createElement('button');
		b.className = 'mf-btn';
		b.type = 'button';
		b.title = title;
		b.textContent = label;
		b.addEventListener('mousedown', (e) => e.preventDefault());
		b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(b); });
		return b;
	}

	copyText(btn, text, okLabel = '✓') {
		navigator.clipboard?.writeText(text).then(() => {
			const prev = btn.textContent;
			btn.textContent = okLabel;
			setTimeout(() => { if (btn.isConnected) btn.textContent = prev; }, 1100);
		}).catch(() => {});
	}

	openLightbox(svgHtml) {
		this.closeLightbox();
		const el = document.createElement('div');
		el.className = 'mf-lightbox';
		el.innerHTML = `<div class="mf-lb-inner"><button class="mf-lb-close" type="button" title="Close (Esc)">×</button><div class="mf-lb-svg"></div></div>`;
		el.querySelector('.mf-lb-svg').innerHTML = svgHtml;
		const svg = el.querySelector('svg');
		if (svg) { svg.removeAttribute('width'); svg.removeAttribute('height'); svg.style.maxWidth = '90vw'; svg.style.maxHeight = '82vh'; svg.style.width = 'auto'; svg.style.height = 'auto'; }
		const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeLightbox(); } };
		el.addEventListener('mousedown', (e) => { if (e.target === el) this.closeLightbox(); });
		el.querySelector('.mf-lb-close').addEventListener('click', () => this.closeLightbox());
		document.addEventListener('keydown', onKey, true);
		document.body.appendChild(el);
		this.lightbox = { el, onKey };
	}

	closeLightbox() {
		if (!this.lightbox) return;
		document.removeEventListener('keydown', this.lightbox.onKey, true);
		this.lightbox.el.remove();
		this.lightbox = null;
	}

	// ---- callouts (> [!NOTE], [!TIP], [!IMPORTANT], [!WARNING], [!CAUTION]) -------------------------------------------------

	callouts() {
		for (const { sibs, texts } of this.lists) {
			for (let i = 0; i < sibs.length; i++) {
				const li = sibs[i];
				const isQ = li.classList.contains('listitem-quote');
				const txt = texts[i];
				const m = txt.match(CALLOUT_HEAD);
				if (!m) continue;
				if (!isQ && !/^\s*>/.test(txt)) continue;   // plain text needs leading "> " to trigger callout
				let j = i + 1;
				while (j < sibs.length) {
					const nxt = sibs[j], nt = texts[j];
					if (isQ && nxt.classList.contains('listitem-quote') && !CALLOUT_HEAD.test(nt)) j++;
					else if (!isQ && nxt.classList.contains('listitem-text') && /^\s*>/.test(nt) && !CALLOUT_HEAD.test(nt)) j++;
					else break;
				}
				const rows = sibs.slice(i, j);
				if (!this.isTyped(rows)) this.callout(rows, m[1].toLowerCase(), m[2].trim(), isQ);
				i = j - 1;
			}
		}
	}

	callout(rows, kind, customTitle, isQuote) {
		const first = rows[0], key = rows.map(lineText).join('\n');
		const guid = first.dataset.guid || key.slice(0, 32);
		const show = this.shown.has(guid);
		let w = first.querySelector(':scope > .mf-callout');
		if (w && w.dataset.mf === key) { this.keep(w, rows, show); return; }
		if (w) w.remove();
		const meta = CALLOUT_META[kind] || CALLOUT_META.note;
		w = document.createElement('div');
		w.className = `mf-widget mf-callout ${meta.cls}`;
		w.dataset.mf = key;
		w.contentEditable = 'false';
		const head = document.createElement('div');
		head.className = 'mf-c-head';
		head.innerHTML = `<i class="ti ${meta.icon}"></i><span></span>`;
		head.querySelector('span').textContent = customTitle || meta.label;
		const body = document.createElement('div');
		body.className = 'mf-c-body';
		for (const r of rows.slice(1)) {
			const p = document.createElement('div');
			p.className = 'mf-c-line';
			const raw = lineText(r);
			p.textContent = isQuote ? raw : raw.replace(/^\s*>\s?/, '');
			body.appendChild(p);
		}
		const bar = document.createElement('div');
		bar.className = 'mf-bar';
		bar.appendChild(this.toggle(guid));
		w.append(head);
		if (body.childNodes.length) w.append(body);
		w.append(bar);
		first.insertBefore(w, first.firstChild);
		this.keep(w, rows, show);
	}

	// ---- tables -------------------------------------------------------------------------------------------------------------

	tables() {
		for (const { sibs, texts } of this.lists) {
			for (let i = 0; i < sibs.length; i++) {
				const li = sibs[i];
				if (!li.classList.contains('listitem-text') || !ROW.test(texts[i]) || !sibs[i + 1] || !sibs[i + 1].classList.contains('listitem-text') || !SEP.test(texts[i + 1])) continue;
				let j = i + 2;
				while (j < sibs.length && sibs[j].classList.contains('listitem-text') && ROW.test(texts[j])) j++;
				const rows = sibs.slice(i, j);
				if (!this.isTyped(rows)) this.table(rows);
				i = j - 1;
			}
		}
	}

	table(rows) {
		const first = rows[0], key = rows.map(lineText).join('\n');
		const guid = first.dataset.guid;
		const show = this.shown.has(guid);
		let w = first.querySelector(':scope > .mf-table');
		if (w && w.dataset.mf === key) { this.keep(w, rows, show); return; }
		if (w) w.remove();
		w = document.createElement('div');
		w.className = 'mf-widget mf-table';
		w.dataset.mf = key;
		w.contentEditable = 'false';
		const scroll = document.createElement('div');
		scroll.className = 'mf-scroll';
		const tbl = buildTable(rows);
		scroll.appendChild(tbl);
		w.appendChild(scroll);
		const bar = document.createElement('div');
		bar.className = 'mf-bar';
		bar.appendChild(this.actionBtn('CSV', 'Copy table as CSV', (b) => this.copyText(b, tableToCsv(tbl))));
		bar.appendChild(this.toggle(guid));
		w.appendChild(bar);
		first.insertBefore(w, first.firstChild);
		this.keep(w, rows, show);
	}

	toggle(guid) {
		return this.actionBtn('</>', 'Show or hide the source', () => {
			if (this.shown.has(guid)) this.shown.delete(guid); else this.shown.add(guid);
			this.schedule();
		});
	}

	// ---- diagrams -----------------------------------------------------------------------------------------------------------

	loadMermaid() {
		if (this.mermaid) return Promise.resolve(this.mermaid);
		if (window.mermaid) { this.mermaid = window.mermaid; return Promise.resolve(this.mermaid); }
		return this.mermaidLoading || (this.mermaidLoading = new Promise((resolve, reject) => {
			const s = document.createElement('script');
			s.src = MERMAID_SRC;
			s.onload = () => { this.mermaid = window.mermaid; resolve(this.mermaid); };
			s.onerror = () => { this.mermaidLoading = null; reject(new Error('mermaid could not be loaded')); };
			document.head.appendChild(s);
		}));
	}

	isDark() { return mfIsDark(); }

	diagrams() {
		document.querySelectorAll('.block-container-div').forEach((blk) => {
			const lines = [...blk.querySelectorAll(':scope > .block-content > .listitem')];
			const src = lines.map((l) => lineText(l)).join('\n');
			let w = blk.querySelector(':scope > .mf-diagram');
			if (!lines.length || !MERMAID_START.test(src) || this.isTyped(lines)) { w?.remove(); blk.classList.remove('mf-src'); return; }
			const guid = blk.getAttribute('dbg-guid') || '';
			const show = this.shown.has(guid);
			if (w && w.dataset.mf === src + (this.isDark() ? 'd' : 'l')) {
				if (w.querySelector('.mf-svg')) { blk.classList.toggle('mf-src', !show); w.classList.toggle('mf-off', show); }   // the code stays until the diagram is there
				return;
			}
			if (!w) {
				blk.classList.remove('mf-src');   // Thymer may have drawn the block anew without the diagram that was in it
				w = document.createElement('div');
				w.className = 'mf-widget mf-diagram';
				w.contentEditable = 'false';
				const bar = document.createElement('div');
				bar.className = 'mf-bar';
				bar.appendChild(this.actionBtn('⤢', 'Expand diagram', () => {
					const h = w.querySelector('.mf-svg');
					if (h) this.openLightbox(h.innerHTML);
				}));
				bar.appendChild(this.actionBtn('SVG', 'Copy diagram SVG', (b) => {
					const h = w.querySelector('.mf-svg');
					if (h) this.copyText(b, h.innerHTML);
				}));
				bar.appendChild(this.toggle(guid));
				w.appendChild(bar);
				blk.appendChild(w);
			}
			w.dataset.mf = src + (this.isDark() ? 'd' : 'l');
			this.draw(w, src, blk, guid);
		});
	}

	/** One render at a time: mermaid builds each diagram in a scratch element of its own id, and two at once trip over each other. */
	render(src) {
		const run = async () => {
			const mm = await this.loadMermaid();
			const font = getComputedStyle(document.querySelector('.listview-items') || document.body).fontFamily;
			mm.initialize({ startOnLoad: false, securityLevel: 'strict', theme: this.isDark() ? 'dark' : 'default', fontFamily: font, themeVariables: { fontFamily: font } });
			const text = src.replace(/\\n/g, '<br/>');      // a literal \n in a label is a line break
			const once = async (t) => {
				const id = 'mf-' + (++this.seq);
				try { return (await mm.render(id, t)).svg; } finally { document.getElementById('d' + id)?.remove(); }
			};
			try { return await once(text); }
			catch (e) {   // an edge label holding # or parentheses wants quotes; try again with them
				return await once(text.replace(/(--+>?|==+>?|-\.+->?)\|\s*([^"|\n][^|\n]*?)\s*\|/g, '$1|"$2"|'));
			}
		};
		const job = (this.queue || Promise.resolve()).then(run, run);
		this.queue = job.catch(() => {});
		return job;
	}

	async draw(w, src, blk, guid) {
		const key = w.dataset.mf;
		let svg = '';
		try {
			svg = await this.render(src);
		} catch (e) {
			const msg = document.createElement('div');
			msg.className = 'mf-error';
			msg.textContent = 'Diagram: ' + String(e && e.message || e).split('\n')[0];
			if (w.dataset.mf === key) { [...w.querySelectorAll('.mf-svg, .mf-error')].forEach((n) => n.remove()); w.prepend(msg); blk.classList.remove('mf-src'); }
			return;
		}
		if (w.dataset.mf !== key || !w.isConnected) return;
		[...w.querySelectorAll('.mf-svg, .mf-error')].forEach((n) => n.remove());
		const holder = document.createElement('div');
		holder.className = 'mf-svg';
		holder.innerHTML = svg;
		const el = holder.querySelector('svg');
		const vb = el && el.viewBox && el.viewBox.baseVal;
		w.prepend(holder);
		if (vb && vb.width) {   // fit the width, but not smaller than half of natural size (the holder scrolls for the rest)
			const room = holder.clientWidth || w.clientWidth || vb.width;
			el.removeAttribute('width'); el.style.maxWidth = 'none'; el.style.height = 'auto';
			el.style.width = Math.round(vb.width * Math.min(1, Math.max(0.5, room / vb.width))) + 'px';
		}
		const show = this.shown.has(guid);
		blk.classList.toggle('mf-src', !show);
		w.classList.toggle('mf-off', show);
	}
}
