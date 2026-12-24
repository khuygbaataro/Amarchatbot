// Meta Messenger: гарын үсэг, event задлах, илгээх.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FetchLike } from './ai';
import { isOwnPayload, LIKE } from './flow';
import type { Input } from './flow';
import type { OutMessage } from './messages';

export function validSignature(raw: Buffer, header: string | null, secret: string): boolean {
  const m = /^sha256=([0-9a-f]{64})$/.exec(header ?? '');
  if (!m?.[1] || !secret) return false;
  return timingSafeEqual(Buffer.from(m[1], 'hex'), createHmac('sha256', secret).update(raw).digest());
}

export interface Event {
  psid: string;
  mid: string | null;
  input: Input;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Click-to-Messenger зараас ирсэн эсэх. */
const fromAd = (v: unknown): { ad?: true } => (isObj(v) && isObj(v.referral) && v.referral.source === 'ADS' ? { ad: true } : {});

/** Танихгүй payload (зарын бэлэн асуулт г.м.) бол товчны бичвэрийг хэрэглэгчийн бичсэн зурвас гэж үзнэ. */
const tapped = (payload: string, title: string | null, ad: { ad?: true }): Input =>
  title && !isOwnPayload(payload) ? { type: 'text', text: title, ...ad } : { type: 'payload', payload, ...ad };

/** Messenger-ийн like товч (жижиг, дунд, том) sticker хэлбэрээр ирдэг. */
const LIKE_STICKERS = new Set(['369239263222822', '369239343222814', '369239383222810']);
const isLikeSticker = (m: Obj): boolean =>
  [m.sticker_id, ...arr(m.attachments).map((a) => (isObj(a) && isObj(a.payload) ? a.payload.sticker_id : null))].some((id) => LIKE_STICKERS.has(String(id)));

/** Хэрэглэгчийн зурвас, товч дарсныг л авна. echo, delivery, read г.м.-ийг алгасна. */
export function parseEvents(body: unknown): Event[] {
  if (!isObj(body) || body.object !== 'page') return [];
  const out: Event[] = [];
  for (const entry of arr(body.entry)) {
    for (const e of isObj(entry) ? arr(entry.messaging) : []) {
      const psid = isObj(e) && isObj(e.sender) ? str(e.sender.id) : null;
      if (!isObj(e) || !psid) continue;
      if (isObj(e.postback)) {
        const title = str(e.postback.title);
        const payload = str(e.postback.payload) ?? (title ? '' : null);
        if (payload !== null) out.push({ psid, mid: str(e.postback.mid), input: tapped(payload, title, fromAd(e.postback)) });
        continue;
      }
      const r = e.reaction;
      if (isObj(r)) {
        const liked = r.reaction === 'like' || r.reaction === 'love' || LIKE.test(str(r.emoji) ?? '');
        if (r.action === 'react' && liked) out.push({ psid, mid: str(r.mid) && `r:${str(r.mid)}`, input: { type: 'reaction' } });
        continue;
      }
      const m = e.message;
      if (!isObj(m) || m.is_echo === true || m.is_deleted === true) continue;
      const mid = str(m.mid);
      const quick = isObj(m.quick_reply) ? str(m.quick_reply.payload) : null;
      const text = str(m.text);
      if (quick !== null) out.push({ psid, mid, input: tapped(quick, text, fromAd(m)) });
      else if (text !== null) out.push({ psid, mid, input: { type: 'text', text, ...fromAd(m) } });
      else if (isLikeSticker(m)) out.push({ psid, mid, input: { type: 'text', text: '👍' } });
      else if (arr(m.attachments).length > 0) out.push({ psid, mid, input: { type: 'attachment' } });
    }
  }
  return out;
}

export function toMessenger(m: OutMessage): Obj {
  const body: Obj = m.buttons?.length
    ? {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: m.text,
            buttons: m.buttons.map((b) =>
              b.kind === 'url' ? { type: 'web_url', url: b.url, title: b.title } : { type: 'postback', title: b.title, payload: b.payload },
            ),
          },
        },
      }
    : { text: m.text };
  if (m.replies?.length) body.quick_replies = m.replies.map((r) => ({ content_type: 'text', title: r.title, payload: r.payload }));
  return body;
}

export interface Sender {
  typing(psid: string): Promise<void>;
  send(psid: string, m: OutMessage): Promise<boolean>;
}

export function graphSender(token: string, version: string, doFetch: FetchLike = (u, i) => fetch(u, i)): Sender {
  const post = async (body: Obj): Promise<boolean> => {
    try {
      const res = await doFetch(`https://graph.facebook.com/${version}/me/messages`, {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      if (res.ok) return true;
      const err = (await res.json().catch(() => null)) as { error?: { code?: unknown; error_subcode?: unknown } } | null;
      // Зөвхөн кодууд: хүлээн авагч, бичвэрийг лог руу бичихгүй.
      console.error('graph', res.status, err?.error?.code ?? '', err?.error?.error_subcode ?? '');
    } catch {
      console.error('graph', 'unreachable');
    }
    return false;
  };
  return {
    async typing(psid) {
      await post({ recipient: { id: psid }, sender_action: 'typing_on' });
    },
    send: (psid, m) => post({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: toMessenger(m) }),
  };
}
