/**
 * Calendar Plus - Thymer's date picker with activity heatmap tiles, journal markers, streak summary,
 * quick jumps (Yesterday / Today / Tomorrow), and real-time incremental updates.
 */

const CACHE_MS = 1800000;   // full workspace rescan every 30 min (live edits update incrementally via events)
const FIRST_READ_MS = 4000; // wait for Thymer to settle on startup
const LEVELS = [1, 3, 10, 30];

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const levelOf = (n) => LEVELS.reduce((lv, min, i) => (n >= min ? i + 1 : lv), 0);

function currentStreak(days) {
	if (!days) return 0;
	const cur = new Date();
	cur.setHours(0, 0, 0, 0);
	let n = 0;
	if (!days[dayKey(cur)]) cur.setDate(cur.getDate() - 1);   // still alive if today hasn't started yet
	while (days[dayKey(cur)] > 0) {
		n++;
		cur.setDate(cur.getDate() - 1);
	}
	return n;
}

class Plugin extends AppPlugin {
	onLoad() {
		this.activity = null;   // { days: { 'yyyy-mm-dd': score }, journals: Set<string>, at }
		this.loading = null;
		this.cleanup = [];

		const mo = new MutationObserver((muts) => {
			for (const m of muts) {
				if (m.target.classList?.contains('datepicker-days')) { this.paint(m.target); continue; }
				for (const n of m.addedNodes) {
					if (n.nodeType !== 1) continue;
					const cals = n.classList.contains('datepicker-calendar') ? [n] : n.querySelectorAll?.('.datepicker-calendar') || [];
					for (const cal of cals) this.enhance(cal);
				}
			}
		});
		mo.observe(document.body, { childList: true, subtree: true });
		this.cleanup.push(() => mo.disconnect());
		document.querySelectorAll('.datepicker-calendar').forEach((cal) => this.enhance(cal));

		// Incremental live updates so the heatmap stays current without rescanning the workspace
		const bump = (score) => () => {
			if (!this.activity) return;
			const k = dayKey(new Date());
			this.activity.days[k] = (this.activity.days[k] || 0) + score;
			this.repaintAll();
		};
		for (const [evName, score] of [['record.created', 2], ['lineitem.created', 1], ['lineitem.updated', 1]]) {
			const id = this.events.on(evName, bump(score), { collection: '*' });
			if (id) this.cleanup.push(() => this.events.off(id));
		}

		const t = setTimeout(() => this.load(), FIRST_READ_MS);
		this.cleanup.push(() => clearTimeout(t));
	}

	onUnload() {
		this.cleanup.forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
		this.cleanup = [];
		document.querySelectorAll('.cp-today, .cp-foot').forEach((b) => b.remove());
		document.querySelectorAll('.datepicker-calendar.cp-on').forEach((c) => c.classList.remove('cp-on'));
		document.querySelectorAll('.day[data-cp-level], .day[data-cp-journal]').forEach((d) => {
			d.removeAttribute('data-cp-level');
			d.removeAttribute('data-cp-journal');
			d.removeAttribute('title');
		});
	}

	/** Gives a calendar its Today button, footer bar and tints its days. */
	enhance(cal) {
		if (cal.classList.contains('cp-on')) return;
		cal.classList.add('cp-on');
		const dot = cal.querySelector('.go-to-today');
		if (dot) {
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.className = 'cp-today';
			btn.textContent = 'Today';
			btn.addEventListener('mousedown', (e) => e.preventDefault());
			btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); this.pickOffset(cal, 0); });
			dot.before(btn);
		}
		if (!cal.querySelector('.cp-foot')) {
			const foot = document.createElement('div');
			foot.className = 'cp-foot';
			foot.innerHTML = `<div class="cp-jumps">` +
				`<button type="button" class="cp-jump" data-off="-1" title="Yesterday">−1d</button>` +
				`<button type="button" class="cp-jump" data-off="1" title="Tomorrow">+1d</button>` +
				`</div><div class="cp-stats"></div>`;
			foot.addEventListener('mousedown', (e) => e.preventDefault());
			foot.addEventListener('click', (e) => {
				const btn = e.target.closest('.cp-jump');
				if (!btn) return;
				e.preventDefault(); e.stopPropagation();
				this.pickOffset(cal, Number(btn.dataset.off) || 0);
			});
			cal.appendChild(foot);
		}
		const days = cal.querySelector('.datepicker-days');
		if (days) this.paint(days);
		if (!this.activity || Date.now() - this.activity.at > CACHE_MS) this.load();
	}

	/** Navigates to the month containing today + offsetDays and clicks that tile. */
	pickOffset(cal, offsetDays) {
		const target = new Date();
		target.setHours(0, 0, 0, 0);
		target.setDate(target.getDate() + offsetDays);
		const targetKey = dayKey(target);
		cal.querySelector('.go-to-today')?.click();
		const tryClick = () => {
			const tile = cal.querySelector(`.datepicker-days .day[data-date="${targetKey}"]`);
			if (tile && !tile.classList.contains('selected')) { tile.click(); return true; }
			return !!tile;
		};
		if (tryClick()) return;
		const nav = offsetDays < 0 ? cal.querySelector('.prev-month') : cal.querySelector('.next-month');
		if (nav) { nav.click(); tryClick(); }
	}

	/** Tints the days of one drawn month from the scores and updates the footer summary. */
	paint(days) {
		const all = [...days.querySelectorAll('.day')];
		let rows = Math.ceil(all.length / 7);
		while (rows > 1 && all.slice((rows - 1) * 7, rows * 7).every((el) => el.classList.contains('next-month'))) rows--;
		all.forEach((el, i) => el.classList.toggle('cp-hidden', i >= rows * 7));
		if (days.dataset.cpRows !== String(rows)) days.dataset.cpRows = String(rows);

		const scores = this.activity?.days;
		const journals = this.activity?.journals;
		let monthActive = 0;
		for (const el of all) {
			const dk = el.dataset.date;
			const n = scores?.[dk] || 0;
			const hasJ = !!journals?.has(dk);
			const inMonth = !el.classList.contains('prev-month') && !el.classList.contains('next-month');
			if (inMonth && n > 0) monthActive++;
			const lv = el.classList.contains('disabled') ? 0 : levelOf(n);
			if (lv) {
				if (el.dataset.cpLevel !== String(lv)) el.dataset.cpLevel = String(lv);
			} else if (el.dataset.cpLevel) {
				el.removeAttribute('data-cp-level');
			}
			if (hasJ && !el.classList.contains('disabled')) {
				if (el.dataset.cpJournal !== '1') el.dataset.cpJournal = '1';
			} else if (el.dataset.cpJournal) {
				el.removeAttribute('data-cp-journal');
			}
			if (lv || hasJ) {
				const parts = [];
				if (n) parts.push(n === 1 ? '1 change' : `${n.toLocaleString('en-US')} changes`);
				if (hasJ) parts.push('Journal');
				el.title = parts.join(' · ');
			} else {
				el.removeAttribute('title');
			}
		}
		const stats = days.closest('.datepicker-calendar')?.querySelector('.cp-stats');
		if (stats && this.activity) {
			const streak = currentStreak(scores);
			const bits = [];
			if (streak > 0) bits.push(`${streak}d streak`);
			if (monthActive > 0) bits.push(`${monthActive} active`);
			stats.textContent = bits.join(' · ');
		}
	}

	repaintAll() {
		document.querySelectorAll('.datepicker-calendar.cp-on .datepicker-days').forEach((d) => this.paint(d));
	}

	// ---- What changed when -----------------------------------------------------------------------------------------------

	load() {
		if (this.loading) return this.loading;
		this.loading = (async () => {
			const days = {}, journals = new Set();
			const add = (date, n) => { if (!date) return; const k = dayKey(date); days[k] = (days[k] || 0) + n; };
			let cols = [];
			try { cols = await this.data.getAllCollections(); } catch (e) { /* none */ }
			for (const col of cols) {
				const isJournal = !!col.isJournalPlugin?.();
				let recs = [];
				try { recs = await col.getAllRecords(); } catch (e) { continue; }
				for (const rec of recs) {
					add(rec.getCreatedAt?.(), 2);
					if (isJournal) {
						try {
							const jd = rec.getJournalDetails?.()?.date;
							if (jd) journals.add(dayKey(jd instanceof Date ? jd : new Date(jd)));
						} catch { /* ignore */ }
					}
				}
				for (let i = 0; i < recs.length; i += 8) {
					await Promise.all(recs.slice(i, i + 8).map(async (rec) => {
						let lines = [];
						try { lines = await rec.getLineItems(); } catch (e) { return; }
						for (const ln of lines) {
							const made = ln.getCreatedAt?.(), changed = ln.getUpdatedAt?.();
							add(made, 1);
							if (changed && (!made || dayKey(changed) !== dayKey(made))) add(changed, 1);
						}
					}));
				}
			}
			this.activity = { days, journals, at: Date.now() };
			this.loading = null;
			this.repaintAll();
			return this.activity;
		})();
		return this.loading;
	}
}
