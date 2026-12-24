import { describe, expect, it, vi } from 'vitest';
import texts from '../content/bot.json';
import type { AiVerdict } from '../src/ai';
import { phraseLimit, validateBotConfig } from '../src/config';
import { respond } from '../src/flow';
import type { FlowDeps, Input } from '../src/flow';
import { DEFAULT_CONFIG } from '../src/liveConfig';
import type { OutMessage } from '../src/messages';
import { toMessenger } from '../src/messenger';
import { ITEMS, OPTIONS, scoreAnswers } from '../src/rosenberg';
import { form } from './config.test';

const deps = (over: Partial<FlowDeps> = {}): FlowDeps => ({ config: DEFAULT_CONFIG, version: 0, ai: null, ...over });
const tap = (payload: string, d = deps()) => respond({ type: 'payload', payload } as Input, d);
const type = (text: string, d = deps()) => respond({ type: 'text', text }, d);
const button = (m: OutMessage | undefined, title: string) => {
  const p = m?.replies?.find((r) => r.title === title)?.payload;
  if (!p) throw new Error(`no ${title}`);
  return p;
};
const all = (ms: OutMessage[]) => ms.map((m) => m.text).join('\n');

/** Дэлгэц дээрх 1–4 товчоор хариулна. */
async function run(picks: string, d = deps()) {
  let out = await tap('START', d);
  const seen: OutMessage[][] = [out];
  for (const p of picks) {
    out = await tap(button(out.at(-1), p), d);
    seen.push(out);
  }
  return { out, seen };
}

describe('оноо', () => {
  it('мэдэгдэж буй хариултууд', () => {
    expect(scoreAnswers('3333333333')).toMatchObject({ raw: 15, score: 25 });
    expect(scoreAnswers('0000000000')).toMatchObject({ raw: 15, score: 25 });
    expect(scoreAnswers('3033003003')).toMatchObject({ raw: 30, score: 40 });
    expect(scoreAnswers('0300330330')).toMatchObject({ raw: 0, score: 10 });
  });
  it('түвшний хил 14/15, 25/26', () => {
    const at = (raw: number) => {
      // Хамгийн өндөр хариултаас оноог нэг нэгээр хасна.
      const best = [...'3033003003'].map(Number);
      const rev = new Set([1, 4, 5, 7, 8]);
      let cut = 30 - raw;
      for (let i = 0; i < 10; i += 1) for (let k = 0; k < 3 && cut > 0; k += 1, cut -= 1) best[i] = (best[i] ?? 0) + (rev.has(i) ? 1 : -1);
      const r = scoreAnswers(best.join(''));
      expect(r.raw).toBe(raw);
      return r.label;
    };
    expect(at(14)).toBe('Өөрийн үнэлэмж бага');
    expect(at(15)).toBe('Өөрийн үнэлэмж дунд (хэвийн)');
    expect(at(25)).toBe('Өөрийн үнэлэмж дунд (хэвийн)');
    expect(at(26)).toBe('Өөрийн үнэлэмж өндөр');
  });
  it('дутуу хариулт тооцохгүй', () => expect(() => scoreAnswers('333')).toThrow());
});

describe('тестийн урсгал', () => {
  it('мэндчилгээ → шууд 1-р асуулт → 10 асуулт → үр дүн; товч зөвхөн 1–4', async () => {
    const hi = await type('Сайн байна уу');
    expect(hi).toEqual([{ text: DEFAULT_CONFIG.phrases.greeting }]);
    const { out, seen } = await run('4143114114');
    expect(seen).toHaveLength(11);
    ITEMS.forEach((q, i) => {
      expect(seen[i]).toHaveLength(i === 0 ? 2 : 1);
      const m = seen[i]?.at(-1);
      expect(m?.text).toContain(`${i + 1}/10`);
      expect(m?.text).toContain(q);
      for (const o of OPTIONS) expect(m?.text).toContain(`${o.shown} – ${o.text}`);
      expect(m?.replies?.map((r) => r.title)).toEqual(['1', '2', '3', '4']);
    });
    // Эхлэхийн өмнө нэг удаа: юунд тустай, дараа нь юу болох, төлбөргүй.
    expect(seen[0]?.[0]).toEqual({ text: DEFAULT_CONFIG.phrases.testIntro });
    expect(DEFAULT_CONFIG.phrases.testIntro).toMatch(/тусална[^]*дүнгээ[^]*төлбөргүй/);
    expect(out).toHaveLength(1);
    expect(all(out)).toMatch(/39 \/ 40/);
    expect(all(out)).toContain('онош биш');
    expect(all(out).endsWith(DEFAULT_CONFIG.phrases.afterResult)).toBe(true);
    expect(out[0]?.replies ?? out[0]?.buttons).toBeUndefined();
  });
  it('дундаж, өндөр дүнд тест тасалдахгүй, утас гарахгүй; бага дүн + 6, 9-д 4 бол нэг удаа', async () => {
    const mid = await run('4444444444');
    expect(mid.seen).toHaveLength(11);
    expect(all(mid.out)).toContain('25 / 40');
    expect(mid.seen.map(all).join()).not.toContain('1800');
    expect(all((await run('1411441441')).out)).toMatch(/1800-2000/);
    expect(all((await run('1411431431')).out)).not.toContain('1800');
  });
  it('үр дүн → тийм → тайлбар, аппыг асууна (холбоосгүй) → ok → хэрхэн орох', async () => {
    const answers = '3333333333';
    const ai = async (): Promise<AiVerdict> => ({ kind: 'reply', text: 'Ойлголоо.' });
    const d = deps({ test: { answers, ask: 'explain' }, ai });
    for (const t of ['тийм', 'Тэгээрэй', 'za', 'tiim ee', 'тайлбарлаад өгөөч']) {
      const out = await type(t, d);
      expect([t, out]).toEqual([t, [{ text: scoreAnswers(answers).text }, { text: DEFAULT_CONFIG.phrases.appInvite }]]);
      expect(JSON.stringify(out)).not.toMatch(/1800|https?:/);
    }
    expect(await type('үгүй', d)).toEqual([{ text: DEFAULT_CONFIG.phrases.appInvite }]);
    for (const t of ['тайлбар хэрэггүй ээ, ядарч байна', 'Ажлаасаа ядарсан', 'tmu', 'tiimuu']) expect([t, (await type(t, d))[0]?.text]).toEqual([t, 'Ойлголоо.']);
    const asked = deps({ test: { answers, ask: 'app', invited: true }, ai });
    for (const t of ['ok', 'за', 'тэгье', 'явуулаарай', 'ywuulaarai', 'үзье']) {
      const out = await type(t, asked);
      expect([t, out.length, out[0]?.text.includes('https://aiasia.vercel.app/')]).toEqual([t, 1, true]);
    }
    for (const t of ['үгүй', 'tiimuu gesen ymaa', '22/40 gej baina shde']) expect(await type(t, asked)).toEqual([{ text: 'Ойлголоо.' }]);
    expect(await type('амиа хорлохыг хүсэж байна', asked)).toEqual([{ text: texts.crisis }]);
  });
  it('админ асуултгүй бичсэн ч үзэх эсэхийг асууна', async () => {
    const config = structuredClone(DEFAULT_CONFIG);
    config.phrases.appInvite = 'Апп үзээрэй.';
    expect((await type('үгүй', deps({ config, test: { answers: '3333333333', ask: 'explain' } })))[0]?.text).toBe(`Апп үзээрэй.\n\n${texts.appAsk}`);
  });
  it('товчны оронд тоо бичсэн ч тест үргэлжилнэ', async () => {
    expect((await type('4', deps({ test: { answers: '33' } })))[0]?.text).toContain('4/10');
  });
  it('эвдэрсэн, танихгүй товч → дахин эхлүүлэх', async () => {
    for (const p of ['', 'T|1|9', 'T|2|333', 'T|1|33333333333', 'G|1|', 'F|0|none||', '{"a":1}', 'x'.repeat(5000)]) {
      const [m] = await tap(p);
      expect([p, m?.text]).toEqual([p, texts.expired]);
      expect(m?.replies).toBeUndefined();
    }
  });
  it('зураг, стикер, тестийн дундуур бичсэн тоо', async () => {
    expect((await respond({ type: 'attachment' }, deps()))[0]?.text).toBe(texts.attachment);
    expect((await type('4'))[0]?.text).toBe(texts.typedAnswer);
  });
});

describe('аюулын дохио', () => {
  it('кирилл, латин хоёуланд нь AI дуудахгүй, тест, апп санал болгохгүй', async () => {
    const ai = vi.fn(async (): Promise<AiVerdict> => ({ kind: 'reply', text: 'x' }));
    for (const t of ['Амиа хорлохыг хүсэж байна', 'amia horlohiig husej bna', 'Сайн уу, амиа хорлох', 'амьдармааргүй байна']) {
      const out = await type(t, deps({ ai }));
      expect([t, out]).toEqual([t, [{ text: texts.crisis }]]);
    }
    expect(ai).not.toHaveBeenCalled();
    expect(texts.crisis).toContain('1800-2000');
  });
  it('загвар эргэлзвэл мөн тусламж', async () => {
    expect(await type('Хэцүү байна', deps({ ai: async () => ({ kind: 'concern' }) }))).toEqual([{ text: texts.crisis }]);
  });
});

describe('чөлөөт яриа, асуумж', () => {
  it('AI-гийн хариу, алдаа, унтраалга', async () => {
    expect((await type('Ядраад байна', deps({ ai: async () => ({ kind: 'reply', text: 'Ойлголоо.' }) })))[0]?.text).toBe('Ойлголоо.');
    expect((await type('Ядраад байна', deps({ ai: async () => ({ kind: 'fallback' }) })))[0]?.text).toBe(texts.aiFallback);
    const off = (await type('Ядраад байна'))[0];
    expect(off?.text).toBe(DEFAULT_CONFIG.phrases.notUnderstood);
    expect(off?.replies).toBeUndefined();
  });
  it('шинээр эхлэх үг → зөвхөн админы мэндчилгээ', async () => {
    for (const t of ['reset', 'Reset!', 'shineer ehley ee', 'шинээр эхэлье', 'эхнээс нь эхэлье', 'дахин эхлэх', 'mendchilgeegee ywuulaarai', 'mendchilgeegee ywuulaarai ehnees n ehley bi shine hun shu', 'ehnees n ehley']) {
      const out = await type(t);
      expect([t, out.map((m) => m.text)]).toEqual([t, [DEFAULT_CONFIG.phrases.greeting]]);
    }
  });
  it('тест хүсвэл шууд эхлүүлнэ, татгалзсан, оноо асуусан бол үгүй', async () => {
    const no = deps({ ai: async () => ({ kind: 'reply', text: 'Ойлголоо.' }) });
    for (const t of ['test baina uu', 'test ugmuur baina', 'тест өгмөөр байна', 'Тест бөглөе', 'test ehluuley', 'тест'])
      expect([t, (await type(t, no))[1]?.text.includes(`1/10`)]).toEqual([t, true]);
    for (const t of ['тест өгөхгүй', 'test ugmuurgui baina', 'тест өгсөн чинь оноо бага гарлаа', 'test ugsun', 'шинээр ажилд ороод ядарч байна', 'маргааш шалгалттай, стресстэй байна'])
      expect([t, (await type(t, no))[0]?.text]).toEqual([t, 'Ойлголоо.']);
    expect((await type('тийм', deps({ ai: async () => ({ kind: 'reply', text: 'За.', test: true }) })))[1]?.text).toContain('1/10');
  });
  it('AI аппыг санал зөвшөөрснийг таньвал заавар, холбоос; чатад OpenAI-ийн тухай бичихгүй', async () => {
    const reply = (app: boolean) => deps({ ai: async () => ({ kind: 'reply', text: 'Ойлголоо.', app }) });
    expect(await type('Ядраад байна', reply(true))).toEqual([{ text: texts.appHow.replace('{url}', 'https://aiasia.vercel.app/') }]);
    expect(await type('Ядраад байна', reply(false))).toEqual([{ text: 'Ойлголоо.' }]);
    expect(JSON.stringify(texts)).not.toMatch(/openai/i);
  });
  it('асуумж: салаалах, холбоос, шинэчлэгдсэн хувилбар', async () => {
    const d = deps({ config: { ...DEFAULT_CONFIG, forms: [{ ...form(), place: 'both' }] }, version: 3 });
    const first = await tap(button((await type('сайн уу', d))[0], 'Нойр'), d);
    expect((await tap(button(first[0], 'Сайн'), d))[0]?.text).toBe('Сайхан байна.');
    const second = await tap(button(first[0], 'Муу'), d);
    expect((await tap(button(second[0], 'Утас'), d))[0]?.text).toContain('https://');
    expect((await tap(button(second[0], 'Бодол'), d))[0]?.text).toBe(texts.formEnd);
    expect((await tap(button(first[0], 'Муу'), { ...d, version: 4 }))[0]?.text).toBe(texts.expired);
    const { out } = await run('4143114114', d);
    expect(button(out.at(-1), 'Нойр')).toBeTruthy();
  });
});

describe('Messenger-ийн хязгаар', () => {
  it('хамгийн том тохиргоотой ч бүх зурвас багтана', async () => {
    const long = (n: number) => 'а'.repeat(n);
    const config = structuredClone(DEFAULT_CONFIG);
    for (const k of Object.keys(config.phrases) as (keyof typeof config.phrases)[]) config.phrases[k] = long(phraseLimit(k));
    config.links.push({ id: 'l1', name: long(60), button: long(20), url: 'https://a.mn', place: 'start' }, { id: 'l2', name: long(60), button: long(20), url: 'https://a.mn', place: 'afterResult' });
    config.forms = [1, 2, 3, 4, 5].map((i) => ({ ...form(), id: `f${i}-${'x'.repeat(37)}` }));
    expect(validateBotConfig(config, () => false)).toEqual([]);
    const d = deps({ config, version: 999_999_999, ai: async () => ({ kind: 'reply', text: long(700) }) });
    const groups = [...(await run('4444444444', d)).seen, ...(await run('4143114114', d)).seen, await type('сайн уу', d), await type('юу', d), await tap('START', d), await tap('APP', d), await tap('x', d), await tap('DECLINE', d), await tap('TALK', d), await tap('E|1|3033003003', d)];
    for (const m of groups.flat()) {
      expect(m.text.length).toBeLessThanOrEqual(m.buttons ? 640 : 2000);
      expect(m.buttons?.length ?? 1).toBeLessThanOrEqual(3);
      expect(m.replies?.length ?? 1).toBeLessThanOrEqual(13);
      for (const b of [...(m.buttons ?? []), ...(m.replies ?? [])]) {
        expect(b.title.length).toBeLessThanOrEqual(20);
        if ('payload' in b) expect(b.payload.length).toBeLessThanOrEqual(1000);
      }
      expect(JSON.stringify(toMessenger(m))).not.toContain('undefined');
    }
  });
});
