// Unit helpers & nutrition maths. All internal data is metric (kg, cm).
export const KG_PER_LB = 0.45359237;
export const kgToLb = kg => kg / KG_PER_LB;
export const lbToKg = lb => lb * KG_PER_LB;
export const roundTo = (v, step) => Math.round(v / step) * step;
export const dispW = (kg, units, dp = 1) => {
  if (kg == null || isNaN(kg)) return '–';
  const v = units === 'lb' ? kgToLb(kg) : kg;
  return (Math.round(v * Math.pow(10, dp)) / Math.pow(10, dp)).toString();
};
export const parseW = (v, units) => units === 'lb' ? lbToKg(+v) : +v;
export const uW = units => units === 'lb' ? 'lb' : 'kg';
export const bmi = (kg, cm) => kg / Math.pow(cm / 100, 2);
export const bmiLabel = b => b < 18.5 ? 'Underweight' : b < 25 ? 'Healthy range' : b < 30 ? 'Overweight' : b < 35 ? 'Obese (class I)' : 'Obese (class II+)';
export const ageFrom = dob => { const d = new Date(dob), n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a; };

// Mifflin-St Jeor
export function bmr(p, kg = p.weightKg) {
  const base = 10 * kg + 6.25 * p.heightCm - 5 * p.age;
  return base + (p.sex === 'male' ? 5 : -161);
}
export const ACTIVITY = { low: 1.3, light: 1.45, moderate: 1.6 };
export const ACTIVITY_LABEL = { low: 'Mostly seated (desk job, little walking)', light: 'On my feet some of the day', moderate: 'Active job / lots of walking' };

export function targets(p, kg, phase, adjust = 0) {
  const tdee = bmr(p, kg) * (ACTIVITY[p.activity] || 1.45);
  const b = bmi(kg, p.heightCm);
  let kcal, rate = 0;
  if (phase === 'build') {
    kcal = tdee * 1.08;
  } else if (phase === 'maint') { // diet break / post-diet bridge: maintenance calories, no running adjustment
    kcal = tdee; adjust = 0;
  } else {
    const pct = b >= 30 ? 0.008 : b >= 25 ? 0.006 : 0.005;
    rate = pct * kg;
    const deficit = Math.min(rate * 7700 / 7, tdee * 0.25);
    kcal = tdee - deficit;
  }
  kcal += adjust;
  const floor = p.sex === 'male' ? 1500 : 1200;
  kcal = Math.max(floor, kcal);
  const ref = phase === 'build' ? kg : Math.min(kg, Math.max(p.goalKg || kg, kg * 0.85) * 1.1);
  const protein = Math.round(Math.min(2.0, 1.8) * ref / 5) * 5;
  const fat = Math.round(kcal * 0.27 / 9 / 5) * 5;
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4 / 5) * 5);
  return {
    tdee: Math.round(tdee), kcal: Math.round(kcal / 10) * 10, protein, fat, carbs,
    waterL: Math.round((kg * 0.033) * 4) / 4 + 0.5,
    steps: b >= 30 ? 6000 : 8000,
    ratePerWeekKg: rate,
  };
}

// Targets for the app state: honours an active diet break / maintenance bridge (s.maint = { from, until, why }).
export const curPhase = (s, today = dayKey()) => (s.maint && s.maint.until >= today ? 'maint' : s.plan?.phase || 'cut');
export const stateTargets = (s, kg, today = dayKey()) => targets(s.profile, kg, curPhase(s, today), s.calAdjust || 0);

export const e1rm = (w, r) => r <= 1 ? w : w * (1 + r / 30);
// 'YYYY-MM-DD' keys are local calendar days: new Date('2026-12-12') would parse as UTC midnight and show the previous day west of UTC.
export const fmtDate = (d, o = { month: 'short', day: 'numeric' }) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? parseKey(d) : new Date(d)).toLocaleDateString(undefined, o);
export const dayKey = (d = new Date()) => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
export const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return dayKey(new Date(y, m - 1, d + n)); };
export const parseKey = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const diffDays = (a, b) => Math.round((parseKey(a) - parseKey(b)) / 864e5);
export const dow = key => (parseKey(key).getDay() + 6) % 7; // Mon=0
export const mmss = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
