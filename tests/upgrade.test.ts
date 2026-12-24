import { describe, expect, it } from 'vitest';
import { upgradeBotConfig } from '../src/config';
import { configLoader, DEFAULT_CONFIG } from '../src/liveConfig';

describe('хуучин анхны бичвэр', () => {
  const live = structuredClone(DEFAULT_CONFIG);
  live.phrases.appInvite = '«Амар» апп дээр мэдрэмжээ тэмдэглээд, 1–2 минутын дасгал хийж үзээрэй 🌿 Үнэгүй.';
  live.phrases.testIntro = '10 богино асуулт, 2 минут орчим. Зөв, буруу хариулт байхгүй 🙂';
  live.phrases.greeting = 'Админы мэндчилгээ';
  it('засаагүй хуучин бичвэр шинэчлэгдэнэ, админы бичсэн хэвээр', async () => {
    const load = configLoader({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'k' }, async () => new Response(JSON.stringify([{ version: 1, doc: live }])));
    const { config, version } = await load();
    expect(version).toBe(1);
    expect(config.phrases).toEqual({ ...DEFAULT_CONFIG.phrases, greeting: 'Админы мэндчилгээ' });
    const own = structuredClone(DEFAULT_CONFIG);
    own.phrases.appInvite = 'Өөрийн бичвэр?';
    expect(upgradeBotConfig(own, DEFAULT_CONFIG)).toEqual(own);
  });
});
