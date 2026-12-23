// How the ads are run: one goal instead of settings. The goal decides how much of the price stays with the seller (the
// ceiling of the bid) and which bid the autobid looks for under that ceiling. A product may have a goal of its own.
const KEY = 'hisob.admode', TARGET = 'hisob.adtarget';
export const MODES = {
  profit: { t: 'Больше прибыли', keep: 10, text: 'Ставка, при которой на руках остаётся больше всего. Не меньше 10% цены с каждой продажи.' },
  sales: { t: 'Больше продаж', keep: 3, text: 'Как можно больше показов. Вам остаётся не меньше 3% цены с каждой продажи.' },
  clear: { t: 'Распродать остаток', keep: 0, text: 'Как можно больше показов, пока товар не кончится. Продажа может выйти в ноль, но не в минус.' },
  own: { t: 'Свои числа', keep: null, text: 'Вы сами задаёте, сколько оставлять себе и какую долю показов держать.' },
};
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? { all: v.all, p: v.p && typeof v.p === 'object' ? v.p : {} } : { p: {} }; } catch { return { p: {} }; } };
const typed = () => { const raw = localStorage.getItem(TARGET), v = Number(raw); return raw !== null && v >= 0 && v <= 90 ? v : null; };
// a percent typed before the goals appeared stays in force
export const shopMode = () => { const m = load().all; return MODES[m] ? m : typed() !== null ? 'own' : 'profit'; };
export const ownMode = pid => { const m = load().p[String(pid)]; return MODES[m] ? m : null; };
export const adMode = pid => (pid !== undefined && pid !== null && ownMode(pid)) || shopMode();
export function setMode(mode, pid = null) {
  const s = load(); if (pid === null) s.all = mode; else if (MODES[mode]) s.p[String(pid)] = mode; else delete s.p[String(pid)];
  localStorage.setItem(KEY, JSON.stringify(s));
}
// how many percent of the price the seller keeps after ads
export const adTarget = pid => { const k = MODES[adMode(pid)].keep; return k === null ? typed() ?? 10 : k; };
export const setAdTarget = v => localStorage.setItem(TARGET, String(v));
export const rulesKey = () => `${localStorage.getItem(KEY)}|${localStorage.getItem(TARGET)}`; // for memos: the figures depend on the goals
