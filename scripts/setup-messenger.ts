// Хуудасны «Эхлэх» товч, үндсэн цэс, мэндчилгээг Meta-д бүртгэнэ. Нэг удаа, мөн апп-ын холбоос солигдвол дахин.
//   npm run setup:messenger            → юу илгээхийг зөвхөн харуулна
//   npm run setup:messenger -- --apply → .env дэх PAGE_ACCESS_TOKEN-оор илгээнэ
import { existsSync } from 'node:fs';
import texts from '../content/bot.json';
import { APP_LINK_ID } from '../src/config';
import { PAYLOAD } from '../src/flow';
import { configLoader } from '../src/liveConfig';

async function main() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const { config } = await configLoader(process.env)();
  const app = config.links.find((l) => l.id === APP_LINK_ID);
  if (!app) throw new Error('app link missing');
  const profile = {
    get_started: { payload: 'GET_STARTED' },
    greeting: [{ locale: 'default', text: 'Амар байна уу? Доорх товчийг дарж эхлээрэй. Энд AI туслах хариулна.' }],
    persistent_menu: [
      {
        locale: 'default',
        composer_input_disabled: false,
        call_to_actions: [
          { type: 'postback', title: texts.buttons.startTest, payload: PAYLOAD.start },
          { type: 'web_url', title: app.button, url: app.url },
          { type: 'postback', title: texts.buttons.hotline, payload: PAYLOAD.hotline },
        ],
      },
    ],
  };
  if (!process.argv.includes('--apply')) {
    console.log(JSON.stringify(profile, null, 2));
    console.log('\nЗөвхөн харууллаа. Илгээх бол: npm run setup:messenger -- --apply');
    return;
  }
  const token = process.env.PAGE_ACCESS_TOKEN?.trim();
  if (!token) throw new Error('PAGE_ACCESS_TOKEN .env дотор алга');
  const res = await fetch(`https://graph.facebook.com/${process.env.GRAPH_VERSION?.trim() || 'v26.0'}/me/messenger_profile`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(profile),
  });
  const body = (await res.json()) as { result?: string; error?: { message?: string; code?: number } };
  if (!res.ok) throw new Error(`Meta: ${body.error?.code ?? res.status} ${body.error?.message ?? ''}`);
  console.log('Болсон:', body.result);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'failed');
  process.exitCode = 1;
});
