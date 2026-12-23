// /api/preview-ийн логик: админ панелын «Туршиж үзэх». Ноорог тохиргоог жинхэнэ ботын кодоор ажиллуулна.
// Messenger рүү юу ч илгээхгүй, юу ч хадгалахгүй. Зөвхөн админ, зөвхөн аппын хаягнаас.
import { detectCrisis } from '../source/crisis';
import { openAi } from './ai';
import type { FetchLike } from './ai';
import { validateBotConfig } from './config';
import type { BotConfig } from './config';
import { respond } from './flow';
import type { Input } from './flow';
import { supabase } from './liveConfig';
import type { memory } from './webhook';

type Env = Record<string, string | undefined>;
export const PANEL_ORIGIN = 'https://aiasia.vercel.app';
const MAX_BODY = 300 * 1024;
/** Ноорогт хувилбарын дугаар байхгүй. */
const PREVIEW_VERSION = 999_999_999;

export interface PreviewDeps {
  env: Env;
  memory: ReturnType<typeof memory>;
  fetch?: FetchLike;
}

const cors = {
  'access-control-allow-origin': PANEL_ORIGIN,
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '600',
  vary: 'Origin',
  'cache-control': 'no-store',
};
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: cors });

export const preflight = (request: Request): Response =>
  request.headers.get('origin') === PANEL_ORIGIN ? new Response(null, { status: 204, headers: cors }) : new Response(null, { status: 403 });

function parseInput(v: unknown): Input | null {
  if (typeof v !== 'object' || v === null) return null;
  const i = v as Record<string, unknown>;
  if (i.type === 'start' || i.type === 'attachment') return { type: i.type };
  if (i.type === 'text' && typeof i.text === 'string' && i.text.length <= 2000) return { type: 'text', text: i.text };
  if (i.type === 'payload' && typeof i.payload === 'string' && i.payload.length <= 1000) return { type: 'payload', payload: i.payload };
  return null;
}

/** Админ мөн эсэхийг Supabase өөрөө шийднэ (admin_me). Буцаах утга: имэйл, зөвхөн хязгаарлахад. */
async function admin(request: Request, d: PreviewDeps): Promise<string | null> {
  const token = /^Bearer ([A-Za-z0-9._~+/=-]{10,4096})$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const sb = supabase(d.env);
  if (!token || !sb) return null;
  try {
    const res = await (d.fetch ?? fetch)(`${sb.url}/rest/v1/rpc/admin_me`, {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
      headers: { apikey: sb.key, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) return null;
    const me = (await res.json()) as { email?: unknown; role?: unknown } | null;
    return (me?.role === 'owner' || me?.role === 'editor') && typeof me.email === 'string' ? me.email : null;
  } catch {
    return null;
  }
}

export async function preview(request: Request, d: PreviewDeps): Promise<Response> {
  if (request.headers.get('origin') !== PANEL_ORIGIN) return new Response(null, { status: 403 });
  if (!supabase(d.env)) return reply(503, { error: 'notConfigured' });
  const who = await admin(request, d);
  if (!who) return reply(403, { error: 'notAdmin' });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return reply(413, { error: 'tooLarge' });
  let body: { config?: unknown; input?: unknown } | null;
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    body = null;
  }
  const input = parseInput(body?.input);
  if (!body || !input) return reply(400, { error: 'badRequest' });
  const issues = validateBotConfig(body.config, (t) => detectCrisis(t).crisis);
  if (issues.length) return reply(422, { error: 'invalid', issues });
  const config = body.config as BotConfig;
  const key = d.env.OPENAI_API_KEY?.trim();
  const aiReady = d.env.BOT_AI_ENABLED === 'true' && Boolean(key);
  const call = key && aiReady && config.ai ? openAi(key, d.env.OPENAI_MODEL?.trim() || 'gpt-6-luna', config, d.fetch) : null;
  const ai = call ? async (t: string) => (d.memory.allowAi(who) ? call(t) : { kind: 'fallback' as const }) : null;
  return reply(200, { messages: await respond(input, { config, version: PREVIEW_VERSION, ai }), aiReady });
}
