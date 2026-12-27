import { randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import raw from './data/cities.json';
import { loadCities } from './match';
import { TICK, parseClientMsg, type Refusal, type ServerMsg } from './protocol';
import { Room, type Link, type Player } from './room';

const MAX_CONNECTIONS = 400;
/** Messages per second in the long run, and how many may arrive at once after a hiccup. */
const RATE = 60;
const BURST = 300;
const JOIN_WITHIN_MS = 10_000;
/** An empty room waits this long, so refreshing the page does not kill the link. */
const KEEP_EMPTY_MS = 120_000;
/** No letters or digits that look alike. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const cities = loadCities(raw);

/** Adds game rooms at /ws to a web server. */
export function serveRooms(server: Server): void {
  const rooms = new Map<string, Room>();
  const emptySince = new Map<Room, number>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 });

  const newCode = (): string => {
    const code = Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    return rooms.has(code) ? newCode() : code;
  };

  server.on('upgrade', (req, socket, head) => {
    // Other paths are not ours: Vite's live reload in dev, refused in host.ts.
    if (req.url !== '/ws') return;
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  wss.on('connection', (ws: WebSocket) => {
    if (wss.clients.size > MAX_CONNECTIONS) return ws.close(1013);
    const send = (msg: ServerMsg) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    };
    const link: Link = { send, close: () => ws.close() };
    const refuse = (why: Refusal) => {
      send({ t: 'error', why });
      ws.close();
    };
    let room: Room | undefined;
    let player: Player | null = null;
    let allowance = BURST;
    let lastAt = performance.now();
    const tooLate = setTimeout(() => ws.close(), JOIN_WITHIN_MS);

    ws.on('message', (data) => {
      if (ws.readyState !== ws.OPEN) return;
      const now = performance.now();
      allowance = Math.min(BURST, allowance + ((now - lastAt) / 1000) * RATE) - 1;
      lastAt = now;
      if (allowance < 0) return ws.terminate();
      const msg = parseClientMsg(String(data));
      if (!msg) return;
      if (room && player) {
        if (msg.t !== 'leave') return room.handle(player, msg);
        room.leave(player);
        player = null;
        return ws.close();
      }
      if (msg.t !== 'join') return;
      clearTimeout(tooLate);
      if (msg.room) room = rooms.get(msg.room);
      else {
        const code = newCode();
        rooms.set(code, (room = new Room(code, cities, msg.settings)));
      }
      if (!room) return refuse('noRoom');
      player = (msg.key && room.rejoin(link, msg.key)) || room.join(link, randomUUID(), msg.name, msg);
      if (!player) return refuse('roomFull');
      emptySince.delete(room);
    });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(tooLate);
      if (!room) return;
      if (player) room.disconnect(player, link);
      if (!room.online) emptySince.set(room, performance.now());
    });
  });

  let owed = 0;
  let last = performance.now();
  const ticking = setInterval(() => {
    const now = performance.now();
    // Catch up on missed ticks, but not endlessly after a long stall.
    owed = Math.min(owed + (now - last) / 1000, 0.25);
    last = now;
    for (; owed >= TICK; owed -= TICK) for (const room of rooms.values()) if (room.online) room.tick();
  }, 5);

  const waiting = new WeakSet<WebSocket>();
  const cleaning = setInterval(() => {
    for (const ws of wss.clients) {
      // Someone whose connection silently died must not stay in the room.
      if (waiting.has(ws)) ws.terminate();
      waiting.add(ws);
      ws.once('pong', () => waiting.delete(ws));
      ws.ping();
    }
    for (const [room, since] of emptySince) {
      if (performance.now() - since < KEEP_EMPTY_MS) continue;
      emptySince.delete(room);
      rooms.delete(room.code);
    }
  }, 15_000);

  server.on('close', () => {
    clearInterval(ticking);
    clearInterval(cleaning);
  });
}
