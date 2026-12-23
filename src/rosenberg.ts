// Розенбергийн тест. Асуулт, хариулт, түвшний бичвэр source/rosenberg.json-оос үг үсгээр.
// Оноог AI биш, энэ тогтмол дүрэм тооцно.
import data from '../source/rosenberg.json';

export const ITEMS: readonly string[] = data.test.items;
export const COUNT = ITEMS.length;
/** Хэрэглэгчид 1–4 дарааллаар харагдана, дотоод утга 0–3. Тоо, утга нь эх тесттэй ижил, зөвхөн дараалал өөр. */
export const OPTIONS = data.test.options.map((o) => ({ v: o.v, shown: String(o.v + 1), text: o.t })).sort((a, b) => a.v - b.v);

const REVERSE = new Set(data.test.scoring.reverse);
/** Аппын түгжээтэй дүрэмтэй ижил: 6, 9-р асуултад «Бүрэн санал нийлж байна» (v = 3). */
const RISK_ITEMS: readonly number[] = [6, 9];

/** answers: асуултын дарааллаар 0–3 цифрүүд, жишээ "3021". */
export function isRisk(answers: string, n: number): boolean {
  return RISK_ITEMS.includes(n) && answers[n - 1] === '3';
}
export const anyRisk = (answers: string): boolean => RISK_ITEMS.some((n) => isRisk(answers, n));

export interface Result {
  /** 10–40, аппын дэлгэцтэй ижил. */
  score: number;
  raw: number;
  label: string;
  /** Хамгийн доод түвшин. */
  low: boolean;
  text: string;
}

/** AI-д өгөх түвшний тайлбар: сэтгэл зүйчийн бичвэр, 10–40 оноогоор. */
export const LEVELS_TEXT = data.result.levels.map((l) => `- ${l.min + COUNT}–${l.max + COUNT}: ${l.label}. ${l.text}`).join('\n');

export function scoreAnswers(answers: string): Result {
  if (!new RegExp(`^[0-3]{${COUNT}}$`).test(answers)) throw new Error('incomplete answers');
  const raw = [...answers].reduce((sum, d, i) => sum + (REVERSE.has(i + 1) ? 3 - Number(d) : Number(d)), 0);
  const level = data.result.levels.find((l) => raw >= l.min && raw <= l.max);
  if (!level) throw new Error('no level');
  return { raw, score: raw + COUNT, label: level.label, low: level.min === 0, text: level.text };
}
