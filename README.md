<div align="center">

<img src="./public/icon.svg" alt="" width="96" />

# Geo Race

**One city name. Eight little planes. Who lands there first?**

[**▶ Play in your browser**](https://geo-race-production.up.railway.app)

Free · no account · nothing to install · computer and phone

**English** · [O'zbekcha](./README.uz.md)

![Planes racing over Europe](./itch/1-race.png)

</div>

Everyone starts over the same spot and gets the same city name. The globe is covered in lights and none of them is labelled. Turn your plane, find the right light and land on it before your friends do.

## Features

- **Play with friends**: send a link, up to 8 players in a room
- **Play alone** against up to 7 bots, on three levels
- **370+ cities**, from the famous ones to the hard ones
- **Teams**: Orange against Blue, with team chat and one-key phrases
- **A globe worth looking at**: mountains, deserts, borders and 25 landmarks, from the Eiffel Tower to the Moai
- **Six planes, eight colours**
- **Five languages**: English, O'zbekcha, Русский, Türkçe, Español. Each player in a room sees their own

| The whole globe | The answer |
| --- | --- |
| ![The globe during a round](./itch/2-globe.png) | ![A round result](./itch/3-result.png) |

## Controls

| | Keyboard | Phone |
| --- | --- | --- |
| Turn | `A` `D` or `←` `→` | arrow buttons |
| Faster, slower | `W` `S` or `↑` `↓` | speed buttons |
| It's here! | `Space` | pin button |
| See the globe | hold `Tab` | hold the globe button |
| Team chat | `1`–`0`, `Enter` | chat button |
| Sound, menu | `M`, `Esc` | buttons at the top |

## Run it yourself

You need Node.js 22 or newer.

```bash
git clone https://github.com/qobulovasror/geo-race.git
cd geo-race
npm install
npm run dev -- --host
```

Open the address it prints. Friends on the same Wi-Fi can use the Network address.

```bash
npm test             # flight, rules, bots, rooms and network
npm run typecheck
npm run build        # the page and a single-file server in dist/
npm start            # runs the build; set PORT to choose the port
```

There is a `Dockerfile` for hosting. Run **one** instance: rooms live in the memory of the server.

## How it works

TypeScript, [Three.js](https://threejs.org), [Vite](https://vite.dev) and [`ws`](https://github.com/websockets/ws). No game engine, no database, no model or sound files.

- **One set of rules.** `Room` is plain code without network or graphics. It runs in the browser when you play alone and on the server when you play with friends.
- **The server decides.** Players send key presses, not positions. The browser predicts your own plane and corrects it.
- **The map is painted once** by the graphics card when the page opens, so it costs nothing during the race.
- **Planes, landmarks and sounds are made in code.**

| File | What is in it |
| --- | --- |
| `src/match.ts` | rounds, points, hints |
| `src/room.ts`, `src/server.ts` | rooms, seats, chat, network |
| `src/client.ts` | prediction and smoothing |
| `src/bot.ts` | the bots |
| `src/view.ts`, `src/map.ts`, `src/sky.ts` | the 3D scene |
| `src/lang/` | texts, one file per language |

## Add a language

1. Copy `src/lang/en.ts` to a file named after the language code, such as `src/lang/de.ts`, and translate the texts.
2. Run `npm run data` to fetch city and country names.
3. Run `npm test`: it tells you what is missing.

Corrections to the existing translations and city names are very welcome.

## Credits

Made by [Asror Qobulov](https://qobulov.uz). Map data made with [Natural Earth](https://www.naturalearthdata.com/), Uzbek city names from [Wikidata](https://www.wikidata.org/).

If you like the game, a ⭐ helps others find it.
