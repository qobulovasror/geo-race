import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { ServerMsg } from '../src/protocol';
import { serveRooms } from '../src/server';

const web = createServer();
const open: WebSocket[] = [];
beforeAll(() => {
  serveRooms(web);
  return new Promise<void>((done) => web.listen(0, '127.0.0.1', done));
});
afterAll(() => {
  open.forEach((ws) => ws.terminate());
  web.close();
});

const settings = { level: 0, rounds: 5, bots: 0, skill: 0, teams: 0 };

/** Joins and returns the first answer. */
async function join(room?: string, key?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${(web.address() as AddressInfo).port}/ws`);
  open.push(ws);
  const list: ServerMsg[] = [];
  ws.on('message', (data) => list.push(JSON.parse(String(data))));
  await new Promise((done) => ws.once('open', done));
  const say = (msg: unknown) => ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  const next = async (test: (m: ServerMsg) => boolean) => {
    for (;;) {
      const found = list.find(test);
      if (found) return found;
      await new Promise((done) => ws.once('message', done));
    }
  };
  say({ t: 'join', room, key, settings });
  return { ws, say, next, first: await next(() => true) };
}

it('opens a room, lets friends in by code and starts for everyone', async () => {
  const host = await join();
  if (host.first.t !== 'room') throw new Error('no room');
  expect(host.first.code).toMatch(/^[A-Z2-9]{4}$/);
  const guest = await join(host.first.code);
  expect(guest.first).toMatchObject({ t: 'room', code: host.first.code, you: 1, host: 0 });
  guest.say('not json');
  guest.say({ t: 'start' });
  host.say({ t: 'start' });
  for (const p of [host, guest]) expect(await p.next((m) => m.t === 'snap')).toMatchObject({ phase: 'countdown', target: -1 });

  // The host refreshes the page: same place, and host again.
  host.ws.close();
  await guest.next((m) => m.t === 'room' && m.host === 1 && m.players[0]!.away);
  const back = await join(host.first.code, host.first.key);
  expect(back.first).toMatchObject({ t: 'room', you: 0, host: 0 });

  // The same place opened twice: the newer one wins, the older one is told why.
  const twin = await join(host.first.code, host.first.key);
  expect(twin.first).toMatchObject({ you: 0, host: 0 });
  expect(await back.next((m) => m.t === 'error')).toMatchObject({ why: 'otherTab' });

  twin.say({ t: 'leave' });
  await guest.next((m) => m.t === 'room' && m.players.length === 1);
  expect((await join(host.first.code, host.first.key)).first).toMatchObject({ t: 'room', host: 1 });
});

it('refuses unknown and full rooms', async () => {
  expect((await join('ZZZZ')).first).toMatchObject({ t: 'error', why: 'noRoom' });
  const host = await join();
  if (host.first.t !== 'room') throw new Error('no room');
  for (let i = 1; i < 8; i++) expect((await join(host.first.code)).first.t).toBe('room');
  expect((await join(host.first.code)).first).toMatchObject({ t: 'error', why: 'roomFull' });
});

it('drops someone who floods', async () => {
  const host = await join();
  if (host.first.t !== 'room') throw new Error('no room');
  const flooder = await join(host.first.code);
  await host.next((m) => m.t === 'room' && m.players.length === 2);
  const gone = new Promise<void>((done) =>
    host.ws.on('message', (data) => JSON.parse(String(data)).players?.[1]?.away && done()),
  );
  for (let i = 0; i < 400; i++) flooder.say({ t: 'name' });
  await gone;
});
