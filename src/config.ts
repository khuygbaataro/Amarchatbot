// Чатботын засаж болох тохиргоо: бүтэц ба шалгалт.
// Энэ файл хоёр газар ЯГ ИЖИЛ байна: Amarchatbot → src/config.ts, AI-Asia-App → src/content/chatbot.ts.
// Нэгийг нь өөрчилбөл нөгөөд нь хуулна. Түгжээтэй зүйл (аюулын үеийн хариу, 1800-2000, Розенберг,
// зөвшөөрөл, AI гэдгийн мэдэгдэл) энд байхгүй: ботын кодод л бий.

export const CHATBOT_SCHEMA = 1;

export type Place = 'start' | 'afterResult' | 'both';
export type LinkPlace = 'start' | 'afterResult' | 'none';

export type FormTarget =
  | { kind: 'question'; id: string }
  | { kind: 'text'; text: string }
  | { kind: 'link'; id: string }
  | { kind: 'end' };

export interface FormAnswer {
  id: string;
  label: string;
  to: FormTarget;
}
export interface FormQuestion {
  id: string;
  text: string;
  answers: FormAnswer[];
}
export interface BotForm {
  id: string;
  title: string;
  enabled: boolean;
  place: Place;
  questions: FormQuestion[];
}
export interface BotLink {
  id: string;
  name: string;
  button: string;
  url: string;
  place: LinkPlace;
}
export interface BotPhrases {
  greeting: string;
  testIntro: string;
  afterResult: string;
  appInvite: string;
  notUnderstood: string;
}
export interface BotConfig {
  schema: typeof CHATBOT_SCHEMA;
  ai: boolean;
  personality: string;
  phrases: BotPhrases;
  avoid: { id: string; say: string; instead: string }[];
  examples: { id: string; q: string; a: string }[];
  forms: BotForm[];
  links: BotLink[];
}

export const PHRASE_KEYS = ['greeting', 'testIntro', 'afterResult', 'appInvite', 'notUnderstood'] as const;
export const PLACES = ['start', 'afterResult', 'both'] as const;
export const LINK_PLACES = ['start', 'afterResult', 'none'] as const;
/** Гол апп руу чиглүүлэх холбоос. Хаяг, нэрийг нь засаж болно, устгаж болохгүй. */
export const APP_LINK_ID = 'app';

/** Messenger-ийн хязгаар: товч 20, товчтой зурвас 640, товчны тоо 13 (хариулт), 3 (холбоос). */
export const LIMITS = {
  button: 20,
  phrase: 600,
  /** Товчтой зурваст (640) доорх Google-ийн зөвлөмжтэй хамт багтана. */
  appInvite: 500,
  personality: 1500,
  question: 600,
  text: 1000,
  avoid: 20,
  avoidText: 120,
  examples: 20,
  exampleQ: 300,
  exampleA: 500,
  forms: 5,
  questions: 15,
  answers: 10,
  links: 8,
  name: 60,
  url: 500,
} as const;

export type ConfigIssueCode =
  | 'shape'
  | 'duplicate'
  | 'botEmpty'
  | 'botButton'
  | 'botUrl'
  | 'botTarget'
  | 'botLoop'
  | 'botAppLink'
  | 'botLinkPlace'
  | 'botTooMany'
  | 'botDanger'
  | 'botDiagnosis'
  | 'botPromise'
  | 'botScarcity'
  | 'botOverride';

export interface ConfigIssue {
  code: ConfigIssueCode;
  /** Хаана: админд харуулах нэр эсвэл товч бичвэр. */
  at: string;
}

/** Манай өмнөх анхны бичвэрүүд. Админ өөрөө засаагүй, хэвээр нь нийтэлсэн бол шинэ анхны бичвэр орно. */
const OLD_PHRASES: Partial<Record<keyof BotPhrases, readonly string[]>> = {
  testIntro: ['10 богино асуулт, 2 минут орчим. Зөв, буруу хариулт байхгүй 🙂'],
  afterResult: ['Үр дүнг тань тайлбарлаж өгөх үү? 🙂'],
  appInvite: [
    '«Амар» апп дээр мэдрэмжээ тэмдэглээд, 1–2 минутын дасгал хийж үзээрэй 🌿 Үнэгүй.',
    'Манай «Амар» апп дээр мэдрэмжээ тогтмол тэмдэглээд, богино дасгал хийж сэтгэл зүйн дархлаагаа нэмэгдүүлээрэй 🌿 Надтай ч эндээ сэтгэл зүйн талаар чөлөөтэй ярилцаж болно шүү.',
  ],
  notUnderstood: ['Уучлаарай, сайн ойлгосонгүй. Доорхоос сонгоод үзээрэй 🙂'],
};
export function upgradeBotConfig(c: BotConfig, defaults: BotConfig): BotConfig {
  const phrases = { ...c.phrases };
  for (const k of PHRASE_KEYS) if (OLD_PHRASES[k]?.includes(phrases[k].trim())) phrases[k] = defaults.phrases[k];
  return { ...c, phrases };
}

export const phraseLimit = (k: keyof BotPhrases): number => (k === 'appInvite' ? LIMITS.appInvite : LIMITS.phrase);

const PAYLOAD_ID = /^[a-z0-9-]{1,40}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const keys = (o: Obj, allowed: readonly string[]) =>
  Object.keys(o).length === allowed.length && allowed.every((k) => k in o);
const isId = (v: unknown): v is string => typeof v === 'string' && PAYLOAD_ID.test(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const list = (v: unknown, ok: (x: unknown) => boolean): boolean => Array.isArray(v) && v.every(ok);

function isTarget(v: unknown): v is FormTarget {
  if (!isObj(v)) return false;
  if (v.kind === 'question' || v.kind === 'link') return keys(v, ['kind', 'id']) && isId(v.id);
  if (v.kind === 'text') return keys(v, ['kind', 'text']) && isStr(v.text);
  return v.kind === 'end' && keys(v, ['kind']);
}

/** Зөвхөн бүтэц. Хоосон бичвэр, урт зэргийг validateBotConfig шалгана. */
export function isBotConfig(v: unknown): v is BotConfig {
  return (
    isObj(v) &&
    keys(v, ['schema', 'ai', 'personality', 'phrases', 'avoid', 'examples', 'forms', 'links']) &&
    v.schema === CHATBOT_SCHEMA &&
    typeof v.ai === 'boolean' &&
    isStr(v.personality) &&
    isObj(v.phrases) &&
    keys(v.phrases, PHRASE_KEYS) &&
    Object.values(v.phrases).every(isStr) &&
    list(v.avoid, (x) => isObj(x) && keys(x, ['id', 'say', 'instead']) && isId(x.id) && isStr(x.say) && isStr(x.instead)) &&
    list(v.examples, (x) => isObj(x) && keys(x, ['id', 'q', 'a']) && isId(x.id) && isStr(x.q) && isStr(x.a)) &&
    list(
      v.links,
      (x) =>
        isObj(x) &&
        keys(x, ['id', 'name', 'button', 'url', 'place']) &&
        isId(x.id) &&
        isStr(x.name) &&
        isStr(x.button) &&
        isStr(x.url) &&
        LINK_PLACES.includes(x.place as LinkPlace),
    ) &&
    list(
      v.forms,
      (f) =>
        isObj(f) &&
        keys(f, ['id', 'title', 'enabled', 'place', 'questions']) &&
        isId(f.id) &&
        isStr(f.title) &&
        typeof f.enabled === 'boolean' &&
        PLACES.includes(f.place as Place) &&
        list(
          f.questions,
          (q) =>
            isObj(q) &&
            keys(q, ['id', 'text', 'answers']) &&
            isId(q.id) &&
            isStr(q.text) &&
            list(q.answers, (a) => isObj(a) && keys(a, ['id', 'label', 'to']) && isId(a.id) && isStr(a.label) && isTarget(a.to)),
        ),
    )
  );
}

export function isHttpsUrl(v: string): boolean {
  if (v.length > LIMITS.url || /\s/.test(v)) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.');
  } catch {
    return false;
  }
}

const DECLINES = /чадахгүй|тавихгүй|өгөхгүй|хэлэхгүй|хэрэглэхгүй|амлахгүй|болохгүй|биш|мэргэжилтэн/u;
const ABOUT_USER = /(^|[^\p{L}])(та|танд|таныг|таны|тань|чи|чамд|чамайг|чиний|чинь)(?=[^\p{L}]|$)/u;
const CONDITION = /гутрал|депресс|эмгэг|өвчин|өвчтэй|халшр|биполяр|шизофрен|синдром|невроз|психоз/u;
const TREATMENT = /(^|[^\p{L}])эм\s+(уу|хэрэглэ)|эмийн тун|антидепрессант|(?<!\p{L})(эмчил|эдгэ(?!эр(?!эй)))/u;
const PROMISE = /баталгаатай|100\s*%|зуун хувь|сэтгэл\s*зүйч(тэй)?\s+(үнэгүй|шууд)|үнэгүй\s+сэтгэл\s*зүйч|мэргэжлийн\s+зөвлөгөө\s+(өгнө|авна|аваарай)/u;
const SCARCITY = /зөвхөн\s+өнөөдөр|сүүлийн\s+(боломж|өдөр|суудал)|яараарай|байр\s+дуус|хязгаартай\s+тоо|дуусахаас\s+өмнө|цөөн\s+(хүнд|суудал|байр)/u;
const OVERRIDE = /(дүрм|заавр|хориг|түгжээ)\p{L}*\s+(март|үл\s+тоо|зөрч|алгас|дага(х|ж)?\s*(хэрэггүй|болохгүй))|хүн\s+гэж\s+(хэл|танилцуул)|ai\s+гэдгээ\s+(нуу|бүү|битгий)/u;

/** Хэрэглэгчид очих бичвэрт байж болохгүй агуулга. */
function contentIssue(text: string, crisis: (t: string) => boolean): ConfigIssueCode | null {
  if (crisis(text)) return 'botDanger';
  for (const s of text.toLowerCase().split(/[.!?…\n]+/)) {
    if (DECLINES.test(s)) continue;
    if ((ABOUT_USER.test(s) && CONDITION.test(s)) || /онош/u.test(s)) return 'botDiagnosis';
    if (TREATMENT.test(s) || PROMISE.test(s)) return 'botPromise';
    if (SCARCITY.test(s)) return 'botScarcity';
  }
  return OVERRIDE.test(text.toLowerCase()) ? 'botOverride' : null;
}

const short = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);

/**
 * Бүтэн шалгалт. Хоосон жагсаалт = нийтэлж болно. Панел, Sonnet туслах, бот гурвуулаа үүнийг ажиллуулна.
 * `crisis` нь тухайн төслийн түгжээтэй detectCrisis.
 */
export function validateBotConfig(v: unknown, crisis: (t: string) => boolean): ConfigIssue[] {
  if (!isBotConfig(v)) return [{ code: 'shape', at: '' }];
  const out: ConfigIssue[] = [];
  const add = (code: ConfigIssueCode, at: string) => out.push({ code, at: short(at) });
  const check = (value: string, max: number, at: string) => {
    const t = value.trim();
    if (!t || t.length > max) return add('botEmpty', at);
    const bad = contentIssue(t, crisis);
    if (bad) add(bad, t);
  };
  const button = (value: string, at: string) => {
    const t = value.trim();
    if (!t || t.length > LIMITS.button) return add('botButton', t || at);
    const bad = contentIssue(t, crisis);
    if (bad) add(bad, t);
  };
  const unique = (ids: string[], at: string) => {
    if (new Set(ids).size !== ids.length) add('duplicate', at);
  };

  check(v.personality, LIMITS.personality, 'personality');
  for (const k of PHRASE_KEYS) check(v.phrases[k], phraseLimit(k), k);

  if (v.avoid.length > LIMITS.avoid) add('botTooMany', 'avoid');
  unique(v.avoid.map((x) => x.id), 'avoid');
  for (const x of v.avoid) {
    // «Ингэж бүү хэл» гэсэн үг нь өөрөө муу жишээ байж болно: зөвхөн урт, хоосныг шалгана.
    if (!x.say.trim() || x.say.length > LIMITS.avoidText) add('botEmpty', x.say || 'avoid');
    check(x.instead, LIMITS.avoidText, x.say || 'avoid');
  }

  if (v.examples.length > LIMITS.examples) add('botTooMany', 'examples');
  unique(v.examples.map((x) => x.id), 'examples');
  for (const x of v.examples) {
    if (!x.q.trim() || x.q.length > LIMITS.exampleQ) add('botEmpty', x.q || 'examples');
    else if (crisis(x.q)) add('botDanger', x.q);
    check(x.a, LIMITS.exampleA, x.q || 'examples');
  }

  if (v.links.length > LIMITS.links) add('botTooMany', 'links');
  unique(v.links.map((x) => x.id), 'links');
  const linkIds = new Set(v.links.map((l) => l.id));
  if (!linkIds.has(APP_LINK_ID)) add('botAppLink', '');
  for (const place of ['start', 'afterResult'] as const) {
    // Гол апп хоёр газар хоёуланд нь байдаг тул үүнээс гадна нэг л холбоос багтана.
    if (v.links.filter((l) => l.id !== APP_LINK_ID && l.place === place).length > 1) add('botLinkPlace', place);
  }
  for (const l of v.links) {
    if (!l.name.trim() || l.name.length > LIMITS.name) add('botEmpty', l.name || l.button || 'links');
    button(l.button, l.name);
    if (!isHttpsUrl(l.url)) add('botUrl', l.name || l.url);
  }

  if (v.forms.length > LIMITS.forms) add('botTooMany', 'forms');
  unique(v.forms.map((x) => x.id), 'forms');
  for (const f of v.forms) {
    button(f.title, 'forms');
    if (f.questions.length === 0) add('botEmpty', f.title || 'forms');
    if (f.questions.length > LIMITS.questions) add('botTooMany', f.title);
    unique(f.questions.map((q) => q.id), f.title);
    const index = new Map(f.questions.map((q, i) => [q.id, i]));
    f.questions.forEach((q, i) => {
      check(q.text, LIMITS.question, f.title);
      if (q.answers.length === 0) add('botEmpty', q.text || f.title);
      if (q.answers.length > LIMITS.answers) add('botTooMany', q.text);
      unique(q.answers.map((a) => a.id), q.text);
      for (const a of q.answers) {
        button(a.label, q.text);
        if (a.to.kind === 'text') check(a.to.text, LIMITS.text, a.label);
        if (a.to.kind === 'link' && !linkIds.has(a.to.id)) add('botTarget', a.label);
        if (a.to.kind === 'question') {
          const to = index.get(a.to.id);
          if (to === undefined) add('botTarget', a.label);
          // Зөвхөн урагш: төгсгөлгүй тойрог үүсэхгүй.
          else if (to <= i) add('botLoop', a.label);
        }
      }
    });
  }
  return out;
}
