/**
 * Keys
 *
 * The code of the Keys collection: a custom view, also called Keys, that lays out API keys, tokens, passwords, logins,
 * recovery codes and keystores as cards under their kind. A value is never shown until asked: each card shows it as dots,
 * with an eye button that shows it for half a minute and a copy button that puts it on the clipboard (and takes it off
 * again 45 seconds later, if it is still there). A value of several "Label: value" lines (a keystore's alias, passwords
 * and fingerprints) is a row per line, each with its own eye and copy; a login's username is a row of its own, shown.
 *
 * Above the cards: a chip per kind with its count, the Import button and the Add key button. Thymer's own search bar above
 * the view filters the cards. Add key (or `Keys: add key`) asks for a name, the value, an optional username and the kind.
 * Import (or `Keys: import from a page`) reads a page of notes ("resend: re_...", a code block of tokens, an e-mail with its
 * password on the next line, a pasted keystore report) and lists what it found, each ticked, named and given a kind, for
 * the user to check before anything is saved; links and plain text are left out, and a value already saved is not ticked.
 * The page itself is left as it is.
 *
 * Nothing is fetched from the network. The fields are found by label: Value (text), Username (text), Note (text), Kind
 * (choice). The view must exist in the collection's configuration with "type": "custom" and the label in VIEW.
 */

const VIEW = 'Keys';
const FIELD = { value: 'Value', username: 'Username', note: 'Note', kind: 'Kind' };
const ENUM = ['red', 'orange', 'green', 'cyan', 'blue', 'purple', 'pink', 'fuchsia', 'rose', 'stone', 'teal', 'sky', 'indigo', 'zinc', 'yellow'];
const OTHER = { id: '', label: 'Other', icon: 'ti-key', color: '13' };   // records without a kind
const REVEAL_MS = 30000;       // a shown value goes back to dots after this long
const CLIPBOARD_MS = 45000;    // a copied value is taken off the clipboard after this long, if it is still there

const colorVars = (color) => {
	const name = ENUM[Number(color)] || 'zinc';
	return `--ky-fg: var(--enum-${name}-fg); --ky-bg: var(--enum-${name}-bg); --ky-border: var(--enum-${name}-border);`;
};
const dots = (v) => '•'.repeat(Math.min(18, Math.max(8, v.length)));

/** "Label: value", "Label; value", "Label = value" or "Label    value" (a column of a pasted report); null for anything else. */
const splitPair = (line) => {
	const m = line.match(/^([^:;=]{1,60}?)\s*[:;=]\s+(\S.*)$/) || line.match(/^(\S.{0,58}?)\s{2,}(\S.*)$/);
	if (!m || /:\/\//.test(m[1])) return null;
	return { label: m[1].trim(), value: m[2].trim() };
};
const isLink = (s) => /^(https?:\/\/|www\.)\S+$/i.test(s);
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const isToken = (s) => /^\S{6,}$/.test(s) && !isLink(s) && !isEmail(s);

/** A row of a multi-line value that is not a secret: the keystore's type, fingerprints, path, the date. */
const plainLabel = (label) => /^(type|updated|path|.*fingerprint|.*alias)/i.test(label || '');

/** The rows of a value: one per "Label: value" line when it has several lines, else the value itself. */
const rowsOf = (value) => {
	const lines = (value || '').split('\n').map((l) => l.trim()).filter(Boolean);
	if (lines.length < 2) return lines.length ? [{ label: '', value: lines[0], secret: true }] : [];
	return lines.map((l) => {
		const p = splitPair(l);
		return p ? { label: p.label, value: p.value, secret: !plainLabel(p.label) } : { label: '', value: l, secret: true };
	});
};

/** What a key is, from its label and value: the id of a Kind choice. */
const guessKind = (label, value) => {
	const l = (label || '').toLowerCase(), v = value || '';
	if (/keystore|\bjks\b|fingerprint/.test(l) || /\n/.test(v) && /keystore|alias/i.test(v)) return 'keystore';
	if (/pass|şifre|sifre|parola|pwd|giriş|giris|login/.test(l)) return 'password';
	if (/^(github_pat_|gh[pousr]_|glpat-|xox[abp]-|npm_)/.test(v) || /token|\bpat\b|npm/.test(l)) return 'token';
	if (/^(re_|sk-|sk_|pk_|rk_|apikey_|AIza|AKIA)/.test(v) || /api|key/.test(l)) return 'api';
	if (/code|recovery|backup|kurtarma/.test(l) || /^([A-Z0-9]{4}-){3,}[A-Z0-9]{4}$/.test(v)) return 'recovery';
	return 'secret';
};

/** A line item's text: its segments joined, a date or time as it is written (a fingerprint's "10:02" is read as a time). */
const lineText = (item) => {
	const segs = Array.isArray(item?.segments) ? item.segments : [];
	if (!segs.length && typeof item?.text === 'string') return item.text;
	return segs.map((s) => typeof s?.text === 'string' ? s.text : s?.text?.formatted ?? s?.text?.title ?? '').join('');
};

/**
 * What a page of notes holds, read line by line in document order (`lines`: { text, block } where block is the guid of the
 * code block the line is in, or ''). A line that names something ("npm:", "ocare mobile keys") names what follows it.
 * Returns { entries: [{ name, value, username, kind }], links, skipped }.
 */
const parseNotes = (lines) => {
	const entries = [];
	let context = '', links = 0, skipped = 0;
	const add = (name, value, username = '', kind) => entries.push({ name: name || 'Key', value, username, kind: kind || guessKind(name, value) });

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (line.block) {
			// a code block: its lines up to the next line outside it
			const group = [];
			while (i < lines.length && lines[i].block === line.block) group.push(lines[i++].text.trim());
			i--;
			const texts = group.filter(Boolean);
			const label = context || 'Code block';
			context = '';
			if (!texts.length) continue;
			if (texts.every((t) => isToken(t))) {
				texts.forEach((t, n) => add(texts.length > 1 ? `${label} ${n + 1}` : label, t));
				continue;
			}
			// a report: its "Label: value" lines, each once, as one key of several rows
			const seen = new Set(), rows = [];
			for (const t of texts) {
				const p = splitPair(t);
				if (!p) continue;
				const k = (p.label + '\u0000' + p.value).toLowerCase();
				if (seen.has(k)) continue;
				seen.add(k);
				rows.push(`${p.label}: ${p.value}`);
			}
			if (rows.length) add(label, rows.join('\n'), '', rows.length > 1 ? guessKind(label, rows.join('\n')) : undefined);
			else skipped += texts.length;
			continue;
		}

		const t = line.text.trim();
		if (!t) continue;
		if (isLink(t)) { links++; continue; }
		if (isEmail(t)) {
			// an e-mail, and its password on the next line
			let j = i + 1;
			while (j < lines.length && !lines[j].block && !lines[j].text.trim()) j++;
			const next = j < lines.length && !lines[j].block ? lines[j].text.trim() : '';
			if (next && isToken(next) && !splitPair(next)) { add(context || t, next, t, 'login'); i = j; }
			else skipped++;
			context = '';
			continue;
		}
		const pair = splitPair(t);
		if (pair) { add(pair.label, pair.value); context = ''; continue; }
		if (/:$/.test(t) || (!isToken(t) && t.length <= 60)) { context = t.replace(/:\s*$/, ''); continue; }
		if (isToken(t)) { add(context || 'Key', t); context = ''; continue; }
		skipped++;
	}
	return { entries, links, skipped };
};

class Plugin extends CollectionPlugin {

	onLoad() {
		this.kind = '';            // the chosen chip, kept while switching to another view and back
		this.lastRecords = [];     // what the view showed last, drawn at once when it opens again
		this.dialog = null;        // the open dialog
		this.clipTimer = null;
		this.views.register(VIEW, (ctx) => this.createView(ctx));
		this.ui.addCommandPaletteCommand({ label: 'Keys: add key', icon: 'ti-key', onSelected: () => this.openAddDialog(this.kind) });
		this.ui.addCommandPaletteCommand({ label: 'Keys: import from a page', icon: 'ti-download', onSelected: () => this.openImportDialog() });
	}

	onUnload() {
		this.dialog?.close(true);
		clearTimeout(this.clipTimer);
	}

	/** The kinds in the order the Kind field lists them, then Other. */
	kinds() {
		const field = (this.getConfiguration().fields || []).find((f) => f.label === FIELD.kind);
		return [...(field?.choices || []).filter((c) => c.active !== false), OTHER];
	}

	/** Puts a value on the clipboard, and takes it off again later if nothing else has been copied since. */
	async copy(value, what) {
		try {
			await navigator.clipboard.writeText(value);
		} catch {
			this.ui.addToaster({ title: 'Could not copy', dismissible: true, autoDestroyTime: 3000 });
			return false;
		}
		this.ui.addToaster({ title: 'Copied', message: `${what} — cleared from the clipboard in ${CLIPBOARD_MS / 1000}s`, dismissible: true, autoDestroyTime: 2500 });
		clearTimeout(this.clipTimer);
		this.clipTimer = setTimeout(async () => {
			try { if (await navigator.clipboard.readText() === value) await navigator.clipboard.writeText(''); } catch { /* the window is not focused */ }
		}, CLIPBOARD_MS);
		return true;
	}

	createView(ctx) {
		const esc = (s) => this.ui.htmlEscape(s || '');
		const state = { kind: this.kind, records: [] };
		const timers = new Set();
		let root, chips, groups;

		const read = (record) => ({
			guid: record.guid, record,
			name: record.getName() || 'Untitled',
			value: record.text(FIELD.value) || '',
			username: record.text(FIELD.username) || '',
			note: record.text(FIELD.note) || '',
			kind: record.prop(FIELD.kind)?.choice() || '',
		});

		const renderChips = (kinds) => {
			const count = (id) => state.records.filter((r) => r.kind === id || (!id && !kinds.some((k) => k.id && k.id === r.kind))).length;
			if (!state.records.length) { chips.replaceChildren(); return; }
			chips.innerHTML = `<button class="ky-chip${state.kind ? '' : ' on'}" data-kind="">All <span>${state.records.length}</span></button>` +
				kinds.filter((k) => k.id && count(k.id)).map((k) => `<button class="ky-chip${state.kind === k.id ? ' on' : ''}" data-kind="${esc(k.id)}" style="${colorVars(k.color)}">` +
					`<i class="ti ${esc(k.icon)}"></i>${esc(k.label)} <span>${count(k.id)}</span></button>`).join('');
		};

		const row = (label, value, secret) =>
			`<div class="ky-row${secret ? ' secret' : ''}">` +
			(label ? `<span class="ky-label">${esc(label)}</span>` : '') +
			`<code class="ky-val" data-dots="${esc(dots(value))}">${secret ? esc(dots(value)) : esc(value)}</code>` +
			(secret ? `<button class="ky-btn ky-eye" title="Show"><i class="ti ti-eye"></i></button>` : '') +
			`<button class="ky-btn ky-copy" title="Copy"><i class="ti ti-copy"></i></button></div>`;

		const card = (r, kind) => {
			const el = document.createElement('article');
			el.className = 'ky-card';
			el.dataset.guid = r.guid;
			el.style.cssText = colorVars(kind.color);
			const rows = rowsOf(r.value);
			el.innerHTML = `<div class="ky-head"><span class="ky-ic"><i class="ti ${esc(kind.icon)}"></i></span>` +
				`<button class="ky-name" title="Open page">${esc(r.name)}</button>` +
				`<button class="ky-btn ky-del" title="Delete key"><i class="ti ti-trash"></i></button></div>` +
				`<div class="ky-rows">` +
				(r.username ? row(rows.length > 1 ? 'Username' : '', r.username, false) : '') +
				(rows.length ? rows.map((x) => row(x.label, x.value, x.secret)).join('') : `<div class="ky-none">No value</div>`) +
				`</div>` + (r.note ? `<div class="ky-note">${esc(r.note)}</div>` : '');
			// the values themselves are kept off the page until shown or copied
			const all = [...(r.username ? [{ value: r.username }] : []), ...rows];
			el.querySelectorAll('.ky-row').forEach((rowEl, n) => { rowEl._value = all[n]?.value || ''; });
			return el;
		};

		const renderGroups = () => {
			const kinds = this.kinds();
			renderChips(kinds);
			const known = (r) => kinds.some((k) => k.id && k.id === r.kind);
			const shown = state.records.filter((r) => !state.kind || r.kind === state.kind);
			groups.replaceChildren();
			if (!shown.length) {
				groups.innerHTML = `<div class="ky-empty">${state.records.length ? 'Nothing matches.' : 'No keys yet. Add one, or import them from a page of notes.'}</div>`;
				return;
			}
			for (const kind of kinds) {
				const inKind = shown.filter((r) => kind.id ? r.kind === kind.id : !known(r));
				if (!inKind.length) continue;
				const section = document.createElement('section');
				section.className = 'ky-group';
				section.style.cssText = colorVars(kind.color);
				section.innerHTML = `<h3><i class="ti ${esc(kind.icon)}"></i>${esc(kind.label)}<span>${inKind.length}</span></h3><div class="ky-grid"></div>`;
				const grid = section.querySelector('.ky-grid');
				for (const r of inKind.sort((a, b) => a.name.localeCompare(b.name))) grid.append(card(r, kind));
				groups.append(section);
			}
		};

		let drawn = null;   // null: nothing drawn yet, so an empty collection still shows its empty line
		const show = (records) => {
			const sig = records.map((r) => r.guid + ':' + (r.getUpdatedAt()?.getTime() ?? '')).join(',');
			if (sig === drawn) return;
			drawn = sig;
			this.lastRecords = records;
			state.records = records.map(read);
			renderGroups();
		};

		const hide = (rowEl) => {
			const val = rowEl.querySelector('.ky-val');
			rowEl.classList.remove('shown');
			val.textContent = val.dataset.dots;
			rowEl.querySelector('.ky-eye i').className = 'ti ti-eye';
			clearTimeout(rowEl._timer);
		};
		const reveal = (rowEl) => {
			if (rowEl.classList.contains('shown')) { hide(rowEl); return; }
			rowEl.classList.add('shown');
			rowEl.querySelector('.ky-val').textContent = rowEl._value;
			rowEl.querySelector('.ky-eye i').className = 'ti ti-eye-off';
			rowEl._timer = setTimeout(() => { timers.delete(rowEl._timer); if (rowEl.isConnected) hide(rowEl); }, REVEAL_MS);
			timers.add(rowEl._timer);
		};

		const remove = (guid) => {
			const r = state.records.find((x) => x.guid === guid);
			if (!r) return;
			this.confirmDelete(r, () => {
				state.records = state.records.filter((x) => x.guid !== guid);
				this.lastRecords = this.lastRecords.filter((x) => x.guid !== guid);
				if (state.kind && !state.records.some((x) => x.kind === state.kind)) state.kind = this.kind = '';
				renderGroups();
			});
		};

		return {
			onLoad: () => {
				ctx.makeWideLayout();
				root = ctx.getElement();
				root.classList.add('ky');
				root.innerHTML = `<div class="ky-bar"><div class="ky-chips"></div>` +
					`<button class="ky-import" type="button"><i class="ti ti-download"></i>Import</button>` +
					`<button class="ky-add" type="button"><i class="ti ti-plus"></i>Add key</button>` +
					`</div><div class="ky-groups"></div>`;
				chips = root.querySelector('.ky-chips');
				groups = root.querySelector('.ky-groups');
				root.querySelector('.ky-add').addEventListener('click', () => this.openAddDialog(state.kind));
				root.querySelector('.ky-import').addEventListener('click', () => this.openImportDialog());
				chips.addEventListener('click', (e) => {
					const chip = e.target.closest('.ky-chip');
					if (!chip) return;
					state.kind = this.kind = state.kind === chip.dataset.kind ? '' : chip.dataset.kind;
					renderGroups();
				});
				groups.addEventListener('click', (e) => {
					const el = e.target.closest('.ky-card');
					if (!el) return;
					const rowEl = e.target.closest('.ky-row');
					const r = state.records.find((x) => x.guid === el.dataset.guid);
					if (e.target.closest('.ky-name')) ctx.openRecordInOtherPanel(el.dataset.guid);
					else if (e.target.closest('.ky-del')) remove(el.dataset.guid);
					else if (rowEl && e.target.closest('.ky-eye')) reveal(rowEl);
					else if (rowEl && (e.target.closest('.ky-copy') || e.target.closest('.ky-val'))) {
						const label = rowEl.querySelector('.ky-label')?.textContent;
						this.copy(rowEl._value, label ? `${r?.name} · ${label}` : r?.name || 'Key').then((ok) => {
							if (!ok) return;
							const btn = rowEl.querySelector('.ky-copy');
							btn.classList.add('done');
							btn.querySelector('i').className = 'ti ti-check';
							setTimeout(() => { btn.classList.remove('done'); btn.querySelector('i').className = 'ti ti-copy'; }, 1200);
						});
					}
				});
				const records = ctx.getAllRecords();
				if (records.length || this.lastRecords.length) show(records.length ? records : this.lastRecords);
			},
			onRefresh: ({ records }) => show(records),
			onKeyboardNavigation: () => {},
			onPanelResize: () => {},
			onFocus: () => {},
			onBlur: () => {
				// a shown value goes back to dots when the view is left
				root?.querySelectorAll('.ky-row.shown').forEach(hide);
			},
			onDestroy: () => { for (const t of timers) clearTimeout(t); },
		};
	}

	/** Every saved value, to tell a key already saved. */
	async savedValues() {
		return new Set((await this.collection.getAllRecords()).map((r) => (r.text(FIELD.value) || '').trim()).filter(Boolean));
	}

	/** Saves a key as a record. */
	async addKey({ name, value, username, note, kind }) {
		const guid = this.collection.createRecord(name || 'Key');
		const record = guid && await this.waitForRecord(guid);
		if (!record) return null;
		record.prop(FIELD.value)?.set(value);
		if (username) record.prop(FIELD.username)?.set(username);
		if (note) record.prop(FIELD.note)?.set(note);
		const k = this.kinds().find((x) => x.id && x.id === kind);
		if (k) record.prop(FIELD.kind)?.setChoice(k.label);
		return record;
	}

	/**
	 * An overlay with a dialog in it, in Thymer's own modal layer. Esc and a click outside close it, its keys are kept from
	 * Thymer's shortcuts and the editor, and the focus goes back to where it was. Returns { overlay, form, $, close }.
	 */
	modal(html, { className = '', role = 'dialog', onClose } = {}) {
		const opener = document.activeElement;
		const overlay = document.createElement('div');
		overlay.className = 'ky-overlay';
		overlay.innerHTML = `<form class="ky-dialog ${className}" role="${role}" aria-modal="true" novalidate>${html}</form>`;
		const form = overlay.querySelector('form');
		const $ = (sel) => overlay.querySelector(sel);
		const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
		const close = (now) => {
			if (this.dialog?.overlay !== overlay) return;
			this.dialog = null;
			document.removeEventListener('keydown', onKey, true);
			onClose?.();
			if (now) overlay.remove();
			else { overlay.classList.add('out'); setTimeout(() => overlay.remove(), 140); }
			if (opener?.isConnected && opener.focus) opener.focus();
		};
		overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
		for (const type of ['keydown', 'keyup', 'keypress']) overlay.addEventListener(type, (e) => e.stopPropagation());
		overlay.querySelectorAll('.ky-dlg-x, .ky-dlg-cancel').forEach((b) => b.addEventListener('click', () => close()));
		const css = getComputedStyle(document.body);
		const surface = css.getPropertyValue('--panel-bg-color').trim() || (css.backgroundColor !== 'rgba(0, 0, 0, 0)' ? css.backgroundColor : '');
		if (surface) overlay.style.setProperty('--ky-surface', surface);
		document.addEventListener('keydown', onKey, true);
		document.body.appendChild(overlay);
		this.dialog = { overlay, focus: () => form.querySelector('input, textarea, button')?.focus(), close };
		return { overlay, form, $, close };
	}

	/** The dialog that adds a key: its name, the value (shown as dots until the eye is pressed), a username and its kind. */
	openAddDialog(kind = '') {
		if (this.dialog) { this.dialog.focus(); return; }
		const esc = (s) => this.ui.htmlEscape(s || '');
		const kinds = this.kinds().filter((k) => k.id);
		let chosen = kinds.some((k) => k.id === kind) ? kind : null, busy = false, touchedKind = !!chosen;

		const { form, $, close } = this.modal(
			`<button type="button" class="ky-dlg-x" title="Close" aria-label="Close"><i class="ti ti-x"></i></button>` +
			`<h2>Add key</h2><p class="ky-dlg-sub">It is kept in this workspace and shown as dots until you ask for it.</p>` +
			`<div class="ky-dlg-label">Name</div>` +
			`<div class="ky-field"><input class="ky-in-name" type="text" placeholder="Resend, GitHub token, admin login…" spellcheck="false" autocomplete="off" aria-label="Name"></div>` +
			`<div class="ky-dlg-label">Value</div>` +
			`<div class="ky-field ky-secret-field"><textarea class="ky-in-value masked" rows="1" placeholder="Paste the key" spellcheck="false" autocomplete="off" aria-label="Value"></textarea>` +
			`<button type="button" class="ky-btn ky-in-eye" title="Show"><i class="ti ti-eye"></i></button></div>` +
			`<div class="ky-dlg-label">Username <em>optional</em></div>` +
			`<div class="ky-field"><input class="ky-in-user" type="text" placeholder="For a login" spellcheck="false" autocomplete="off" aria-label="Username"></div>` +
			`<div class="ky-dlg-label">What is it?</div>` +
			`<div class="ky-tiles" role="radiogroup" aria-label="Kind">` +
			kinds.map((k) => `<button type="button" class="ky-tile" role="radio" aria-checked="false" data-kind="${esc(k.id)}" style="${colorVars(k.color)}">` +
				`<span class="ky-tile-ic"><i class="ti ${esc(k.icon)}"></i></span><span class="ky-tile-name">${esc(k.label)}</span></button>`).join('') +
			`</div><div class="ky-dlg-note" role="status" aria-live="polite"></div>` +
			`<div class="ky-dlg-foot"><span class="ky-dlg-keys"><kbd>Esc</kbd> close <kbd>⌘↵</kbd> add</span>` +
			`<button type="button" class="ky-dlg-cancel">Cancel</button>` +
			`<button type="submit" class="ky-dlg-go"><span class="ky-spin"></span><span class="ky-go-text">Add key</span></button></div>`);

		const name = $('.ky-in-name'), value = $('.ky-in-value'), user = $('.ky-in-user'), note = $('.ky-dlg-note'), goText = $('.ky-go-text');
		const tiles = [...form.querySelectorAll('.ky-tile')];
		const setNote = (text) => { note.textContent = text || ''; note.classList.toggle('on', !!text); };
		const paint = () => {
			for (const t of tiles) {
				const on = t.dataset.kind === chosen;
				t.classList.toggle('on', on);
				t.setAttribute('aria-checked', String(on));
			}
			const k = kinds.find((x) => x.id === chosen);
			form.style.cssText = k ? colorVars(k.color) : '';
			form.classList.toggle('tinted', !!k);
			goText.textContent = busy ? 'Saving…' : k ? `Add ${k.label.toLowerCase()}` : 'Add key';
		};
		const grow = () => { value.style.height = 'auto'; value.style.height = Math.min(160, value.scrollHeight) + 'px'; };
		// the kind follows what is typed until one is chosen
		const guess = () => {
			if (touchedKind) return;
			chosen = value.value.trim() ? (user.value.trim() ? 'login' : guessKind(name.value, value.value.trim())) : null;
			paint();
		};

		$('.ky-in-eye').addEventListener('click', () => {
			const masked = value.classList.toggle('masked');
			$('.ky-in-eye i').className = masked ? 'ti ti-eye' : 'ti ti-eye-off';
			value.focus();
		});
		for (const el of [name, value, user]) el.addEventListener('input', () => { setNote(''); guess(); if (el === value) grow(); });
		form.querySelector('.ky-tiles').addEventListener('click', (e) => {
			const t = e.target.closest('.ky-tile');
			if (!t) return;
			chosen = t.dataset.kind;
			touchedKind = true;
			setNote('');
			paint();
		});

		const submit = async () => {
			if (busy) return;
			const v = value.value.trim();
			if (!name.value.trim()) { setNote('Give it a name.'); this.ui.bounce(name.parentElement); name.focus(); return; }
			if (!v) { setNote('Paste the value.'); this.ui.bounce(value.parentElement); value.focus(); return; }
			if ((await this.savedValues()).has(v)) { setNote('This value is already saved.'); return; }
			busy = true;
			form.classList.add('busy');
			paint();
			const record = await this.addKey({ name: name.value.trim(), value: v, username: user.value.trim(), kind: chosen || 'secret' }).catch(() => null);
			if (record) {
				this.ui.addToaster({ title: 'Key saved', message: record.getName(), dismissible: true, autoDestroyTime: 2500 });
				close();
				return;
			}
			busy = false;
			form.classList.remove('busy');
			paint();
			setNote('The key could not be saved. Try again.');
		};
		form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
		form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } });
		paint();
		name.focus();
	}

	/**
	 * The lines of a page in document order, the lines inside a code block marked with the block's guid. getLineItems gives
	 * every line of the page in one flat list, nested lines after the top-level ones, each with its parent_guid; the tree is
	 * built back from those (siblings keep the order the list gives them).
	 */
	async pageLines(record) {
		const items = await record.getLineItems(false);
		const kids = new Map();
		for (const it of Array.isArray(items) ? items : []) {
			if (!it?.guid) continue;
			const parent = it.parent_guid || record.guid;
			if (!kids.has(parent)) kids.set(parent, []);
			kids.get(parent).push(it);
		}
		const out = [], seen = new Set();
		const walk = (parent, block) => {
			for (const it of kids.get(parent) || []) {
				if (seen.has(it.guid)) continue;
				seen.add(it.guid);
				const isBlock = it.type === 'block';
				if (!isBlock) out.push({ text: lineText(it), block });
				walk(it.guid, isBlock ? it.guid : block);
			}
		};
		walk(record.guid, '');
		return out;
	}

	/**
	 * The dialog that imports keys from a page: first the page (found by name, in any collection), then what was found on
	 * it, each key ticked, named and given a kind for the user to check. Nothing is saved before Import is pressed.
	 */
	async openImportDialog() {
		if (this.dialog) { this.dialog.focus(); return; }
		const esc = (s) => this.ui.htmlEscape(s || '');
		const kinds = this.kinds().filter((k) => k.id);
		const own = new Set((await this.collection.getAllRecords()).map((r) => r.guid));
		let pages = [];
		try {
			for (const c of await this.data.getAllCollections()) {
				if (c.isJournalPlugin?.()) continue;
				for (const r of await c.getAllRecords()) if (!own.has(r.guid)) pages.push(r);
			}
		} catch (e) { console.error('Keys: could not list the pages', e); }
		let found = null, busy = false;

		const { form, $, close } = this.modal(
			`<button type="button" class="ky-dlg-x" title="Close" aria-label="Close"><i class="ti ti-x"></i></button>` +
			`<h2>Import keys</h2><p class="ky-dlg-sub">Choose the page your keys are written on. You check what is found before anything is saved; the page is left as it is.</p>` +
			`<div class="ky-step1"><div class="ky-dlg-label">Page</div>` +
			`<div class="ky-field"><i class="ti ti-search"></i><input class="ky-in-page" type="text" placeholder="Find a page by name" spellcheck="false" autocomplete="off" aria-label="Page"></div>` +
			`<div class="ky-pages" role="listbox"></div></div>` +
			`<div class="ky-step2" hidden><div class="ky-dlg-label ky-from"></div><div class="ky-found"></div></div>` +
			`<div class="ky-dlg-note" role="status" aria-live="polite"></div>` +
			`<div class="ky-dlg-foot"><button type="button" class="ky-back" hidden><i class="ti ti-arrow-left"></i>Back</button>` +
			`<button type="button" class="ky-dlg-cancel">Cancel</button>` +
			`<button type="submit" class="ky-dlg-go" disabled><span class="ky-spin"></span><span class="ky-go-text">Import</span></button></div>`,
			{ className: 'ky-import-dlg' });

		const input = $('.ky-in-page'), list = $('.ky-pages'), note = $('.ky-dlg-note'), go = $('.ky-dlg-go'), goText = $('.ky-go-text');
		const setNote = (text) => { note.textContent = text || ''; note.classList.toggle('on', !!text); };

		const listPages = () => {
			const q = input.value.trim().toLowerCase();
			const hit = q ? pages.filter((r) => (r.getName() || '').toLowerCase().includes(q))
				: pages.filter((r) => /key|token|secret|şifre|sifre|parola|password|api|login/i.test(r.getName() || ''));
			list.innerHTML = hit.slice(0, 8).map((r) => `<button type="button" class="ky-page" data-guid="${esc(r.guid)}"><i class="ti ti-file-text"></i>` +
				`<span>${esc(r.getName() || 'Untitled')}</span></button>`).join('') ||
				`<div class="ky-pages-none">${q ? 'No page by that name.' : 'Type to find the page.'}</div>`;
		};

		const count = () => found ? found.entries.filter((e) => e.on).length : 0;
		const paintGo = () => {
			const n = count();
			go.disabled = busy || !n;
			goText.textContent = busy ? 'Importing…' : n ? `Import ${n} key${n === 1 ? '' : 's'}` : 'Import';
		};

		const showFound = async (record) => {
			let lines = [];
			try { lines = await this.pageLines(record); } catch (e) { console.error('Keys: could not read the page', e); }
			const parsed = parseNotes(lines);
			const saved = await this.savedValues();
			found = { record, ...parsed };
			for (const e of found.entries) { e.dup = saved.has(e.value); e.on = !e.dup; }
			$('.ky-step1').hidden = true;
			$('.ky-step2').hidden = false;
			$('.ky-back').hidden = false;
			$('.ky-from').textContent = `Found on “${record.getName() || 'Untitled'}”`;
			const left = [found.links && `${found.links} link${found.links === 1 ? '' : 's'}`, found.skipped && `${found.skipped} other line${found.skipped === 1 ? '' : 's'}`].filter(Boolean);
			$('.ky-found').innerHTML = found.entries.length ? found.entries.map((e, n) => {
				const k = kinds.find((x) => x.id === e.kind) || kinds[kinds.length - 1];
				const rows = rowsOf(e.value).length;
				return `<label class="ky-item${e.on ? ' on' : ''}" data-i="${n}" style="${colorVars(k.color)}">` +
					`<input type="checkbox" ${e.on ? 'checked' : ''} aria-label="Import">` +
					`<select class="ky-item-kind" aria-label="Kind">${kinds.map((x) => `<option value="${esc(x.id)}"${x.id === e.kind ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>` +
					`<input class="ky-item-name" type="text" value="${esc(e.name)}" spellcheck="false" aria-label="Name">` +
					`<span class="ky-item-val">${e.username ? `${esc(e.username)} · ` : ''}${rows > 1 ? `${rows} lines` : esc(dots(e.value))}${e.dup ? ' <b>already saved</b>' : ''}</span></label>`;
			}).join('') : `<div class="ky-pages-none">No keys found on this page.</div>`;
			setNote(left.length ? `Left out: ${left.join(', ')}.` : '');
			paintGo();
		};

		input.addEventListener('input', listPages);
		input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('.ky-page')?.click(); } });
		list.addEventListener('click', (e) => {
			const b = e.target.closest('.ky-page');
			const record = b && pages.find((r) => r.guid === b.dataset.guid);
			if (record) showFound(record);
		});
		$('.ky-back').addEventListener('click', () => {
			found = null;
			$('.ky-step1').hidden = false;
			$('.ky-step2').hidden = true;
			$('.ky-back').hidden = true;
			setNote('');
			paintGo();
			input.focus();
		});
		$('.ky-found').addEventListener('input', (e) => {
			const item = e.target.closest('.ky-item');
			const entry = item && found?.entries[Number(item.dataset.i)];
			if (!entry) return;
			if (e.target.type === 'checkbox') { entry.on = e.target.checked; item.classList.toggle('on', entry.on); }
			else if (e.target.classList.contains('ky-item-name')) entry.name = e.target.value;
			paintGo();
		});
		$('.ky-found').addEventListener('change', (e) => {
			const item = e.target.closest('.ky-item');
			const entry = item && found?.entries[Number(item.dataset.i)];
			if (!entry || !e.target.classList.contains('ky-item-kind')) return;
			entry.kind = e.target.value;
			const k = kinds.find((x) => x.id === entry.kind);
			if (k) item.style.cssText = colorVars(k.color);
		});
		form.addEventListener('submit', async (e) => {
			e.preventDefault();
			if (busy || !count()) return;
			busy = true;
			form.classList.add('busy');
			paintGo();
			let saved = 0;
			for (const entry of found.entries.filter((x) => x.on)) {
				try { if (await this.addKey({ ...entry, name: entry.name.trim() || 'Key' })) saved++; } catch (err) { console.error('Keys: could not import', err); }
			}
			this.ui.addToaster({ title: `Imported ${saved} key${saved === 1 ? '' : 's'}`, message: `From “${found.record.getName()}”`, dismissible: true, autoDestroyTime: 3500 });
			close();
		});
		listPages();
		paintGo();
		input.focus();
	}

	/** The dialog that asks before a key goes to the trash; `done` is called once it has. Cancel is where the focus starts. */
	confirmDelete(r, done) {
		if (this.dialog) return;
		const { $, close } = this.modal(
			`<span class="ky-confirm-ic"><i class="ti ti-trash"></i></span>` +
			`<h2>Delete this key?</h2>` +
			`<p class="ky-dlg-sub">“${this.ui.htmlEscape(r.name)}” will be moved to Thymer’s trash.</p>` +
			`<div class="ky-dlg-foot"><button type="button" class="ky-dlg-cancel">Cancel</button>` +
			`<button type="button" class="ky-dlg-go ky-danger"><i class="ti ti-trash"></i>Delete</button></div>`,
			{ className: 'ky-confirm', role: 'alertdialog' });
		const cancel = $('.ky-dlg-cancel'), go = $('.ky-dlg-go');
		go.addEventListener('click', () => {
			try { r.record.trash(); } catch (e) {
				console.error('Keys: could not delete', e);
				this.ui.addToaster({ title: 'Could not delete the key', dismissible: true, autoDestroyTime: 4000 });
				close();
				return;
			}
			done?.();
			this.ui.addToaster({ title: 'Key deleted', message: r.name, dismissible: true, autoDestroyTime: 2500 });
			close();
		});
		$('form').addEventListener('keydown', (e) => {
			if (e.key !== 'Tab') return;
			e.preventDefault();
			(document.activeElement === cancel ? go : cancel).focus();
		});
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
}
