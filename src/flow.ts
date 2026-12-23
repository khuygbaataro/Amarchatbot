// Ярианы логик. Төлөв хадгалахгүй: тестийн явц товчны payload дотор явна.
// Messenger, сүлжээний талаар юу ч мэдэхгүй тул webhook, админы туршилт, тест бүгд үүнийг ашиглана.
import { detectCrisis } from '../source/crisis';
import texts from '../content/bot.json';
import type { AiVerdict } from './ai';
import { APP_LINK_ID } from './config';
import type { BotConfig, BotForm, BotLink, FormQuestion } from './config';
import type { Button, OutMessage, Reply } from './messages';
import { anyRisk, COUNT, isRisk, ITEMS, OPTIONS, scoreAnswers } from './rosenberg';

export type Input =
  | { type: 'start' }
  | { type: 'payload'; payload: string }
  | { type: 'text'; text: string }
  | { type: 'attachment' };

export interface FlowDeps {
  config: BotConfig;
  /** Нийтэлсэн хувилбар (0 = анхны). Хуучин асуумжийн товчийг таних зорилготой. */
  version: number;
  /** null = AI унтраалттай. */
  ai: ((text: string) => Promise<AiVerdict>) | null;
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

const b = texts.buttons;
const TEST_VERSION = '1';
const testPayload = (answers: string) => `T|${TEST_VERSION}|${answers}`;
/** Дэмжлэгийн зурвасын дараа үргэлжлүүлэх. */
const goOnPayload = (answers: string) => `G|${TEST_VERSION}|${answers}`;
/** Үр дүнгийн тайлбар: оноог сервер санадаггүй тул товчинд явна. */
const explainPayload = (answers: string) => `E|${TEST_VERSION}|${answers}`;
const formPayload = (version: number, form: string, question = '', answer = '') => `F|${version}|${form}|${question}|${answer}`;

const url = (l: BotLink): Button => ({ kind: 'url', title: l.button, url: l.url });
const startReply: Reply = { title: b.startTest, payload: PAYLOAD.start };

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


/** Сонголтын жагсаалт: ойлгоогүй, AI хариулсны дараа г.м. */
function menu(d: FlowDeps, text: string): OutMessage {
  return { text, replies: [startReply, { title: appLink(d.config).button, payload: PAYLOAD.app }, ...formReplies(d, 'start')] };
}

function greeting(d: FlowDeps): OutMessage[] {
  const extra = d.config.links.find((l) => l.id !== APP_LINK_ID && l.place === 'start');
  const replies = [startReply, ...formReplies(d, 'start')];
  const text = d.config.phrases.greeting; // яг админы бичсэнээр
  return extra ? [{ text }, { text: extra.name, buttons: [url(extra)], replies }] : [{ text, replies }];
}

function consent(d: FlowDeps): OutMessage[] {
  return [{ text: d.config.phrases.testIntro, replies: [{ title: b.agree, payload: PAYLOAD.consent }] }];
}

function question(answers: string): OutMessage {
  const n = answers.length + 1;
  const options = OPTIONS.map((o) => `${o.shown} – ${o.text}`).join('\n');
  return {
    text: `${n}/${COUNT}\n\n${ITEMS[n - 1]}\n\n${options}`,
    replies: OPTIONS.map((o) => ({ title: o.shown, payload: testPayload(answers + o.v) })),
  };
}

function appInvite(d: FlowDeps): OutMessage {
  return { text: `${d.config.phrases.appInvite}\n\n${texts.browserHint}`, buttons: [url(appLink(d.config))] };
}

/** Нэг богино зурвас. Сэтгэл зүйчийн урт тайлбар «Тайлбар унших» дээр үг үсгээрээ гарна. */
function result(d: FlowDeps, answers: string): OutMessage[] {
  const r = scoreAnswers(answers);
  const main = `${texts.resultTitle}\n${texts.resultScore.replace('{score}', String(r.score)).replace('{label}', r.label)}\n${texts.resultNote}`;
  const explain: Reply = { title: b.explain, payload: explainPayload(answers) };
  const again: Reply = { title: b.again, payload: PAYLOAD.start };
  // Эрсдэлтэй хариулт өгсөн бол апп, яриа руу урихгүй, тусламжийн утсыг сүүлд нь үлдээнэ.
  if (anyRisk(answers)) return [{ text: `${main}\n\n${texts.resultSupport}`, replies: [explain, again] }];
  const extra = d.config.links.find((l) => l.id !== APP_LINK_ID && l.place === 'afterResult');
  const talk: Reply[] = d.ai ? [{ title: b.talk, payload: PAYLOAD.talk }] : [];
  const replies = [...talk, explain, { title: appLink(d.config).button, payload: PAYLOAD.app }, again, ...formReplies(d, 'afterResult')];
  const text = d.ai ? `${main}\n\n${d.config.phrases.afterResult}` : main;
  return extra ? [{ text }, { text: extra.name, buttons: [url(extra)], replies }] : [{ text, replies }];
}

function explanation(d: FlowDeps, answers: string): OutMessage[] {
  const text = `${scoreAnswers(answers).text}\n\n${texts.explainEnd}`;
  if (anyRisk(answers)) return [{ text: `${text}\n\n${texts.resultSupport}` }];
  return [{ text, replies: [...(d.ai ? [{ title: b.talk, payload: PAYLOAD.talk }] : []), { title: appLink(d.config).button, payload: PAYLOAD.app }] }];
}

function test(d: FlowDeps, answers: string, resumed: boolean): OutMessage[] {
  const n = answers.length;
  if (!resumed && n > 0 && isRisk(answers, n)) {
    return [
      {
        text: texts.support,
        replies: [{ title: b.continue, payload: goOnPayload(answers) }, { title: b.finish, payload: PAYLOAD.finish }],
      },
    ];
  }
  return n === COUNT ? result(d, answers) : [question(answers)];
}

const expired = (d: FlowDeps): OutMessage[] => [menu(d, texts.expired)];

function askForm(d: FlowDeps, f: BotForm, q: FormQuestion): OutMessage[] {
  return [{ text: q.text, replies: q.answers.map((a) => ({ title: a.label, payload: formPayload(d.version, f.id, q.id, a.id) })) }];
}

function form(d: FlowDeps, version: string, formId: string, questionId: string, answerId: string): OutMessage[] {
  const f = d.config.forms.find((x) => x.id === formId && x.enabled);
  const first = f?.questions[0];
  if (!f || !first) return expired(d);
  if (!questionId) return askForm(d, f, first);
  // Дундуур нь админ шинэчилсэн бол хуучин хариултыг тааж холбохгүй.
  if (Number(version) !== d.version) return expired(d);
  const to = f.questions.find((q) => q.id === questionId)?.answers.find((a) => a.id === answerId)?.to;
  if (!to) return expired(d);
  if (to.kind === 'question') {
    const next = f.questions.find((q) => q.id === to.id);
    return next ? askForm(d, f, next) : expired(d);
  }
  if (to.kind === 'text') return [menu(d, to.text)];
  if (to.kind === 'link') {
    const l = d.config.links.find((x) => x.id === to.id);
    return l ? [{ text: l.name, buttons: [url(l)] }] : expired(d);
  }
  return [menu(d, texts.formEnd)];
}

function onPayload(d: FlowDeps, payload: string): OutMessage[] {
  switch (payload) {
    case PAYLOAD.start:
      return consent(d);
    case PAYLOAD.consent:
      return [question('')];
    case PAYLOAD.decline:
      return [menu(d, texts.declined)];
    case PAYLOAD.hotline:
      return [{ text: texts.hotline }];
    case PAYLOAD.app:
      return [appInvite(d)];
    case PAYLOAD.finish:
      return [{ text: texts.supportFinish }];
    case PAYLOAD.talk:
      return d.ai ? [{ text: texts.talkOpen }] : [menu(d, d.config.phrases.notUnderstood)];
    case 'GET_STARTED':
      return greeting(d);
  }
  const t = /^([TG])\|1\|([0-3]{1,10})$/.exec(payload);
  if (t?.[2]) return test(d, t[2], t[1] === 'G');
  const e = /^E\|1\|([0-3]{10})$/.exec(payload);
  if (e?.[1]) return explanation(d, e[1]);
  const f = /^F\|(\d{1,9})\|([a-z0-9-]{1,40})\|([a-z0-9-]{0,40})\|([a-z0-9-]{0,40})$/.exec(payload);
  if (f) return form(d, f[1] ?? '', f[2] ?? '', f[3] ?? '', f[4] ?? '');
  return expired(d);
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

/** Товчтой зурвасын Messenger-ийн хязгаар. */
const BUTTON_TEXT = 640;

async function onText(d: FlowDeps, raw: string): Promise<OutMessage[]> {
  const text = raw.trim();
  // Юунаас ч өмнө. Илэрвэл AI дуудахгүй, тест, апп санал болгохгүй.
  if (detectCrisis(text).crisis) return [{ text: texts.crisis }];
  if (!text) return [menu(d, d.config.phrases.notUnderstood)];
  if (GREETING.test(text) || isReset(text)) return greeting(d);
  if (wantsTest(text)) return consent(d);
  if (/^[1-4]$/.test(text)) return [{ text: texts.typedAnswer, replies: [startReply] }];
  if (!d.ai) return [menu(d, d.config.phrases.notUnderstood)];
  const v = await d.ai(text.slice(0, 1000));
  if (v.kind === 'concern') return [{ text: texts.crisis }];
  if (v.kind === 'fallback') return [menu(d, texts.aiFallback)];
  if (v.test) return consent(d);
  return [v.app && v.text.length <= BUTTON_TEXT ? { text: v.text, buttons: [url(appLink(d.config))] } : { text: v.text }];
}

export async function respond(input: Input, d: FlowDeps): Promise<OutMessage[]> {
  switch (input.type) {
    case 'start':
      return greeting(d);
    case 'payload':
      return onPayload(d, input.payload);
    case 'text':
      return onText(d, input.text);
    case 'attachment':
      return [menu(d, texts.attachment)];
  }
}
