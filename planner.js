'use strict';
/* Distribui os assuntos nos horários livres. Regras fixas (sem IA), por isso previsíveis:
   respeita o tempo de cada turno, limita matérias por dia e agenda revisões 1, 7 e 30 dias depois. */
const MAX_SESSION = 60;
const MIN_SESSION = 20;
const REVIEW_MIN = 20;
const REVIEWS = [[1, '24h'], [7, '7d'], [30, '30d']];

const toDate = s => new Date(s + 'T12:00:00Z');
const toIso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
const weekday = s => (toDate(s).getUTCDay() + 6) % 7; // 0 = segunda
const mondayOf = s => addDays(s, -weekday(s));

/* Intercala as disciplinas, mantendo a ordem lógica dos assuntos de cada uma. */
function queueOf(subjects) {
  const lists = subjects.map(s => s.topics.map(t => {
    const total = Math.min(600, Math.max(MIN_SESSION, Math.round(t.minutes) || MAX_SESSION));
    return { subject: s.name, topic: t.name, left: total, total, part: 0 };
  }));
  const out = [];
  for (let i = 0; lists.some(l => l[i]); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

/**
 * availability: [{ day: 0..6, shift: 0..2, minutes }]
 * existing: sessões já marcadas [{ date, shift, min, subject }] (ocupam tempo)
 */
function distribute({ subjects, startDate, weeks, availability, maxSubjectsPerDay = 3, existing = [] }) {
  const end = addDays(mondayOf(startDate), weeks * 7 - 1);
  const days = [];
  for (let date = startDate; date <= end; date = addDays(date, 1)) {
    const day = weekday(date);
    const slots = availability.filter(a => a.day === day && a.minutes > 0).sort((a, b) => a.shift - b.shift)
      .map(a => ({
        shift: a.shift,
        free: a.minutes - existing.filter(e => e.date === date && e.shift === a.shift).reduce((n, e) => n + e.min, 0)
      }));
    days.push({ date, day, slots, subjects: new Set(existing.filter(e => e.date === date).map(e => e.subject)) });
  }

  const sessions = [];
  const queue = queueOf(subjects);
  const reviews = []; // { due, subject, topic, label }
  const fits = (d, subject) => d.subjects.has(subject) || d.subjects.size < maxSubjectsPerDay;
  const place = (d, slot, subject, topic, title, minutes, type) => {
    slot.free -= minutes;
    d.subjects.add(subject);
    sessions.push({ date: d.date, day: d.day, shift: slot.shift, subject, topic, title, minutes, type });
  };

  for (const d of days) {
    for (const slot of d.slots) {
      // 1) revisões vencidas primeiro
      for (let i = 0; i < reviews.length && slot.free >= REVIEW_MIN; i++) {
        const r = reviews[i];
        if (r.due > d.date || !fits(d, r.subject)) continue;
        place(d, slot, r.subject, r.topic, `Revisão ${r.label}: ${r.topic}`, REVIEW_MIN, 'revisao');
        reviews.splice(i--, 1);
      }
      // 2) conteúdo novo
      while (slot.free >= MIN_SESSION) {
        const item = queue.find(q => fits(d, q.subject));
        if (!item) break;
        let minutes = Math.min(item.left, MAX_SESSION, slot.free);
        // não deixa uma sobra menor que uma sessão
        if (item.left - minutes > 0 && item.left - minutes < MIN_SESSION) {
          minutes = item.left <= slot.free ? item.left : item.left - MIN_SESSION;
        }
        if (minutes < MIN_SESSION) break;
        item.part++;
        const split = item.part > 1 || minutes < item.left;
        place(d, slot, item.subject, item.topic, split ? `${item.topic} (parte ${item.part})` : item.topic, minutes, 'estudo');
        item.left -= minutes;
        if (item.left <= 0) {
          queue.splice(queue.indexOf(item), 1);
          for (const [n, label] of REVIEWS) reviews.push({ due: addDays(d.date, n), subject: item.subject, topic: item.topic, label });
        }
      }
    }
  }

  const warnings = [];
  if (queue.length) warnings.push(`Não couberam no período: ${queue.map(q => `${q.topic} (${q.subject})`).join(', ')}. Aumente as semanas ou os horários.`);
  const late = reviews.filter(r => r.due <= end).length;
  if (late) warnings.push(`${late} revisão(ões) do período ficaram sem horário.`);
  return { sessions, warnings };
}

module.exports = { distribute, addDays, mondayOf, weekday };
