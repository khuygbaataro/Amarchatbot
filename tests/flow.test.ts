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

/** Дэлгэц дээрх 1–4 товчоор хариулна; дэмжлэг гарвал үргэлжлүүлнэ. */
async function run(picks: string, d = deps()) {
  let out = await tap('CONSENT', d);
  const seen: OutMessage[][] = [out];
  let pauses = 0;
  for (const p of picks) {
    out = await tap(button(out.at(-1), p), d);
    seen.push(out);
    if (out[0]?.text === texts.support) {
      pauses += 1;
      out = await tap(button(out[0], 'Үргэлжлүүлэх'), d);
      seen.push(out);
    }
  }
  return { out, seen, pauses };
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
  it('мэндчилгээ → зөвшөөрөл → 10 асуулт → үр дүн → апп', async () => {
    const hi = await type('Сайн байна уу');
    expect(hi).toHaveLength(1);
    expect(all(hi)).not.toMatch(/AI|1800|18-аас/);
    expect(button(hi[0], 'Тест эхлэх')).toBe('START');
    const consent = await tap('START');
    expect(consent).toHaveLength(1);
    expect(consent[0]?.text).toBe(DEFAULT_CONFIG.phrases.testIntro);
    expect(button(consent.at(-1), texts.buttons.agree)).toBe('CONSENT');
    const { out, seen, pauses } = await run('4143114114');
    expect(pauses).toBe(0);
    ITEMS.forEach((q, i) => {
      const m = seen[i]?.[0];
      expect(m?.text).toContain(`${i + 1}/10`);
      expect(m?.text).toContain(q);
      for (const o of OPTIONS) expect(m?.text).toContain(`${o.shown} – ${o.text}`);
      expect(m?.replies?.map((r) => r.title)).toEqual(['1', '2', '3', '4']);
    });
    expect(all(out)).toMatch(/39 \/ 40/);
    expect(all(out)).toContain('онош биш');
    expect(out).toHaveLength(1);
    const app = await tap(button(out[0], 'Апп нээх'));
    const why = await tap(button(out[0], texts.buttons.explain));
    expect(all(why)).toContain(scoreAnswers('3032003003').text); // сэтгэл зүйчийн тайлбар үг үсгээрээ
    const urls = app.flatMap((m) => m.buttons ?? []).flatMap((b) => (b.kind === 'url' ? [b.url] : []));
    expect(urls).toEqual(['https://aiasia.vercel.app/']); // оноо холбоост орохгүй
  });
  it('6, 9-р асуултад 4 → шууд зогсож дэмжлэг, үр дүнд апп урихгүй', async () => {
    const { out, seen, pauses } = await run('4444444444');
    expect(pauses).toBe(2);
    expect(seen.filter((s) => s[0]?.text === texts.support).every((s) => s[0]?.text.includes('1800-2000'))).toBe(true);
    expect(all(out)).toContain('25 / 40');
    expect(all(out)).toContain('1800-2000');
    expect(out[0]?.replies?.map((r) => r.title)).toEqual([texts.buttons.explain, texts.buttons.again]);
    expect((await tap('FINISH')).at(0)?.text).toContain('1800-2000');
  });
  it('6-д 3 бол зогсохгүй', async () => expect((await run('4443')).pauses).toBe(0));
  it('эвдэрсэн, танихгүй товч → дахин эхлүүлэх', async () => {
    for (const p of ['', 'T|1|9', 'T|2|333', 'T|1|33333333333', 'G|1|', 'F|0|none||', '{"a":1}', 'x'.repeat(5000)]) {
      const [m] = await tap(p);
      expect([p, m?.text]).toEqual([p, texts.expired]);
      expect(button(m, 'Тест эхлэх')).toBe('START');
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
    expect(button(off, 'Тест эхлэх')).toBe('START');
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
      expect([t, (await type(t, no))[0]?.text]).toEqual([t, DEFAULT_CONFIG.phrases.testIntro]);
    for (const t of ['тест өгөхгүй', 'test ugmuurgui baina', 'тест өгсөн чинь оноо бага гарлаа', 'test ugsun', 'шинээр ажилд ороод ядарч байна', 'маргааш шалгалттай, стресстэй байна'])
      expect([t, (await type(t, no))[0]?.text]).toEqual([t, 'Ойлголоо.']);
    expect((await type('тийм', deps({ ai: async () => ({ kind: 'reply', text: 'За.', test: true }) })))[0]?.text).toBe(DEFAULT_CONFIG.phrases.testIntro);
  });
  it('AI аппыг санал болговол товчтой нь; чатад OpenAI-ийн тухай бичихгүй', async () => {
    const reply = (app: boolean) => deps({ ai: async () => ({ kind: 'reply', text: 'Ойлголоо.', app }) });
    expect(await type('Ядраад байна', reply(true))).toMatchObject([{ text: 'Ойлголоо.', buttons: [{ kind: 'url' }] }]);
    expect(await type('Ядраад байна', reply(false))).toEqual([{ text: 'Ойлголоо.' }]);
    expect(JSON.stringify(texts)).not.toMatch(/openai/i);
  });
  it('асуумж: салаалах, холбоос, шинэчлэгдсэн хувилбар', async () => {
    const d = deps({ config: { ...DEFAULT_CONFIG, forms: [form()] }, version: 3 });
    const first = await tap(button((await type('юу байна', d))[0], 'Нойр'), d);
    expect((await tap(button(first[0], 'Сайн'), d))[0]?.text).toBe('Сайхан байна.');
    const second = await tap(button(first[0], 'Муу'), d);
    expect((await tap(button(second[0], 'Утас'), d))[0]?.buttons?.[0]).toMatchObject({ kind: 'url' });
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
