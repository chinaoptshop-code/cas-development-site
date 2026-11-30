// Юніт-тести ставок і математики калькулятора (кілька позицій одразу)/квізу/сцен (без браузера). Запуск: node tools/tests/calc.mjs (код 1 при помилках)
// Ставки — tools/site/rates.py → rates-блок у JS (calc.v1.js, quiz-core.v1.js, сцени); тут — що блок один і той самий скрізь,
// що ставки збігаються з CLAUDE.md, мінімуми, Європа, розбір поля (кома, пробіли, мінус, сміття), стеля, і що Python (rates.cost) = JS (casCost).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let fails = 0, n = 0;
const it = (name, fn) => { n++; try { fn(); console.log('  ✓ ' + name); } catch (e) { fails++; console.log('  ✗ ' + name + '\n      ' + (e.message || e)); } };
const eq = (a, b, m = '') => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${m} очікували ${B}, маємо ${A}`); };
const read = f => readFileSync(join(ROOT, f), 'utf8');

const CONSUMERS = ['calc', 'quiz-core', 'build-anim', 'land-anim', 'resort-plan', 'restaurant-anim', 'water-house'].map(x => `assets/${x}.v1.js`);
const RX = /\/\*rates\*\/[\s\S]*?\/\*\/rates\*\//g;
const blocks = CONSUMERS.map(f => read(f).match(RX) || []);

it('rates-блок — рівно один у кожному JS і однаковий скрізь', () => {
  blocks.forEach((b, i) => eq(b.length, 1, CONSUMERS[i]));
  blocks.forEach((b, i) => { if (b[0] !== blocks[0][0]) throw new Error(CONSUMERS[i] + ' відрізняється від calc.v1.js'); });
});
it('rates-блок актуальний (python3 tools/site/rates.py --check)', () => { execFileSync('python3', [join(ROOT, 'tools/site/rates.py'), '--check'], { stdio: 'pipe' }); });

// калькулятор цілком (без DOM: init не запускається без document)
const ctx = vm.createContext({});
vm.runInContext(read('assets/calc.v1.js'), ctx);
const { casCost, casParseNum, casCalcArea, casCalcRows } = ctx;
const R = JSON.parse(JSON.stringify(ctx.CAS_RATES));

it('ставки = CLAUDE.md: Україна й Європа (+~50%), null — «за кошторисом»', () => {
  eq(R, { reno: [550, 850], office: [350, null], box: [600, 900], key: [1100, 1700], arch: [12, 18], land: [50, null],
          furn: [250, 400], plan: [6, null], dz: [30, 45], full: [45, null] });
  eq(JSON.parse(JSON.stringify(ctx.CAS_DMIN)), [2500, 4000], 'мінімум дизайну');
});
// Типи будинку: ставки коробка / під ключ — Михайло 21.11.2026 (Україна); Європа — ×1,5 за його правилом, угору до 50 (< 1 000) / 100 (≥ 1 000).
const HT_KEYS = ['brick', 'frame', 'lstk', 'sip', 'sandwich', 'modular', 'timber'];
const HT_REAL = { brick: [450, 1100], frame: [350, 950], lstk: [450, 1150], sip: [300, 750], sandwich: [250, 450], modular: [300, 750], timber: [250, 550] };
const eu15 = x => { const y = x * 1.5, st = y < 1000 ? 50 : 100; return Math.ceil(y / st) * st; };
it('типи будинку: список і ставки = rates.HOUSE (Михайло 21.11.2026), Європа = ×1,5 з округленням угору', () => {
  const H = JSON.parse(JSON.stringify(ctx.CAS_HT));
  eq(Object.keys(H), HT_KEYS);
  HT_KEYS.forEach(t => { const [b, k] = HT_REAL[t]; eq(H[t], { box: [b, eu15(b)], key: [k, eu15(k)] }, t); });
  eq([eu15(600), eu15(1100), eu15(550), eu15(250)], [900, 1700, 850, 400], 'правило = наявні ставки Європи');
  eq(H.brick, { box: [450, 700], key: [1100, 1700] }); eq(H.sandwich, { box: [250, 400], key: [450, 700] });
});
it('casCost: ставка × площа', () => {
  eq(casCost('reno', 0, 60), 33000); eq(casCost('reno', 1, 60), 51000); eq(casCost('office', 0, 100), 35000);
  eq(casCost('box', 0, 150), 90000); eq(casCost('key', 0, 150), 165000); eq(casCost('key', 1, 150), 255000);
  eq(casCost('arch', 0, 200), 2400); eq(casCost('arch', 1, 200), 3600); eq(casCost('furn', 0, 80), 20000); eq(casCost('furn', 1, 80), 32000);
  eq(casCost('land', 0, 12.5), 625); eq(casCost('land', 0, 0.1), 5);
});
it('дизайн: мінімум $2 500 (усі пакети, Україна) і $4 000 (Європа)', () => {
  eq(casCost('dz', 0, 10), 2500); eq(casCost('dz', 0, 100), 3000); eq(casCost('dz', 1, 10), 4000); eq(casCost('dz', 1, 100), 4500);
  eq(casCost('plan', 0, 100), 2500); eq(casCost('plan', 0, 1000), 6000); eq(casCost('full', 0, 20), 2500); eq(casCost('full', 0, 100), 4500);
});
it('casCost: без ставки (Європа: офіс, ландшафт, планувальний, повний) і площа ≤ 0 / NaN / ∞ → null', () => {
  ['office', 'land', 'plan', 'full'].forEach(k => eq(casCost(k, 1, 100), null, k));
  [0, -5, NaN, Infinity, undefined].forEach(a => eq(casCost('reno', 0, a), null, String(a)));
  eq(casCost('nope', 0, 10), null);
});
it('casParseNum: кома (uk/ru), крапка, пробіли тисяч; сміття → NaN', () => {
  eq(casParseNum('12,5'), 12.5); eq(casParseNum('12.5'), 12.5); eq(casParseNum(' 1 000 '), 1000); eq(casParseNum('1 000'), 1000);
  eq(casParseNum('1 000,5'), 1000.5); eq(casParseNum('-5'), -5); eq(casParseNum(',5'), 0.5);
  ['', 'abc', '1e5', '1,2,3', '12м', '--1', null].forEach(s => { if (!Number.isNaN(casParseNum(s))) throw new Error('не NaN: ' + s); });
});
it('casCalcArea: порожнє — без помилки, мінус/сміття — помилка, округлення, стеля', () => {
  const p = x => JSON.parse(JSON.stringify(x));
  eq(p(casCalcArea('', false, 100000)), { a: 0, bad: false, cut: false });
  eq(p(casCalcArea('abc', false, 100000)), { a: 0, bad: true, cut: false });
  eq(p(casCalcArea('-5', false, 100000)), { a: 0, bad: true, cut: false });
  eq(p(casCalcArea('75,4', false, 100000)), { a: 75, bad: false, cut: false });
  eq(p(casCalcArea('12,55', true, 10000)), { a: 12.6, bad: false, cut: false });
  eq(p(casCalcArea('99999999', false, 100000)), { a: 100000, bad: false, cut: true });
});

// квіз: перемикач «Україна / Європа» (Михайло 17.11.2026) — тексти 10 мов, ставки в нотатках лише з rates-блоку, типовий регіон за мовою
const QZ = read('assets/quiz-core.v1.js'); // ядро квізу (quiz.v1.js — лише завантажувач)
it('квіз: 10 мов мають reg/rg/ne, нотатки й мінімум — шаблони {r}/{m}, без зашитих $', () => {
  ['uk', 'ru', 'en', 'es', 'zh', 'pl', 'de', 'fr', 'pt', 'ar'].forEach(l => {
    const m = QZ.match(new RegExp('\\n    ' + l + ': \\{ (reg: [^\\n]+)\\n([\\s\\S]*?)demo:'));
    if (!m) throw new Error(l + ': немає reg/rg/ne');
    if (!/rg: \['[^']+', '[^']+'\], ne: '[^']+'/.test(m[1])) throw new Error(l + ': rg/ne');
    if (/\$\d/.test(m[2])) throw new Error(l + ': зашита ставка $ у текстах (лише {r}/{m} з rates-блоку)');
    if (!/min: '[^']*\{m\}'/.test(m[2]) || (m[2].match(/\{r\}/g) || []).length !== 2) throw new Error(l + ': шаблони {m}/{r}');
  });
  if (!/DEF_REG = UA \? 0 : 1/.test(QZ) || !/var UA = lang === 'uk' \|\| lang === 'ru'/.test(QZ)) throw new Error('типовий регіон: uk/ru — Україна, решта — Європа');
  if (/CAS_RATES\[[^\]]+\]\[0\]|casCost\([^)]*, 0, a\)/.test(QZ)) throw new Error('квіз рахує лише за Україною (зашитий індекс 0)');
});

// конфіг калькулятора — той, що стоїть на сторінці (uk) і в усіх 10 мовах. Кілька позицій одразу (Михайло 20.11.2026):
// sel = {позиція: ключ ставки варіанта}, a — площа м² (усі, крім ландшафту), s — сотки (ландшафт); кожна позиція — один рядок
const LVL = ['uk']; // мови з рівнями ремонту (прототип 30.11.2026, landing.TIERS)
const PAGES = ['kalkuliator-remontu', 'ru/kalkulyator-remonta', 'en/renovation-cost-calculator', 'es/calculadora-reforma', 'zh/renovation-calculator',
  'pl/kalkulator-remontu', 'de/renovierungskosten-rechner', 'fr/calculateur-renovation', 'pt/calculadora-obras', 'ar/renovation-calculator'];
const html = f => read(f + '.html');
const cfg = f => JSON.parse(html(f).match(/<script type="application\/json" id="cCfg">([\s\S]*?)<\/script>/)[1]);
const C = cfg('kalkuliator-remontu');
const { casCalcPick } = ctx;
const rows = o => JSON.parse(JSON.stringify(casCalcRows(C, o)));
const pick = q => JSON.parse(JSON.stringify(casCalcPick(C, q)));
const brief = r => r.rows.map(x => [x.key, x.v, x.min]);
it('головний сценарій: дизайн + ремонт + меблювання на одну площу — 3 рядки, сума = сума рядків, мінімум $2 500 лише на дизайн', () => {
  const r = rows({ R: 0, sel: { design: 'dz', reno: 'reno', furn: 'furn' }, a: 60, s: 0 });
  eq(brief(r), [['dz', 2500, true], ['reno', 33000, false], ['furn', 15000, false]]);
  eq([r.s, r.est, r.n], [50500, false, 3]); eq(r.s, r.rows.reduce((t, x) => t + x.v, 0), 'сума рядків');
  const big = rows({ R: 0, sel: { design: 'dz', reno: 'reno', furn: 'furn' }, a: 100, s: 0 }); // 100 м²: дизайн $3 000 — мінімум не діє
  eq(brief(big), [['dz', 3000, false], ['reno', 55000, false], ['furn', 25000, false]]); eq(big.s, 83000);
  const tiny = rows({ R: 0, sel: { design: 'dz', reno: 'reno', furn: 'furn' }, a: 4, s: 0 }); // мінімум не «підтягує» всю суму: 2 500 + 2 200 + 1 000
  eq([tiny.s, tiny.rows.filter(x => x.min).map(x => x.id)], [5700, ['design']]);
});
it('10 мов: калькулятор на сторінці, конфіг однаковий за структурою; плитки, уточнення й поля — у розмітці', () => {
  PAGES.forEach(f => { const c = cfg(f), h = html(f);
    eq([c.it, c.df, c.xk, c.rn, c.mx], [C.it, C.df, C.xk, C.rn, C.mx], f);
    eq(Object.keys(c.rl).sort(), ['arch', 'box', 'dz', 'full', 'furn', 'hotel', 'key', 'land', 'office', 'plan', 'reno', 'rest', 'shop'], f + ': назви рядків');
    if (new Set(Object.values(c.rl)).size !== Object.keys(c.rl).length) throw new Error(f + ': однакові назви рядків');
    ['bad', 'mxn', 'mn', 'est', 'frm', 'msg', 'sv', 'pl', 'nb', 'nm', 'hn'].forEach(k => { if (!c[k]) throw new Error(f + ': немає ' + k); });
    // тип будинку: ключі = rates.HOUSE у тому ж порядку, назва в кожної мови; у розмітці — підпис ряду й порожній #cHt (кнопки будує JS з конфігу)
    eq([c.hi, c.ht.map(h => h[0])], ['build', HT_KEYS], f + ': типи будинку');
    c.ht.forEach(h => { if (!h[1] || h[1].length > 40) throw new Error(f + ': назва типу ' + h[0]); });
    if (f !== 'kalkuliator-remontu' && f !== 'ru/kalkulyator-remonta' && /[А-Яа-яІіЇїЄєҐґ]/.test(c.hn + c.ht.map(h => h[1]).join(''))) throw new Error(f + ': кирилиця в назвах типів');
    if (!/<div role="group" aria-labelledby="cHtL" data-h="build" hidden><span class="cl" id="cHtL">[^<]{3,}<\/span><div class="seg g2 g3" id="cHt"><\/div><\/div>/.test(h)) throw new Error(f + ': немає ряду «Тип будинку»');
    eq((h.match(/<button type="button" data-k="/g) || []).length, 7, f + ': плитки');
    eq((h.match(/<button type="button" data-p="/g) || []).length, 11, f + ': варіанти (3 пакети + 6 ремонтів + 2 будівництва)');
    eq((h.match(/<span data-x="(build|reno)" aria-hidden="true">[^<]{10,}<\/span>/g) || []).length, 2, f + ': обидва пояснення p.cx у розмітці');
    eq((h.match(/data-k="reno" aria-pressed="true"/g) || []).length, 1, f + ': типовий вибір — ремонт');
    if (/<select|id="cFurn"|id="cKind"/.test(h.slice(h.indexOf('<section id="calc"'), h.indexOf('id="cCfg"')))) throw new Error(f + ': лишився список/прапорець');
    ['id="cArea"', 'id="cLand"', 'id="cPick"', 'id="cIt"', 'id="cV"'].forEach(x => { if (!h.includes(x)) throw new Error(f + ': немає ' + x); });
    const tiles = h.slice(h.indexOf('id="cIt"'), h.indexOf('id="cV"'));
    if (/≈/.test(tiles) || (tiles.match(/<small data-nofx>/g) || []).length !== 6 || (tiles.match(/<small data-nofx data-fix>[^<$]*300\u00a0[^<$]+<\/small>/g) || []).length !== 1) throw new Error(f + ': на плитках друга валюта (JS показує лише $ — текст стрибне) або немає data-nofx');
  });
  eq(C.it.map(t => t[0]), ['design', 'reno', 'furn', 'build', 'arch', 'land', 'china']);
  // варіанти = ставки rates.py + комерція без ставки (Михайло 23.11.2026: «ставки — лише наявні, решта за кошторисом»): нових сум немає
  eq(C.it.flatMap(t => t[1]).sort(), [...Object.keys(R), 'rest', 'hotel', 'shop', 'comm', 'china'].sort(), 'позиції — ставки rates.py + комерція й Китай без ставки');
  ['rest', 'hotel', 'shop', 'comm', 'china'].forEach(k => eq([ctx.casRate(k, 0), ctx.casRate(k, 1), casCost(k, 0, 100)], [null, null, null], k + ': без ставки'));
  eq(JSON.parse(JSON.stringify(C.xk)), [['reno', 'build', 'key', 'box']], 'несумісне — лише ремонт ↔ під ключ');
});
it('Європа: ремонт $850, дизайн мін. $4 000, меблювання $400; офіс, планувальний, повний, ландшафт — за кошторисом', () => {
  const r = rows({ R: 1, sel: { design: 'dz', reno: 'reno', furn: 'furn' }, a: 10, s: 0 });
  eq(brief(r), [['dz', 4000, true], ['reno', 8500, false], ['furn', 4000, false]]); eq(r.s, 16500);
  const o = rows({ R: 1, sel: { reno: 'office' }, a: 100, s: 0 }); eq([o.s, o.est, o.rows.length], [0, true, 1]);
  const pl = rows({ R: 1, sel: { design: 'plan', reno: 'reno' }, a: 100, s: 0 }); eq([pl.s, pl.est], [85000, true]);
  const h = rows({ R: 1, sel: { build: 'key', arch: 'arch', land: 'land' }, a: 150, s: 10 }); eq([brief(h), h.s, h.est], [[['key', 255000, false], ['arch', 2700, false], ['land', null, false]], 257700, true]);
});
it('варіанти — у межах однієї позиції: один пакет дизайну, квартира АБО офіс, коробка АБО під ключ', () => {
  eq(brief(rows({ R: 0, sel: { design: 'full', furn: 'furn' }, a: 100, s: 0 })), [['full', 4500, false], ['furn', 25000, false]]);
  eq(brief(rows({ R: 0, sel: { design: 'plan' }, a: 100, s: 0 })), [['plan', 2500, true]]);
  eq(brief(rows({ R: 0, sel: { reno: 'office' }, a: 100, s: 0 })), [['office', 35000, false]]);
  eq(brief(rows({ R: 0, sel: { build: 'box' }, a: 150, s: 0 })), [['box', 90000, false]]);
  eq(brief(rows({ R: 0, sel: { reno: 'nope', design: 'reno' }, a: 100, s: 0 })), [], 'чужий ключ варіанта — рядка немає');
});
// «Коробка + ремонт» разом і комерція (Михайло 23.11.2026, опитування: «ставки — лише наявні, решта за кошторисом»)
it('коробка + ремонт: обидва рядки на ту саму площу, сума = коробка + ремонт (100 м²: $60 000 + $55 000 = $115 000)', () => {
  const r = rows({ R: 0, sel: { reno: 'reno', build: 'box' }, a: 100, s: 0 });
  eq([brief(r), r.s, r.est, r.n], [[['reno', 55000, false], ['box', 60000, false]], 115000, false, 2]); eq(r.s, r.rows.reduce((t, x) => t + x.v, 0), 'сума рядків');
  const e = rows({ R: 1, sel: { reno: 'reno', build: 'box', design: 'dz' }, a: 100, s: 0 }); // Європа: дизайн $4 500 + ремонт $85 000 + коробка $90 000
  eq([brief(e), e.s], [[['dz', 4500, false], ['reno', 85000, false], ['box', 90000, false]], 179500]);
  const t = rows({ R: 0, sel: { reno: 'reno', build: 'box' }, a: 100, s: 0, t: 'frame' }); // тип будинку діє лише на коробку
  eq([t.rows.map(x => [x.key, x.v, x.t || '']), t.s], [[['reno', 55000, ''], ['box', 35000, 'frame']], 90000]);
});
it('під ключ + ремонт: оздоблення вже в «під ключ» — рядок ремонту не рахується (одна площа)', () => {
  const r = rows({ R: 0, sel: { reno: 'reno', build: 'key', furn: 'furn' }, a: 100, s: 0 });
  eq([brief(r), r.s, r.n], [[['furn', 25000, false], ['key', 110000, false]], 135000, 2]);
  eq(JSON.parse(JSON.stringify(ctx.casCalcOff(C, { reno: 'office', build: 'key' }))), { reno: 1 }); eq(JSON.parse(JSON.stringify(ctx.casCalcOff(C, { reno: 'rest', build: 'box' }))), {});
});
it('комерція: ресторан / кафе, готель, магазин / салон — рядок «за кошторисом», без суми; дизайн і меблювання — за своїми ставками', () => {
  ['rest', 'hotel', 'shop'].forEach(k => { for (const Rg of [0, 1]) {
    const r = rows({ R: Rg, sel: { reno: k }, a: 100, s: 0 });
    eq([brief(r), r.s, r.est, r.n], [[[k, null, false]], 0, true, 1], k + '/' + Rg); // лише «за кошторисом» → без суми й без речення «Це нижня межа…» (note() у calc.v1.js, перевірка — interact.mjs)
  } });
  const d = rows({ R: 0, sel: { design: 'dz', reno: 'rest', furn: 'furn' }, a: 200, s: 0 }); // 200 м²: дизайн $6 000 + меблювання $50 000, ремонт ресторану — за кошторисом
  eq([brief(d), d.s, d.est], [[['dz', 6000, false], ['rest', null, false], ['furn', 50000, false]], 56000, true]);
  const eu = rows({ R: 1, sel: { design: 'dz', reno: 'hotel' }, a: 50, s: 0 }); eq([brief(eu), eu.s, eu.est], [[['dz', 4000, true], ['hotel', null, false]], 4000, true], 'Європа: мінімум дизайну $4 000');
  eq([rows({ R: 0, sel: { reno: 'office' }, a: 100, s: 0 }).s, rows({ R: 1, sel: { reno: 'office' }, a: 100, s: 0 }).est], [35000, true], 'офіс: $350, Європа — за кошторисом');
  eq([ctx.casCalcName(C, 'rest', ''), ctx.casCalcName(C, 'hotel', ''), ctx.casCalcName(C, 'shop', ''), ctx.casCalcName(C, 'reno', '')], ['Ремонт ресторану / кафе', 'Ремонт готелю', 'Ремонт магазину / салону', 'Ремонт квартири / будинку']);
  PAGES.forEach(f => { const c = cfg(f), sv = ctx.casCalcSvc(c, [c.rl.full, c.rl.shop, ctx.casCalcName(c, 'box', 'lstk'), c.rl.furn, c.rl.arch, c.rl.land], c.eu);
    if (sv.length > 200) throw new Error(f + ': data-service ' + sv.length); });
});
// «Комплектація з Китаю» та «Інша комерція» (Михайло 29.11.2026): без ставки → «за кошторисом»; Китай — для обʼєктів від 300–500 м² (площа, не ціна)
it('Китай та «Інша комерція»: рядок «за кошторисом», сумісні з усіма позиціями; назви рядків і примітка — CAS_CI 10 мов; ?k=china / ?k=comm', () => {
  for (const Rg of [0, 1]) {
    const c = rows({ R: Rg, sel: { china: 'china' }, a: 500, s: 0 }); eq([brief(c), c.s, c.est, c.n], [[['china', null, false]], 0, true, 1], 'лише Китай/' + Rg);
    const o = rows({ R: Rg, sel: { reno: 'comm' }, a: 200, s: 0 }); eq([brief(o), o.s, o.est], [[['comm', null, false]], 0, true], 'інша комерція/' + Rg);
  }
  const all = rows({ R: 0, sel: { design: 'dz', reno: 'comm', furn: 'furn', build: 'box', arch: 'arch', china: 'china' }, a: 400, s: 0 });
  eq([brief(all), all.s, all.est], [[['dz', 12000, false], ['comm', null, false], ['furn', 100000, false], ['box', 240000, false], ['arch', 4800, false], ['china', null, false]], 356800, true], 'з усіма позиціями й меблюванням');
  eq(JSON.parse(JSON.stringify(ctx.casCalcOff(C, { china: 'china', build: 'key', furn: 'furn' }))), {}, 'Китай ні з чим не конфліктує');
  eq(pick('china'), { china: 'china' }); eq(pick('comm'), { reno: 'comm' }); eq(pick('furn,china,comm'), { furn: 'furn', china: 'china', reno: 'comm' });
  eq(C.cm, 300, 'поріг площі');
  const CI = JSON.parse(JSON.stringify(ctx.CAS_CI));
  PAGES.forEach(f => { const c = ctx.casCalcRl(cfg(f), CI[cfg(f).lg]), h = html(f);
    if (!c.rl.china || !c.rl.comm || new Set(Object.values(c.rl)).size !== Object.keys(c.rl).length) throw new Error(f + ': назви рядків Китай / інша комерція');
    const n = CI[c.lg].cn; if (!/300[–-]500/.test(n) || !n.includes('{m}') || /\$\d|10\s?000|Оздоб|Ozdob/i.test(n)) throw new Error(f + ': примітка Китаю ' + n);
    if (/Оздоб|Ozdob|10[\s\u00a0\u202f,]?000/.test(c.rl.china)) throw new Error(f + ': бренд/мінімум у назві');
    if (!/data-p="comm"/.test(h) || !/data-k="china"/.test(h)) throw new Error(f + ': немає плитки Китаю або «Інша комерція»');
    const sv = ctx.casCalcSvc(c, [c.rl.china, c.rl.comm, c.rl.furn], c.ua); if (sv.length > 200) throw new Error(f + ': data-service ' + sv.length);
  });
  eq([ctx.casCalcName(ctx.casCalcRl(JSON.parse(JSON.stringify(C)), CI.uk), 'china', ''), ctx.casCalcName(ctx.casCalcRl(JSON.parse(JSON.stringify(C)), CI.uk), 'comm', '')],
     ['Комплектація напряму з фабрик Китаю', 'Ремонт іншого комерційного обʼєкта']);
});
it('ландшафт у сотках разом із позиціями за м²: своя площа, сума — разом', () => {
  const r = rows({ R: 0, sel: { build: 'key', arch: 'arch', design: 'dz', furn: 'furn', land: 'land' }, a: 120, s: 12.5 });
  eq(r.rows.map(x => [x.key, x.u, x.a, x.v]), [['dz', 'm', 120, 3600], ['furn', 'm', 120, 30000], ['key', 'm', 120, 132000], ['arch', 'm', 120, 1440], ['land', 's', 12.5, 625]]);
  eq([r.s, r.n], [167665, 5]);
  eq(brief(rows({ R: 0, sel: { land: 'land' }, a: 60, s: 12.5 })), [['land', 625, false]], 'лише ландшафт — площа м² не враховується');
  eq(rows({ R: 0, sel: { land: 'land', reno: 'reno' }, a: 60, s: 0 }).rows.map(x => x.key), ['reno'], 'сотки порожні — рядка ландшафту немає');
});
it('нічого не вибрано — жодного рядка й суми; площа 0 / NaN / відʼємна — сума 0, без NaN', () => {
  eq(rows({ R: 0, sel: {}, a: 60, s: 10 }), { rows: [], s: 0, est: false, n: 0 });
  eq(rows({ R: 0, a: 60, s: 10 }).n, 0);
  [0, NaN, -10, Infinity].forEach(a => { const r = rows({ R: 0, sel: { design: 'dz', reno: 'reno', furn: 'furn' }, a, s: a }); eq([r.s, r.rows.length, r.n], [0, 0, 3], String(a)); });
});
it('поля площі: дріб через кому (м² — ціле, сотки — 0,1), межі 100 000 м² і 10 000 соток', () => {
  const p = x => JSON.parse(JSON.stringify(x));
  eq(p(casCalcArea('75,6', false, C.mx.m)).a, 76); eq(p(casCalcArea('12,55', true, C.mx.s)).a, 12.6);
  eq(p(casCalcArea('500000', false, C.mx.m)), { a: 100000, bad: false, cut: true }); eq(p(casCalcArea('20000', true, C.mx.s)), { a: 10000, bad: false, cut: true });
  const a = casCalcArea('75,6', false, C.mx.m).a, s = casCalcArea('12,5', true, C.mx.s).a;
  eq(rows({ R: 0, sel: { reno: 'reno', land: 'land' }, a, s }).s, 76 * 550 + 625);
});
it('посилання ?k=…: старі значення списку вибирають одну позицію; кілька — через кому; сміття — типовий вибір', () => {
  eq(pick('remont'), { reno: 'reno' }); eq(pick('office'), { reno: 'office' }); eq(pick('house'), { build: 'box' }); eq(pick('housekey'), { build: 'key' });
  eq(pick('design'), { design: 'dz' }); eq(pick('arch'), { arch: 'arch' }); eq(pick('land'), { land: 'land' });
  eq(pick('design,remont,furn'), { design: 'dz', reno: 'reno', furn: 'furn' }); eq(pick(' Full , office '), { design: 'full', reno: 'office' });
  eq(pick('plan,design'), { design: 'plan' }, 'варіант важливіший за назву позиції');
  eq(pick('remont,house'), { reno: 'reno', build: 'box' }, 'коробка + ремонт'); eq(pick('remont,housekey'), { build: 'key' }, 'під ключ + ремонт — лише під ключ');
  eq(pick('rest'), { reno: 'rest' }); eq(pick('design,hotel'), { design: 'dz', reno: 'hotel' }); eq(pick('shop,box'), { reno: 'shop', build: 'box' });
  eq(pick(''), {}); eq(pick(null), {}); eq(pick('<script>,__proto__,constructor'), {});
});

it('типи будинку: суми за реальними ставками; без типу — базові $600 / $1 100', () => {
  const s = (sel, R, a, t) => rows({ R, sel, a, s: 0, t }).s;
  eq(s({ build: 'box' }, 0, 100, 'sandwich'), 25000, 'сендвіч, коробка, 100 м²');
  eq(s({ build: 'key' }, 1, 100, 'brick'), 170000, 'цегла, під ключ, Європа, 100 м²');
  eq(s({ build: 'key' }, 0, 120, 'frame'), 114000, 'каркасний деревʼяний, під ключ, 120 м²');
  eq(s({ build: 'key' }, 1, 120, 'sip'), 144000, 'СІП, під ключ, Європа, 120 м²');
  eq(s({ build: 'box' }, 0, 150, 'lstk'), 67500); eq(s({ build: 'key' }, 0, 150, 'lstk'), 172500);
  eq(s({ build: 'box' }, 1, 100, 'timber'), 40000); eq(s({ build: 'key' }, 0, 80, 'modular'), 60000);
  eq([s({ build: 'box' }, 0, 100), s({ build: 'key' }, 0, 100), s({ build: 'box' }, 1, 100), s({ build: 'key' }, 1, 100)], [60000, 110000, 90000, 170000], 'без типу');
  const r = rows({ R: 0, sel: { build: 'key', arch: 'arch' }, a: 150, s: 0, t: 'frame' });
  eq([r.rows.map(y => [y.key, y.r, y.v, y.t || '']), r.s, r.est], [[['key', 950, 142500, 'frame'], ['arch', 12, 1800, '']], 144300, false]);
});

// ── Тип будинку (Михайло 21.11.2026). ФІКСТУРА — лише тут: цифри нижче НЕ ставки CAS, а довільні числа для перевірки механізму
// (у даних сайту всі типи мають ставки — фікстура перевіряє й тип без ставки). Окремий контекст — щоб фікстура не зачепила тести вище.
const FIX = { frame: { box: [500, 750], key: [900, null] }, sip: { box: [null, null], key: [1000, 1500] } };
const fx = vm.createContext({});
vm.runInContext(read('assets/calc.v1.js'), fx);
Object.assign(fx.CAS_HT, JSON.parse(JSON.stringify(FIX)));
const frows = o => JSON.parse(JSON.stringify(fx.casCalcRows(C, o)));
const fbrief = r => r.rows.map(x => [x.key, x.r, x.v, x.t || '']);
it('тип будинку зі ставкою: коробка / під ключ / Європа рахуються за ставкою типу', () => {
  eq([fx.casRate('box', 0, 'frame'), fx.casRate('key', 0, 'frame'), fx.casRate('box', 1, 'frame'), fx.casRate('key', 1, 'frame')], [500, 900, 750, null]);
  eq(fbrief(frows({ R: 0, sel: { build: 'box' }, a: 150, s: 0, t: 'frame' })), [['box', 500, 75000, 'frame']]);
  eq(fbrief(frows({ R: 0, sel: { build: 'key' }, a: 150, s: 0, t: 'frame' })), [['key', 900, 135000, 'frame']]);
  eq(fbrief(frows({ R: 1, sel: { build: 'box' }, a: 150, s: 0, t: 'frame' })), [['box', 750, 112500, 'frame']]);
  const r = frows({ R: 0, sel: { build: 'key', arch: 'arch', furn: 'furn' }, a: 100, s: 0, t: 'sip' });
  eq([fbrief(r), r.s, r.est], [[['furn', 250, 25000, ''], ['key', 1000, 100000, 'sip'], ['arch', 12, 1200, '']], 126200, false], 'тип діє лише на рядок будівництва');
});
it('тип без ставки → рядок «за кошторисом», решта позицій рахується (фікстура; у даних сайту — усі типи зі ставками)', () => {
  const r = frows({ R: 0, sel: { build: 'box', arch: 'arch' }, a: 150, s: 0, t: 'sip' }); // фікстура: СІП, коробка — без ставки
  eq([fbrief(r), r.s, r.est, r.n], [[['box', null, null, 'sip'], ['arch', 12, 1800, '']], 1800, true, 2]);
  const e = frows({ R: 1, sel: { build: 'key', arch: 'arch' }, a: 150, s: 0, t: 'frame' }); // фікстура: каркасний під ключ у Європі — без ставки
  eq([fbrief(e), e.s, e.est], [[['key', null, null, 'frame'], ['arch', 18, 2700, '']], 2700, true]);
  HT_KEYS.forEach(t => { const x = rows({ R: 0, sel: { build: 'key', arch: 'arch' }, a: 150, s: 0, t }); // дані сайту: кожен тип має ставку
    eq([x.rows.map(y => [y.key, y.v, y.t || '']), x.s, x.est], [[['key', HT_REAL[t][1] * 150, t], ['arch', 1800, '']], HT_REAL[t][1] * 150 + 1800, false], t); });
});
it('без типу («ще не визначились») і з невідомим типом — базові $600 / $1 100 (Європа $900 / $1 700), результат як до появи типів', () => {
  for (const ctxRows of [frows, rows]) for (const t of [undefined, '', null, 'nope', '__proto__', 'constructor', 'BOX']) {
    eq(ctxRows({ R: 0, sel: { build: 'box' }, a: 150, s: 0, t }), { rows: [{ id: 'build', key: 'box', u: 'm', r: 600, a: 150, v: 90000, min: false }], s: 90000, est: false, n: 1 }, String(t));
    eq(ctxRows({ R: 0, sel: { build: 'key' }, a: 150, s: 0, t }).s, 165000, String(t));
    eq([ctxRows({ R: 1, sel: { build: 'box' }, a: 150, s: 0, t }).s, ctxRows({ R: 1, sel: { build: 'key' }, a: 150, s: 0, t }).s], [135000, 255000], String(t));
  }
  // тип не чіпає інші позиції: ремонт, дизайн, меблювання, архпроєкт, ландшафт — ті самі суми з типом і без
  const sel = { design: 'dz', reno: 'reno', furn: 'furn', arch: 'arch', land: 'land' };
  eq(frows({ R: 0, sel, a: 80, s: 10, t: 'frame' }), frows({ R: 0, sel, a: 80, s: 10 }));
  eq([fx.casCost('reno', 0, 100, 'frame'), fx.casCost('arch', 0, 100, 'frame'), fx.casCost('box', 0, 100), fx.casCost('box', 0, 100, 'timber')], [55000, 1200, 60000, 25000]);
});
it('посилання ?k=house&t=<тип>: тип — лише зі списку конфігу; ?k= без t — як раніше', () => {
  const T = q => fx.casCalcType(C, q);
  eq(HT_KEYS.map(T), HT_KEYS); eq([T(' SIP '), T('Frame')], ['sip', 'frame']);
  ['', null, undefined, 'nope', 'box', 'key', 'house', '__proto__', 'constructor', '<script>', 'sip,frame'].forEach(q => eq(T(q), '', String(q)));
  eq(fx.casCalcType({}, 'sip'), '', 'старий конфіг без ht');
  eq(pick('house'), { build: 'box' }); eq(pick('housekey'), { build: 'key' }); // ?k= не залежить від t
  eq(fbrief(frows({ R: 0, sel: fx.casCalcPick(C, 'house'), a: 120, s: 0, t: T('frame') })), [['box', 500, 60000, 'frame']]);
  eq(fbrief(frows({ R: 0, sel: fx.casCalcPick(C, 'housekey,arch'), a: 120, s: 0, t: T('zzz') })), [['key', 1100, 132000, ''], ['arch', 12, 1440, '']]);
  eq(frows({ R: 0, sel: fx.casCalcPick(C, 'remont'), a: 60, s: 0, t: T('frame') }), rows({ R: 0, sel: { reno: 'reno' }, a: 60, s: 0 }), 't без будівництва нічого не міняє');
});
it('заявка містить тип: назва позиції «… · тип» (10 мов) і data-service ≤ 200 знаків', () => {
  eq(fx.casCalcName(C, 'box', 'frame'), 'Будівництво будинку (коробка) · Каркасний деревʼяний');
  eq(fx.casCalcName(C, 'key', 'sip'), 'Будинок під ключ з оздобленням · СІП-панелі');
  eq([fx.casCalcName(C, 'box', ''), fx.casCalcName(C, 'box', 'nope'), fx.casCalcName(C, 'reno', undefined)], ['Будівництво будинку (коробка)', 'Будівництво будинку (коробка)', 'Ремонт квартири / будинку']);
  eq(fx.casCalcSvc(C, [fx.casCalcName(C, 'key', 'lstk'), C.rl.arch], 'Україна'), 'Калькулятор: Будинок під ключ з оздобленням · Каркасний металевий (ЛСТК) + Архітектурний проєкт будинку · Україна');
  eq(fx.casCalcSvc(C, [], 'Європа'), 'Калькулятор: Європа');
  PAGES.forEach(f => { const c = cfg(f);
    c.ht.forEach(h => ['box', 'key'].forEach(k => { // найдовший вибір: будівництво з типом + дизайн + меблювання + архпроєкт + ландшафт
      const nm = fx.casCalcName(c, k, h[0]); if (!nm.endsWith(' · ' + h[1])) throw new Error(f + ': ' + nm);
      const sv = fx.casCalcSvc(c, [nm, c.rl.full, c.rl.furn, c.rl.arch, c.rl.land], c.eu);
      if (sv.length > 200 || !sv.includes(h[1])) throw new Error(f + ': data-service ' + sv.length + ' — ' + sv);
    }));
  });
});
// «Що входить у ціну» і схеми оплати (Михайло, опитування 28.11.2026): тексти — CAS_CI (блок calc-i18n, пише calc.py), лише факти CLAUDE.md
it('«що входить»: підпис є в позицій зі складом (ремонт, офіс, меблювання, пакети дизайну, коробка, під ключ, архпроєкт) і немає в ландшафту й комерції; 10 мов', () => {
  const CI = JSON.parse(JSON.stringify(ctx.CAS_CI)), LG = ['uk', 'ru', 'en', 'es', 'zh', 'pl', 'de', 'fr', 'pt', 'ar'];
  eq(Object.keys(CI).sort(), [...LG].sort());
  const WITH = ['reno', 'office', 'furn', 'plan', 'dz', 'full', 'box', 'key', 'arch'];
  LG.forEach(l => {
    eq(Object.keys(CI[l]).sort(), [...WITH, 'pay', 'rl', 'cn', ...(LVL.includes(l) ? ['lv'] : [])].sort(), l + ': ключі'); // lv — рівні ремонту (прототип, лише uk)
    WITH.forEach(k => { if (!CI[l][k] || CI[l][k].length < 8 || CI[l][k].length > 170) throw new Error(l + '/' + k + ': ' + CI[l][k]); if (/\$\d/.test(CI[l][k])) throw new Error(l + '/' + k + ': ціна в підписі'); });
    ['land', 'rest', 'hotel', 'shop', 'comm', 'china'].forEach(k => { if (CI[l][k]) throw new Error(l + '/' + k + ': підпис без складу'); });
    if (!/50\/50.*50\/30\/20.*50\/40\/10.*10\s?%/.test(CI[l].pay)) throw new Error(l + ': схеми оплати ' + CI[l].pay);
    if (l !== 'uk' && l !== 'ru' && /[А-Яа-яІіЇїЄєҐґ]/.test(JSON.stringify(CI[l]))) throw new Error(l + ': кирилиця');
  });
  eq(CI.uk.reno, 'роботи + чорнові матеріали; чистові матеріали, меблі й техніка — окремо, за кошторисом'); eq(CI.uk.furn, 'меблі й комплектація; побутова техніка входить');
  eq(CI.uk.arch, 'ескізний + робочий АР і КР; ОВ, ВК, ЕО, генплан — за завданням');
  const js = read('assets/calc.v1.js');
  if (!/ci = x\.v != null && CI\[x\.key\]/.test(js)) throw new Error('підпис — лише для рядка зі ставкою (x.v != null)');
  if (!/pv = !!\(S\.reno \|\| S\.build\)/.test(js)) throw new Error('рядок оплати — лише з ремонтом або будівництвом');
  execFileSync('python3', [join(ROOT, 'tools/site/calc.py'), '--check'], { stdio: 'pipe', cwd: join(ROOT, 'tools/site') });
});
const SRV = await import(join(ROOT, 'functions/_rates.js'));
// Рівні ремонту квартири (ПРОТОТИП 30.11.2026, гілка feat/reno-tiers; на сайт — після «так» власника): ціни — Михайло 29.11.2026, лише Україна;
// Європа — без рівнів, $850. Ставки — rates.RENO_LV → CAS_LV у rates-блоці й functions/_rates.js; назви й склад — CAS_CI lv (лише uk).
it('рівні ремонту: ставки = CLAUDE.md (базовий $550, «Комфорт» $650, «Преміум» $750), лише Україна; Європа — $850 без рівнів', () => {
  eq(JSON.parse(JSON.stringify(ctx.CAS_LV)), { base: 550, comfort: 650, premium: 750 });
  eq(['base', 'comfort', 'premium'].map(t => ctx.casRate('reno', 0, t)), [550, 650, 750]);
  eq(['base', 'comfort', 'premium', ''].map(t => ctx.casRate('reno', 1, t)), [850, 850, 850, 850], 'Європа');
  eq([ctx.casRate('office', 0, 'premium'), ctx.casRate('box', 0, 'premium'), ctx.casRate('reno', 0, 'nope'), ctx.casRate('reno', 0, '__proto__')], [350, 600, 550, 550], 'рівень діє лише на ремонт квартири');
  eq([SRV.rateOf('reno', false, 'comfort'), SRV.rateOf('reno', true, 'comfort'), SRV.cost('reno', false, 100, 'premium')], [650, 850, 75000], 'сервер');
  const py = JSON.parse(execFileSync('python3', ['-c', `
import sys, json; sys.path.insert(0, ${JSON.stringify(join(ROOT, 'tools/site'))})
import rates
print(json.dumps([rates.RENO_LV, [[rates.cost('reno', R, 100, t) for t in ('base', 'comfort', 'premium', '')] for R in (0, 1)]]))`]).toString());
  eq(py, [{ base: 550, comfort: 650, premium: 750 }, [[55000, 65000, 75000, 55000], [85000, 85000, 85000, 85000]]], 'Python = JS');
});
it('рівні ремонту в калькуляторі: рядок «… · Комфорт» зі ставкою рівня; офіс, комерція, Європа — без рівня; ?lv= — лише зі списку; склад рівня — у CAS_CI', () => {
  const CI = JSON.parse(JSON.stringify(ctx.CAS_CI)), c = JSON.parse(JSON.stringify(C));
  ctx.casCalcRl(c, CI.uk);
  eq(c.lv, [['base', 'Базовий'], ['comfort', 'Комфорт'], ['premium', 'Преміум']]);
  eq(['comfort', ' Premium ', '', null, 'nope', '__proto__', 'comfort,premium'].map(q => ctx.casCalcLv(c, q)), ['comfort', 'premium', 'base', 'base', 'base', 'base', 'base']);
  eq(ctx.casCalcLv(C, 'comfort'), '', 'мова без рівнів (конфіг без lv) — рівня немає, як раніше');
  const r = o => JSON.parse(JSON.stringify(ctx.casCalcRows(c, o))).rows.map(x => [x.key, x.r, x.v, x.lv || '']);
  eq(r({ R: 0, sel: { reno: 'reno', design: 'dz' }, a: 100, s: 0, lv: 'comfort' }), [['dz', 30, 3000, ''], ['reno', 650, 65000, 'comfort']]);
  eq(r({ R: 0, sel: { reno: 'reno' }, a: 100, s: 0 }), [['reno', 550, 55000, 'base']], 'типово — базовий, суми як раніше');
  eq(r({ R: 1, sel: { reno: 'reno' }, a: 100, s: 0, lv: 'premium' }), [['reno', 850, 85000, '']], 'Європа — без рівня');
  eq(r({ R: 0, sel: { reno: 'office' }, a: 100, s: 0, lv: 'premium' }), [['office', 350, 35000, '']], 'офіс — без рівня');
  eq(r({ R: 0, sel: { reno: 'rest' }, a: 100, s: 0, lv: 'premium' }), [['rest', null, null, '']], 'комерція — за кошторисом');
  eq(r({ R: 0, sel: { reno: 'reno', build: 'box' }, a: 100, s: 0, lv: 'premium', t: 'frame' }), [['reno', 750, 75000, 'premium'], ['box', 350, 35000, '']], 'коробка + ремонт: тип і рівень незалежні');
  eq(ctx.casCalcName(c, 'reno', 'comfort'), 'Ремонт квартири / будинку · Комфорт');
  eq([ctx.casCalcName(c, 'office', 'comfort'), ctx.casCalcName(c, 'box', 'comfort')], ['Ремонт офісу', 'Будівництво будинку (коробка)'], 'назва рівня — лише в ремонту');
  eq(ctx.casCalcSvc(c, [ctx.casCalcName(c, 'reno', 'premium'), c.rl.dz], 'Україна'), 'Калькулятор: Ремонт квартири / будинку · Преміум + Дизайн-проєкт інтерʼєру · Україна');
  eq(CI.uk.lv.i, { base: 'стіни під фарбування, типові стелі, стандартна розкладка плитки й підлоги',
    comfort: '+ приховані двері й плінтус, тіньові шви, стелі з підсвіткою, тепла підлога, більше сценаріїв світла',
    premium: '+ великоформатний керамограніт і камінь, декоративні покриття й панелі, приховане кондиціонування й вентиляція, розумний дім' }, 'склад — дослівно CLAUDE.md');
  Object.keys(CI).filter(l => !LVL.includes(l)).forEach(l => { if (CI[l].lv) throw new Error(l + ': рівні лише в uk (прототип)'); });
  const h = html('kalkuliator-remontu');
  if (!/<div role="group" aria-labelledby="cLvL" data-l="reno"><span class="cl" id="cLvL">Рівень<\/span><div class="seg g3" id="cLv"><\/div><\/div>/.test(h)) throw new Error('uk: немає ряду «Рівень»');
  PAGES.filter(f => f !== 'kalkuliator-remontu').forEach(f => { if (/id="cLv"/.test(html(f))) throw new Error(f + ': ряд «Рівень» лише в uk'); });
});
it('сервер (functions/_rates.js): HOUSE = rates-блок; rateOf / cost з типом = casRate / casCost; без типу — як раніше', () => {
  eq(JSON.parse(JSON.stringify(SRV.HOUSE)), JSON.parse(JSON.stringify(ctx.CAS_HT)), 'HOUSE');
  eq([SRV.rateOf('box', false), SRV.rateOf('key', true), SRV.cost('key', false, 150), SRV.cost('dz', true, 10), SRV.rateOf('nope', false), SRV.rateOf('constructor', false)], [600, 1700, 165000, 4000, null, null]);
  eq([SRV.rateOf('box', false, 'nope'), SRV.rateOf('box', false, '__proto__'), SRV.cost('box', false, 100, 'timber'), SRV.cost('reno', false, 100, 'timber')], [600, 600, 25000, 55000]);
  eq([SRV.cost('box', false, 100, 'sandwich'), SRV.cost('key', true, 100, 'brick'), SRV.rateOf('key', true, 'lstk')], [25000, 170000, 1800]);
  const keep = JSON.parse(JSON.stringify(SRV.HOUSE));
  try { // та сама фікстура на час перевірки
    Object.assign(SRV.HOUSE, JSON.parse(JSON.stringify(FIX)));
    for (const k of Object.keys(R)) for (const eu of [0, 1]) for (const t of ['', 'frame', 'sip', 'brick', 'nope']) for (const a of [0, 10, 150])
      eq([SRV.rateOf(k, !!eu, t), SRV.cost(k, !!eu, a, t)], [fx.casRate(k, eu, t), fx.casCost(k, eu, a, t)], `${k}/${eu}/${t}/${a}`);
  } finally { Object.assign(SRV.HOUSE, keep); }
});
it('Python (rates.rate / rates.cost з типом) = JS (casRate / casCost) на тій самій фікстурі; HOUSE у Python = rates-блок', () => {
  const areas = [0, 10, 150], types = ['', 'frame', 'sip', 'brick', 'nope'];
  const py = JSON.parse(execFileSync('python3', ['-c', `
import sys, json; sys.path.insert(0, ${JSON.stringify(join(ROOT, 'tools/site'))})
import rates, calc
real = json.loads(json.dumps(rates.HOUSE))
assert calc.HT == list(rates.HOUSE) and all(set(v) == set(rates.HOUSE_KEYS) for v in rates.HOUSE.values())
rates.HOUSE.update(json.loads(${JSON.stringify(JSON.stringify(FIX))}))
print(json.dumps({'real': real, 'g': {k: [[[[rates.rate(k, R, t), rates.cost(k, R, a, t)] for a in ${JSON.stringify(areas)}] for t in ${JSON.stringify(types)}] for R in (0, 1)] for k in rates.RATES}}))`]).toString());
  eq(py.real, JSON.parse(JSON.stringify(ctx.CAS_HT)), 'rates.HOUSE');
  for (const k of Object.keys(R)) for (const Rg of [0, 1]) types.forEach((t, ti) => eq(areas.map(a => [fx.casRate(k, Rg, t), fx.casCost(k, Rg, a, t)]), py.g[k][Rg][ti], `${k}/${Rg}/${t}`));
});
it('Python (rates.cost, calc.py) = JS (casCost) на сітці послуг × регіон × площа', () => {
  const areas = [0, 1, 10, 12.5, 60, 83, 100, 1000, 100000];
  const py = JSON.parse(execFileSync('python3', ['-c', `
import sys, json; sys.path.insert(0, ${JSON.stringify(join(ROOT, 'tools/site'))})
import rates, calc
assert {k: v for k, v in calc.RATE.items() if v} == rates.RATES and all(calc.RATE[k] is None for k in calc.COMM) and calc.PKG['dz'][:2] == rates.RATES['dz'] and calc.FURN == rates.RATES['furn']
print(json.dumps({k: [[rates.cost(k, R, a) for a in ${JSON.stringify(areas)}] for R in (0, 1)] for k in rates.RATES}))`]).toString());
  for (const k of Object.keys(R)) for (const Rg of [0, 1]) eq(areas.map(a => casCost(k, Rg, a)), py[k][Rg], `${k}/${Rg}`);
});
it('сцени й квіз не мають власних чисел ставок (лише casCost/CAS_RATES)', () => {
  const bad = [/\b(550|1100|2500)\b\s*[,;)\]]/, /\*\s*(30|50|250|600|1100)\b/, /RATE\s*=\s*\[\s*600/];
  CONSUMERS.slice(1).forEach(f => { const s = read(f).replace(RX, ''); bad.forEach(rx => { const m = s.match(rx); if (m && !/stroke|width|translate/.test(s.slice(m.index - 60, m.index))) throw new Error(f + ': ' + m[0]); }); });
});
console.log(`\n${n - fails}/${n} OK`);
process.exit(fails ? 1 : 0);
