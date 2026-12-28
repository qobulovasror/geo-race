# Geo Race

[English](./README.md) · **O'zbekcha**

![Geo Race](./itch/1-race.png)

3D globusda berilgan shaharni topib, samolyotda uchib borish o'yini.
Yakka (botlar bilan) yoki do'stlar bilan 8 kishigacha, xona havolasi orqali. **O'ynash: https://georace.qobulov.uz**

## Ishga tushirish

Node.js 22+ kerak.

```bash
npm install
npm run dev -- --host   # Network manzilini oching: do'stlar ham shu manzildan kiradi
```

`src/server.ts`, `src/room.ts`, `src/match.ts` yoki `src/protocol.ts` o'zgarsa, xonalar uchun serverni qayta ishga tushiring.

## Boshqaruv

A/D burilish · W/S tez/sekin · Space "shu yerda" · Tab (ushlab turish) butun globus · M ovoz · Esc menyu. Strelkalar ham ishlaydi.

Telefonda shu klavishlar o'rniga ekran tugmalari chiqadi: chap, o'ng, tez, sekin, "shu yerda", globus (ushlab turish), pauza va jamoa chati. Ikki barmoq birga ishlaydi. Telefon shu Wi-Fi'da bo'lsa, `npm run dev -- --host` bergan Network manzilini oching.

Jamoa chati (jamoada boshqa odam bo'lsa): 1–0 tayyor iboralar · Enter xabar yozish va yuborish · Esc yozishni to'xtatish. Ovozsiz qilish tugmasi jadvalda, ism yonida.

## Samolyotlar va havolalar

- Samolyot maketlari `src/planes.ts` dagi `MODELS` da. Yangisi qo'shilsa, `src/protocol.ts` dagi `PLANES` soni va `src/lang` dagi `planes` nomlari ham yangilanadi, `npm test` tekshiradi. Uchish hammasida bir xil.
- Bosh oynadagi havolalar `index.html` dagi `#links` da. `href` i bo'sh havola ko'rinmaydi, manzil yozilsa chiqadi.

## Buyruqlar

```bash
npm test           # harakat, qoidalar, botlar, xona va tarmoq testlari
npm run typecheck
npm run data       # src/data ni Natural Earth va Wikidata'dan qayta yig'ish (internet kerak)
```

## Yangi til qo'shish

1. `src/lang/es.ts` dan nusxa oling, nomi til kodi bo'lsin (masalan `src/lang/de.ts`), va matnlarni tarjima qiling. Til sozlamalardagi ro'yxatda o'zi chiqadi.
2. `npm run data`: shahar va davlat nomlari o'sha tilda olinadi, topilmaganlari ekranga chiqadi va o'yinda inglizcha turadi. Xato nomlar `scripts/build-data.mjs` dagi `FIX` da tuzatiladi.
3. `npm test`: tushib qolgan matn yoki nom bo'lsa, aytadi.

Yangi matn avval `src/lang/en.ts` ga, keyin qolgan tillarga yoziladi. Tayyor matn `index.html` da `data-t`, kodda `words` orqali chiqadi.

## Internetga chiqarish

```bash
npm run build      # dist/site (sahifa) va dist/server/host.js (server, node_modules kerak emas)
PORT=8090 npm start   # tayyor versiyani shu kompyuterda ochish: http://localhost:8090
```

Railway: akkaunt ochilgach, shu papkada. `Dockerfile` o'zi ishlatiladi, git kerak emas.

```bash
npx @railway/cli login
npx @railway/cli init
npx @railway/cli up
npx @railway/cli domain   # https manzil beradi
```

Yangi versiyani chiqarish: `npx @railway/cli up --service geo-race` (ketayotgan o'yinlar uziladi).

Replica soni 1 bo'lib qolsin: xonalar server xotirasida.

O'z domeni: `cloudflare/worker.js` georace.qobulov.uz ga kelgan hamma so'rovni Railway'ga uzatadi. O'zgarsa: `npx wrangler deploy --config cloudflare/wrangler.jsonc`.

Qidiruv uchun sahifalar (`/uz/`, `sitemap.xml`): `scripts/pages.ts`, build paytida yasaladi.

itch.io: o'sha manzil bilan zip yig'iladi (`dist/itch.zip`). Server yangilansa, zip ham qayta yuklanadi.

```bash
VITE_HOME=https://MANZIL npm run build:itch
```

## Sozlash

- Raund vaqti, ball, nishon masofasi, maslahat vaqtlari: `src/match.ts` boshida.
- Botlar kuchi: `src/bot.ts` dagi `SKILLS`.
- Tezlik va burilish: `src/sphere.ts`.
- Ovozlar: `src/sound.ts` dagi `CUES` (fayl yo'q, brauzerda yasaladi).
- Chat iboralari: `src/lang/` dagi `phrases` (soni `src/protocol.ts` dagi `PHRASES`). Matn uzunligi: `MAX_TEXT`. Tezlik chegarasi: `src/room.ts` dagi `CHAT_EVERY`, `CHAT_BURST`.
- Uzilgan o'yinchi o'rni qancha saqlanadi: `src/room.ts` dagi `KEEP_SEAT`.
- Xarita ranglari va relyef: `src/map.ts`. Mashhur inshootlar: `src/landmarks.ts` dagi `LANDMARKS`.
- Logo: `public/icon.svg` (`icon-180.png` telefon uchun, shundan olingan).
- Shaharlar va qiyinlik darajalari: `scripts/build-data.mjs` dagi `LEVELS`, keyin `npm run data`.

Made with Natural Earth. Uzbek city names: Wikidata.
