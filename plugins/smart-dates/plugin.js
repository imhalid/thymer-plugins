/**
 * Smart Dates - date and time phrases typed in a line ("yarın sabah", "yarin 14:00-16:00", "pazartesiden cumaya",
 * "15-20 aralık", "bu hafta sonu", "2026 Q2", "saat 5'i çeyrek geçe", "15 dk sonra", "tomorrow at 3pm", "mon-fri")
 * become Thymer date/range tags.
 *
 * While a line is typed in, the phrases found in it get a dotted underline (::highlight, nothing in the line changes).
 * Once the caret has left the line and Thymer has saved it, each phrase is replaced by a datetime segment. Changing a
 * line the caret is in would race the typing, which is why it waits. Only lines typed in here are changed (not lines
 * written by MCP, imports or other plugins), and a phrase whose tag was removed by hand is left as text in that line.
 *
 * Ranges use DateTime.setRangeEnd for native single-tag Thymer ranges; weeks, months and years use Thymer's parser
 * (DateTime.parseDateTimeString) or exact calendar bounds. Turkish letters (ç, ğ, ı, ö, ş, ü) also match ASCII.
 */

// ---- Phrase finder (pure; no Thymer APIs) ---------------------------------------------------------------------------

const SD_FOLD_MAP = { ç: '[çc]', ğ: '[ğg]', ı: '[ıi]', ö: '[öo]', ş: '[şs]', ü: '[üu]' };
/** Fold Turkish letters to lowercase ASCII for dictionary lookups. */
function sdFold(s) {
	return String(s).replace(/İ/g, 'i').toLowerCase()
		.replace(/ı/g, 'i').replace(/ç/g, 'c').replace(/ğ/g, 'g')
		.replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u');
}
/** Lookup key for a matched word: folded ASCII lowercase, sept -> sep. */
function sdKey(s) {
	return sdFold(s).replace(/^sept$/, 'sep');
}
/** A regex from a source written in lowercase Turkish: ç/ğ/ı/ö/ş/ü also match ASCII c/g/i/o/s/u. */
function sdRe(src) {
	return new RegExp('(?<![\\p{L}\\p{N}])' + src.replace(/[çğıöşü]/g, (c) => SD_FOLD_MAP[c]) + '(?![\\p{L}\\p{N}])', 'giu');
}

const SD_NUM_WORDS_SRC = {
	bir: 1, iki: 2, 'üç': 3, 'dört': 4, 'beş': 5, 'altı': 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10,
	yirmi: 20, otuz: 30, 'kırk': 40, elli: 50, 'altmış': 60, 'yetmiş': 70, seksen: 80, doksan: 90, 'yüz': 100,
	a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
	eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
	twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
const SD_NUM_WORDS = Object.fromEntries(Object.entries(SD_NUM_WORDS_SRC).map(([k, v]) => [sdFold(k), v]));
// Tens and hundreds take the words after them ("yirmi beş", "yüz on", "twenty-five"), so a number is read whole, never its last word.
const SD_NUM_WORD = '(?:bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|yirmi|otuz|kırk|elli|altmış|yetmiş|seksen|doksan|yüz|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)';
const SD_NUM = '(?<!\\d[.,])(\\d{1,3}(?:[.,]5)?|' + SD_NUM_WORD + '(?:[\\s-]+' + SD_NUM_WORD + ')*)';

const SD_MONTHS = [
	['ocak', 'oca', 'january', 'jan'], ['şubat', 'şub', 'february', 'feb'], ['mart', 'mar', 'march'],
	['nisan', 'nis', 'april', 'apr'], ['mayıs', 'may'], ['haziran', 'haz', 'june', 'jun'],
	['temmuz', 'tem', 'july', 'jul'], ['ağustos', 'ağu', 'august', 'aug'], ['eylül', 'eyl', 'september', 'sep'],
	['ekim', 'eki', 'october', 'oct'], ['kasım', 'kas', 'november', 'nov'], ['aralık', 'ara', 'december', 'dec'],
];
const SD_MONTH_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SD_MONTH_IDX = new Map();
SD_MONTHS.forEach((names, i) => names.forEach((n) => SD_MONTH_IDX.set(sdKey(n), i)));
const SD_MONTH_FULL = '(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)';
const SD_MONTH_WITH_TR_ABBR = '(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık|oca|şub|nis|haz|tem|ağu|eyl|eki|kas|ara|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)';

const SD_WEEKDAYS_SRC = {
	pazartesi: 'monday', 'salı': 'tuesday', 'çarşamba': 'wednesday', 'perşembe': 'thursday', cuma: 'friday', cumartesi: 'saturday', pazar: 'sunday',
	monday: 'monday', tuesday: 'tuesday', wednesday: 'wednesday', thursday: 'thursday', friday: 'friday', saturday: 'saturday', sunday: 'sunday',
};
const SD_SHORT_WEEKDAYS_SRC = {
	pzt: 'monday', sal: 'tuesday', 'çar': 'wednesday', per: 'thursday', cum: 'friday', cmt: 'saturday', paz: 'sunday',
	mon: 'monday', tue: 'tuesday', tues: 'tuesday', wed: 'wednesday', thu: 'thursday', thur: 'thursday', thurs: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday',
};
const SD_WEEKDAYS = Object.fromEntries(Object.entries({ ...SD_WEEKDAYS_SRC, ...SD_SHORT_WEEKDAYS_SRC }).map(([k, v]) => [sdFold(k), v]));
const SD_WD_NUM = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

// Turkish case endings a day word may carry ("yarına", "cumadan", "pazartesinden", "15'inden", "20'sine").
const SD_TR_SUF = "(?:['’]?(?:ndan|nden|tan|ten|dan|den|ya|ye|yı|yi|da|de|ta|te|ki|kü|nın|nin|ın|in|na|ne|a|e|ı|i|u|ü)(?![\\p{L}\\p{N}]))?";
const SD_APOS_SUF = "(?:['’]\\p{L}{1,5})?";
// after an hour the ending is often typed without the apostrophe: "9da", "5te", "14ten", "16ya"
const SD_TIME_SUF = "(?:['’]?(?:dan|den|tan|ten|da|de|ta|te|ya|ye|a|e))?";
// part of day -> hour
const SD_TOD_SRC = {
	sabah: 9, 'öğle': 12, 'öğlen': 12, 'öğleyin': 12, 'öğleden önce': 10, 'öğleden sonra': 15, 'akşam': 19, gece: 22,
	morning: 9, noon: 12, afternoon: 15, evening: 19, night: 22, midnight: 0,
};
const SD_TOD = Object.fromEntries(Object.entries(SD_TOD_SRC).map(([k, v]) => [sdFold(k), v]));
const SD_TOD_RE = '(sabah|öğleden\\s+önce|öğleden\\s+sonra|öğleyin|öğlen|öğle|akşam|gece|morning|noon|afternoon|evening|night|midnight)';

// what follows a part of the day when an hour is given with it: "8'de", "saat 8", "8:30", "8-10", "8 buçukta", "9'u 10 geçe", or "8" before a stop
const SD_HOUR_NEXT = "\\s+(?:saat\\s+\\d|\\d{1,2}(?:[:.]\\d{2}(?!\\d)|['’]\\p{L}|(?:dan|den|tan|ten|da|de|ta|te|ya|ye|a|e)(?!\\p{L})|\\s*[-–—]\\s*\\d|\\s+(?:buçuk|ile\\s+\\d)|(?:yi|yı|yu|yü|i|ı|u|ü|ye|ya|e|a)\\s+(?:çeyrek|\\d)|\\s*(?:$|[.,;!?)])))";

function sdNum(s) {
	const raw = String(s).replace(',', '.');
	if (/^\d+(?:\.5)?$/.test(raw)) return Number(raw);
	// each word has to be smaller than the round number before it: "yirmi beş" is 25, "bir iki" (one or two) is no number
	let sum = 0, room = Infinity;
	for (const w of sdFold(s).split(/[\s-]+/)) {
		const v = SD_NUM_WORDS[w];
		if (v === undefined) return null;
		if (v === 100) {
			if (sum > 9) return null;
			sum = (sum || 1) * 100;
			room = 100;
			continue;
		}
		if (v >= room) return null;
		sum += v;
		room = v >= 10 && v % 10 === 0 ? 10 : 0;
	}
	return sum;
}

/**
 * Whether "2 gün önce" / "2 days before" counts from something other than now: "sınavdan 2 gün önce", "2 days before the
 * exam". Those are left as text, since the day they count from is not known.
 */
const SD_FROM_NOW = /(?:^|[^\p{L}])(?:bundan|şimdiden|simdiden|bugünden|bugunden|neden|zaten|birden|aniden|yeniden|gerçekten|gercekten|cidden)$/iu;
function sdCountsFromElsewhere(m, word) {
	const before = m.input.slice(0, m.index).trimEnd();
	if (/\p{L}['’]?(?:dan|den|tan|ten)$/iu.test(before) && !SD_FROM_NOW.test(before)) return true;
	return /^(?:before|after)$/i.test(word || '') && /^\s+\p{L}/u.test(m.input.slice(m.index + m[0].length));
}

/** The hour meant next to "tonight", "this morning", ... when it is typed without am/pm: "tonight at 8" is 20:00. */
function sdHourIn(h, tod) {
	if (tod === 'morning' || h > 12) return h;
	if (tod === 'night') return h === 12 ? 0 : h >= 5 ? h + 12 : h;   // 1 to 4 are after midnight
	return h < 12 ? h + 12 : h;
}

/** 24h hour from a typed hour, am/pm and part of day. A bare 1-6 means the afternoon ("saat 5" is 17:00). */
function sdHour(h, mer, tod) {
	if (h > 23) return null;
	if (mer === 'pm' && h < 12) return h + 12;
	if (mer === 'am') return h === 12 ? 0 : h;
	if (tod) {
		const f = sdFold(tod).replace(/\s+/g, ' ');
		if (['aksam', 'evening', 'ogleden sonra', 'afternoon'].includes(f)) return h < 12 ? h + 12 : h;
		if (['gece', 'night'].includes(f)) return h >= 7 && h < 12 ? h + 12 : h === 12 ? 0 : h;
		return h;
	}
	if (h >= 1 && h <= 6) return h + 12;
	return h;
}

function sdMer(s) {
	if (!s) return null;
	return s[0].toLowerCase() === 'p' ? 'pm' : 'am';
}

function sdDaysInMonth(y, mo) { return new Date(y, mo + 1, 0).getDate(); }
function sdValidYmd(y, mo, d) { return mo >= 0 && mo <= 11 && d >= 1 && d <= sdDaysInMonth(y, mo); }
function sdYmdOf(date) { return { y: date.getFullYear(), m: date.getMonth(), d: date.getDate() }; }
function sdAddDaysYmd(ymd, n) { return sdYmdOf(new Date(ymd.y, ymd.m, ymd.d + n)); }
function sdCmpYmd(a, b) { return (a.y - b.y) || (a.m - b.m) || (a.d - b.d); }

/** Weekend (Sat..Sun) for current (0), next (+1), or last (-1) week. */
function sdWeekend(now, offsetWeeks) {
	const dow = (now.getDay() + 6) % 7; // Mon=0..Sat=5, Sun=6
	const satOff = (5 - dow) + offsetWeeks * 7;
	const base = sdYmdOf(now);
	return { ymd: sdAddDaysYmd(base, satOff), rangeEnd: { ymd: sdAddDaysYmd(base, satOff + 1) } };
}

/** Quarter 1..4 for a year as a 3-month calendar range. */
function sdQuarter(year, q) {
	const m0 = (q - 1) * 3, m1 = m0 + 2;
	return { ymd: { y: year, m: m0, d: 1 }, rangeEnd: { ymd: { y: year, m: m1, d: sdDaysInMonth(year, m1) } } };
}

/** Resolve a weekday name + qualifier ('last' | '' | 'next') to concrete YMD relative to `now`. */
function sdWeekdayYmd(now, wdName, q) {
	const target = SD_WD_NUM[wdName];
	const cur = now.getDay();
	const base = sdYmdOf(now);
	if (q === 'last') {
		let diff = cur - target;
		if (diff <= 0) diff += 7;
		return sdAddDaysYmd(base, -diff);
	}
	if (q === 'next') {
		const monOff = ((now.getDay() + 6) % 7);
		const nextMon = 7 - monOff;
		const targetFromMon = (target + 6) % 7;
		return sdAddDaysYmd(base, nextMon + targetFromMon);
	}
	let diff = target - cur;
	if (diff < 0) diff += 7;
	return sdAddDaysYmd(base, diff);
}

/** Compute start+end hours for a time range, handling shared am/pm and afternoon rollover (e.g. "2-4pm", "saat 11-2"). */
function sdTimeRangePair(h1, m1, mer1, h2, m2, mer2, tod) {
	if (m1 > 59 || m2 > 59 || h1 > 23 || h2 > 23) return null;
	let effMer1 = mer1;
	// "2-4pm" shares its pm, and so does "12-2pm" (noon); "11-2pm" and "10-12pm" pass noon, "11-2am" passes midnight
	if (!mer1 && mer2) effMer1 = h1 <= 12 && h1 % 12 > h2 % 12 ? (mer2 === 'pm' ? 'am' : 'pm') : mer2;
	const sh = sdHour(h1, effMer1, tod);
	let eh = sdHour(h2, mer2, tod);
	if (sh === null || eh === null) return null;
	if (!mer1 && !mer2 && !tod && h2 <= 12 && eh < sh && h2 < 12 && eh + 12 <= 23) eh += 12;
	return { time: { h: sh, m: m1 }, endTime: { h: eh, m: m2 } };
}

/**
 * Day rules: each match gives { day?, ymd?, precise?, time?, abs?, rangeEnd?, wd?, noYear?, needsPartner? }.
 * `now` is passed in so tests can fix it.
 */
function sdDayRules(now) {
	const y = now.getFullYear(), mo = now.getMonth();
	const todayYmd = sdYmdOf(now);
	const monStr = (i, year) => `${SD_MONTH_EN[i]} ${year}`;
	const qual = (q) => {
		if (!q) return '';
		const f = sdFold(q);
		if (/^(gecen|last|previous)/.test(f)) return 'last';
		if (/^(bu|this)/.test(f)) return '';
		return 'next';
	};
	const unitAgo = (n, unit, past) => {
		const u = sdFold(unit);
		if (/^(saat|sa|hour|hr)/.test(u)) return { abs: new Date(now.getTime() + (past ? -1 : 1) * Math.round(n * 60) * 60e3) };
		if (/^(dakika|dk|min)/.test(u)) return { abs: new Date(now.getTime() + (past ? -1 : 1) * Math.round(n) * 60e3) };
		if (!Number.isInteger(n)) return null;
		const rel = (en) => `${n} ${en}${n === 1 ? '' : 's'} ${past ? 'ago' : 'from now'}`;
		if (/^(gun|day)/.test(u)) return { day: rel('day'), ymd: sdAddDaysYmd(todayYmd, past ? -n : n), precise: true };
		if (/^(hafta|week)/.test(u)) return { day: rel('week') };
		if (/^(ay|month)/.test(u)) return { day: rel('month') };
		if (/^(yil|sene|year)/.test(u)) return { day: String(y + (past ? -n : n)) };
		return null;
	};
	const daySuffix = SD_TR_SUF;
	return [
		// Same-month date ranges: "15-20 aralık", "15 - 20 aralık 2026", "15 ile 20 aralık arası", "15-20 dec"
		[sdRe('(\\d{1,2})(?:st|nd|rd|th)?' + SD_APOS_SUF + '\\s*(?:-|–|—|to|ile)\\s*(\\d{1,2})(?:st|nd|rd|th)?' + SD_APOS_SUF + '\\s+(?:of\\s+)?' + SD_MONTH_WITH_TR_ABBR + '(?:\\s+(\\d{4}))?(?:\\s+arası(?:nda)?)?' + SD_APOS_SUF), (m) => {
			const i = SD_MONTH_IDX.get(sdKey(m[3])), d1 = +m[1], d2 = +m[2], yr = m[4] ? +m[4] : y;
			if (i === undefined || d1 >= d2 || !sdValidYmd(yr, i, d1) || !sdValidYmd(yr, i, d2)) return null;
			return { ymd: { y: yr, m: i, d: d1 }, rangeEnd: { ymd: { y: yr, m: i, d: d2 } } };
		}],
		// "dec 15-20", "december 15 - 20, 2026", "dec 15 to 20"
		[sdRe(SD_MONTH_FULL + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|—|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?'), (m) => {
			const i = SD_MONTH_IDX.get(sdKey(m[1])), d1 = +m[2], d2 = +m[3], yr = m[4] ? +m[4] : y;
			if (i === undefined || d1 >= d2 || !sdValidYmd(yr, i, d1) || !sdValidYmd(yr, i, d2)) return null;
			return { ymd: { y: yr, m: i, d: d1 }, rangeEnd: { ymd: { y: yr, m: i, d: d2 } } };
		}],
		// Quarters: "2026 Q2", "Q2 2026", "2026 2. çeyrek", "2. çeyrek 2026", "bu çeyrek", "gelecek çeyrek", "this/next/last quarter"
		[sdRe('(?:(\\d{4})\\s+)?q([1-4])(?:\\s+(\\d{4}))?'), (m) => sdQuarter(+(m[1] || m[3] || y), +m[2])],
		[sdRe('(?:(\\d{4})\\s+)?([1-4])\\.?\\s+çeyrek(?:\\s+(\\d{4}))?' + SD_TR_SUF), (m) => sdQuarter(+(m[1] || m[3] || y), +m[2])],
		[sdRe('(geçen|gelecek|önümüzdeki|bu|bir sonraki|last|next|this)\\s+(çeyrek|quarter)' + SD_TR_SUF), (m) => {
			const q = qual(m[1]), curQ = Math.floor(mo / 3) + 1;
			let targetQ = curQ + (q === 'last' ? -1 : q === 'next' ? 1 : 0), targetY = y;
			if (targetQ < 1) { targetQ = 4; targetY--; }
			if (targetQ > 4) { targetQ = 1; targetY++; }
			return sdQuarter(targetY, targetQ);
		}],
		// Weekends: "bu hafta sonu", "hafta sonu", "haftasonu", "gelecek hafta sonu", "next/last/this weekend"
		[sdRe('(?:(geçen|gelecek|önümüzdeki|haftaya|bu|bir sonraki|last|next|this)\\s+)?(hafta\\s?sonu|weekend)' + SD_TR_SUF), (m) => {
			const q = m[1] ? qual(m[1]) : '';
			return sdWeekend(now, q === 'last' ? -1 : q === 'next' ? 1 : 0);
		}],
		// Calendar period boundaries: ay sonu / ay başı / yıl sonu / yılbaşı / end of month / end of week / end of year
		[sdRe('(?:(geçen|gelecek|önümüzdeki|bu|last|next|this)\\s+)?(ay\\s+sonu|end\\s+of\\s+(?:the\\s+|this\\s+)?month|eom)' + SD_TR_SUF), (m) => {
			const q = m[1] ? qual(m[1]) : '';
			const d = new Date(y, mo + (q === 'last' ? -1 : q === 'next' ? 1 : 0) + 1, 0);
			return { ymd: sdYmdOf(d), precise: true };
		}],
		[sdRe('end\\s+of\\s+(next|last)\\s+month'), (m) => {
			const d = new Date(y, mo + (qual(m[1]) === 'last' ? -1 : 1) + 1, 0);
			return { ymd: sdYmdOf(d), precise: true };
		}],
		[sdRe('(?:(geçen|gelecek|önümüzdeki|bu|last|next|this)\\s+)?(ay\\s+başı|start\\s+of\\s+(?:the\\s+|this\\s+)?month|beginning\\s+of\\s+(?:the\\s+|this\\s+)?month)' + SD_TR_SUF), (m) => {
			const q = m[1] ? qual(m[1]) : '';
			const d = new Date(y, mo + (q === 'last' ? -1 : q === 'next' ? 1 : 0), 1);
			return { ymd: sdYmdOf(d), precise: true };
		}],
		[sdRe('(start|beginning)\\s+of\\s+(next|last)\\s+month'), (m) => {
			const d = new Date(y, mo + (qual(m[2]) === 'last' ? -1 : 1), 1);
			return { ymd: sdYmdOf(d), precise: true };
		}],
		[sdRe('(hafta\\s+başı|start\\s+of\\s+(?:the\\s+|this\\s+)?week)' + SD_TR_SUF), () => {
			const dow = (now.getDay() + 6) % 7;
			return { ymd: sdAddDaysYmd(todayYmd, -dow), precise: true };
		}],
		[sdRe('(end\\s+of\\s+(?:the\\s+|this\\s+)?week|eow)'), () => {
			const dow = (now.getDay() + 6) % 7;
			return { ymd: sdAddDaysYmd(todayYmd, 6 - dow), precise: true };
		}],
		[sdRe('(?:(geçen|gelecek|önümüzdeki|bu|last|next|this)\\s+)?(yıl\\s+sonu|sene\\s+sonu|end\\s+of\\s+(?:the\\s+|this\\s+)?year|eoy)' + SD_TR_SUF), (m) => {
			const q = m[1] ? qual(m[1]) : '';
			return { ymd: { y: y + (q === 'last' ? -1 : q === 'next' ? 1 : 0), m: 11, d: 31 }, precise: true };
		}],
		[sdRe('(yıl\\s?başı|new\\s+year(?:\'?s\\s+day)?)' + SD_TR_SUF), () => ({ ymd: { y: y + 1, m: 0, d: 1 }, precise: true })],
		// 15.12.2025, 15/12/2025 (day first), 2025-12-15
		[sdRe('(\\d{1,2})[./](\\d{1,2})[./](\\d{4})' + SD_APOS_SUF), (m) => {
			const d = +m[1], mm = +m[2], yr = +m[3];
			if (!sdValidYmd(yr, mm - 1, d)) return null;
			return { day: `${yr}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`, ymd: { y: yr, m: mm - 1, d }, precise: true };
		}],
		[sdRe('(\\d{4})-(\\d{2})-(\\d{2})'), (m) => {
			const yr = +m[1], mm = +m[2], d = +m[3];
			if (!sdValidYmd(yr, mm - 1, d)) return null;
			return { day: `${m[1]}-${m[2]}-${m[3]}`, ymd: { y: yr, m: mm - 1, d }, precise: true };
		}],
		// 15 aralık 2025, 15 aralık, 15 ara, 15th of december, december 15(th)(, 2025)
		[sdRe('(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s+(?:of\\s+)?' + SD_MONTH_WITH_TR_ABBR + '(?:\\s+(\\d{4}))?' + SD_TR_SUF), (m) => {
			const i = SD_MONTH_IDX.get(sdKey(m[2])), d = +m[1], yr = m[3] ? +m[3] : y;
			if (i === undefined || !sdValidYmd(yr, i, d)) return null;
			// "15 ara verdim" (took 15 breaks), "3 ara öğün", "2 kas ağrısı": a break and a muscle, not December and November
			if (/^(?:ara|kas)$/i.test(m[2]) && /^\s+(?:ver|öğün|ogun|sınav|sinav|eleman|sokak|bölge|bolge|grub|ağrı|agri|kütle|kutle|kitle)/i.test(m.input.slice(m.index + m[0].length))) return null;
			return { day: `${d} ${SD_MONTH_EN[i]}${m[3] ? ' ' + m[3] : ''}`, ymd: { y: yr, m: i, d }, noYear: !m[3], precise: true };
		}],
		[sdRe(SD_MONTH_FULL + '\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?'), (m) => {
			const i = SD_MONTH_IDX.get(sdKey(m[1])), d = +m[2], yr = m[3] ? +m[3] : y;
			if (i === undefined || !sdValidYmd(yr, i, d)) return null;
			return { day: `${SD_MONTH_EN[i]} ${d}${m[3] ? ' ' + m[3] : ''}`, ymd: { y: yr, m: i, d }, noYear: !m[3], precise: true };
		}],
		// geçen sene aralık, gelecek yıl mart, last year december
		[sdRe('(geçen|gelecek|önümüzdeki|bu|last|next|this)\\s+(sene|yıl|year)(?:ın|in|nin)?\\s+' + SD_MONTH_FULL + SD_TR_SUF), (m) => {
			const i = SD_MONTH_IDX.get(sdKey(m[3]));
			if (i === undefined) return null;
			const q = qual(m[1]);
			return { day: monStr(i, q === 'last' ? y - 1 : q === 'next' ? y + 1 : y) };
		}],
		// aralık 2025
		[sdRe(SD_MONTH_FULL + '\\s+(\\d{4})' + SD_APOS_SUF), (m) => {
			const i = SD_MONTH_IDX.get(sdKey(m[1]));
			return i === undefined ? null : { day: monStr(i, +m[2]) };
		}],
		// geçen aralık, gelecek mart, last december, next march (a bare month is too often a plain word: "may", "ekim")
		[sdRe('(geçen|gelecek|önümüzdeki|bu|last|next|this)\\s+' + SD_MONTH_FULL + SD_TR_SUF), (m) => {
			const i = SD_MONTH_IDX.get(sdKey(m[2]));
			if (i === undefined) return null;
			if (/^this\s+may$/i.test(m[0]) && /^\s+\p{L}/u.test(m.input.slice(m.index + m[0].length))) return null;   // "this may be wrong"
			const q = qual(m[1]);
			const year = q === 'last' ? (i < mo ? y : y - 1) : q === 'next' ? (i > mo ? y : y + 1) : y;
			return { day: monStr(i, year) };
		}],
		// bir buçuk saat sonra/önce, iki buçuk saat sonra
		[sdRe(SD_NUM + '\\s+buçuk\\s+(saat|sa)\\s+(önce|sonra|evvel)'), (m) => {
			const n = sdNum(m[1]);
			if (!Number.isInteger(n) || !n || sdCountsFromElsewhere(m)) return null;
			const past = /^(once|evvel)$/.test(sdFold(m[3]));
			return { abs: new Date(now.getTime() + (past ? -1 : 1) * Math.round((n + 0.5) * 60) * 60e3) };
		}],
		// yarım saat sonra/önce, half an hour later/ago, in half an hour
		[sdRe('(yarım\\s+saat\\s+(önce|sonra|evvel)|half\\s+an\\s+hour\\s+(later|ago|from\\s+now)|in\\s+half\\s+an\\s+hour)'), (m) => {
			if (sdCountsFromElsewhere(m)) return null;
			const past = /(once|evvel|ago)/.test(sdFold(m[0]));
			return { abs: new Date(now.getTime() + (past ? -1 : 1) * 30 * 60e3) };
		}],
		// 2 gün önce, üç gün sonra, 15 dk sonra, 1.5 saat sonra, 2 sa önce, 3 days ago, three days after
		[sdRe(SD_NUM + '\\s+(gün|hafta|ay|yıl|sene|saat|sa|dakika|dk|days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?)\\s+(önce|sonra|evvel|ago|later|after|before|from\\s+now)'), (m) => {
			const n = sdNum(m[1]);
			if (!n || sdCountsFromElsewhere(m, m[3])) return null;
			const unit = sdFold(m[2]);
			if (/^(ay|saat|sa|dk)$/.test(unit) && /^(an?)$/i.test(m[1])) return null;
			if (unit === 'sa' && !/^\d/.test(m[1])) return null;
			return unitAgo(n, unit, /^(once|evvel|ago|before)$/.test(sdFold(m[3])));
		}],
		// in 3 days, in two weeks, in 15 mins, in 1.5 hours, in a fortnight
		[sdRe('in\\s+' + SD_NUM + '\\s+(days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?)'), (m) => {
			const n = sdNum(m[1]);
			return n ? unitAgo(n, m[2], false) : null;
		}],
		[sdRe('(?:in\\s+)?(?:a\\s+)?fortnight'), () => ({ day: '14 days from now', ymd: sdAddDaysYmd(todayYmd, 14), precise: true })],
		// geçen hafta, gelecek ay, bu yıl, next week, last month
		[sdRe('(geçen|gelecek|önümüzdeki|bu|bir sonraki|last|next|this)\\s+(hafta|ay|yıl|sene|week|month|year)' + SD_TR_SUF), (m) => {
			const q = qual(m[1]);
			const unit = sdFold(m[2]);
			if (/^(yil|sene|year)$/.test(unit)) return { day: String(q === 'last' ? y - 1 : q === 'next' ? y + 1 : y) };
			if (/^(ay|month)$/.test(unit)) {
				const d = new Date(y, mo + (q === 'last' ? -1 : q === 'next' ? 1 : 0), 1);
				return { day: monStr(d.getMonth(), d.getFullYear()) };
			}
			return { day: `${q || 'this'} week` };
		}],
		// haftaya salı, geçen hafta çarşamba, gelecek cuma, geçen pazartesi, bu perşembe, next friday, monday
		[sdRe('(?:(geçen|gelecek|önümüzdeki|haftaya|bu|bir sonraki|last|next|this|coming)(?:\\s+(?:hafta|week))?\\s+)?(pazartesi|salı|çarşamba|perşembe|cumartesi|cuma|pazar|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(\\s+günü)?' + daySuffix), (m) => {
			const wd = SD_WEEKDAYS[sdKey(m[2])];
			if (!wd) return null;
			// "pazar" is also a market, "cuma" a prayer: alone they need a qualifier or "günü" (or partner in range/time).
			const bareAmbig = /^(pazar|cuma)$/.test(sdFold(m[2])) && !m[1] && !m[3];
			const q = m[1] ? qual(m[1]) : '';
			return { day: (q ? q + ' ' : '') + wd, ymd: sdWeekdayYmd(now, wd, q), wd, precise: true, needsPartner: bareAmbig };
		}],
		// short weekdays: pzt, cmt (safe bare), or sal/çar/per/cum/paz/mon/tue/wed/thu/fri/sat/sun (with qualifier, time, or range)
		[sdRe('(?:(geçen|gelecek|önümüzdeki|haftaya|bu|bir sonraki|last|next|this|coming)(?:\\s+(?:hafta|week))?\\s+)?(pzt|sal|çar|per|cum|cmt|paz|mon|tues?|wed|thurs?|thu|fri|sat|sun)\\.?' + SD_APOS_SUF), (m) => {
			const fk = sdKey(m[2]);
			const wd = SD_WEEKDAYS[fk];
			if (!wd) return null;
			const q = m[1] ? qual(m[1]) : '';
			const safeBare = fk === 'pzt' || fk === 'cmt';
			return { day: (q ? q + ' ' : '') + wd, ymd: sdWeekdayYmd(now, wd, q), wd, precise: true, needsPartner: !q && !safeBare };
		}],
		// haftaya, seneye
		[sdRe('(haftaya|seneye|gelecek seneye)'), (m) => (/hafta/.test(sdFold(m[1])) ? { day: 'next week' } : { day: String(y + 1) })],
		// öbür gün, yarından sonra, day after tomorrow; evvelsi gün, önceki gün, day before yesterday
		[sdRe('(öbür ?gün|yarından sonra|(?:the\\s+)?day after tomorrow)' + daySuffix), () => ({ day: '2 days from now', ymd: sdAddDaysYmd(todayYmd, 2), precise: true })],
		[sdRe('(evvelsi gün|evvelki gün|dünden önceki gün|(?:the\\s+)?day before yesterday)' + daySuffix), () => ({ day: '2 days ago', ymd: sdAddDaysYmd(todayYmd, -2), precise: true })],
		[sdRe('(ertesi gün|(?:the\\s+)?next day)'), () => ({ day: 'tomorrow', ymd: sdAddDaysYmd(todayYmd, 1), precise: true })],
		// bugün, yarın, dün (with their endings only, so "dünya" is not "dün"), today, tomorrow, yesterday
		[sdRe('(bugün(?:kü|ü|e|den|ün)?|yarın(?:ki|a|dan|ı)?|dün(?:kü|den|e)?|today|tomorrow|yesterday)'), (m) => {
			if (/^dune$/i.test(m[1])) return null;   // the book, not "düne"
			const w = sdFold(m[1]);
			if (/^(bugun|today)/.test(w)) return { day: 'today', ymd: todayYmd, precise: true };
			if (/^(yar|tomorrow)/.test(w)) return { day: 'tomorrow', ymd: sdAddDaysYmd(todayYmd, 1), precise: true };
			return { day: 'yesterday', ymd: sdAddDaysYmd(todayYmd, -1), precise: true };
		}],
		// Parts of today. Their hour is only a guess (`guess`): an hour typed next to them is the one meant ("tonight at 8").
		// In "bu akşam 8'de" only "bu" is the day, so that "akşam 8'de" is read as the time it is.
		[sdRe('bu(?=\\s+' + SD_TOD_RE + SD_HOUR_NEXT + ')'), (m) => ({ day: 'today', ymd: todayYmd, precise: true, needsPartner: true, night: sdFold(m[1]) === 'gece' })],
		[sdRe('(tonight|bu gece(?!' + SD_HOUR_NEXT + '))'), () => ({ day: 'today', ymd: todayYmd, precise: true, time: { h: 22, m: 0 }, guess: 'night', night: true })],
		[sdRe('(bu sabah(?!' + SD_HOUR_NEXT + ')|this morning)'), () => ({ day: 'today', ymd: todayYmd, precise: true, time: { h: 9, m: 0 }, guess: 'morning' })],
		[sdRe('(bu akşam(?!' + SD_HOUR_NEXT + ')|this evening)'), () => ({ day: 'today', ymd: todayYmd, precise: true, time: { h: 19, m: 0 }, guess: 'evening' })],
		[sdRe('(bu öğleden sonra(?!' + SD_HOUR_NEXT + ')|this afternoon)'), () => ({ day: 'today', ymd: todayYmd, precise: true, time: { h: 15, m: 0 }, guess: 'afternoon' })],
	];
}

/** Time rules: each match gives { time: { h, m }, endTime? } or { tod } (a part of day, a time only next to a day). */
function sdTimeRules() {
	const t = (h, m) => (h === null || m > 59 || m < 0 ? null : { time: { h, m } });
	const typed = (r, hour) => r && { ...r, hour };   // the hour as typed, for a part of the day beside it to settle
	const shift = (baseH, deltaMin) => {
		if (baseH === null) return null;
		const tot = ((baseH * 60 + deltaMin) % 1440 + 1440) % 1440;
		return { time: { h: Math.floor(tot / 60), m: tot % 60 } };
	};
	return [
		// Time ranges with colons: "14:00-16:00", "14:00 - 15:30", "10:00'dan 12:30'a", "14:00 ile 16:00 arası"
		[sdRe('(?:saat\\s+)?(\\d{1,2}):(\\d{2})(?:\\s?(am|pm|a\\.m\\.|p\\.m\\.))?' + SD_TIME_SUF + '\\s*(?:-|–|—|to|ile)\\s*(?:saat\\s+)?(\\d{1,2}):(\\d{2})(?:\\s?(am|pm|a\\.m\\.|p\\.m\\.))?(?:\\s+arası(?:nda)?)?' + SD_TIME_SUF), (m) => {
			return sdTimeRangePair(+m[1], +m[2], sdMer(m[3]), +m[4], +m[5], sdMer(m[6]), null);
		}],
		// Time ranges with am/pm: "2-4pm", "2:30 - 4pm", "9am - 11:30am", "3pm to 5pm"
		[sdRe('(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?(?:\\s?(am|pm|a\\.m\\.|p\\.m\\.))?\\s*(?:-|–|—|to)\\s*(\\d{1,2})(?::(\\d{2}))?\\s?(am|pm|a\\.m\\.|p\\.m\\.)'), (m) => {
			return sdTimeRangePair(+m[1], +(m[2] || 0), sdMer(m[3]), +m[4], +(m[5] || 0), sdMer(m[6]), null);
		}],
		// Turkish hour ranges: "saat 2-4", "saat 14'ten 16'ya", "sabah 9-11", "saat 10 ile 12 arası", "10'dan 12'ye"
		[sdRe('(?:' + SD_TOD_RE + '\\s+)?saat\\s+(\\d{1,2})(?:[:.](\\d{2}))?' + SD_TIME_SUF + '\\s*(?:-|–|—|ile|to)\\s*(?:saat\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?(?:\\s+arası(?:nda)?)?' + SD_TIME_SUF), (m) => {
			return sdTimeRangePair(+m[2], +(m[3] || 0), null, +m[4], +(m[5] || 0), null, m[1] || null);
		}],
		[sdRe('(?:' + SD_TOD_RE + '\\s+)(\\d{1,2})(?:[:.](\\d{2}))?' + SD_TIME_SUF + '\\s*(?:-|–|—|ile)\\s*(\\d{1,2})(?:[:.](\\d{2}))?(?:\\s+arası(?:nda)?)?' + SD_TIME_SUF), (m) => {
			return sdTimeRangePair(+m[2], +(m[3] || 0), null, +m[4], +(m[5] || 0), null, m[1] || null);
		}],
		[sdRe("(\\d{1,2})(?:[:.](\\d{2}))?['’]?(?:dan|den|tan|ten)\\s+(\\d{1,2})(?:[:.](\\d{2}))?['’]?(?:ya|ye|a|e)"), (m) => {
			if (+m[1] > 23 || +m[3] > 23) return null;
			return sdTimeRangePair(+m[1], +(m[2] || 0), null, +m[3], +(m[4] || 0), null, null);
		}],
		// Turkish "çeyrek geçe" / "N geçe": "saat 5'i çeyrek geçe", "sabah 9'u 10 geçe", "5i ceyrek gece"
		[sdRe('(?:' + SD_TOD_RE + '\\s+)?(?:saat\\s+)?(\\d{1,2})[\'’]?(?:yi|yı|yu|yü|i|ı|u|ü)\\s+(çeyrek|\\d{1,2})\\s+geçe(?:ye)?'), (m) => {
			const mins = sdFold(m[3]) === 'ceyrek' ? 15 : +m[3];
			if (mins < 1 || mins > 59) return null;
			return shift(sdHour(+m[2], null, m[1] || null), mins);
		}],
		// Turkish "çeyrek kala" / "N kala": "saat 5'e çeyrek kala", "sabah 9'a 10 kala", "5e ceyrek kala"
		[sdRe('(?:' + SD_TOD_RE + '\\s+)?(?:saat\\s+)?(\\d{1,2})[\'’]?(?:ye|ya|e|a)\\s+(çeyrek|\\d{1,2})\\s+kala'), (m) => {
			const mins = sdFold(m[3]) === 'ceyrek' ? 15 : +m[3];
			if (mins < 1 || mins > 59) return null;
			return shift(sdHour(+m[2], null, m[1] || null), -mins);
		}],
		// Turkish "buçuk": "5 buçuk", "5 buçukta", "sabah 8 buçukta", "saat 5 bucuk"
		[sdRe('(?:' + SD_TOD_RE + '\\s+)?(?:saat\\s+)?(\\d{1,2})\\s+buçuk' + SD_TIME_SUF), (m) => t(sdHour(+m[2], null, m[1] || null), 30)],
		// English "quarter past 5", "quarter to 5", "half past 8am"
		[sdRe('(?:at\\s+)?(quarter|half)\\s+(past|to)\\s+(\\d{1,2})(?:\\s?(am|pm|a\\.m\\.|p\\.m\\.))?'), (m) => {
			const mins = sdFold(m[1]) === 'half' ? 30 : 15;
			const dir = sdFold(m[2]) === 'to' ? -1 : 1;
			return shift(sdHour(+m[3], sdMer(m[4]), null), dir * mins);
		}],
		// akşam saat 7, sabah 9'da, gece 11:30
		[sdRe(SD_TOD_RE + '\\s+(?:saat\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?' + SD_TIME_SUF), (m) => t(sdHour(+m[2], null, m[1]), +(m[3] || 0))],
		// saat 5, saat 17:30'da
		[sdRe('saat\\s+(\\d{1,2})(?:[:.](\\d{2}))?' + SD_TIME_SUF), (m) => typed(t(sdHour(+m[1], null, null), +(m[2] || 0)), +m[1])],
		// 3pm, 3:30 pm, at 5, at 17:30
		[sdRe('(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s?(am|pm|a\\.m\\.|p\\.m\\.)'), (m) => t(sdHour(+m[1], sdMer(m[3]), null), +(m[2] || 0))],
		[sdRe('at\\s+(\\d{1,2})(?::(\\d{2}))?(?!\\s?(?:am|pm|%|\\.\\d))'), (m) => typed(t(sdHour(+m[1], null, null), +(m[2] || 0)), +m[1])],
		// 17:30 (a colon is needed: "17.30" could be a number)
		[sdRe('(\\d{1,2}):(\\d{2})' + SD_TIME_SUF), (m) => typed(t(+m[1] < 24 ? +m[1] : null, +m[2]), +m[1])],
		[sdRe('(noon|midnight|öğlen|öğleyin)'), (m) => t(SD_TOD[sdFold(m[1])], 0)],
		// a part of day: a time only right after a day ("yarın sabah", "monday evening")
		[sdRe(SD_TOD_RE), (m) => ({ tod: sdFold(m[1]).replace(/\s+/g, ' ') })],
	];
}

function sdCollect(text, rules, kind) {
	const out = [];
	for (const [re, fn] of rules) {
		re.lastIndex = 0;
		for (const m of text.matchAll(re)) {
			// part of a longer run of digits and colons, like the duration "10:20:33"
			if (kind === 'time' && (/\d:$/.test(text.slice(0, m.index)) || /^:\d/.test(text.slice(m.index + m[0].length)))) continue;
			let r = null;
			try { r = fn(m); } catch (e) { r = null; }
			if (r) out.push({ s: m.index, e: m.index + m[0].length, kind, ...r });
		}
	}
	return out;
}

/** Longest first, then leftmost: the matches that do not overlap. */
function sdPick(cands) {
	const sorted = [...cands].sort((a, b) => (b.e - b.s) - (a.e - a.s) || a.s - b.s);
	const taken = [];
	for (const c of sorted) {
		if (taken.some((t) => c.s < t.e && t.s < c.e)) continue;
		taken.push(c);
	}
	return taken.sort((a, b) => a.s - b.s);
}

/** True when a matched Turkish phrase ends with an ablative (-dan/-den/-tan/-ten) or dative (-a/-e/-ya/-ye) case ending. */
function sdEndsAblative(text) { return /['’]?(?:ndan|nden|dan|den|tan|ten)$/i.test(sdFold(text)); }
function sdEndsDative(text) { return /['’]?(?:ya|ye|na|ne|a|e)$/i.test(sdFold(text)); }

/** The time of a day joined with the time beside it, and the day itself when that time is after midnight ("bu gece 2'de"). */
function sdDayWithTime(day, time, now) {
	let at = time.time || { h: SD_TOD[time.tod], m: 0 };
	if (day.guess && time.hour !== undefined) at = { h: sdHourIn(time.hour, day.guess), m: at.m };
	const out = { time: at, endTime: time.endTime || null };
	if (day.night && at.h < 6 && now.getHours() >= 6) Object.assign(out, { day: 'tomorrow', ymd: sdAddDaysYmd(day.ymd, 1) });
	return out;
}

/**
 * The date phrases in `text`: [{ s, e, day?, ymd?, time?, endTime?, abs?, rangeEnd?, text }] in order.
 * Joins a day with an adjacent time or time range ("yarın 14:00-16:00", "tomorrow at 3pm") and joins
 * two days or two times across range connectors ("pazartesiden cumaya", "mon-fri", "15 aralık - 20 aralık").
 */
function sdFind(text, now = new Date()) {
	const src = String(text || '').replace(/İ/g, 'i'); // same length; İ.toLowerCase() would add a character
	const days = sdPick(sdCollect(src, sdDayRules(now), 'day'));
	const times = sdPick(sdCollect(src, sdTimeRules(), 'time')).filter((t) => !days.some((d) => t.s < d.e && d.s < t.e));
	const all = [...days, ...times].sort((a, b) => a.s - b.s);

	// Pass 1: join day + time/timeRange ("yarın saat 5", "yarın 14:00-16:00", "5pm tomorrow", "mon 3pm")
	const joined = [];
	for (let i = 0; i < all.length; i++) {
		const a = all[i], b = all[i + 1];
		const gap = b ? src.slice(a.e, b.s) : '';
		const joinable = b && /^[\s,]*(?:at|@|saat)?\s*$/i.test(gap);
		if (a.kind === 'day' && b?.kind === 'time' && a.precise && (!a.time || (a.guess && b.time)) && !a.rangeEnd && joinable) {
			joined.push({ ...a, s: a.s, e: b.e, ...sdDayWithTime(a, b, now), needsPartner: false });
			i++;
			continue;
		}
		if (a.kind === 'time' && b?.kind === 'day' && b.precise && (!b.time || b.guess) && !b.rangeEnd && a.time && /^\s+$/.test(gap)) {
			joined.push({ ...b, s: a.s, e: b.e, ...sdDayWithTime(b, a, now), needsPartner: false });
			i++;
			continue;
		}
		joined.push(a);
	}

	// Pass 2: join ranges ("pazartesiden cumaya", "monday to friday", "pzt - cum", "15 aralık ile 20 aralık arası")
	const out = [];
	for (let i = 0; i < joined.length; i++) {
		const a = joined[i], b = joined[i + 1];
		if (b) {
			const gap = src.slice(a.e, b.s);
			const isDashOrWord = /^\s*(?:-|–|—|to|through|thru|until|till|ile)\s*$/i.test(gap);
			const isTrCasePair = /^\s+$/.test(gap) && sdEndsAblative(src.slice(a.s, a.e)) && sdEndsDative(src.slice(b.s, b.e));
			const isIle = /^\s*ile\s*$/i.test(gap);
			if (a.kind === 'day' && b.kind === 'day' && a.precise && b.precise && !a.rangeEnd && !b.rangeEnd && !a.endTime && !b.endTime && (isDashOrWord || isTrCasePair)) {
				let endIdx = b.e;
				if (isIle) {
					const tail = src.slice(b.e).match(/^\s+aras[ıi](?:nda)?(?![\p{L}\p{N}])/iu);
					if (tail) endIdx += tail[0].length;
				}
				out.push({
					s: a.s, e: endIdx, day: a.day || null, ymd: a.ymd || null, time: a.time || null, abs: a.abs || null,
					rangeEnd: { day: b.day || null, ymd: b.ymd || null, time: b.time || null, wd: b.wd || null, noYear: !!b.noYear },
					text: src.slice(a.s, endIdx),
				});
				i++;
				continue;
			}
			if (a.kind === 'time' && b.kind === 'time' && a.time && b.time && !a.endTime && !b.endTime && (isDashOrWord || isTrCasePair)) {
				let endIdx = b.e;
				if (isIle) {
					const tail = src.slice(b.e).match(/^\s+aras[ıi](?:nda)?(?![\p{L}\p{N}])/iu);
					if (tail) endIdx += tail[0].length;
				}
				out.push({ s: a.s, e: endIdx, day: null, time: a.time, endTime: b.time, abs: null, text: src.slice(a.s, endIdx) });
				i++;
				continue;
			}
		}
		if (a.needsPartner) continue;             // bare short weekday ("car", "sat", "per", "cuma", "pazar")
		if (a.kind === 'time' && !a.time) continue; // "akşam" alone
		out.push({
			s: a.s, e: a.e, day: a.day || null, ymd: a.ymd || null, time: a.time || null,
			endTime: a.endTime || null, abs: a.abs || null, rangeEnd: a.rangeEnd || null,
			text: src.slice(a.s, a.e),
		});
	}
	return out;
}


// ---- Thymer side ------------------------------------------------------------------------------------------------------

function sdPartToDateTime(p) {
	if (p.abs) {
		const d = p.abs;
		return DateTime.dateAndTime(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), 0);
	}
	if (p.ymd && (p.rangeEnd || !p.day)) {
		return p.time
			? DateTime.dateAndTime(p.ymd.y, p.ymd.m, p.ymd.d, p.time.h, p.time.m, 0)
			: DateTime.dateOnly(p.ymd.y, p.ymd.m, p.ymd.d);
	}
	if (p.day) {
		const dt = DateTime.parseDateTimeString(p.day);
		if (dt && p.time) dt.setTime(p.time.h, p.time.m);
		return dt;
	}
	if (p.ymd) {
		return p.time
			? DateTime.dateAndTime(p.ymd.y, p.ymd.m, p.ymd.d, p.time.h, p.time.m, 0)
			: DateTime.dateOnly(p.ymd.y, p.ymd.m, p.ymd.d);
	}
	if (p.time) return DateTime.timeOnly(p.time.h, p.time.m);
	return null;
}

/** The DateTimeValue for a found phrase (single date, time, or native range); null when it cannot read it. */
function sdValue(m) {
	try {
		if (m.rangeEnd) {
			// Prefer exact YMD on multi-day ranges so start <= end is guaranteed (e.g. "cumadan pazartesiye", "28 ara - 5 oca")
			let startYmd = m.ymd, endYmd = m.rangeEnd.ymd;
			let startDt = startYmd
				? (m.time ? DateTime.dateAndTime(startYmd.y, startYmd.m, startYmd.d, m.time.h, m.time.m, 0) : DateTime.dateOnly(startYmd.y, startYmd.m, startYmd.d))
				: sdPartToDateTime(m);
			if (!startDt) return null;
			if (startYmd && endYmd && sdCmpYmd(endYmd, startYmd) < 0) {
				if (m.rangeEnd.wd) {
					while (sdCmpYmd(endYmd, startYmd) < 0) endYmd = sdAddDaysYmd(endYmd, 7);
				} else if (m.rangeEnd.noYear) {
					endYmd = { y: endYmd.y + 1, m: endYmd.m, d: endYmd.d };
				}
			}
			const endDt = endYmd
				? (m.rangeEnd.time ? DateTime.dateAndTime(endYmd.y, endYmd.m, endYmd.d, m.rangeEnd.time.h, m.rangeEnd.time.m, 0) : DateTime.dateOnly(endYmd.y, endYmd.m, endYmd.d))
				: sdPartToDateTime(m.rangeEnd);
			if (!endDt) return null;
			startDt.setRangeEnd(endDt);
			return startDt.value();
		}
		const dt = sdPartToDateTime(m);
		if (!dt) return null;
		if (m.endTime) {
			if (m.day || m.ymd) {
				const parts = dt.getParts ? dt.getParts() : null;
				let ey = parts?.year ?? m.ymd?.y, em = parts?.month ?? m.ymd?.m, ed = parts?.day ?? m.ymd?.d;
				if (ey != null && em != null && ed != null) {
					if (m.time && (m.endTime.h < m.time.h || (m.endTime.h === m.time.h && m.endTime.m < m.time.m))) {
						const next = sdAddDaysYmd({ y: ey, m: em, d: ed }, 1);
						ey = next.y; em = next.m; ed = next.d;
					}
					dt.setRangeEnd(DateTime.dateAndTime(ey, em, ed, m.endTime.h, m.endTime.m, 0));
				}
			} else {
				dt.setRangeEnd(DateTime.timeOnly(m.endTime.h, m.endTime.m));
			}
		}
		return dt.value();
	} catch (e) {
		return null;
	}
}

function sdDetectDark() {
	const root = document.documentElement;
	if (root.classList.contains('basic-dark') || root.classList.contains('is-dark')) return true;
	if (root.classList.contains('basic-light') || root.classList.contains('is-light')) return false;
	const dt = (root.getAttribute('data-theme') || '').toLowerCase();
	if (dt.includes('light')) return false;
	if (dt.includes('dark')) return true;
	return !(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
}

/** Thymer's caret (a layer of its own, not the DOM selection); the visible one in the focused editor. */
function sdCaretEl() {
	let best = null, bestScore = -1;
	for (const n of document.querySelectorAll('div.listview-caret-self')) {
		if (n.classList.contains('caret-inactive')) continue;
		const b = n.getBoundingClientRect();
		if (!(b.height > 0.5)) continue;
		const score = (n.closest('listview-editor') ? 2 : 0) + (n.closest('.panel.focused-panel, .panel.has-focus') ? 1 : 0);
		if (score > bestScore) { bestScore = score; best = n; }
	}
	return best;
}

/** The editor row the caret is on: the row under the caret's middle. */
function sdCaretRow() {
	if (!document.hasFocus()) return null;
	const caret = sdCaretEl();
	const ed = caret?.closest('listview-editor') || null;
	if (!caret || !ed) return null;
	const b = caret.getBoundingClientRect();
	const y = b.top + b.height / 2;
	for (const row of [...ed.querySelectorAll('.listitem[data-guid]')].reverse()) {
		const line = row.querySelector(':scope > .line-div');
		const r = line?.getBoundingClientRect();
		if (r && r.height > 0 && y >= r.top - 2 && y <= r.bottom + 2) return row;
	}
	return null;
}

// Text inside these is not prose: date tags already made, references, code, links, tags, mentions.
const SD_SKIP_SEL = '.lineitem-datetime, .lineitem-date, .lineitem-time, .lineitem-ref, .lineitem-code, code, .lineitem-link, .lineitem-linkobj, .lineitem-hashtag, .lineitem-mention, line-button';
const SD_LINE_TYPES = new Set(['text', 'task', 'ulist', 'olist', 'heading', 'quote']);

class Plugin extends AppPlugin {
	onLoad() {
		this.enabled = this.getConfiguration()?.custom?.enabled !== false;
		this.typed = new Set();          // lines typed in here: the only ones changed
		this.dirty = new Map();          // line guid -> record guid, saved and waiting for the caret to leave
		this.ownWrite = new Map();       // line guid -> when this plugin last rewrote it
		this.converted = new Map();      // line guid -> phrases turned into tags there (put back as text: left alone)
		this.pollTimer = 0;
		this.hl = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight === 'function' ? new Highlight() : null;
		if (this.hl) CSS.highlights.set('sd-date', this.hl);
		this.applyPolarity();

		// Thymer redraws a line's text after the input event, which empties ranges made before that,
		// so the underline is laid again after the editor's DOM changes that follow typing.
		let raf = 0;
		const schedule = () => {
			if (!this.enabled || raf) return;
			raf = requestAnimationFrame(() => { raf = 0; this.markCaretLine(); });
		};
		this.lastInput = 0;
		this.lastPaste = 0;
		this.onInput = () => { this.lastInput = Date.now(); schedule(); };
		document.addEventListener('input', this.onInput, true);
		// A paste sends no input event; the lines it makes or changes count as typed.
		this.onPaste = () => {
			this.lastPaste = this.lastInput = Date.now();
			schedule();
			setTimeout(() => this.markCaretLine(), 300);
		};
		document.addEventListener('paste', this.onPaste, true);
		this.editMo = new MutationObserver(() => {
			if (Date.now() - this.lastInput < 1000) this.markCaretLine();
		});
		this.editMo.observe(document.body, { subtree: true, childList: true, characterData: true });
		this.themeMo = new MutationObserver(() => this.applyPolarity());
		this.themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });

		const onLine = (ev) => {
			const g = ev?.lineItemGuid;
			if (!this.enabled || !g || !ev.source?.isLocal) return;
			if (!this.typed.has(g)) {
				if (Date.now() - this.lastPaste > 3000) return;
				this.typed.add(g);
			}
			if (Date.now() - (this.ownWrite.get(g) || 0) < 1500) return;
			this.dirty.set(g, ev.recordGuid || this.dirty.get(g) || null);
			this.startPoll();
		};
		this.eventIds = [
			this.events.on('lineitem.updated', onLine, { collection: '*' }),
			this.events.on('lineitem.created', onLine, { collection: '*' }),
		];

		this.commands = [
			this.ui.addCommandPaletteCommand({
				label: 'Smart Dates: turn on/off', icon: 'ti-calendar-bolt',
				onSelected: () => this.setEnabled(!this.enabled),
			}),
			this.ui.addCommandPaletteCommand({
				label: 'Smart Dates: turn dates in the current line into tags now', icon: 'ti-calendar-event',
				onSelected: () => this.convertCaretLine(),
			}),
		];
	}

	onUnload() {
		clearInterval(this.pollTimer);
		for (const id of this.eventIds || []) this.events.off(id);
		for (const cmd of this.commands || []) cmd?.remove?.();
		document.removeEventListener('input', this.onInput, true);
		document.removeEventListener('paste', this.onPaste, true);
		this.themeMo?.disconnect();
		this.editMo?.disconnect();
		if (this.hl) CSS.highlights.delete('sd-date');
		document.body?.classList.remove('sd-light');
	}

	applyPolarity() {
		document.body?.classList.toggle('sd-light', !sdDetectDark());
	}

	async setEnabled(on) {
		this.enabled = on;
		if (!on) {
			this.hl?.clear();
			this.dirty.clear();
		}
		this.ui.addToaster?.({ title: 'Smart Dates', message: on ? 'On' : 'Off', dismissible: true, autoDestroyTime: 1400 });
		try {
			const api = this.data.getPluginByGuid(this.getGuid());
			const conf = api.getConfiguration();
			await api.saveConfiguration({ ...conf, custom: { ...(conf.custom || {}), enabled: on } });
		} catch (e) { /* stays for this session */ }
	}

	/** Underlines the date phrases of the line being typed in, and remembers that line as typed in. */
	markCaretLine() {
		const row = sdCaretRow();
		this.hl?.clear();
		if (!this.enabled || !row || row.closest('.block-codelang')) return;
		const guid = row.getAttribute('data-guid');
		this.typed.add(guid);
		if (this.typed.size > 2000) this.typed.delete(this.typed.values().next().value);
		if (!this.hl) return;
		const line = row.querySelector(':scope > .line-div');
		if (!line) return;
		const skip = this.converted.get(guid);
		const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT, {
			acceptNode: (t) => (t.parentElement?.closest(SD_SKIP_SEL) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
		});
		for (let t = walk.nextNode(); t; t = walk.nextNode()) {
			for (const m of sdFind(t.nodeValue)) {
				if (skip?.has(sdKey(m.text))) continue;
				const r = document.createRange();
				r.setStart(t, m.s);
				r.setEnd(t, m.e);
				this.hl.add(r);
			}
		}
	}

	startPoll() {
		if (this.pollTimer) return;
		this.pollTimer = setInterval(() => this.flush(), 700);
	}

	/** Rewrites the saved lines the caret has left. */
	async flush() {
		if (this.flushing) return;
		// while another window has the focus the caret cannot be told: its line may be the one still being typed
		if (this.dirty.size && !document.hasFocus()) return;
		if (!this.dirty.size) {
			clearInterval(this.pollTimer);
			this.pollTimer = 0;
			return;
		}
		this.flushing = true;
		try {
			const caretGuid = sdCaretRow()?.getAttribute('data-guid') || null;
			for (const [guid, recGuid] of [...this.dirty]) {
				if (guid === caretGuid) continue;
				this.dirty.delete(guid);
				await this.convertLine(guid, recGuid);
			}
			if (caretGuid && !this.dirty.has(caretGuid)) this.markCaretLine();
		} finally {
			this.flushing = false;
		}
	}

	async findItem(guid, recGuid) {
		const recs = [];
		if (recGuid) recs.push(this.data.getRecord(recGuid));
		const active = this.ui.getActivePanel?.()?.getActiveRecord?.();
		if (active) recs.push(active);
		for (const rec of recs) {
			if (!rec?.getLineItems) continue;
			try {
				const items = await rec.getLineItems(true);
				const hit = items?.find((it) => it?.guid === guid);
				if (hit) return hit;
			} catch (e) { /* next */ }
		}
		return null;
	}

	/** Replaces the date phrases in the line's plain text segments with datetime segments. */
	async convertLine(guid, recGuid) {
		const item = await this.findItem(guid, recGuid);
		if (!item || !SD_LINE_TYPES.has(item.type) || !Array.isArray(item.segments)) return false;
		const skip = this.converted.get(guid) || new Set();
		const out = [];
		const done = [];
		for (const seg of item.segments) {
			if (seg?.type !== 'text' || typeof seg.text !== 'string') { out.push(seg); continue; }
			let at = 0;
			for (const m of sdFind(seg.text)) {
				const key = sdKey(m.text);
				if (skip.has(key)) continue;
				const value = sdValue(m);
				if (!value) continue;
				if (m.s > at) out.push({ type: 'text', text: seg.text.slice(at, m.s) });
				out.push({ type: 'datetime', text: value });
				done.push(key);
				at = m.e;
			}
			if (at < seg.text.length) out.push(at ? { type: 'text', text: seg.text.slice(at) } : seg);
		}
		if (!done.length) return false;
		this.ownWrite.set(guid, Date.now());
		const ok = await item.setSegments(out);
		if (ok) {
			for (const k of done) skip.add(k);
			this.converted.set(guid, skip);
		}
		return ok;
	}

	async convertCaretLine() {
		const row = sdCaretRow();
		const guid = row?.getAttribute('data-guid');
		if (!guid) {
			this.ui.addToaster?.({ title: 'Smart Dates', message: 'Put the caret in a line first', dismissible: true, autoDestroyTime: 1800 });
			return;
		}
		this.dirty.delete(guid);
		this.converted.delete(guid); // asked for by name: tags put back as text are turned again too
		const rec = this.ui.getActivePanel?.()?.getActiveRecord?.()?.guid || null;
		const ok = await this.convertLine(guid, rec);
		if (!ok) this.ui.addToaster?.({ title: 'Smart Dates', message: 'No date found in this line', dismissible: true, autoDestroyTime: 1800 });
	}
}
