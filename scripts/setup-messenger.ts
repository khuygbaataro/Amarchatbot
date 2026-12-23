// Хуудасны «Эхлэх» товч, мэндчилгээг Meta-д бүртгэнэ. Нэг удаа.
//   npm run setup:messenger            → юу илгээхийг зөвхөн харуулна
//   npm run setup:messenger -- --apply → .env дэх PAGE_ACCESS_TOKEN-оор илгээнэ
import { existsSync } from 'node:fs';

async function main() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const profile = {
    get_started: { payload: 'GET_STARTED' },
    greeting: [{ locale: 'default', text: 'Амар байна уу? 🌿 Сэтгэлд байгаа зүйлээ чөлөөтэй бичээрэй.' }],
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
