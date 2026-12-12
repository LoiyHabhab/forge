// Generates a trainer/physio review sheet of every exercise: node dev/gen-review.mjs > dev/EXERCISE_REVIEW.md
import { EXERCISES, EX } from '../js/exercises.js';
const L = [];
L.push('# Forge — exercise content review sheet', '',
  'For a qualified trainer / physiotherapist. The app is aimed at a complete gym beginner whose first goal is gradual fat loss, then muscle gain. Please mark each exercise ✅ OK, ✏️ change (write the correction), or ❌ remove, and answer the general questions at the end.', '',
  '## What to check', '- Setup steps and machine adjustments are correct and safe', '- Cues and common mistakes are accurate and beginner-friendly', '- Muscles listed are right; tempo is sensible (lower · pause · lift, in seconds)',
  '- Starting load: fraction of body weight × (female 0.7) × (beginner 0.85) for the first session — is it a safe, easy first load?', '- Injury tags (`avoid`) are conservative enough; "if it hurts" advice and the safer alternative are appropriate', '');
const pat = { squat: 'Squat', hinge: 'Hip hinge', hpush: 'Horizontal push', vpush: 'Vertical push', hpull: 'Horizontal pull', vpull: 'Vertical pull', lunge: 'Lunge', core: 'Core', cardio: 'Cardio', iso: 'Isolation' };
EXERCISES.forEach((e, i) => {
  L.push(`### ${i + 1}. ${e.name}  \`${e.id}\``, '',
    `- **Review:** ☐ OK  ☐ change  ☐ remove`,
    `- **Primary muscle:** ${e.muscle}${e.sec?.length ? ' · secondary: ' + e.sec.join(', ') : ''}`,
    `- **Equipment:** ${e.equip} · **pattern:** ${pat[e.pattern] || e.pattern} · **level:** ${e.level}`,
    `- **Starting load factor:** ${e.start ?? '–'} × body weight · **load step:** ${e.inc ?? '–'} · **tempo:** ${e.tempo || '–'} · **type:** ${e.kind}`,
    `- **Avoid with (injury tags):** ${e.avoid?.length ? e.avoid.join(', ') : 'none'}`,
    `- **Why:** ${e.why || ''}`, `- **Feel it:** ${e.feel || ''}`, `- **Breathing:** ${e.breath || ''}`,
    `- **If it hurts:** ${e.hurt || ''}${e.regress && EX[e.regress] ? ` → safer alternative: ${EX[e.regress].name}` : ''}`,
    '**Setup**', ...(e.setup || []).map((s, k) => `${k + 1}. ${s}`), '', '**Cues**', ...(e.cues || []).map(s => `- ${s}`), '', '**Common mistakes**', ...(e.mistakes || []).map(s => `- ${s}`),
    e.alt?.length ? `\n**Swap alternatives:** ${e.alt.map(a => EX[a]?.name || a).join(', ')}` : '', '', '**Reviewer notes:** ', '', '---', '');
});
L.push('## General questions', '1. Are the first-session starting loads safe and easy enough for a true beginner (male and female)?', '2. Is the weekly structure sensible (2–4 full-body days during fat loss, plus 2–3 low-impact cardio days; deload every 6th week)?', '3. Are the progression rules reasonable (add weight only after hitting the top of the rep range on every set)?', '4. Anything dangerous, missing, or misleading? Any exercise you would not give a beginner?', '5. Warm-up and cool-down routines (in the Gym 101 guide) — correct and sufficient?');
console.log(L.join('\n'));
