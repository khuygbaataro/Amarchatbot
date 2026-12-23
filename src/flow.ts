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
  /** Энэ ярианд AI хэдэн удаа хариулсан. Эхнийх дээр AI гэдгээ хэлнэ, товчийг хааяа л харуулна. */
  turn?: number;
}

export const PAYLOAD = {
  start: 'START',
  consent: 'CONSENT',
  decline: 'DECLINE',
  hotline: 'HOTLINE',
  app: 'APP',
  finish: 'FINISH',
} as const;

const b = texts.buttons;
const TEST_VERSION = '1';
const testPayload = (answers: string) => `T|${TEST_VERSION}|${answers}`;
/** Дэмжлэгийн зурвасын дараа үргэлжлүүлэх. */
const goOnPayload = (answers: string) => `G|${TEST_VERSION}|${answers}`;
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

const withReplies = (m: OutMessage, replies: Reply[]): OutMessage => (replies.length ? { ...m, replies } : m);

/** Сонголтын жагсаалт: ойлгоогүй, AI хариулсны дараа г.м. */
function menu(d: FlowDeps, text: string): OutMessage {
  return { text, replies: [startReply, { title: appLink(d.config).button, payload: PAYLOAD.app }, ...formReplies(d, 'start')] };
}

function greeting(d: FlowDeps): OutMessage[] {
  const extra = d.config.links.find((l) => l.id !== APP_LINK_ID && l.place === 'start');
  return [
    { text: d.config.phrases.greeting },
    withReplies(
      {
        text: d.ai ? texts.disclosure : texts.disclosureNoAi,
        buttons: [{ kind: 'postback', title: b.startTest, payload: PAYLOAD.start }, url(appLink(d.config)), ...(extra ? [url(extra)] : [])],
      },
      formReplies(d, 'start'),
    ),
  ];
}

function consent(d: FlowDeps): OutMessage[] {
  return [
    { text: d.config.phrases.testIntro },
    { text: texts.consent, replies: [{ title: b.agree, payload: PAYLOAD.consent }, { title: b.decline, payload: PAYLOAD.decline }] },
  ];
}

function question(answers: string): OutMessage {
  const n = answers.length + 1;
  const options = OPTIONS.map((o) => `${o.shown} – ${o.text}`).join('\n');
  return {
    text: `${n}/${COUNT}\n\n${ITEMS[n - 1]}\n\n${options}\n\n${texts.questionHint}`,
    replies: OPTIONS.map((o) => ({ title: o.shown, payload: testPayload(answers + o.v) })),
  };
}

function appInvite(d: FlowDeps): OutMessage {
  return { text: `${d.config.phrases.appInvite}\n\n${texts.browserHint}`, buttons: [url(appLink(d.config))] };
}

function result(d: FlowDeps, answers: string): OutMessage[] {
  const r = scoreAnswers(answers);
  const main = `${texts.resultTitle.replace('{score}', String(r.score))}\n${r.label}\n\n${r.text}\n\n${texts.resultNote}`;
  const again: Button = { kind: 'postback', title: b.again, payload: PAYLOAD.start };
  // Эрсдэлтэй хариулт өгсөн бол апп руу урихгүй, тусламжийн утсыг сүүлд нь үлдээнэ.
  if (anyRisk(answers)) return [{ text: main }, { text: texts.resultSupport, buttons: [again] }];
  const extra = d.config.links.find((l) => l.id !== APP_LINK_ID && l.place === 'afterResult');
  const invite = appInvite(d);
  return [
    { text: main },
    { text: d.config.phrases.afterResult },
    withReplies({ ...invite, buttons: [...(invite.buttons ?? []), ...(extra ? [url(extra)] : []), again] }, formReplies(d, 'afterResult')),
  ];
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
    case 'GET_STARTED':
      return greeting(d);
  }
  const t = /^([TG])\|1\|([0-3]{1,10})$/.exec(payload);
  if (t?.[2]) return test(d, t[2], t[1] === 'G');
  const f = /^F\|(\d{1,9})\|([a-z0-9-]{1,40})\|([a-z0-9-]{0,40})\|([a-z0-9-]{0,40})$/.exec(payload);
  if (f) return form(d, f[1] ?? '', f[2] ?? '', f[3] ?? '', f[4] ?? '');
  return expired(d);
}

const GREETING = /^(сайн уу|сайн байна уу|сайн бн уу|амар байна уу|сн уу|sain uu|sain baina uu|sain bn uu|amar baina uu|sn uu|hi|hello|start|эхлэх|ehleh)[\s!?.🙂👋]*$/iu;
const START_TEST = /^(тест( эхлэх| өгье| өгөх| бөглөх| бөглье)?|test( ehleh| ugyu| uguh)?)[\s!?.]*$/iu;

/** Яриа тасалдуулахгүйн тулд товчийг хариу бүрд биш. Доод цэсэнд үргэлж бий. */
const MENU_EVERY = 4;

async function onText(d: FlowDeps, raw: string): Promise<OutMessage[]> {
  const text = raw.trim();
  // Юунаас ч өмнө. Илэрвэл AI дуудахгүй, тест, апп санал болгохгүй.
  if (detectCrisis(text).crisis) return [{ text: texts.crisis }];
  if (!text) return [menu(d, d.config.phrases.notUnderstood)];
  if (GREETING.test(text)) return greeting(d);
  if (START_TEST.test(text)) return consent(d);
  if (/^[1-4]$/.test(text)) return [{ text: texts.typedAnswer, replies: [startReply] }];
  if (!d.ai) return [menu(d, d.config.phrases.notUnderstood)];
  const v = await d.ai(text.slice(0, 1000));
  if (v.kind === 'concern') return [{ text: texts.crisis }];
  if (v.kind === 'fallback') return [menu(d, texts.aiFallback)];
  const turn = d.turn ?? 0;
  if (turn === 0) return [menu(d, `${v.text}\n\n${texts.aiNote}`)];
  return [turn % MENU_EVERY === 0 ? menu(d, v.text) : { text: v.text }];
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
