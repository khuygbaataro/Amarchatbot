// Messenger-гүйгээр бүтэн яриаг терминал дээр харуулна. Сүлжээ ашиглахгүй, AI-ийн хариу жишээ.
//   npm run simulate            → 10 асуулт, үр дүн
//   npm run simulate -- risk    → 6-р асуултад эрсдэлтэй хариулт
import { respond } from '../src/flow';
import type { Input } from '../src/flow';
import { DEFAULT_CONFIG } from '../src/liveConfig';
import type { OutMessage } from '../src/messages';

const risk = process.argv.includes('risk');
const picks = risk ? ['3', '2', '3', '3', '2', '4'] : ['3', '2', '3', '4', '2', '1', '4', '2', '1', '3'];
const ai = async () => ({ kind: 'reply' as const, text: '(жишээ AI хариу)' });

async function say(shown: string, input: Input): Promise<OutMessage[]> {
  console.log(`\n>>> ${shown}`);
  const out = await respond(input, { config: DEFAULT_CONFIG, version: 0, ai });
  for (const m of out) {
    console.log(`\n${m.text.split('\n').map((l) => `  ${l}`).join('\n')}`);
    for (const b of m.buttons ?? []) console.log(`  [ ${b.title} ]${b.kind === 'url' ? ` → ${b.url}` : ''}`);
    if (m.replies) console.log(`  ${m.replies.map((r) => `( ${r.title} )`).join(' ')}`);
  }
  return out;
}

async function main() {
  await say('Сайн байна уу', { type: 'text', text: 'Сайн байна уу' });
  await say('[Тест эхлэх]', { type: 'payload', payload: 'START' });
  let out = await say('[Зөвшөөрч байна]', { type: 'payload', payload: 'CONSENT' });
  for (const p of picks) {
    const r = out.at(-1)?.replies?.find((x) => x.title === p);
    if (!r) throw new Error('no button');
    out = await say(`[${p}]`, { type: 'payload', payload: r.payload });
  }
}
void main();
