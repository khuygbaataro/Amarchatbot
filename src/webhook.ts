// /api/webhook-ийн логик. 200-ыг шууд буцаагаад хариуг ард нь илгээнэ.
import { createHash, timingSafeEqual } from 'node:crypto';
import { openAi } from './ai';
import type { FetchLike } from './ai';
import { respond } from './flow';
import type { Live } from './liveConfig';
import { graphSender, parseEvents, validSignature } from './messenger';
import type { Event, Sender } from './messenger';

type Env = Record<string, string | undefined>;
const MAX_BODY = 256 * 1024;

/** Санах ойд, instance тус бүрт (best-effort). Хэрэглэгчийн ID-г түүхийгээр нь хадгалахгүй. */
export function memory(now: () => number = Date.now) {
  const seen = new Set<string>();
  const hits = new Map<string, { at: number; n: number }>();
  return {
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
      const k = createHash('sha256').update(key).digest('base64');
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

export interface WebhookDeps {
  env: Env;
  live: () => Promise<Live>;
  memory: ReturnType<typeof memory>;
  /** Vercel-ийн waitUntil: хариу буцсаны дараа ажлыг дуусгана. */
  background: (p: Promise<unknown>) => void;
  fetch?: FetchLike;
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
  const ai =
    on && call
      ? async (text: string) => {
          if (!d.memory.allowAi(e.psid)) return { kind: 'fallback' as const };
          await sender.typing(e.psid);
          return call(text);
        }
      : null;
  for (const m of await respond(e.input, { config, version, ai })) {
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
