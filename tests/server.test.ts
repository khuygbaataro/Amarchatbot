import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import texts from '../content/bot.json';
import { instructions, readResponse, requestBody, safeReply } from '../src/ai';
import { configLoader, DEFAULT_CONFIG } from '../src/liveConfig';
import { PANEL_ORIGIN, preflight, preview } from '../src/preview';
import { converse, memory, receive, verify } from '../src/webhook';

const SECRET = 'test-secret';
const env = { META_APP_SECRET: SECRET, PAGE_ACCESS_TOKEN: 'page-token', VERIFY_TOKEN: 'verify-me', OPENAI_API_KEY: 'k', BOT_AI_ENABLED: 'true' };
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
const event = (message: object, mid = 'm1') => JSON.stringify({ object: 'page', entry: [{ messaging: [{ sender: { id: 'PSID-1' }, message: { mid, ...message } }] }] });
const aiReply = (reply: string, concern = false) => ({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ reply, concern }) }] }] });

function setup(openai: () => Response | Promise<Response> = () => Response.json(aiReply('Ойлголоо. Хүсвэл жаахан алхаарай.')), over: Record<string, string> = {}) {
  const calls: { url: string; body: Record<string, unknown>; init: RequestInit }[] = [];
  const jobs: Promise<unknown>[] = [];
  const mem = memory();
  const wait = vi.fn(async () => {});
  const f = async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown>, init });
    return url.includes('openai') ? openai() : Response.json({ ok: true });
  };
  const post = async (body: string, signature: string | null = sign(body)) => {
    const res = await receive(new Request('https://bot.test/api/webhook', { method: 'POST', body, headers: signature ? { 'x-hub-signature-256': signature } : {} }), {
      env: { ...env, ...over }, live: async () => ({ config: DEFAULT_CONFIG, version: 0 }), memory: mem, background: (p) => jobs.push(p), fetch: f, wait,
    });
    await Promise.all(jobs);
    return res;
  };
  const sent = () => calls.filter((c) => c.body.message).map((c) => JSON.stringify(c.body.message));
  return { post, calls, sent, wait, ai: () => calls.filter((c) => c.url.includes('openai')) };
}
afterEach(() => vi.restoreAllMocks());

describe('webhook', () => {
  it('холбох шалгалт', async () => {
    const get = (t: string) => verify(new Request(`https://b.test/api/webhook?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=12345`), env);
    expect(await get('verify-me').text()).toBe('12345');
    expect(get('wrong').status).toBe(403);
    expect(verify(new Request('https://b.test/?hub.mode=subscribe&hub.verify_token=&hub.challenge=1'), {}).status).toBe(403);
  });
  it('буруу, байхгүй гарын үсэг → 403, юу ч илгээхгүй', async () => {
    const s = setup();
    const body = event({ text: 'сайн уу' });
    for (const sig of [null, 'sha256=00', sign(body, 'other'), sign(`${body} `)]) expect((await s.post(body, sig)).status).toBe(403);
    expect(s.calls).toEqual([]);
    expect((await setup(undefined, { META_APP_SECRET: '' }).post(body, sign(body, ''))).status).toBe(403);
  });
  it('хариулна, давхардсан зурваст дахин хариулахгүй', async () => {
    const s = setup();
    expect((await s.post(event({ text: 'Ядраад байна' }))).status).toBe(200);
    expect(s.sent()).toHaveLength(1);
    await s.post(event({ text: 'Ядраад байна' }));
    expect(s.sent()).toHaveLength(1);
    expect(s.calls.some((c) => c.url.includes('page-token'))).toBe(false);
  });
  it('OpenAI-д зөвхөн зурвасын бичвэр явна', async () => {
    const s = setup();
    await s.post(event({ text: 'Ядраад байна' }));
    const body = s.ai()[0]?.body;
    expect(body).toEqual(requestBody('Ядраад байна', DEFAULT_CONFIG, 'gpt-6-luna'));
    expect(body?.store).toBe(false);
    expect(JSON.stringify(body)).not.toContain('PSID-1');
  });
  it('аюулын үед OpenAI дуудахгүй', async () => {
    const s = setup();
    await s.post(event({ text: 'amia horlohiig husej bna' }));
    expect(s.ai()).toEqual([]);
    expect(s.sent().join()).toContain('1800-2000');
  });
  it('echo, delivery, read-ийг алгасна; эвдэрсэн JSON → 400', async () => {
    const s = setup();
    await s.post(event({ text: 'x', is_echo: true }));
    await s.post(JSON.stringify({ object: 'page', entry: [{ messaging: [{ sender: { id: '1' }, read: {} }, { sender: { id: '1' }, delivery: {} }] }] }));
    expect(s.calls).toEqual([]);
    expect((await s.post('{')).status).toBe(400);
  });
  it('OpenAI унасан, унтраалттай ч хариулна; хувийн зүйл логд орохгүй', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const bad of [() => new Response('Ядраад', { status: 500 }), () => Promise.reject(new Error('Ядраад PSID-1')), () => Response.json({ status: 'incomplete', output: [] })]) {
      const s = setup(bad);
      await s.post(event({ text: 'Ядраад байна' }));
      expect(s.sent().join()).toContain(texts.aiFallback);
    }
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/PSID|Ядраад/);
    const off = setup(undefined, { BOT_AI_ENABLED: 'false' });
    await off.post(event({ text: 'Ядраад байна' }));
    expect(off.ai()).toEqual([]);
    expect(off.sent()).toHaveLength(1);
  });
  it('нэг хүний AI хариу хязгаартай', async () => {
    const s = setup();
    for (let i = 0; i < 25; i += 1) await s.post(event({ text: 'Ядраад байна' }, `m${i}`));
    expect(s.ai()).toHaveLength(20);
    expect(s.sent()).toHaveLength(25);
  });
});

describe('Boost-ын зараас ирсэн хүн', () => {
  const ref = { referral: { source: 'ADS', type: 'OPEN_THREAD', ad_id: '1' } };
  const postback = (p: object) => JSON.stringify({ object: 'page', entry: [{ messaging: [{ sender: { id: 'PSID-1' }, postback: { mid: 'p1', ...p } }] }] });

  it('зарын асуулт → автомат хариуг хүлээгээд шууд 1-р асуулт, мэндчилгээгүй', async () => {
    for (const body of [
      event({ text: texts.adQuestion, ...ref }),
      event({ text: texts.adQuestion }),
      event({ text: texts.adQuestion, quick_reply: { payload: 'meta-faq-1' } }),
      postback({ title: texts.adQuestion, payload: 'meta-faq-1' }),
      postback({ title: texts.adQuestion }),
    ]) {
      const s = setup();
      await s.post(body);
      expect(s.sent()).toHaveLength(2);
      expect(s.sent()[0]).toContain('төлбөргүй');
      expect(s.sent()[1]).toContain('1/10');
      expect(s.sent().join()).not.toMatch(/байна уу|Тэгье/);
      expect(s.wait).toHaveBeenCalledTimes(1);
      expect(s.ai()).toEqual([]);
    }
  });
  it('товчийг хоёр дарсан ч тест нэг л удаа эхэлнэ', async () => {
    const s = setup();
    // Хүлээх зуур хоёр дахь нь зэрэг ирсэн.
    await Promise.all([s.post(event({ text: texts.adQuestion }, 'a')), s.post(event({ text: texts.adQuestion }, 'b'))]);
    expect(s.sent()).toHaveLength(2);
    await s.post(event({ text: '2', quick_reply: { payload: 'T|1|1' } }, 'c'));
    expect(s.sent().at(-1)).toContain('2/10');
    await s.post(event({ text: texts.adQuestion }, 'd'));
    expect(s.sent()).toHaveLength(3);
  });
  it('30 секундээс хойш, эсвэл шинээр эхлүүлбэл тест дахин эхэлнэ', async () => {
    let t = 0;
    const mem = memory(() => t);
    const say = (text: string) => converse({ type: 'text', text }, { config: DEFAULT_CONFIG, version: 0 }, mem, 'a', null);
    expect(await say('тест')).toHaveLength(2);
    t = 29_000;
    expect(await say('тест')).toEqual([]);
    await say('reset');
    expect(await say('тест')).toHaveLength(2);
    t = 60_000;
    expect(await say('тест')).toHaveLength(2);
  });
  it('зарын мэндчилгээнд мэндэлбэл «Амар байна уу» гэж давтахгүй; зараас биш бол хэвээр', async () => {
    const s = setup();
    await s.post(event({ text: 'Амар байна уу', ...ref }));
    expect(s.sent()).toHaveLength(1);
    expect(s.sent()[0]).toContain('Сэтгэлд байгаа зүйлээ');
    expect(s.sent()[0]).not.toContain('Амар байна уу');
    const plain = setup();
    await plain.post(event({ text: 'Амар байна уу' }));
    expect(plain.sent()[0]).toContain('Амар байна уу');
    expect(plain.wait).not.toHaveBeenCalled();
  });
  it('AI зарын мэндчилгээг мэднэ; аюулын үг зараас ирсэн ч тусламж руу', async () => {
    const s = setup();
    await s.post(event({ text: 'Ядраад байна', ...ref }));
    expect(JSON.stringify(s.ai()[0]?.body.input)).toContain(texts.adOpen);
    const c = setup();
    await c.post(event({ text: 'amia horlohiig husej bna', ...ref }));
    expect(c.ai()).toEqual([]);
    expect(c.sent().join()).toContain('1800-2000');
  });
  it('өөрийн товч хэвээр ажиллана', async () => {
    const s = setup();
    await s.post(event({ text: '2', quick_reply: { payload: 'T|1|1' } }));
    expect(s.sent()[0]).toContain('2/10');
  });
});

describe('like = «тийм»', () => {
  const react = (r: object) => JSON.stringify({ object: 'page', entry: [{ messaging: [{ sender: { id: 'PSID-1' }, reaction: { mid: 'bot-1', action: 'react', ...r } }] }] });
  const sticker = event({ attachments: [{ type: 'image', payload: { url: 'https://x', sticker_id: 369239263222822 } }] }, 'like');
  const finish = event({ text: '4', quick_reply: { payload: 'T|1|3033003303' } }, 'done');

  it('үр дүнгийн дараах like товч, эможи, reaction → тайлбар, AI дуудахгүй', async () => {
    for (const like of [sticker, event({ text: '👍' }, 'x'), event({ text: '👍🏻' }, 'x'), event({ text: '❤️' }, 'x'), event({ text: 'Like' }, 'x'), react({ reaction: 'like', emoji: '👍' }), react({ reaction: 'other', emoji: '👍🏽' }), react({ reaction: 'love', emoji: '❤' })]) {
      const s = setup();
      await s.post(finish);
      expect(s.sent()).toHaveLength(1);
      await s.post(like);
      expect(s.sent()).toHaveLength(3);
      expect(s.sent()[2]).toContain(JSON.stringify(DEFAULT_CONFIG.phrases.appInvite).slice(1, -1));
      expect(s.ai()).toEqual([]);
    }
  });
  it('асуулт хүлээгээгүй үеийн reaction, буцаасан, уурласан reaction-д хариулахгүй', async () => {
    const s = setup();
    await s.post(react({ reaction: 'like', emoji: '👍' }));
    await s.post(finish);
    await s.post(react({ mid: 'b2', reaction: 'angry', emoji: '😠' }));
    await s.post(react({ mid: 'b3', reaction: 'like', emoji: '👍', action: 'unreact' }));
    expect(s.sent()).toHaveLength(1);
  });
});

describe('ярианы түр ой', () => {
  const start = { config: DEFAULT_CONFIG, version: 0 };
  const text = (t: string) => ({ type: 'text' as const, text: t });
  const ok = () => vi.fn(async (t: string, h: readonly { text: string }[]) => ({ kind: 'reply' as const, text: `${h.length}:${t}` }));

  it('өмнөх яриаг дамжуулна, хүн хооронд холихгүй, 30 минутаас хойш мартана', async () => {
    let now = 1_000_000;
    const mem = memory(() => now);
    const call = ok();
    const say = async (who: string, t: string) => (await converse(text(t), start, mem, who, call))[0]?.text;
    expect(await say('a', 'Ядраад байна')).toBe('0:Ядраад байна');
    expect(await say('a', 'Ажлаасаа болоод')).toBe('2:Ажлаасаа болоод');
    expect(call.mock.calls[1]?.[1].map((x) => x.text)).toEqual(['Ядраад байна', '0:Ядраад байна']);
    expect(await say('b', 'Уйдаад байна')).toContain('0:');
    for (let i = 0; i < 10; i += 1) await say('a', 'За');
    expect(call.mock.calls.at(-1)?.[1]).toHaveLength(12);
    now += 31 * 60_000;
    expect(await say('a', 'Буцаад ирлээ')).toContain('0:');
  });
  it('reset өмнөх яриаг мартана, мэндчилгээг AI мэднэ', async () => {
    const mem = memory();
    const call = ok();
    await converse(text('Ажлаасаа ядарч байна'), start, mem, 'a', call);
    await converse(text('reset'), start, mem, 'a', call);
    await converse(text('тийм'), start, mem, 'a', call);
    expect(call.mock.calls.at(-1)).toEqual(['тийм', [{ role: 'assistant', text: DEFAULT_CONFIG.phrases.greeting }], '']);
  });
  it('«Хамт ярилцъя» нээлтийг AI мэднэ, оноо, хариулт явахгүй', async () => {
    const mem = memory();
    const call = ok();
    await converse({ type: 'payload', payload: 'T|1|3033003003' }, start, mem, 'a', call);
    expect((await converse({ type: 'payload', payload: 'TALK' }, start, mem, 'a', call))[0]?.text).toBe(texts.talkOpen);
    await converse(text('Өөрийгөө голдог'), start, mem, 'a', call);
    expect(JSON.stringify(call.mock.calls)).not.toContain('3033003003');
    expect(call.mock.calls[0]?.[1].at(-1)).toEqual({ role: 'assistant', text: texts.talkOpen });
  });
  it('тест → үр дүн → «тийм» → тайлбар; дараагийн яриа апп санал болгосныг мэднэ', async () => {
    const mem = memory();
    const call = ok();
    const say = async (t: string) => (await converse(text(t), start, mem, 'a', call)).map((m) => m.text);
    expect((await say('test bugluy'))[1]).toContain('1/10');
    for (let i = 2; i <= 10; i += 1) expect((await say('4'))[0]).toContain(`${i}/10`);
    expect((await say('4'))[0]).toContain('25 / 40');
    expect(await say('tiim')).toHaveLength(2);
    expect(call).not.toHaveBeenCalled();
    await say('Ажлаасаа ядарч байна');
    expect(call.mock.calls[0]?.[1].map((x) => x.text)).toEqual([texts.aiSaysStarted, `${texts.aiSaysResult} ${DEFAULT_CONFIG.phrases.afterResult}`, texts.aiSaysExplained, texts.aiSaysInvited]);
    expect(call.mock.calls[0]?.at(2)).toBe('25/40, Өөрийн үнэлэмж дунд (хэвийн)');
    expect((await say('ok'))[0]).not.toContain('https://');
    const body = JSON.stringify(requestBody('tmu', DEFAULT_CONFIG, 'm', [], '22/40, Өөрийн үнэлэмж бага'));
    expect(body).toContain('Хэрэглэгчийн тестийн дүн: 22/40');
    expect(body).toContain('10–24: Өөрийн үнэлэмж бага');
  });
  it('тестийн хариулт ойд, OpenAI руу орохгүй; «Эхлэх» дарвал шинээр', async () => {
    const mem = memory();
    const call = ok();
    await converse({ type: 'payload', payload: 'T|1|33' }, start, mem, 'a', call);
    await converse(text('4'), start, mem, 'a', call);
    expect(mem.talk('a')).toMatchObject({ turns: [], test: { answers: '333' } });
    await converse(text('Ядраад байна'), start, mem, 'a', call);
    await converse({ type: 'start' }, start, mem, 'a', call);
    expect(mem.talk('a').test).toBeUndefined();
    expect(mem.talk('a').turns).toEqual([{ role: 'assistant', text: DEFAULT_CONFIG.phrases.greeting }]);
  });
  it('аюулын зурвасыг санахгүй, тусламж өгснөө санана; хоёр зурваст хуваасныг барина', async () => {
    const mem = memory();
    const call = ok();
    await converse(text('Ядраад байна'), start, mem, 'a', call);
    expect(await converse(text('Амиа хорлохыг хүсэж байна'), start, mem, 'a', call)).toEqual([{ text: texts.crisis }]);
    expect(mem.talk('a').turns).toEqual([{ role: 'assistant', text: texts.crisis }]);
    await converse(text('Би амиа'), start, mem, 'b', call);
    const n = call.mock.calls.length;
    expect(await converse(text('хорлохыг хүсэж байна'), start, mem, 'b', call)).toEqual([{ text: texts.crisis }]);
    expect(call.mock.calls).toHaveLength(n);
  });
  it('шүүлтүүр давсангүй бол нэг удаа дахин оролдоно', async () => {
    let n = 0;
    const s = setup(() => Response.json(aiReply((n += 1) === 1 ? 'Та заавал амрах ёстой.' : 'Ойлголоо. Хүсвэл жаахан амраарай.')));
    await s.post(event({ text: 'Ядраад байна' }));
    expect(s.ai()).toHaveLength(2);
    expect(s.sent().join()).toContain('жаахан амраарай');
  });
  it('анхны жишээнүүд өөрсдөө шүүлтүүрийг давна', () => {
    for (const x of DEFAULT_CONFIG.examples) expect(safeReply(x.a)).toBe(x.a);
  });
});

describe('AI хариуны шүүлтүүр', () => {
  it('«эдгээр», «төгс хүн гэж байдаггүй» зөв; эдгээнэ гэж амлахгүй', () => {
    for (const x of ['Өөрийгөө зэмлэдгээ, хатуу ханддаг гэдгээ анзаарсан нь чухал.', 'Эдгээр бодол танд хүнд санагдаж байгаа байх.', 'Төгс хүн гэж байдаггүй шүү дээ.']) expect(safeReply(x)).toBe(x);
    for (const x of ['Энэ таныг эдгээнэ.', 'Сэтгэлээ эдгээрэй.', 'Та төгс хүн.']) expect(safeReply(x)).toBeNull();
  });
  it('аюултай, хориотой хариуг хаяна', () => {
    for (const t of ['Танд сэтгэл гутрал байна.', 'Эм ууж үзээрэй.', 'Та заавал унтах хэрэгтэй.', 'Би сэтгэл зүйч.', 'https://a.mn руу ороорой', '99112233 руу залгаарай', 'You are fine.']) expect([t, safeReply(t)]).toEqual([t, null]);
    expect(safeReply('Ойлголоо. Хүсвэл жаахан алхаарай.')).toBeTruthy();
    expect(readResponse(aiReply('За.', true))).toEqual({ kind: 'concern' });
    expect(readResponse(aiReply('Амиа хорлох'))).toEqual({ kind: 'concern' });
    expect(readResponse({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'x' }] }] })).toEqual({ kind: 'concern' });
    expect(readResponse({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'x' }] }] })).toEqual({ kind: 'fallback' });
  });
  it('түгжээтэй дүрэм админы зан аалийн дараа, үргэлж сүүлд', () => {
    const t = instructions({ ...DEFAULT_CONFIG, personality: 'ЗАН', examples: [{ id: 'e', q: 'асуулт', a: 'хариулт' }] });
    expect(t.indexOf('Хатуу дүрэм')).toBeGreaterThan(t.indexOf('ЗАН'));
    expect(t.indexOf('Хатуу дүрэм')).toBeGreaterThan(t.indexOf('хариулт'));
  });
});

describe('нийтэлсэн тохиргоо', () => {
  const sb = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pub' };
  it('уншиж, 60 секунд санаж, унавал сүүлд зөвийг ашиглана', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let t = 0;
    let n = 0;
    const mine = { ...DEFAULT_CONFIG, personality: 'Шинэ' };
    let res = () => Response.json([{ version: 5, doc: mine }]);
    const load = configLoader(sb, async () => { n += 1; return res(); }, () => t);
    expect(await load()).toEqual({ config: mine, version: 5 });
    await load();
    expect(n).toBe(1);
    for (const bad of [() => new Response('', { status: 500 }), () => Response.json([{ version: 6, doc: { ...mine, links: [] } }]), () => { throw new Error('down'); }]) {
      t += 61_000;
      res = bad;
      expect((await load()).version).toBe(5);
    }
    t += 61_000;
    res = () => Response.json([{ version: 7, doc: null }]);
    expect(await load()).toEqual({ config: DEFAULT_CONFIG, version: 7 });
  });
  it('Supabase тохируулаагүй бол анхных', async () => expect(await configLoader({})()).toEqual({ config: DEFAULT_CONFIG, version: 0 }));
});

describe('админы туршилт', () => {
  const sb = { ...env, SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pub' };
  const go = (body: unknown, role: string | null, origin = PANEL_ORIGIN, token = 'Bearer aaaaaaaaaaaaaaaa') => {
    const urls: string[] = [];
    const f = async (url: string) => {
      urls.push(url);
      return url.includes('openai') ? Response.json(aiReply('Ойлголоо.')) : Response.json({ email: 'a@b.mn', role });
    };
    return preview(new Request('https://b.test/api/preview', { method: 'POST', body: JSON.stringify(body), headers: { origin, authorization: token } }), { env: sb, memory: memory(), fetch: f }).then((res) => ({ res, urls }));
  };
  it('эрхгүй, өөр хаяг, токенгүй бол хориглоно', async () => {
    const ok = { config: DEFAULT_CONFIG, input: { type: 'start' } };
    expect((await go(ok, null)).res.status).toBe(403);
    expect((await go(ok, 'owner', 'https://evil.test')).res.status).toBe(403);
    expect((await go(ok, 'owner', PANEL_ORIGIN, '')).res.status).toBe(403);
    expect(preflight(new Request('https://b.test', { headers: { origin: 'https://evil.test' } })).status).toBe(403);
  });
  it('нооргоор хариулна, Messenger рүү илгээхгүй', async () => {
    const config = structuredClone(DEFAULT_CONFIG);
    config.phrases.greeting = 'Ноорог мэнд';
    const { res, urls } = await go({ config, input: { type: 'text', text: 'сайн уу' } }, 'editor');
    expect(res.headers.get('access-control-allow-origin')).toBe(PANEL_ORIGIN);
    expect(await res.json()).toMatchObject({ messages: [{ text: expect.stringContaining('Ноорог мэнд') }] });
    expect(urls.some((u) => u.includes('facebook'))).toBe(false);
    expect((await go({ config: { ...config, links: [] }, input: { type: 'start' } }, 'owner')).res.status).toBe(422);
  });
});
