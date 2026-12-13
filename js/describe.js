// "Tell me what you ate": the user describes a meal in plain words ("6 oz steak from Outback with a baked potato and
// butter…"). With an API key Claude estimates items, grams and macros (js/ai.js describeMeal); without one (or offline) a
// local parser splits the text, reads quantities/units and fuzzy-matches the built-in food database. Either way the result
// is an editable list (same look as "Snap your meal") and only goes into the diary after the user confirms.
// Diary entries keep the original words in e.note; s.food.descs keeps recent descriptions for one-tap re-logging.
import { $, I, sheet, toast, haptic } from './ui.js';
import { getState, mutate } from './store.js';
import * as C from './calc.js';
import * as AI from './ai.js';
import { go, render } from './core.js';
import { mascotSVG } from './mascot.js';
import { FOOD } from './fooddb.js';
import { MEALS, F, addEntries, defMeal, searchFoods, syncDay } from './food.js';

const MEAL = Object.fromEntries(MEALS), r1 = v => Math.round(v * 10) / 10, fmtK = v => Math.round(v).toLocaleString();
const CONF = { high: ['High', 'good'], medium: ['Medium', 'warn'], low: ['Low', 'bad'] };
const MAXLEN = 400, DESC_MAX = 12;
const EXAMPLES = ['for dinner I had a 6 oz steak from Outback with a baked potato with butter, a Caesar salad and one wing', '2 eggs and toast with butter', 'chicken burrito bowl from Chipotle', 'a bowl of oatmeal with a banana and a tbsp of peanut butter'];

// ================= offline parser =================
const NUMW = { a: 1, an: 1, one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, couple: 2, pair: 2, few: 3, several: 3, half: 0.5, quarter: 0.25 };
const UNIT = [[/^(g|gr|grams?|gms?)$/, 'g'], [/^(kg|kgs|kilos?|kilograms?)$/, 'kg'], [/^(oz|ozs|ounces?)$/, 'oz'], [/^(lbs?|pounds?)$/, 'lb'], [/^(ml|mls|millilit(?:er|re)s?)$/, 'ml'], [/^(l|lit(?:er|re)s?)$/, 'l'],
  [/^(cups?|mugs?)$/, 'cup'], [/^(tbsps?|tbs|tbl|tablespoons?)$/, 'tbsp'], [/^(tsps?|teaspoons?)$/, 'tsp'], [/^(slices?)$/, 'slice'], [/^(pieces?|pcs?)$/, 'piece'], [/^(handfuls?)$/, 'handful'],
  [/^(bowls?)$/, 'bowl'], [/^(plates?|platefuls?)$/, 'plate'], [/^(glass(?:es)?)$/, 'glass'], [/^(cans?|tins?)$/, 'can'], [/^(scoops?)$/, 'scoop'], [/^(servings?|portions?|helpings?)$/, 'serving'], [/^(bottles?)$/, 'bottle'], [/^(pints?)$/, 'pint']];
const unitOf = w => { for (const [re, u] of UNIT) if (re.test(w)) return u; return null; };
const MASS = { g: 1, kg: 1000, oz: 28.35, lb: 453.6, ml: 1, l: 1000 };
// generic sizes when the food has no matching serving (g or ml)
const GEN = { cup: 240, tbsp: 15, tsp: 5, slice: 30, handful: 30, bowl: 300, plate: 350, glass: 250, can: 330, scoop: 30, bottle: 500, pint: 568 };
const UNIT_WORDS = { cup: /\b(cup|mug)\b/, tbsp: /\btbsp\b/, tsp: /\btsp\b/, slice: /\bslice/, piece: /\b(piece|roll|bar|sandwich|wrap|burger|taco|cookie|nugget|wing|egg)\b/, handful: /\bhandful/, bowl: /\bbowl/, plate: /\b(plate|portion)\b/, glass: /\bglass/, can: /\bcan\b/, scoop: /\bscoop/, serving: /\b(serving|portion)\b/, bottle: /\bbottle/, pint: /\bpint/ };
const SIZE = { small: 'small', little: 'small', mini: 'small', side: 'small', medium: 'medium', regular: 'medium', normal: 'medium', large: 'large', big: 'large', huge: 'large', giant: 'large', jumbo: 'large', xl: 'large', double: 'large' };
const SIZE_K = { small: 0.75, medium: 1, large: 1.3 };
const STOP = new Set(['of', 'some', 'the', 'my', 'piece', 'pieces', 'bit', 'bits', 'little', 'lot', 'lots', 'just', 'like', 'about', 'around', 'approx', 'roughly', 'maybe', 'probably', 'really', 'very', 'fresh', 'homemade', 'home', 'made', 'leftover', 'leftovers', 'tasty', 'delicious', 'yummy', 'nice', 'good', 'had', 'ate', 'eat', 'have', 'got', 'grabbed', 'drank', 'also', 'then', 'too', 'as', 'well', 'for', 'on', 'in', 'top', 'side', 'extra', 'x']);
const TYPO = { ceasar: 'caesar', cesar: 'caesar', ceaser: 'caesar', caeser: 'caesar', brocoli: 'broccoli', brocolli: 'broccoli', sandwhich: 'sandwich', sandwitch: 'sandwich', sanwich: 'sandwich', tomatoe: 'tomato', tomatoes: 'tomato', potatoe: 'potato', potatoes: 'potato', spagetti: 'spaghetti', spaghetti: 'spaghetti', expresso: 'espresso', cappucino: 'cappuccino', capuccino: 'cappuccino', chiken: 'chicken', chikken: 'chicken', chicen: 'chicken', bannana: 'banana', bananna: 'banana', avacado: 'avocado', avocadoes: 'avocado', omlette: 'omelette', omlet: 'omelette', cerial: 'cereal', sausuage: 'sausage', sasuage: 'sausage', hummous: 'hummus', humus: 'hummus', yoghurt: 'yogurt', yogourt: 'yogurt', protien: 'protein', brekkie: 'breakfast', fries: 'fries', chips: 'chips', parmesean: 'parmesan', mozarella: 'mozzarella', lettuce: 'lettuce', salmom: 'salmon', steaks: 'steak', wings: 'wings', ribeye: 'ribeye', pb: 'peanut butter', oj: 'orange juice', bigmac: 'big mac' };
// bare generic words → the everyday default (a search for "rice" would otherwise rank rice cakes first)
const PREF = { steak: 'steak', rice: 'ricew', 'white rice': 'ricew', coke: 'cola', soda: 'cola', pop: 'cola', 'soft drink': 'cola', milk: 'milk2', cheese: 'ched', chicken: 'chkb', salad: 'salad', 'green salad': 'salad', 'garden salad': 'salad', bread: 'wbread', toast: 'wbread', coffee: 'coffee', tea: 'tea', juice: 'ojuice', yogurt: 'yog', burger: 'bburg', hamburger: 'bburg', potato: 'potb', egg: 'egg', eggs: 'egg', fries: 'fries', chips: 'fries', wine: 'wine', beer: 'beer', pasta: 'pasta', oatmeal: 'oatc', porridge: 'oatc', wing: 'chkw', wings: 'chkw', salmon: 'salmon', tuna: 'tunaw' };
// cooking/adjective words that may be dropped without lowering confidence
const SOFT = new Set(['grilled', 'roasted', 'roast', 'steamed', 'cooked', 'plain', 'lean', 'hot', 'cold', 'warm', 'sliced', 'chopped', 'diced', 'mixed', 'simple', 'light', 'seasoned', 'baked', 'pan', 'seared', 'toasted', 'fresh', 'organic', 'whole', 'regular', 'sauteed', 'sautéed']);
// multi-word things that must not be split on "and"/"with" (→ search text)
const KEEP = [['mac and cheese', 'macaroni cheese'], ['macaroni and cheese', 'macaroni cheese'], ['fish and chips', 'fish and chips'], ['ham and cheese', 'ham cheese sandwich'], ['peanut butter and jelly', 'peanut butter jelly'], ['salt and pepper', ''], ['sweet and sour', 'sweet sour'], ['chips and salsa', 'nachos'], ['tea with milk', 'tea milk sugar'], ['tea with milk and sugar', 'tea milk sugar'], ['coffee with milk and sugar', 'coffee milk'], ['oil and vinegar', 'vinaigrette'], ['quarter pounder', 'burger'], ['big mac', 'bigmac'], ['whopper', 'bigmac'], ['quarter-pounder', 'burger'], ['lentils and rice', 'mujaddara']].sort((a, b) => b[0].length - a[0].length);
const BRANDS = ['outback steakhouse', 'outback', "mcdonald's", 'mcdonalds', 'mc donalds', 'mcds', 'kfc', 'chipotle', 'starbucks', 'subway', "wendy's", 'wendys', 'burger king', 'taco bell', 'chick fil a', 'chick-fil-a', 'chickfila', 'five guys', 'panera', "domino's", 'dominos', 'pizza hut', 'olive garden', "applebee's", 'applebees', "chili's", 'chilis', 'texas roadhouse', 'buffalo wild wings', 'popeyes', 'shake shack', 'in n out', 'in-n-out', 'costa', 'pret', "nando's", 'nandos', 'tim hortons', 'dunkin', "dunkin'", 'panda express', 'greggs', 'wagamama', 'cheesecake factory', "denny's", 'ihop', 'sweetgreen', 'cava', 'jersey mikes', "jimmy john's", 'arbys', "arby's", 'sonic', 'whataburger', 'red lobster', 'longhorn'];
const PLACES = [['the restaurant', 'restaurant'], ['a restaurant', 'restaurant'], ['restaurant', 'restaurant'], ['takeout', 'restaurant'], ['takeaway', 'restaurant'], ['a diner', 'restaurant'], ['the canteen', ''], ['canteen', ''], ['the office', ''], ['work', ''], ['home', '']];
const MEALW = [[/\b(breakfast|brekkie|brunch)\b/, 'b'], [/\blunch\b/, 'l'], [/\b(dinner|supper)\b/, 'd'], [/\bsnacks?\b/, 's']];
const ADDON_CATS = new Set(['fa']);
const ADDON_IDS = new Set(['butter', 'milkw', 'milk2', 'milks', 'oatm', 'soym', 'almm', 'sugar', 'honey', 'jam', 'cream', 'sourc', 'crch', 'ched', 'parm', 'ketch', 'mayo', 'mayol', 'nutel', 'pbut', 'oil', 'ranch', 'vina', 'hummus', 'tahini', 'labneh']);
const esc = C.esc;

export function mealFromText(t) { const s = String(t || '').toLowerCase(); for (const [re, m] of MEALW) if (re.test(s)) return m; return null; }
function num(w) {
  if (w == null) return null;
  if (/^\d+(?:[.,]\d+)?$/.test(w)) return parseFloat(w.replace(',', '.'));
  if (/^\d+\/\d+$/.test(w)) { const [a, b] = w.split('/').map(Number); return b ? a / b : null; }
  return null;
}
// One phrase → { qty, unit, size, name, addon }
export function parsePart(raw, addon = false) {
  let t = ' ' + raw.toLowerCase() + ' ';
  t = t.replace(/½/g, ' 0.5 ').replace(/¼/g, ' 0.25 ').replace(/¾/g, ' 0.75 ').replace(/⅓/g, ' 0.33 ')
    .replace(/(\d)\s+(\d)\/(\d)/g, (m, a, b, c) => ' ' + (+a + b / c) + ' ')
    .replace(/(\d)([a-z])/g, '$1 $2').replace(/\bx\s*(\d)/g, 'x $1').replace(/[()"]/g, ' ').replace(/[^a-z0-9.,/'\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  let w = t.split(' ').filter(Boolean);
  let qty = null, unit = null, size = null;
  const take = () => w.shift();
  // leading quantity: "2", "1/2", "two", "a", "half a", "a couple of", "a few", "a dozen"
  for (let guard = 0; guard < 4 && w.length; guard++) {
    const a = w[0], n = num(a);
    if (n != null && n > 0) { qty = (qty || 1) * n; take(); continue; }
    if (a === 'half' || a === 'quarter') { qty = (qty || 1) * NUMW[a]; take(); if (w[0] === 'a' || w[0] === 'an' || w[0] === 'of') take(); continue; }
    if ((a === 'a' || a === 'an') && NUMW[w[1]] && w[1] !== 'a' && w[1] !== 'an') { take(); continue; } // "a couple", "a few", "a dozen", "a half"
    if (NUMW[a] != null && qty == null) { qty = NUMW[a]; take(); continue; }
    break;
  }
  if (w[0] === 'of') take();
  for (let k = 0; k < 2 && w.length; k++) { if (SIZE[w[0]] && w.length > 1) { size = SIZE[take()]; continue; } const u = unitOf(w[0]); if (u && !unit && (w.length > 1 || qty != null)) { unit = u; take(); if (w[0] === 'of') take(); continue; } break; }
  // trailing quantity: "chicken 150 g", "eggs x2", "rice 1 cup"
  if (qty == null && w.length > 1) {
    const L = w.length, u2 = unitOf(w[L - 1]), n2 = num(w[L - 2]);
    if (u2 && n2) { qty = n2; unit = u2; w = w.slice(0, -2); }
    else if (w[L - 2] === 'x' && num(w[L - 1])) { qty = num(w[L - 1]); w = w.slice(0, -2); }
    else if (num(w[L - 1]) && L > 1) { qty = num(w[L - 1]); w = w.slice(0, -1); }
  }
  const name = w.map(x => TYPO[x] || x).filter(x => !STOP.has(x) && !/^\d/.test(x)).join(' ').replace(/'/g, '').trim();
  return { raw: raw.trim(), qty, unit, size, name, addon };
}
// Whole text → { meal, brand, parts }
export function parseMeal(text) {
  let t = ' ' + String(text || '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ') + ' ';
  const meal = mealFromText(t);
  t = t.replace(/\b(for|at|with|during|after|before)\s+(my\s+|a\s+|an\s+)?(breakfast|brekkie|brunch|lunch|dinner|supper|snacks?)\b/g, ' , ')
    .replace(/\b(breakfast|brekkie|brunch|lunch|dinner|supper)\s+(was|is)\b/g, ' , ')
    .replace(/\b(today|tonight|this morning|this afternoon|this evening|earlier|yesterday|last night|just now|then)\b/g, ' , ')
    .replace(/\b(i|we)\s+(just\s+)?(had|ate|have|eat|got|grabbed|drank|made|ordered|cooked)\b/g, ' , ')
    .replace(/^\s*(had|ate|ordered|grabbed)\b/, ' ');
  let brand = null;
  const rx = b => new RegExp("\\b(?:from|at|@)?\\s*" + b.replace(/[.*+?^${}()|[\]\\']/g, m => m === "'" ? "'?" : '\\' + m) + "(?:'s)?\\b", 'g');
  for (const b of BRANDS) { const re = rx(b); if (re.test(t)) { brand = brand || b; t = t.replace(rx(b), ' '); } }
  for (const [b, kind] of PLACES) { const re = rx(b); if (re.test(t)) { if (kind) brand = brand || kind; t = t.replace(rx(b), ' '); } }
  for (const [k, v] of KEEP) t = t.replace(new RegExp('\\b' + k + '\\b', 'g'), v ? ' ' + v.replace(/ and /g, ' _and_ ').replace(/ /g, '_') + ' ' : ' ');
  // split; remember which pieces were introduced by "with"/"on" (add-ons like butter, dressing, milk)
  const toks = t.split(/(\s*,\s*|\s*;\s*|\s*\+\s*|\s*&\s*|\s+and then\s+|\s+along with\s+|\s+with\s+|\s+w\/\s*|\s+and\s+|\s+plus\s+|\s+also\s+|\s+topped with\s+|\s+on top\s+|\s+no\s+|\s+without\s+|\.\s+)/);
  const parts = []; let addon = false, drop = false;
  for (const x of toks) {
    if (/^\s*(,|;|\+|&|and then|and|plus|also|\.)\s*$/.test(x)) { addon = false; drop = false; continue; }
    if (/^\s*(with|along with|w\/|topped with|on top)\s*$/.test(x)) { addon = true; drop = false; continue; }
    if (/^\s*(no|without)\s*$/.test(x)) { drop = true; continue; }
    const p = x.replace(/_and_/g, 'and').replace(/_/g, ' ').trim(); if (!p || drop) { drop = false; continue; }
    // "3 oz salmon 1/2 cup rice" → two foods; a bare amount after a food ("chicken 150 g", "eggs x 2") belongs to that food
    const subs = p.replace(/(\d)\s+(\d)\/(\d)/g, (m0, a, b2, c2) => String(+a + b2 / c2)).split(/\s+(?=\d)/);
    subs.forEach((sp, k) => {
      const r = parsePart(sp, addon && k === 0), last = parts[parts.length - 1];
      if (!r.name) { if (k > 0 && last && r.qty != null && last.qty == null) { last.qty = r.qty; last.unit = last.unit || r.unit; } return; }
      if (r.addon) r.prev = (parts.filter(q => !q.addon).pop() || {}).name || ''; parts.push(r);
    });
  }
  return { meal, brand, parts: parts.slice(0, 12) };
}
// Fuzzy-match a phrase to the food database: full phrase first, then shorter tails ("grilled chicken breast" → "chicken breast").
function findMatch(s, name) {
  const ok = f => !f.noG, pref = PREF[name] && FOOD[PREF[name]];
  if (pref) return { food: pref, exact: true };
  let r = searchFoods(s, name).filter(ok); if (r.length) return { food: r[0], exact: true };
  const w = name.split(' '), soft = drop => drop.every(x => SOFT.has(x));
  const tryQ = (q, drop) => { if (q.length < 3) return null; const p2 = PREF[q] && FOOD[PREF[q]]; const f = p2 || searchFoods(s, q).filter(ok)[0]; return f ? { food: f, exact: soft(drop) } : null; };
  for (let i = 1; i < w.length; i++) { const m = tryQ(w.slice(i).join(' '), w.slice(0, i)); if (m) return m; }
  for (let i = w.length - 1; i > 0; i--) { const m = tryQ(w.slice(0, i).join(' '), w.slice(i)); if (m) return m; }
  return null;
}
// Food-list lines sent with an AI estimate: the best local matches for each phrase (and its shorter tails), not the whole
// database — ~40 lines instead of ~360 keeps the request ~8× smaller; the model still estimates foods that are not listed.
export function aiCandidates(s, text, extra = '', max = 40) {
  const parts = parseMeal(String(text || '') + (extra ? ', ' + extra : '')).parts.map(p => p.name).filter(Boolean);
  const out = new Map(), add = f => { if (f && !f.noG && out.size < max && !out.has(f.id)) out.set(f.id, f); };
  const tails = n => { const w = n.split(' '), r = []; for (let i = 1; i < w.length; i++) r.push(w.slice(i).join(' '), w.slice(0, w.length - i).join(' ')); return r.filter(q => q.length >= 3); };
  parts.forEach(n => { add(PREF[n] && FOOD[PREF[n]]); add(findMatch(s, n)?.food); }); // best guess for every phrase first
  parts.forEach(n => { searchFoods(s, n).slice(0, 4).forEach(add); tails(n).forEach(q => { add(PREF[q] && FOOD[PREF[q]]); searchFoods(s, q).slice(0, 2).forEach(add); }); });
  return [...out.values()].map(f => `${f.id}|${f.n}|${Math.round(f.k)}`);
}
// A free-text food name (e.g. from a photo estimate) → the closest database food, or null.
export function matchName(s, name) {
  const n = String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s(with|and|in|on)\s.*$/, '').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (n.length < 3) return null;
  const m = findMatch(s, (TYPO[n] || n)); return m ? m.food : null;
}
const lblQty = l => { const m = String(l).match(/^(\d+(?:\.\d+)?|\d+\/\d+)\s/); return m ? num(m[1]) || 1 : 1; };
function servingFor(f, unit, size) {
  const S = f.s || [];
  if (unit && UNIT_WORDS[unit]) { const c = S.filter(([l]) => UNIT_WORDS[unit].test(l.toLowerCase())); if (c.length) { const pick = (size && c.find(([l]) => l.toLowerCase().includes(size))) || c.find(([l]) => /^1 /.test(l)) || c[0]; return { g: pick[1] / lblQty(pick[0]), label: pick[0], exact: true }; } }
  if (size) { const c = S.find(([l]) => l.toLowerCase().includes(size)); if (c) return { g: c[1] / lblQty(c[0]), label: c[0], exact: true }; }
  return null;
}
// Grams for one parsed phrase and the matched food, plus a human assumption when we had to guess.
export function portion(f, p) {
  const q = p.qty ?? 1, mass = p.unit && MASS[p.unit];
  if (mass) return { g: q * mass, guessed: false };
  const sv = servingFor(f, p.unit, p.size);
  if (sv) return { g: q * sv.g, guessed: p.qty == null, label: sv.label };
  if (p.unit && GEN[p.unit]) return { g: q * (p.unit === 'cup' && !f.ml ? 150 : GEN[p.unit]), guessed: true, label: `${p.unit} (typical size)` };
  // add-ons with no amount ("with butter", "coffee with milk"): one modest, typical amount (never the full cup of milk)
  if (p.qty == null && (p.addon || ADDON_CATS.has(f.cat)) && (ADDON_CATS.has(f.cat) || ADDON_IDS.has(f.id))) {
    const S = f.s || [], hot = /coffee|tea|latte|espresso|americano/.test(p.prev || '');
    if (hot && f.ml && !S.some(([l]) => /splash/.test(l))) return { g: 30, guessed: true, label: 'a splash' };
    const pick = (hot && S.find(([l]) => /splash/.test(l))) || (!hot && f.ml && S.find(([l]) => /^1 cup/.test(l))) || S.find(([l]) => /^1 tbsp/.test(l)) || S.find(([l]) => /^1 (tsp|slice|oz)/.test(l)) || S.reduce((a, b) => (b[1] < a[1] ? b : a), S[0]);
    if (pick) return { g: pick[1] / lblQty(pick[0]), guessed: true, label: pick[0] };
  }
  const first = (f.s || [])[0]; if (!first) return { g: q * 100, guessed: true, label: '100 g' };
  const per = first[1] / lblQty(first[0]), k = p.size ? SIZE_K[p.size] : 1;
  return { g: q * per * k, guessed: p.qty == null, dflt: true, label: p.size && p.size !== 'medium' ? p.size + ' portion' : first[0] };
}
export function localEstimate(s, text) {
  const P = parseMeal(text), items = [], unmatched = [], assumptions = [];
  for (const p of P.parts) {
    const m = findMatch(s, p.name);
    if (!m) { unmatched.push(p); continue; }
    const f = m.food, por = portion(f, p), g = Math.max(1, Math.round(por.g));
    const conf = !m.exact ? 'low' : P.brand || f.est ? (por.guessed ? 'low' : 'medium') : por.guessed ? 'medium' : 'high';
    items.push({ n: m.exact ? f.n : cap(p.name), food: f, g, g0: g, confidence: conf, raw: p.raw, note: m.exact ? '' : 'Closest: ' + f.n });
    if (por.guessed || por.dflt) { const short = (m.exact ? f.n : cap(p.name)).split(/[,(/]/)[0].trim(), u = f.ml ? 'ml' : 'g'; assumptions.push(p.qty == null || (p.qty === 1 && !p.unit) ? `${short}: ${por.label} ≈ ${g} ${u}` : `${short} (${({ 0.5: '½', 0.25: '¼', 0.75: '¾' })[p.qty] || r1(p.qty)}${p.unit ? ' ' + p.unit : ''}) ≈ ${g} ${u}`); }
  }
  unmatched.forEach(p => items.push({ manual: true, n: cap(p.raw), k: '', p: '', confidence: 'low', raw: p.raw }));
  return { items, assumptions: assumptions.slice(0, 6), meal: P.meal, brand: P.brand, unmatched: unmatched.length, parts: P.parts.length };
}
const gid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const cap = t => { t = String(t || '').trim().slice(0, 60); return t.charAt(0).toUpperCase() + t.slice(1); };

// ================= editable list =================
const findFood = (s, id) => FOOD[id] || F(s).custom.find(f => f.id === id) || null;
// Use the database numbers for an AI item only if the model picked an id AND its energy density agrees closely (±30%).
function aiMatch(s, it) {
  const f = it.dbId && findFood(s, it.dbId); if (!f || f.noG || !(it.grams > 0)) return null;
  if (it.kcal > 0) { const ratio = (f.k / 100) / (it.kcal / it.grams); if (ratio < 0.77 || ratio > 1.3) return null; }
  return f;
}
export function macros(it) {
  if (it.manual) return { k: Math.max(0, +it.k || 0), p: Math.max(0, +it.p || 0), c: 0, f: 0 };
  const g = Math.max(0, +it.g || 0);
  if (it.food) return { k: r1(it.food.k * g / 100), p: r1(it.food.p * g / 100), c: r1(it.food.c * g / 100), f: r1(it.food.f * g / 100) };
  const per = it.g0 > 0 ? g / it.g0 : 0; return { k: r1(it.kcal * per), p: r1(it.protein * per), c: r1(it.carbs * per), f: r1(it.fat * per) };
}
const descs = s => (s.food && Array.isArray(s.food.descs) ? s.food.descs : []);
const nrm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function saveDesc(text, m, entries) {
  mutate(S => {
    const f = F(S), L = Array.isArray(f.descs) ? f.descs : [], key = nrm(text);
    const t = entries.reduce((a, e) => { a.k += e.k; a.p += e.p; return a; }, { k: 0, p: 0 });
    const rec = { t: text, m, k: Math.round(t.k), p: Math.round(t.p), at: Date.now(), items: entries.map(({ i, t: _t, m: _m, dg, ...e }) => e) };
    f.descs = [rec, ...L.filter(x => nrm(x.t) !== key)].slice(0, DESC_MAX);
  });
}
// stored diary entries → editable items (database foods stay live-linked; AI items keep their per-gram numbers)
function fromEntries(list) {
  const s = getState();
  return list.map(e => { const f = e.fid && findFood(s, e.fid); return f && !f.noG && (e.u === 'g' || e.u === 'ml') ? { n: e.n, food: f, g: e.q, g0: e.q, confidence: e.est ? 'medium' : 'high', raw: 'logged before', note: '' } : e.u === 'g' && e.q > 0 ? { n: e.n, food: null, g: e.q, g0: e.q, kcal: e.k, protein: e.p, carbs: e.c, fat: e.f, confidence: 'medium', note: '' } : { manual: true, n: e.n, k: Math.round(e.k), p: r1(e.p), confidence: 'medium' }; });
}
export function relog(d, idx, m) {
  const r = descs(getState())[idx]; if (!r) return null;
  const g = gid(), entries = r.items.map(e => ({ ...e, m, dg: g }));
  addEntries(d, entries); saveDesc(r.t, m, entries);
  return entries;
}

// replace: group id (e.dg) of diary entries this description created earlier — saving swaps them for the new list.
export function openDescribe({ d = C.dayKey(), m = null, text = '', onAdded, auto = false, replace = null } = {}) {
  const old = replace ? (F(getState()).log[d] || []).filter(e => e.dg === replace) : [];
  if (!old.length) replace = null;
  const st = { view: 'input', text: String(text || '').slice(0, MAXLEN), m: m || mealFromText(text) || defMeal(), mTouched: !!m, items: [], assumptions: [], note: '', mode: null, err: null, ctrl: null, fix: '', ex: Math.floor(Math.random() * EXAMPLES.length), busyFix: false };
  if (m && !text) st.mTouched = false;
  if (replace) { st.items = fromEntries(old); st.mode = old.some(e => e.est) ? 'ai' : 'local'; st.view = 'edit'; st.m = old[0].m || st.m; st.mTouched = true; } // a meal button only sets the default; words like "for dinner" still win until the user taps a meal
  const sh = sheet('<div class="dm-sh"></div>', { label: 'Describe your meal', onClose: () => st.ctrl?.abort() });
  sh.el.classList.add('fd-sheet');
  const box = $('.dm-sh', sh.el), S = () => getState(), key = () => AI.hasKey();
  const head = (t, back) => `<div class="row sp fd-head">${back ? `<button class="iconbtn" data-x="back" aria-label="Back to description">${I.back}</button>` : ''}<h2 class="grow">${t}</h2><button class="iconbtn" data-x="close" aria-label="Close">${I.close}</button></div>`;
  const mealSeg = () => `<div class="seg fd-mseg dm-mseg">${MEALS.map(([k, n]) => `<button class="${st.m === k ? 'on' : ''}" data-x="meal" data-m="${k}" aria-pressed="${st.m === k}">${n}</button>`).join('')}</div>`;
  const total = () => st.items.reduce((a, it) => { const v = macros(it); a.k += v.k; a.p += v.p; a.c += v.c; a.f += v.f; return a; }, { k: 0, p: 0, c: 0, f: 0 });
  const recentHTML = () => {
    const L = descs(S()); if (!L.length) return '';
    return `<div class="dm-recent"><h4>Recent descriptions</h4>${L.slice(0, 6).map((r, i) => `<div class="dm-rrow"><button class="grow dm-rtxt" data-x="reuse" data-i="${i}"><span>${esc(r.t)}</span><small>${MEAL[r.m] || ''} · ${fmtK(r.k)} kcal · ${r.items.length} item${r.items.length === 1 ? '' : 's'}</small></button><button class="btn sm sec dm-radd" data-x="relog" data-i="${i}" aria-label="Add “${esc(r.t.slice(0, 40))}” again to the selected meal">+ Add</button></div>`).join('')}</div>`;
  };
  function inputHTML() {
    const on = key(), cost = on ? AI.cents(AI.describeEstimate()) : '';
    return head(replace ? 'Edit what you ate' : 'Tell me what you ate') + `${replace ? `<p class="tip dm-repl">Editing a logged meal: saving replaces the ${old.length} item${old.length === 1 ? '' : 's'} you added from these words.</p>` : ''}<div class="field dm-field"><label for="dm-ta">Describe your meal in your own words</label>
      <textarea id="dm-ta" class="inp dm-ta" rows="4" maxlength="${MAXLEN}" placeholder="e.g. ${esc(EXAMPLES[st.ex])}">${esc(st.text)}</textarea>
      <div class="row sp tiny dm-hint"><span>Amounts help: “6 oz”, “2 cups”, “a handful”, “half a plate”.</span><span id="dm-n">${st.text.length}/${MAXLEN}</span></div></div>
      <div class="field"><label>Meal</label>${mealSeg()}</div>
      ${st.err ? `<div class="tip warn dm-err" role="alert">${esc(st.err)}${st.errCode === 'bad_key' || st.errCode === 'forbidden' ? ' <button class="link" data-x="setup">Open AI settings</button>' : ''}</div>` : ''}
      ${on ? `<button class="btn dm-go" data-x="est" ${st.text.trim() ? '' : 'disabled'}>✨ Estimate with AI</button>
        <button class="btn sec sm dm-local" data-x="local" ${st.text.trim() ? '' : 'disabled'}>Match from food list instead (offline, free)</button>
        <p class="tiny dm-priv">🔒 Your text is sent only to Anthropic, and only when you tap Estimate (about ${cost}). Restaurant estimates are approximate — you check everything before it's added.</p>`
      : `<div class="card dm-off">${mascotSVG('think', { size: 52 })}<div class="grow"><b>AI estimates are off</b><p class="small">Add your Anthropic API key in Settings › AI Coach and Blaze can estimate restaurant meals, portions and hidden butter or dressing for you.</p><button class="link" data-x="setup">Set up the AI coach ›</button></div></div>
        <button class="btn dm-go" data-x="local" ${st.text.trim() ? '' : 'disabled'}>Match from food list</button>
        <p class="tiny dm-priv">Works offline: simple entries like “2 eggs and toast with butter” are matched to the built-in food list. Anything it can't match you can enter by hand.</p>`}
      ${recentHTML()}`;
  }
  const itemRow = (it, i) => {
    const v = macros(it), [cl, cc] = CONF[it.confidence] || CONF.low;
    if (it.manual) return `<div class="sn-item dm-man" data-i="${i}"><div class="row sp" style="gap:8px"><input class="inp sn-name" data-e="name" value="${esc(it.n)}" maxlength="60" aria-label="Food name" placeholder="Food name"><button class="iconbtn" data-x="rm" data-i="${i}" aria-label="Remove ${esc(it.n || 'item')}">✕</button></div>
      <div class="row sp sn-meta"><span class="chip bad">${it.raw ? "Couldn't match" : 'Your entry'}</span><span class="tiny">${it.raw ? 'Enter the calories if you know them' : 'Type the numbers'}</span></div>
      <div class="grid2 dm-mk"><label class="dm-kl"><span class="tiny">kcal</span><input class="inp" type="number" inputmode="numeric" min="0" max="5000" data-e="k" value="${it.k}" placeholder="kcal" aria-label="Calories for ${esc(it.n || 'this item')}"></label><label class="dm-kl"><span class="tiny">protein g</span><input class="inp" type="number" inputmode="decimal" min="0" max="400" data-e="p" value="${it.p}" placeholder="optional" aria-label="Protein grams for ${esc(it.n || 'this item')}"></label></div></div>`;
    const src = it.food ? (st.mode === 'ai' ? (it.n === it.food.n ? 'Food database values' : 'Numbers from: ' + esc(it.food.n)) : (it.note ? it.note + ' · ' : '') + '“' + esc(it.raw || '') + '”') : 'AI estimate';
    return `<div class="sn-item" data-i="${i}"><div class="row sp" style="gap:8px"><input class="inp sn-name" data-e="name" value="${esc(it.n)}" maxlength="60" aria-label="Food name"><button class="iconbtn" data-x="rm" data-i="${i}" aria-label="Remove ${esc(it.n)}">✕</button></div>
      <div class="row sp sn-meta"><span class="chip ${cc}" title="How sure the estimate is">${cl} confidence</span><span class="tiny">${src}</span></div>
      ${st.mode === 'ai' && it.note ? `<p class="tiny dm-inote">${esc(it.note)}</p>` : ''}
      <div class="row sp" style="gap:10px"><div class="num sn-g"><button data-x="dec" data-i="${i}" aria-label="Less">−</button><input type="number" inputmode="decimal" min="0" step="any" data-e="g" value="${Math.round(it.g)}" aria-label="Grams of ${esc(it.n)}"><button data-x="inc" data-i="${i}" aria-label="More">+</button></div><span class="small muted">${it.food?.ml ? 'ml' : 'g'}</span><div class="sn-k grow"><b data-k>${Math.round(v.k)}</b> kcal<span class="tiny" data-p> · ${r1(v.p)} g protein</span></div></div></div>`;
  };
  function editHTML() {
    const t = total(), ai = st.mode === 'ai', n = st.items.length, unm = st.items.filter(x => x.manual && x.raw).length;
    return head(ai ? 'Check the estimate' : 'Check the matches', true) + `${replace ? `<p class="tip dm-repl">Saving replaces the ${old.length} item${old.length === 1 ? '' : 's'} you logged from these words.</p>` : ''}<div class="dm-top"><div class="row sp"><span class="chip warn">${ai ? 'Estimate · AI' : 'Food list match'}</span><button class="link tiny" data-x="back">Edit words</button></div>
      <div class="sn-tot dm-tot"><b id="dm-tk">${fmtK(t.k)}</b> kcal · <b id="dm-tp">${Math.round(t.p)}</b> g protein</div>
      <div class="tiny" id="dm-tcf">${Math.round(t.c)} g carbs · ${Math.round(t.f)} g fat</div>
      <p class="tiny dm-words">“${esc(st.text)}”</p></div>
      ${st.assumptions.length ? `<div class="dm-assume"><b class="small">Assumed</b><ul class="dots small">${st.assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul><p class="tiny">Not right? Change the grams below${ai ? ' or tell me what to fix' : ''}.</p></div>` : ''}
      ${st.note ? `<p class="tiny dm-note">${esc(st.note)}</p>` : ''}
      ${!ai && unm ? `<div class="tip warn dm-unm" role="status">I couldn't match ${unm === n ? 'anything' : unm + ' item' + (unm === 1 ? '' : 's')} in the food list. Enter the calories by hand${key() ? ', try “Estimate with AI”' : ''} or search for it.</div>` : ''}
      <div class="sn-list">${n ? st.items.map(itemRow).join('') : '<p class="small muted" style="padding:12px 0">No items. Add one below or edit your words.</p>'}</div>
      <button class="btn sm sec dm-addi" data-x="additem">＋ Add an item</button>
      ${ai ? `<div class="field dm-fix"><label for="dm-fix">Anything to fix?</label><div class="row" style="gap:8px"><input id="dm-fix" class="inp grow" maxlength="200" placeholder="e.g. the potato was large, no croutons" value="${esc(st.fix)}"><button class="btn sm" data-x="refine" style="width:auto">Update</button></div></div>` : key() ? '<button class="btn sm sec dm-toai" data-x="est">✨ Estimate with AI instead</button>' : ''}
      ${st.err ? `<div class="tip warn dm-err" role="alert">${esc(st.err)}</div>` : ''}
      <div class="field"><label>Meal</label>${mealSeg()}</div>
      <button class="btn" data-x="add" ${n ? '' : 'disabled'}>${replace ? 'Replace with' : 'Add'} ${n} item${n === 1 ? '' : 's'} ${replace ? 'in' : 'to'} ${MEAL[st.m]}</button>
      <p class="tiny" style="margin-top:8px">${ai ? 'Estimates, not lab values — restaurant dishes can easily be ±25%. Your words are saved with the entries so you can re-open them.' : 'Values come from the built-in food list. Your words are saved with the entries so you can re-open them.'}</p>`;
  }
  const busyHTML = () => head(st.busyFix ? 'Updating…' : 'Estimating…') + `<div class="dm-busy">${mascotSVG('think', { size: 76 })}<p class="small" id="dm-st" aria-live="polite">${esc(st.status || 'Working out foods, portions and hidden extras… (5–15 s)')}</p><p class="tiny dm-words">“${esc(st.text)}”${st.busyFix ? `<br>Fix: “${esc(st.fix)}”` : ''}</p></div><button class="btn sec" data-x="cancel">Cancel</button>`;
  const noneHTML = () => head('No food found', true) + `<div class="fd-empty">${mascotSVG('think', { size: 70 })}<p>${esc(st.note || "I couldn't find any food in that description.")}</p><p class="tiny">Try naming the foods, e.g. “${esc(EXAMPLES[1])}”.</p></div><button class="btn" data-x="back">Edit description</button>`;
  const draw = () => {
    box.innerHTML = st.view === 'input' ? inputHTML() : st.view === 'busy' ? busyHTML() : st.view === 'none' ? noneHTML() : editHTML();
    if (st.view === 'input' && !st.text) setTimeout(() => $('#dm-ta', box)?.focus({ preventScroll: true }), 320);
  };
  const refreshTotals = () => { const t = total(), k = $('#dm-tk', box), p = $('#dm-tp', box), cf = $('#dm-tcf', box); if (k) k.textContent = fmtK(t.k); if (p) p.textContent = Math.round(t.p); if (cf) cf.textContent = `${Math.round(t.c)} g carbs · ${Math.round(t.f)} g fat`; };
  const refreshRow = i => { const row = $(`.sn-item[data-i="${i}"]`, box), v = macros(st.items[i]); if (row && $('[data-k]', row)) { $('[data-k]', row).textContent = Math.round(v.k); $('[data-p]', row).textContent = ` · ${r1(v.p)} g protein`; } refreshTotals(); };
  const syncButtons = () => { const has = !!st.text.trim(); box.querySelectorAll('[data-x=est],[data-x=local]').forEach(b => { if (st.view === 'input') b.disabled = !has; }); const n = $('#dm-n', box); if (n) n.textContent = `${st.text.length}/${MAXLEN}`; };
  const setMeal = mm => { st.m = mm; box.querySelectorAll('.dm-mseg button').forEach(y => { y.classList.toggle('on', y.dataset.m === mm); y.setAttribute('aria-pressed', y.dataset.m === mm); }); const a = $('[data-x=add]', box); if (a) a.textContent = a.textContent.replace(/(to|in) \w+$/, (q, w) => w + ' ' + MEAL[mm]); };

  function runLocal() {
    const r = localEstimate(S(), st.text);
    st.mode = 'local'; st.err = null; st.note = r.brand ? `${r.brand === 'restaurant' ? 'Restaurant food' : 'Restaurant food (' + r.brand.replace(/\b[a-z]/g, c => c.toUpperCase()) + ')'}: these are typical home-style values from the food list — restaurant portions usually have more butter and oil, so the real numbers are probably higher.` : '';
    st.items = r.items; st.assumptions = r.assumptions;
    if (r.meal && !st.mTouched) st.m = r.meal;
    if (!r.parts) { st.view = 'none'; st.note = "I couldn't find any food words in that. Name the foods, with amounts if you know them."; return draw(); }
    st.view = 'edit'; haptic(10); draw();
  }
  const snapshot = () => st.items.map(it => { const v = macros(it); return { name: it.n, grams: it.manual ? null : Math.round(it.g), kcal: Math.round(v.k), protein: r1(v.p), carbs: r1(v.c), fat: r1(v.f) }; });
  async function runAI(fix = '') {
    if (!navigator.onLine) { st.err = AI.errText({ code: 'offline' }) + ' Use “Match from food list” for now.'; st.errCode = 'offline'; return draw(); }
    const back = st.view, prevItems = st.items, prevAss = st.assumptions;
    st.busyFix = !!fix; st.view = 'busy'; st.err = null; st.status = ''; draw();
    st.ctrl = new AbortController();
    try {
      const r = await AI.describeMeal(st.text, { signal: st.ctrl.signal, prev: fix ? snapshot() : null, fix, onRetry: (c, ms) => { const el = $('#dm-st', box); if (el) el.textContent = `Anthropic is busy — retrying in ${Math.round(ms / 1000)} s…`; } });
      if (!sh.el.isConnected) return;
      st.mode = 'ai'; st.note = r.note; st.assumptions = r.assumptions; st.fix = '';
      if (r.meal && !st.mTouched && !mealFromText(st.text)) st.m = r.meal;
      if (!r.items.length) { st.view = 'none'; return draw(); }
      const s = S();
      st.items = r.items.map(x => { const food = aiMatch(s, x); return { n: x.name, food, g: x.grams || 100, g0: x.grams || 100, kcal: x.kcal, protein: x.protein, carbs: x.carbs, fat: x.fat, confidence: x.confidence, note: x.note }; });
      st.view = 'edit'; haptic(12); draw();
    } catch (e) {
      if (!sh.el.isConnected) return;
      st.errCode = e.code;
      if (e.code === 'aborted') { st.err = null; st.view = back === 'edit' ? 'edit' : 'input'; }
      else { st.err = AI.errText(e) + (['offline', 'network', 'rate', 'overloaded', 'server', 'timeout'].includes(e.code) && !fix ? ' You can also match it from the food list.' : ''); st.view = back === 'edit' ? 'edit' : 'input'; }
      st.items = prevItems; st.assumptions = prevAss; draw();
    } finally { st.ctrl = null; }
  }
  function add() {
    const list = st.items.filter(it => it.manual ? macros(it).k > 0 || macros(it).p > 0 : it.g > 0);
    if (!list.length) return toast(st.items.some(x => x.manual) ? 'Enter the calories for at least one item' : 'Enter the grams for at least one item');
    const note = st.text.trim().slice(0, 300), est = st.mode === 'ai' ? 1 : 0, dg = gid();
    const entries = list.map(it => {
      const v = macros(it), base = { m: st.m, n: (it.n || 'Food').slice(0, 60), ...v, note, dg };
      if (it.manual) return { ...base, fid: null, q: 1, u: '', g: 1, est: 1 };
      return it.food ? { ...base, fid: it.food.id, q: Math.round(it.g), u: it.food.ml ? 'ml' : 'g', g: 1, ...(est ? { est } : {}) } : { ...base, fid: null, q: Math.round(it.g), u: 'g', g: 1, est: 1 };
    });
    if (replace) mutate(T => { const f = F(T); if (f.log[d]) f.log[d] = f.log[d].filter(e => e.dg !== replace); syncDay(T, d); });
    addEntries(d, entries); saveDesc(note, st.m, entries); haptic(20);
    const t = entries.reduce((a, e) => a + e.k, 0);
    toast(`${replace ? 'Updated' : 'Added'} ${entries.length} item${entries.length === 1 ? '' : 's'} ${replace ? 'in' : 'to'} ${MEAL[st.m]} · ${fmtK(t)} kcal`);
    sh.close(); render(); onAdded?.(entries);
  }

  box.addEventListener('input', e => {
    const tg = e.target;
    if (tg.id === 'dm-ta') { st.text = tg.value.slice(0, MAXLEN); st.err = null; if (!st.mTouched) { const mm = mealFromText(st.text); if (mm && mm !== st.m) setMeal(mm); } return syncButtons(); }
    if (tg.id === 'dm-fix') { st.fix = tg.value; return; }
    const row = tg.closest('.sn-item'); if (!row) return; const i = +row.dataset.i, it = st.items[i]; if (!it) return;
    const val = () => Math.max(0, parseFloat(String(tg.value).replace(',', '.')) || 0);
    if (tg.dataset.e === 'g') { it.g = Math.min(3000, val()); refreshRow(i); }
    else if (tg.dataset.e === 'k') { it.k = Math.min(5000, val()); refreshTotals(); }
    else if (tg.dataset.e === 'p') { it.p = Math.min(400, val()); refreshTotals(); }
    else if (tg.dataset.e === 'name') { it.n = tg.value.trim() || it.n; }
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'dm-fix') { e.preventDefault(); $('[data-x=refine]', box)?.click(); }
    if (e.key === 'Enter' && e.target.id === 'dm-ta' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('.dm-go', box)?.click(); }
  });
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-x]'); if (!b || b.disabled) return;
    const x = b.dataset.x, i = +b.dataset.i;
    if (x === 'close') return sh.close();
    if (x === 'setup') { sh.close(); return go('/coach'); }
    if (x === 'meal') { st.mTouched = true; return setMeal(b.dataset.m); }
    if (x === 'est') { if (!st.text.trim()) return; return runAI(); }
    if (x === 'local') { if (!st.text.trim()) return; return runLocal(); }
    if (x === 'refine') { const f = ($('#dm-fix', box)?.value || '').trim(); if (!f) { toast('Type what to change first'); $('#dm-fix', box)?.focus(); return; } st.fix = f; return runAI(f); }
    if (x === 'cancel') { st.ctrl?.abort(); return; }
    if (x === 'back') { st.view = 'input'; st.err = null; return draw(); }
    if (x === 'rm') { st.items.splice(i, 1); haptic(6); return draw(); }
    if (x === 'additem') { st.items.push({ manual: true, n: '', k: '', p: '', confidence: 'low' }); draw(); const rows = box.querySelectorAll('.dm-man'); rows[rows.length - 1]?.querySelector('[data-e=name]')?.focus(); return; }
    if (x === 'inc' || x === 'dec') { const it = st.items[i], step = it.g >= 100 ? 25 : 10; it.g = Math.max(0, Math.round(it.g + (x === 'inc' ? step : -step))); const inp = $(`.sn-item[data-i="${i}"] [data-e=g]`, box); if (inp) inp.value = it.g; return refreshRow(i); }
    if (x === 'add') return add();
    if (x === 'reuse') { const r = descs(S())[i]; if (!r) return; st.text = r.t; if (!st.mTouched) st.m = r.m || st.m; st.note = 'Same as last time — adjust anything that changed.'; st.assumptions = []; st.items = fromEntries(r.items); st.mode = r.items.some(e => e.est) ? 'ai' : 'local'; st.view = 'edit'; return draw(); }
    if (x === 'relog') { const es = relog(d, i, st.m); if (!es) return; haptic(20); toast(`Added again to ${MEAL[st.m]} · ${fmtK(es.reduce((a, e2) => a + e2.k, 0))} kcal`); sh.close(); render(); onAdded?.(es); return; }
  });
  draw();
  if (auto && st.text.trim()) { if (key()) runAI(); else runLocal(); }
  return sh;
}
