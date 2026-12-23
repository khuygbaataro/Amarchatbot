# «Амар» Messenger бот: тохируулах заавар

Дарааллаар нь хийнэ. Нууц утгуудыг зөвхөн Vercel-ийн Environment Variables-д өөрөө оруулна: чат, git, скриншотод бүү тавь. Meta, OpenAI цэсийн нэр бага зэрэг өөр харагдаж болно.

## 1. Vercel
1. Кодыг GitHub-ийн `Amarchatbot` репо руу push хийсэн байх ёстой.
2. vercel.com → **Add New → Project** → `Amarchatbot` → **Import**. Framework: **Other**, бусдыг хэвээр үлдээнэ.
3. **Environment Variables** (Production):

| Нэр | Хаанаас авах |
|---|---|
| `VERIFY_TOKEN` | Өөрөө зохиосон урт санамсаргүй үг |
| `META_APP_SECRET` | 2-р алхмаас |
| `PAGE_ACCESS_TOKEN` | 2-р алхмаас |
| `OPENAI_API_KEY` | platform.openai.com → API keys. Billing дээр сарын хязгаар тавина |
| `OPENAI_MODEL` | `gpt-6-luna` |
| `BOT_AI_ENABLED` | Эхлээд `false`. Тест зөв ажилласны дараа `true` |
| `GRAPH_VERSION` | `v26.0` |
| `SUPABASE_URL` | Аппын `EXPO_PUBLIC_SUPABASE_URL`-тэй ижил |
| `SUPABASE_PUBLISHABLE_KEY` | Аппын `EXPO_PUBLIC_SUPABASE_KEY`-тэй ижил (нийтийн түлхүүр, service_role биш) |

4. **Deploy**. Хаягаа тэмдэглэнэ, жишээ нь `https://amarchatbot.vercel.app`. Нээхэд «Амар · Messenger туслах» хуудас гарна.
5. Дараа нь env өөрчлөх бүрт **Deployments → ⋯ → Redeploy** хийнэ. Эс бөгөөс шинэ утга орохгүй.

## 2. Facebook Developer
1. developers.facebook.com → **My Apps → Create App** → Messenger-ээр хэрэглэгчтэй харилцах сонголт (Business төрөл).
2. **App settings → Basic**: `App secret` → Vercel-ийн `META_APP_SECRET`. Privacy Policy URL: `https://<бот>.vercel.app/privacy.html`. Data deletion instructions URL-д мөн адил хаягийг бичнэ.
3. **Messenger → Messenger API Settings → Generate access tokens**: «Амар» хуудсаа холбож, **Generate** → `PAGE_ACCESS_TOKEN`.
4. Vercel дээр хоёр утгаа оруулаад **Redeploy**.
5. **Webhooks → Configure**: Callback URL `https://<бот>.vercel.app/api/webhook`, Verify token = таны `VERIFY_TOKEN` → **Verify and save**.
6. Хуудасны ард **Add subscriptions** → `messages`, `messaging_postbacks` хоёрыг сонгоно.

## 3. «Эхлэх» товч, доод цэс
Компьютер дээрээ энэ хавтсанд `.env` файл үүсгээд зөвхөн `PAGE_ACCESS_TOKEN=...` гэж бичнэ (git-д орохгүй).

```powershell
npm install
```
```powershell
npm run setup:messenger
```
Дээрх нь юу илгээхийг зөвхөн харуулна. Зөв бол:
```powershell
npm run setup:messenger -- --apply
```
Апп руу очих хаяг, товчны нэрийг панелаас солибол энэ командыг дахин ажиллуулна (`.env`-д `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` бас хэрэгтэй).

## 4. Админ панел
1. Supabase → SQL Editor → аппын репогийн `supabase/migrations/0005_chatbot.sql` → **Run**.
2. **Аппын** Vercel төсөлд `EXPO_PUBLIC_CHATBOT_URL` = ботын хаяг → Redeploy.
3. `https://aiasia.vercel.app/admin` → **Чатбот**.

## 5. Шалгах
Хуудас руугаа админ эрхтэй хаягаараа бичнэ:
- [ ] «Эхлэх» → AI туслах гэсэн мэдэгдэл → 18+ зөвшөөрөл → 10 асуулт → `… / 40`
- [ ] «Апп нээх» утсан дээр нээгдэнэ. Google нэвтрэлтийг Chrome, Safari дээр шалгана: Messenger-ийн доторх хөтөч дээр Google ихэвчлэн хориглодог
- [ ] «Тусламжийн утас» → 1800-2000
- [ ] Аюулын дохиотой зурваст AI хариулахгүй, 1800-2000 гарна
- [ ] Панелаас мэндчилгээг өөрчилж нийтлээд 1 минутын дараа шинээр эхлэхэд солигдсон
- [ ] `BOT_AI_ENABLED=true` болгоод (Redeploy) энгийн асуулт асуух

Ажиллахгүй бол: Vercel → **Logs**. `graph 190` = токен буруу эсвэл хуучирсан, `PAGE_ACCESS_TOKEN missing` = env дутуу, `openai 401` = түлхүүр буруу. Зурвасын агуулга лог руу бичигдэхгүй.

## 6. Бүх хүнд нээх
App-д үүрэггүй хүнд хариулахын тулд app-ыг **Live** болгох, магадгүй `pages_messaging`-ийн **Advanced Access** (App Review, бизнес баталгаажуулалт) шаардана. Хэд хоног болдог тул **одоо эхлүүлээрэй**. Шалгах арга: app-д огт нэмээгүй найзаараа хуудас руу бичүүлж үзнэ. Хариу очихгүй бол эрх хараахан нээгдээгүй. Demo Day (12/26) хүртэл амжихгүй бол үзүүлэх хаягаа **App roles → Testers**-т нэмнэ.

## Унтраах
- AI яриаг: панел → Чатбот → Зан, үг хэллэг → «AI чөлөөт яриа», эсвэл `BOT_AI_ENABLED=false` + Redeploy.
- Ботыг бүхэлд нь: Meta → Webhooks дээр хуудасны subscription-ыг авна.
