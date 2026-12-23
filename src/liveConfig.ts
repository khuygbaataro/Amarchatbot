// Админ панелаас нийтэлсэн тохиргоог Supabase-ээс уншина (нийтийн түлхүүр, зөвхөн унших).
// Дараалал: шинэ → сүүлд зөв ажилласан → багцад байгаа анхны.
import { detectCrisis } from '../source/crisis';
import bundledJson from '../content/default-config.json';
import type { FetchLike } from './ai';
import { upgradeBotConfig, validateBotConfig } from './config';
import type { BotConfig } from './config';

export const DEFAULT_CONFIG = bundledJson as BotConfig;
export interface Live {
  config: BotConfig;
  version: number;
}
type Env = Record<string, string | undefined>;

const CACHE_MS = 60_000;
const TIMEOUT_MS = 2500;
export const isValid = (v: unknown): v is BotConfig => validateBotConfig(v, (t) => detectCrisis(t).crisis).length === 0;

export function supabase(env: Env): { url: string; key: string } | null {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  return url && key && url.startsWith('https://') ? { url, key } : null;
}

export function configLoader(env: Env, doFetch: FetchLike = (u, i) => fetch(u, i), now: () => number = Date.now) {
  let last: Live = { config: DEFAULT_CONFIG, version: 0 };
  let checked = -Infinity;
  return async (): Promise<Live> => {
    const sb = supabase(env);
    if (!sb || now() - checked < CACHE_MS) return last;
    checked = now();
    try {
      const res = await doFetch(`${sb.url}/rest/v1/content_live?select=version,doc&section=eq.chatbot`, {
        headers: { apikey: sb.key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(String(res.status));
      const row = ((await res.json()) as { version?: unknown; doc?: unknown }[])[0];
      if (!row) last = { config: DEFAULT_CONFIG, version: 0 };
      else if (typeof row.version === 'number' && (row.doc === null || isValid(row.doc))) {
        last = { config: row.doc === null ? DEFAULT_CONFIG : upgradeBotConfig(row.doc, DEFAULT_CONFIG), version: row.version };
      } else console.error('config', 'invalid');
    } catch {
      console.error('config', 'unreachable');
    }
    return last;
  };
}
