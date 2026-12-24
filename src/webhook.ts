// /api/webhook-ийн логик. 200-ыг шууд буцаагаад хариуг ард нь илгээнэ.
import { createHash, timingSafeEqual } from 'node:crypto';
import { detectCrisis } from '../source/crisis';
import texts from '../content/bot.json';
import { openAi } from './ai';
import type { AiVerdict, FetchLike, Turn } from './ai';
import { adGreeting, isAdQuestion, isReset, PAYLOAD, respond } from './flow';
import type { FlowDeps, Input, TestState } from './flow';
import type { OutMessage } from './messages';
import { COUNT, scoreAnswers } from './rosenberg';
import type { Live } from './liveConfig';
import { graphSender, parseEvents, validSignature } from './messenger';
import type { Event, Sender } from './messenger';

type Env = Record<string, string | undefined>;
const MAX_BODY = 256 * 1024;
/** Зарын автомат хариу («Тэгье! …») түрүүлж очихыг хүлээнэ. */
const AD_REPLY_MS = 2000;
/** Товчийг хоёр дарсан бол энэ хугацаанд тестийг дахин эхлүүлэхгүй. */
const RESTART_MS = 30_000;

/** Ярианы ой: сүүлийн 6 солилцоо, 30 минут. */
const TALK_TURNS = 12;
const TALK_MS = 30 * 60_000;
interface Talk {
  at: number;
  turns: Turn[];
  /** Тестийн явц: AI руу зөвхөн нийт дүн, түвшин явна, хариултууд явахгүй. */
  test?: TestState | undefined;
  /** Тест хэзээ эхэлсэн. */
  started?: number | undefined;
}

/** Санах ойд, instance тус бүрт (best-effort). Диск, сан руу юу ч бичихгүй. Хэрэглэгчийн ID-г түүхийгээр нь хадгалахгүй. */
export function memory(now: () => number = Date.now) {
  const seen = new Set<string>();
  const hits = new Map<string, { at: number; n: number }>();
  const talks = new Map<string, Talk>();
  const hash = (key: string) => createHash('sha256').update(key).digest('base64');
  return {
    talk(key: string): Talk {
      for (const [k, x] of talks) if (now() - x.at > TALK_MS) talks.delete(k);
      return talks.get(hash(key)) ?? { at: 0, turns: [] };
    },
    remember(key: string, ...add: Turn[]): void {
      const old = this.talk(key);
      if (talks.size >= 2000) talks.clear();
      talks.set(hash(key), { ...old, at: now(), turns: [...old.turns, ...add].slice(-TALK_TURNS) });
    },
    keepTest(key: string, test: TestState): void {
      if (talks.size >= 2000) talks.clear();
      const old = this.talk(key);
      talks.set(hash(key), { ...old, at: now(), test, started: test.answers ? old.started : now() });
    },
    /** Тест дөнгөж эхэлсэн, дуусаагүй эсэх. */
    justStarted(key: string): boolean {
      const { test, started } = this.talk(key);
      return started !== undefined && now() - started < RESTART_MS && (test?.answers.length ?? 0) < COUNT;
    },
    forget(key: string): void {
      talks.delete(hash(key));
    },
    /** Meta дахин илгээсэн зурвас эсэх. */
    repeated(mid: string | null): boolean {
      if (!mid) return false;
      if (seen.has(mid)) return true;
      if (seen.size >= 2000) seen.clear();
      seen.add(mid);
      return false;
    },
    /** Нэг хүнд 10 минутад 20 AI хариу. */
    allowAi(key: string): boolean {
      const k = hash(key);
      const h = hits.get(k);
      if (!h || now() - h.at > 600_000) {
        if (hits.size >= 5000) hits.clear();
        hits.set(k, { at: now(), n: 1 });
        return true;
      }
      h.n += 1;
      return h.n <= 20;
    },
  };
}

type Call = (text: string, history: readonly Turn[], result?: string) => Promise<AiVerdict>;

function resultFor(test: TestState | undefined): string {
  if (test?.answers.length !== COUNT) return '';
  const r = scoreAnswers(test.answers);
  return `${r.score}/40, ${r.label}`;
}

/** Хариу бэлдэнэ, чөлөөт яриаг түр санана. Webhook, админы туршилт хоёул үүгээр явна. */
export async function converse(input: Input, d: Pick<FlowDeps, 'config' | 'version'>, mem: ReturnType<typeof memory>, key: string, call: Call | null): Promise<OutMessage[]> {
  if (input.type === 'start' || (input.type === 'payload' && input.payload === 'GET_STARTED') || (input.type === 'text' && isReset(input.text))) mem.forget(key);
  // Зарын мэндчилгээг AI мэднэ: дахин мэндлэхгүй, «сайн, та?» гэхэд ойлгоно.
  if (call && 'ad' in input && input.ad && !mem.talk(key).turns.length) mem.remember(key, { role: 'assistant', text: texts.adOpen });
  const { turns, test } = mem.talk(key);
  const ai = call
    ? async (text: string): Promise<AiVerdict> => {
        if (!mem.allowAi(key)) return { kind: 'fallback' };
        // Хоёр зурваст хувааж бичсэн аюулын дохиог барина.
        const before = turns.filter((t) => t.role === 'user').at(-1)?.text;
        if (before && detectCrisis(`${before} ${text}`).crisis) return { kind: 'concern' };
        const v = await call(text, turns, resultFor(test));
        // Тест, тайлбар эхлүүлсэн бол AI-ийн үг хэрэглэгчид очоогүй: оронд нь note-ийн өгүүлбэр орно.
        if (v.kind === 'reply') mem.remember(key, { role: 'user', text }, ...(v.test || v.app || (v.explain && test?.answers.length === COUNT) ? [] : [{ role: 'assistant' as const, text: v.text }]));
        return v;
      }
    : null;
  const out = await respond(input, {
    ...d,
    ai,
    test,
    justStarted: () => mem.justStarted(key),
    note: (next, say) => {
      if (next) mem.keepTest(key, next);
      if (say && call) mem.remember(key, { role: 'assistant', text: say });
    },
  });
  // Мэндчилгээнд юу асуусныг AI мэднэ: «Тест бөглөх үү?» → «тийм».
  const first = out[0]?.text;
  if (call && first && (first === d.config.phrases.greeting || first === adGreeting(d.config))) mem.remember(key, { role: 'assistant', text: first });
  // «Хамт ярилцъя»: AI юу асуусныг мэдэж үргэлжлүүлнэ. Оноо, хариулт энд орохгүй.
  if (call && input.type === 'payload' && input.payload === PAYLOAD.talk) mem.remember(key, { role: 'assistant', text: texts.talkOpen });
  // Аюулын зурвасыг өөрийг нь санахгүй: зөвхөн тусламжийн утас өгснөө мэдэж, дараа нь болгоомжтой ярина.
  if (call && out[0]?.text === texts.crisis) {
    mem.forget(key);
    mem.remember(key, { role: 'assistant', text: texts.crisis });
  }
  return out;
}

export interface WebhookDeps {
  env: Env;
  live: () => Promise<Live>;
  memory: ReturnType<typeof memory>;
  /** Vercel-ийн waitUntil: хариу буцсаны дараа ажлыг дуусгана. */
  background: (p: Promise<unknown>) => void;
  fetch?: FetchLike;
  wait?: (ms: number) => Promise<void>;
}

function same(a: string, b: string): boolean {
  const h = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

/** Webhook холбох үеийн шалгалт. */
export function verify(request: Request, env: Env): Response {
  const q = new URL(request.url).searchParams;
  const challenge = q.get('hub.challenge');
  const token = env.VERIFY_TOKEN?.trim();
  if (!token || !challenge || q.get('hub.mode') !== 'subscribe' || !same(q.get('hub.verify_token') ?? '', token)) {
    return new Response('forbidden', { status: 403 });
  }
  return new Response(challenge, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' } });
}

export async function handleEvent(e: Event, d: WebhookDeps, sender: Sender): Promise<void> {
  const { config, version } = await d.live();
  const key = d.env.OPENAI_API_KEY?.trim();
  const on = d.env.BOT_AI_ENABLED === 'true' && config.ai && Boolean(key);
  const call = key ? openAi(key, d.env.OPENAI_MODEL?.trim() || 'gpt-6-luna', config, d.fetch) : null;
  const talk: Call | null =
    on && call
      ? async (text, history, result) => {
          await sender.typing(e.psid);
          return call(text, history, result);
        }
      : null;
  if (e.input.type === 'text' && isAdQuestion(e.input.text)) {
    await sender.typing(e.psid);
    await (d.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(AD_REPLY_MS);
  }
  for (const m of await converse(e.input, { config, version }, d.memory, e.psid, talk)) {
    // Дараалал алдагдахгүй: өмнөх нь очоогүй бол дараагийнхыг илгээхгүй.
    if (!(await sender.send(e.psid, m))) return;
  }
}

export async function receive(request: Request, d: WebhookDeps): Promise<Response> {
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > MAX_BODY || !validSignature(raw, request.headers.get('x-hub-signature-256'), d.env.META_APP_SECRET?.trim() ?? '')) {
    return new Response('forbidden', { status: 403 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    return new Response('bad request', { status: 400 });
  }
  const token = d.env.PAGE_ACCESS_TOKEN?.trim();
  if (!token) console.error('config', 'PAGE_ACCESS_TOKEN missing');
  else {
    const events = parseEvents(body).filter((e) => !d.memory.repeated(e.mid));
    const sender = graphSender(token, d.env.GRAPH_VERSION?.trim() || 'v26.0', d.fetch);
    d.background(
      (async () => {
        for (const e of events) await handleEvent(e, d, sender).catch(() => console.error('event', 'failed'));
      })(),
    );
  }
  return new Response('EVENT_RECEIVED', { status: 200 });
}
