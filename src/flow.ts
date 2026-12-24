// Ярианы логик. Тестийн явц товчны payload дотор явна. Товч зөвхөн асуултын 1–4 (ба админы асуумж): бусад үед энгийн яриа.
// Messenger, сүлжээний талаар юу ч мэдэхгүй тул webhook, админы туршилт, тест бүгд үүнийг ашиглана.
import { detectCrisis } from '../source/crisis';
import texts from '../content/bot.json';
import type { AiVerdict } from './ai';
import { APP_LINK_ID } from './config';
import type { BotConfig, BotForm, BotLink, FormQuestion } from './config';
import type { OutMessage, Reply } from './messages';
import { anyRisk, COUNT, ITEMS, OPTIONS, scoreAnswers } from './rosenberg';

export type Input =
  | { type: 'start' }
  | { type: 'payload'; payload: string; ad?: true }
  /** ad: Boost-ын зараас орж ирсэн. Зар өөрөө «Амар байна уу» гэж мэндэлсэн байгаа. */
  | { type: 'text'; text: string; ad?: true }
  /** Манай зурвас дээр like, зүрх дарсан. */
  | { type: 'reaction' }
  | { type: 'attachment' };

export interface FlowDeps {
  /** Тест саяхан эхэлсэн: хоёр дахь товшилтод дахин эхлүүлэхгүй. */
  justStarted?: () => boolean;
  config: BotConfig;
  /** Нийтэлсэн хувилбар (0 = анхны). Хуучин асуумжийн товчийг таних зорилготой. */
  version: number;
  /** null = AI унтраалттай. */
  ai: ((text: string) => Promise<AiVerdict>) | null;
  /** Энэ ярианы тест: түр ойд л байна. AI руу зөвхөн нийт дүн явна. */
  test?: TestState | undefined;
  /** Тестийн явц, AI-ийн ойд үлдэх ерөнхий өгүүлбэр (хариултгүй). */
  note?: (test: TestState | undefined, say?: string) => void;
}
export interface TestState {
  answers: string;
  /** Дөнгөж юу асуусан: үр дүнгийн талаар ярилцах уу, аппыг үзэх үү. */
  ask?: 'explain' | 'app' | undefined;
  /** Аппыг нэг удаа санал болгосон. */
  invited?: boolean | undefined;
}

export const PAYLOAD = {
  start: 'START',
  consent: 'CONSENT',
  decline: 'DECLINE',
  hotline: 'HOTLINE',
  app: 'APP',
  finish: 'FINISH',
  talk: 'TALK',
} as const;

const TEST_VERSION = '1';
const testPayload = (answers: string) => `T|${TEST_VERSION}|${answers}`;
const formPayload = (version: number, form: string, question = '', answer = '') => `F|${version}|${form}|${question}|${answer}`;

const linkText = (l: BotLink): string => `${l.name}\n${l.url}`;

function appLink(c: BotConfig): BotLink {
  const l = c.links.find((x) => x.id === APP_LINK_ID);
  if (!l) throw new Error('app link missing'); // validateBotConfig баталгаажуулсан
  return l;
}

function formReplies(d: FlowDeps, place: 'start' | 'afterResult'): Reply[] {
  return d.config.forms
    .filter((f) => f.enabled && (f.place === place || f.place === 'both'))
    .map((f) => ({ title: f.title, payload: formPayload(d.version, f.id) }));
}

const withForms = (d: FlowDeps, text: string, place: 'start' | 'afterResult'): OutMessage => {
  const replies = formReplies(d, place);
  return replies.length ? { text, replies } : { text };
};

/** Зар аль хэдийн мэндэлсэн: админы мэндчилгээний эхний «Амар байна уу?»-г давтахгүй. */
export function adGreeting(c: BotConfig): string {
  const full = c.phrases.greeting;
  return full.replace(/^(сайн|амар)\s+(байна\s+)?уу[^\p{L}\d]*/iu, '') || full;
}

/** Зарын бэлэн асуулт: Meta өөрөө «Тэгье! …» гэж хариулсан байдаг. */
export const isAdQuestion = (text: string): boolean => text.trim().replace(/[\s!?.]+$/u, '').toLowerCase() === texts.adQuestion.toLowerCase();

/** Манай ботын өөрийн товч эсэх. Зарын асуулт өөр payload-той ирж болно. */
export const isOwnPayload = (p: string): boolean => p === 'GET_STARTED' || (Object.values(PAYLOAD) as string[]).includes(p) || /^[TGEF]\|/.test(p);

function greeting(d: FlowDeps, ad = false): OutMessage[] {
  const extra = d.config.links.find((l) => l.id !== APP_LINK_ID && l.place === 'start');
  const text = ad ? adGreeting(d.config) : d.config.phrases.greeting; // яг админы бичсэнээр
  return extra ? [{ text }, withForms(d, linkText(extra), 'start')] : [withForms(d, text, 'start')];
}

function question(d: FlowDeps, answers: string): OutMessage {
  d.note?.({ answers, invited: d.test?.invited }, answers ? undefined : texts.aiSaysStarted);
  const n = answers.length + 1;
  const options = OPTIONS.map((o) => `${o.shown} – ${o.text}`).join('\n');
  return {
    text: `${n}/${COUNT}\n\n${ITEMS[n - 1]}\n\n${options}`,
    replies: OPTIONS.map((o) => ({ title: o.shown, payload: testPayload(answers + o.v) })),
  };
}

/** Тест эхлэх: юунд тустай, дараа нь юу болох, төлбөргүйг хэлээд 1-р асуулт. Дөнгөж эхэлсэн бол давтахгүй. */
const begin = (d: FlowDeps): OutMessage[] => (d.justStarted?.() ? [] : [{ text: d.config.phrases.testIntro }, question(d, '')]);

/** Эхлээд асууна, холбоосыг зөвшөөрсний дараа л явуулна. */
function appInvite(d: FlowDeps, answers: string): OutMessage {
  d.note?.({ answers, ask: 'app', invited: true }, texts.aiSaysInvited);
  const text = d.config.phrases.appInvite;
  return { text: text.includes('?') ? text : `${text}\n\n${texts.appAsk}` };
}

function appHow(d: FlowDeps): OutMessage[] {
  d.note?.(d.test && { ...d.test, ask: undefined, invited: true }, texts.aiSaysApp);
  return [{ text: texts.appHow.replace('{url}', appLink(d.config).url) }];
}

/** Нэг богино зурвас, төгсгөлд нь «ярилцах уу?». */
function result(d: FlowDeps, answers: string): OutMessage[] {
  d.note?.({ answers, ask: 'explain', invited: d.test?.invited }, `${texts.aiSaysResult} ${d.config.phrases.afterResult}`);
  const r = scoreAnswers(answers);
  const main = `${texts.resultTitle}\n${texts.resultScore.replace('{score}', String(r.score)).replace('{label}', r.label)}\n${texts.resultNote}`;
  // Зөвхөн оноо бага БӨГӨӨД 6, 9-р асуултад бүрэн санал нийлсэн үед, нэг л удаа.
  const support = r.low && anyRisk(answers) ? `\n\n${texts.resultSupport}` : '';
  const text = `${main}${support}\n\n${d.config.phrases.afterResult}`;
  const extra = d.config.links.find((l) => l.id !== APP_LINK_ID && l.place === 'afterResult');
  return extra ? [{ text: linkText(extra) }, withForms(d, text, 'afterResult')] : [withForms(d, text, 'afterResult')];
}

/** Сэтгэл зүйчийн тайлбар үг үсгээрээ, дараа нь аппыг нэг удаа санал болгоно. */
function explanation(d: FlowDeps, answers: string): OutMessage[] {
  const invited = d.test?.invited ?? false;
  d.note?.({ answers, invited }, texts.aiSaysExplained);
  const text = scoreAnswers(answers).text;
  return invited ? [{ text }] : [{ text }, appInvite(d, answers)];
}

const test = (d: FlowDeps, answers: string): OutMessage[] => (answers.length === COUNT ? result(d, answers) : [question(d, answers)]);

const expired = (): OutMessage[] => [{ text: texts.expired }];

function askForm(d: FlowDeps, f: BotForm, q: FormQuestion): OutMessage[] {
  return [{ text: q.text, replies: q.answers.map((a) => ({ title: a.label, payload: formPayload(d.version, f.id, q.id, a.id) })) }];
}

function form(d: FlowDeps, version: string, formId: string, questionId: string, answerId: string): OutMessage[] {
  const f = d.config.forms.find((x) => x.id === formId && x.enabled);
  const first = f?.questions[0];
  if (!f || !first) return expired();
  if (!questionId) return askForm(d, f, first);
  // Дундуур нь админ шинэчилсэн бол хуучин хариултыг тааж холбохгүй.
  if (Number(version) !== d.version) return expired();
  const to = f.questions.find((q) => q.id === questionId)?.answers.find((a) => a.id === answerId)?.to;
  if (!to) return expired();
  if (to.kind === 'question') {
    const next = f.questions.find((q) => q.id === to.id);
    return next ? askForm(d, f, next) : expired();
  }
  if (to.kind === 'text') return [{ text: to.text }];
  if (to.kind === 'link') {
    const l = d.config.links.find((x) => x.id === to.id);
    return l ? [{ text: linkText(l) }] : expired();
  }
  return [{ text: texts.formEnd }];
}

function onPayload(d: FlowDeps, payload: string, ad = false): OutMessage[] {
  switch (payload) {
    case PAYLOAD.start:
    case PAYLOAD.consent:
      return begin(d);
    case PAYLOAD.decline:
    case PAYLOAD.finish:
      return [{ text: texts.declined }];
    case PAYLOAD.hotline:
      return [{ text: texts.hotline }];
    case PAYLOAD.app:
      return appHow(d);
    case PAYLOAD.talk:
      return d.ai ? [{ text: texts.talkOpen }] : [{ text: d.config.phrases.notUnderstood }];
    case 'GET_STARTED':
      return greeting(d, ad);
  }
  // G, E, TALK, APP: өмнөх хувилбарын товч чатад үлдсэн байж болно.
  const t = /^[TG]\|1\|([0-3]{1,10})$/.exec(payload);
  if (t?.[1]) return test(d, t[1]);
  const e = /^E\|1\|([0-3]{10})$/.exec(payload);
  if (e?.[1]) return explanation(d, e[1]);
  const f = /^F\|(\d{1,9})\|([a-z0-9-]{1,40})\|([a-z0-9-]{0,40})\|([a-z0-9-]{0,40})$/.exec(payload);
  if (f) return form(d, f[1] ?? '', f[2] ?? '', f[3] ?? '', f[4] ?? '');
  return expired();
}

const GREETING = /^(сайн уу|сайн байна уу|сайн бн уу|амар байна уу|сн уу|sain uu|sain baina uu|sain bn uu|amar baina uu|sn uu|hi|hello|start|эхлэх|ehleh)[\s!?.🙂👋]*$/iu;
/** Яриаг шинээр эхлүүлэх: түр ойг арилгаад мэндчилгээнээс эхэлнэ. */
const RESET = /^(reset|restart|clear|рестарт|ресет|шинээр( эхэл\p{L}*| эхл\p{L}*)?|дахин эхл?э?л\p{L}*|эхнээс( нь)?( эхэл\p{L}*| эхл\p{L}*)?|(shineer|shineeer|dahin|ehnees( n| ni)?)( e+h\p{L}*)|shineer|ehnees( n| ni)?|мэндчилгээ\p{L}*( \p{L}+)?|mendchilgee\p{L}*( \p{L}+)?)( ee| ээ| дээ| даа| шүү)?[\s!?.🙂]*$/iu;
const ASK_GREETING = /^(мэндчилгээ|mendchilgee)\p{L}*\s.*(явуул|эхл|эхэл|y[aw]*v?uul|ehl|ehel)/iu;
export const isReset = (text: string): boolean => {
  const t = text.trim();
  return RESET.test(t) || (t.length <= 80 && ASK_GREETING.test(t));
};
/** Тест өгөх хүсэлт, тестийн талаар асуусан богино зурвас. Бусдыг AI ялгаж «test» гэж тэмдэглэнэ. */
const TEST_ONLY = /^(тест|test)[\s!?.]*$/iu;
const TEST_WISH = /(^|\s)(тест|test)\p{L}*\s+(\p{L}+\s+)?(өг|эхл|эхэл|бөгл|хий|байна уу|байгаа юу|бий юу|бн уу|ug|uy|og|ehl|ehel|bogl|bugl|hii|hiy|baina uu|baigaa yu|bii yu|bn uu)/iu;
const TEST_NOT = /гүй|битгий|болих|болье|өгсөн|өгчих|хийсэн|хийчих|бөглөсөн|оноо|дүн|gui(?!\p{L})|gu(?!\p{L})|gvi|bitgii|bolih|boliy|ugsun|ogson|ugchih|hiisen|hiichih|onoo|dun(?!\p{L})/iu;
const wantsTest = (t: string): boolean => TEST_ONLY.test(t) || (t.length <= 60 && TEST_WISH.test(t) && !TEST_NOT.test(t));

const END = '( ээ| аа| даа| шүү| тэг| ee| aa| daa| shuu| teg)?[\\s!?.🙂🌿👍]*$';
const YES = new RegExp(`^(тийм|тэг\\p{L}*|за|ок|окей|болно|болох|өгөөч|өгөөрэй|хүсэж байна|tiim|tiimee|teg\\p{L}*|za|zaa|ok|okey|okay|yes|bolno|ugooch|uguuch|ogooch|👍)${END}`, 'iu');
/** Like, зөвшөөрсөн эможи дангаараа: «тийм». */
export const LIKE = /^(like|лайк|(?:👍|👌|❤|♥|💚|🥰|😍|🙏|👏|😊|🙂)[\p{Emoji_Modifier}\ufe0f]*|\s)+$/iu;
const isYes = (t: string): boolean => YES.test(t) || LIKE.test(t);
const NO = new RegExp(`^(үгүй|хэрэггүй|болье|дараа|ugui|vgvi|ugu|hereggui|heregguie|boliy|daraa|no)${END}`, 'iu');
const YES_APP = /^((тийм|тэгье|за|ok|tiim|tegey|za) )?(үзье|үзэе|үзнэ|сонирх\p{L}*|явуул\p{L}*|uz(ey|ie|ii|ne)|sonirh\p{L}*|y[av]*w?uul\p{L}*)[\s!?.🙂👍]*$/iu;
const EXPLAIN = /тайлбар|tailbar/iu;
const EXPLAIN_NOT = /гүй|битгий|gui(?!\p{L})|gu(?!\p{L})|gvi|bitgii/iu;

async function onText(d: FlowDeps, raw: string, ad = false): Promise<OutMessage[]> {
  const text = raw.trim();
  // Юунаас ч өмнө. Илэрвэл AI дуудахгүй, тест, апп санал болгохгүй.
  if (detectCrisis(text).crisis) return [{ text: texts.crisis }];
  if (!text) return [{ text: d.config.phrases.notUnderstood }];
  if (GREETING.test(text) || isReset(text)) return greeting(d, ad);
  const done = d.test?.answers.length === COUNT ? d.test : undefined;
  if (done) {
    if (done.ask === 'app' && (isYes(text) || YES_APP.test(text))) return appHow(d);
    if (done.ask === 'explain' && !done.invited && NO.test(text)) return [appInvite(d, done.answers)];
    if ((done.ask === 'explain' && isYes(text)) || (!done.invited && text.length <= 60 && EXPLAIN.test(text) && !EXPLAIN_NOT.test(text))) return explanation(d, done.answers);
  }
  if (wantsTest(text)) return begin(d);
  if (/^[1-4]$/.test(text)) {
    // Товч дарахын оронд тоогоо бичсэн.
    if (d.test && !done) return test(d, d.test.answers + String(Number(text) - 1));
    return [{ text: texts.typedAnswer }];
  }
  if (!d.ai) return [{ text: d.config.phrases.notUnderstood }];
  const v = await d.ai(text.slice(0, 1000));
  if (v.kind === 'concern') return [{ text: texts.crisis }];
  if (v.kind === 'fallback') return [{ text: texts.aiFallback }];
  if (v.test) return begin(d);
  if (v.explain && done) return explanation(d, done.answers);
  if (v.app) return appHow(d);
  if (done?.ask) d.note?.({ ...done, ask: undefined });
  return [{ text: v.text }];
}

/** Асуулт хүлээж байвал «тийм», үгүй бол зүгээр like: хариу бичихгүй. */
function onReaction(d: FlowDeps): OutMessage[] {
  if (d.test?.answers.length !== COUNT) return [];
  if (d.test.ask === 'explain') return explanation(d, d.test.answers);
  return d.test.ask === 'app' ? appHow(d) : [];
}

export async function respond(input: Input, d: FlowDeps): Promise<OutMessage[]> {
  switch (input.type) {
    case 'start':
      return greeting(d);
    case 'payload':
      return onPayload(d, input.payload, input.ad);
    case 'text':
      return onText(d, input.text, input.ad);
    case 'reaction':
      return onReaction(d);
    case 'attachment':
      return [{ text: texts.attachment }];
  }
}
