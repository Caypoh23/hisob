// node tests/assistant/test_numcheck.mjs — the check of numbers in the assistant's answers (js/numcheck.js).
// The case it was made for: a product in ten variants, the assistant adds the rows itself and loses one. All figures are invented.
import { checkNumbers, figures } from '../../js/numcheck.js';
let ok = 0, bad = 0;
const is = (name, cond, info) => { if (cond) ok++; else { bad++; console.log('FAIL', name, JSON.stringify(info)); } };
const V = [['BLUE-S17', 21, 3, 1050000], ['BLUE-S18', 34, 4, 1700000], ['BLUE-S19', 37, 8, 1850000], ['BLUE-S20', 52, 5, 2600000], ['BLUE-S21', 24, 8, 1200000], ['RED-S17', 9, 1, 450000], ['RED-S18', 26, 5, 1300000], ['RED-S19', 61, 6, 3050000], ['RED-S20', 46, 6, 2300000], ['RED-S21', 41, 7, 2050000]];
const row = ([v, u, r, s], i) => ({ sku_id: String(9001 + i), вариант: v, продано_шт: u, возвраты_шт: r, выдано_шт: u + r, доля_возвратов_проц: Math.round(r / (u + r) * 1000) / 10, выручка: s });
const src = [{ период: '90 дней', с: '2026-09-26', по: '2026-12-24', итоги_по_товарам_все_варианты: [{ товар: 'Кольцо', всего_вариантов: 10, продано_шт: 351, выручка: 17550000, возвраты_шт: 53, выдано_шт: 404, доля_возвратов_проц: 13.1 }], товары: V.map(row), реклама: { ставка_проц: 12.4, расход: -204700 }, причины: ['Не подошёл размер — 17'] }];
const T = (t, o = {}) => checkNumbers(t, { sources: src, asked: 'Сколько продали колец за 90 дней?', labels: V.map(x => x[0]), ...o }).issues.map(x => x.kind + ':' + x.text);
const bads = (name, t, kind, o) => is(name, T(t, o).some(x => x.startsWith(kind)), T(t, o)), fine = (name, t, o) => is(name, !T(t, o).length, T(t, o));

bads('lost_variant', 'За 90 дней продано **327 шт** колец.', 'unknown:327');
bads('lost_variant_word', 'Ранее назвал 327 продаж, верно 351.', 'unknown:327');
bads('invented_price', 'Цена 71 325–88 600 сум.', 'unknown:71 325');
bads('share_of_sold', '- **BLUE-S21:** возвраты 25% (8 из 24)', 'ratio');
bads('share_before', 'доля 25% — 8 из 24 колец', 'ratio');
bads('neighbour', '- **BLUE-S20:** 61 шт', 'owner');
bads('draft', 'Лидер — RED-S18 (26 шт... нет, 52 шт у BLUE-S20).', 'draft');
bads('wrong_million', 'Выручка 18,9 млн сум', 'unknown');
bads('wrong_percent', 'Возвраты 17,2%', 'unknown');
bads('uzbek', "Jami 327 dona sotildi", 'unknown:327');
fine('total', 'За 90 дней (26.09–24.12) продано **351 шт** по 10 вариантам, выручка 17 550 000 сум.');
fine('rounded', 'Выручка около 17,6 млн сум, возвраты 13%, это 53 из 404 (13,1%).');
fine('rounded_thousands', 'Выручка 17 600 000 сум.');
fine('share_right', '- **BLUE-S21:** возвраты 25% (8 из 32)');
fine('list', V.map(([v, u, , s]) => `- **${v}:** ${u} шт, выручка ${s.toLocaleString('ru-RU')} сум`).join('\n'));
fine('difference_recounted', 'RED-S19 продали на 9 шт больше: 61 шт против 52 шт.');
fine('change_recounted', 'Стало 61 шт вместо 52 шт, это +17,3%.');
fine('per_piece_recounted', 'При 351 шт и 17 550 000 сум это 50 000 сум за штуку.');
fine('dates_sizes_periods', '1. С 26 сентября по 24 декабря 2026 размеры 17, 18 и 21 брали чаще. Топ-5 за 30 дней, обновлено в 13:15.');
fine('cause_in_text', 'Из-за размера вернули 17 шт.');
fine('minus', 'Реклама: −204 700 сум, ставка 12,4%.');
fine('asked_number', 'Цену 35 000 сум можно поставить.', { asked: 'а если 35 000?' });
fine('small_words', 'Есть 3 причины и 2 действия.');
fine('uzbek_ok', "Jami 351 dona sotildi, daromad 17 550 000 so'm.");
is('units', figures('351 шт, 6,3 млн сум, 25%, 1,5 п.п.').map(f => f.unit).join() === 'pcs,money,pct,pp', figures('351 шт, 6,3 млн сум, 25%, 1,5 п.п.'));
is('names_skipped', figures('MS-15, 20W, R21 и iPhone15').length === 0, figures('MS-15, 20W, R21 и iPhone15'));
console.log(`${ok} OK, ${bad} FAIL`); process.exit(bad ? 1 : 0);
