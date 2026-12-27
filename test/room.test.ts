import { describe, expect, it } from 'vitest';
import { Client } from '../src/client';
import raw from '../src/data/cities.json';
import { MAX_RACERS, loadCities, type Racer } from '../src/match';
import { COLORS, MODEL_COUNT, TEAMS, colorOf } from '../src/planes';
import { PLANES, TICK, TICK_RATE, cleanName, cleanText, epochOf, parseClientMsg, type Cmd, type RoomMsg, type ServerMsg } from '../src/protocol';
import { Room } from '../src/room';
import { SPEED, bearingTo, distanceKm } from '../src/sphere';

const cities = loadCities(raw);
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const SETTINGS = { level: 0, rounds: 5, bots: 0, skill: 0, teams: 0 };

const inbox = () => {
  const list: ServerMsg[] = [];
  return { list, send: (m: ServerMsg) => void list.push(m), room: () => list.findLast((m) => m.t === 'room') as RoomMsg };
};
const run = (room: Room, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) room.tick();
};

describe('Room', () => {
  const setup = (settings = {}) => new Room('TEST', cities, { ...SETTINGS, ...settings }, seeded(3));

  it('lets only the host change settings and start, and passes the role on', () => {
    const room = setup();
    const [a, b] = [inbox(), inbox()];
    const [pa, pb] = [room.join(a)!, room.join(b)!];
    room.handle(pb, { t: 'settings', settings: { ...SETTINGS, rounds: 8 } });
    room.handle(pb, { t: 'start' });
    expect(room.match).toBeNull();
    room.handle(pa, { t: 'settings', settings: { ...SETTINGS, rounds: 8 } });
    expect(b.room().settings.rounds).toBe(8);
    room.leave(pa);
    expect(b.room().host).toBe(pb.id);
    room.handle(pb, { t: 'start' });
    expect(room.match?.rounds).toBe(8);
  });

  it('fills up with bots and gives their seats to people', () => {
    const room = setup({ bots: 7 });
    const host = room.join(inbox())!;
    room.handle(host, { t: 'start' });
    expect(room.match!.racers).toHaveLength(MAX_RACERS);
    run(room, 5);
    for (let i = 1; i < MAX_RACERS; i++) expect(room.join(inbox())).not.toBeNull();
    expect(room.match!.racers.map((r) => r.bot)).not.toContain(true);
    expect(new Set(room.match!.racers.map((r) => r.id)).size).toBe(MAX_RACERS);
    expect(room.join(inbox())).toBeNull();
    run(room, 5);
  });

  it('keeps the place and points of someone who lost the connection', () => {
    const room = setup();
    const [a, b] = [inbox(), inbox()];
    const [pa, pb] = [room.join(a, 'key-a')!, room.join(b, 'key-b')!];
    room.handle(pa, { t: 'start' });
    run(room, 3.1);
    const match = room.match!;
    const racer = match.racers.find((r) => r.id === pa.id)!;
    racer.plane.pos.copy(match.target.pos);
    match.claim(racer);

    // Nobody waits for the lost player, and the other one becomes the host.
    room.disconnect(pb, b);
    expect(match.phase).toBe('result');
    room.disconnect(pa, a);
    expect(room.online).toBe(false);
    const again = inbox();
    expect(room.rejoin(again, 'wrong')).toBeNull();
    expect(room.rejoin(again, 'key-a')).toBe(pa);
    expect(again.room()).toMatchObject({ you: pa.id, host: pa.id, key: 'key-a' });
    run(room, 0.1);
    expect(again.list.at(-1)).toMatchObject({ t: 'snap', racers: [{ i: pa.id, score: 10 }, { i: pb.id }] });

    // A late "closed" from the old connection must not throw the player out again.
    room.disconnect(pa, a);
    expect(room.online).toBe(true);
    run(room, 61);
    expect(room.players).toEqual([pa]);
  });

  it('takes controls from a returning player at once', () => {
    const room = setup();
    const a = inbox();
    const p = room.join(a, 'key')!;
    room.handle(p, { t: 'start' });
    run(room, 3.05);
    const fly = (s: number) => (room.handle(p, { t: 'fly', e: epochOf(1, 1), s, c: [[1, 0, 0]] }), room.tick());
    for (let s = 1; s <= 50; s++) fly(s);
    expect(p.ack).toBe(50);
    room.disconnect(p, a);
    room.rejoin(inbox(), 'key');
    const start = room.match!.racers[0]!.plane.pos.clone();
    fly(1);
    expect(p.ack).toBe(1);
    expect(distanceKm(start, room.match!.racers[0]!.plane.pos)).toBeGreaterThan(1);
  });

  it('does not wait for someone who left', () => {
    const room = setup();
    const [pa, pb] = [room.join(inbox())!, room.join(inbox())!];
    room.handle(pa, { t: 'start' });
    run(room, 3.1);
    const match = room.match!;
    const racer = match.racers.find((r) => r.id === pa.id)!;
    racer.plane.pos.copy(match.target.pos);
    match.claim(racer);
    expect(match.phase).toBe('fly');
    room.leave(pb);
    expect(match.phase).toBe('result');
  });

  it('goes quiet after the match, but still tells newcomers the result', () => {
    const room = setup({ rounds: 1 });
    const a = inbox();
    room.handle(room.join(a)!, { t: 'start' });
    run(room, 75);
    expect(room.match!.phase).toBe('over');
    const count = a.list.length;
    run(room, 5);
    expect(a.list).toHaveLength(count);
    const b = inbox();
    room.join(b);
    run(room, 0.1);
    expect(b.list.at(-1)).toMatchObject({ t: 'snap', phase: 'over' });
  });

  it('uses the names people type, cleaned and never twice', () => {
    const room = setup();
    const a = room.join(inbox(), 'a', cleanName('  Aziz<b>  🚀 '))!;
    const b = room.join(inbox(), 'b', 'azizb')!;
    const c = room.join(inbox(), 'c')!;
    expect([a.name, b.name]).toEqual(['Azizb', 'azizb 2']);
    expect(c.name).toMatch(/^\w+ \w+$/);
    room.handle(c, { t: 'name', name: 'Оля' });
    expect(c.name).toBe('Оля');
    // Typing the own name again is not a clash with oneself.
    room.handle(c, { t: 'name', name: 'Оля' });
    expect(c.name).toBe('Оля');
    expect(['', '...', '\u202e\u3164', 5, 'a'.repeat(99), 'हिंदी', "O'Neil-7"].map(cleanName)).toEqual([
      undefined, undefined, undefined, undefined, 'a'.repeat(16), 'हिंदी', "O'Neil-7",
    ]);
  });

  it('starts another match when everyone but a silent host asks for it', () => {
    const room = setup({ rounds: 1 });
    const inboxes = [inbox(), inbox(), inbox()];
    const [host, b, c] = inboxes.map((i) => room.join(i)!);
    room.handle(host!, { t: 'start' });
    room.handle(b!, { t: 'start' });
    run(room, 71);
    const first = room.match!;
    expect(first.phase).toBe('over');
    expect(inboxes[0]!.room().players.map((p) => p.again)).toEqual([false, false, false]);
    room.handle(b!, { t: 'start' });
    expect(inboxes[0]!.room().players.map((p) => p.again)).toEqual([false, true, false]);
    run(room, 11);
    expect(room.match).toBe(first);
    room.handle(c!, { t: 'start' });
    run(room, 0.1);
    expect(room.match).not.toBe(first);
    expect(inboxes[0]!.room().players.map((p) => p.again)).toEqual([false, false, false]);
  });

  it('keeps two teams even, adds up their points and helps a team that has landed', () => {
    const room = setup({ teams: 1, bots: 0, level: 2 });
    const a = inbox();
    const [pa, pb, pc] = [room.join(a)!, room.join(inbox())!, room.join(inbox())!];
    expect([pa, pb, pc].map((p) => p.team)).toEqual([1, 2, 1]);
    room.handle(pb, { t: 'team' });
    expect(a.room().players.map((p) => p.team)).toEqual([1, 1, 1]);
    room.handle(pa, { t: 'start' });
    const match = room.match!;
    expect(match.racers.map((r) => r.team)).toEqual([1, 1, 1, 2, 2, 2]);
    run(room, 3.1);
    const [ra, rb] = match.racers;
    expect(match.hintsFor(rb!)).toBe(0);
    ra!.plane.pos.copy(match.target.pos);
    match.claim(ra!);
    expect(match.hintsFor(rb!)).toBe(3);
    expect(match.hintsFor(match.racers[3]!)).toBe(0);
    expect(match.teams().map((t) => [t.team, t.score])).toEqual([[1, 10], [2, 0]]);
    // Someone who comes later balances the numbers.
    room.leave(pc);
    room.join(inbox());
    expect(match.racers.filter((r) => r.team === 1)).toHaveLength(3);
  });

  it('gives everyone the plane they want, and another color if theirs is taken', () => {
    const room = setup({ bots: 7 });
    const a = inbox();
    const pa = room.join(a, '', undefined, { model: 4, color: 2 })!;
    const pb = room.join(inbox(), '', undefined, { model: 4, color: 2 })!;
    const planes = () => a.room().players.map((p) => [p.model, p.color]);
    expect(planes()[0]).toEqual([4, 2]);
    expect(planes()[1]![0]).toBe(4);
    expect(planes()[1]![1]).not.toBe(2);
    // Keeping the own color is no clash; a taken one is.
    room.handle(pa, { t: 'plane', model: 1, color: 2 });
    room.handle(pb, { t: 'plane', color: 2 });
    expect(planes()[0]).toEqual([1, 2]);
    expect(planes()[1]![1]).not.toBe(2);
    room.handle(pb, { t: 'plane', model: 0, color: 7 });
    expect(planes()[1]).toEqual([0, 7]);

    // Bots take what is left, and whoever takes a bot's place gets a free color too.
    room.handle(pa, { t: 'start' });
    room.join(inbox(), '', undefined, { color: 2 });
    const { racers } = room.match!;
    expect(racers.slice(0, 2).map((r) => [r.model, r.color])).toEqual([[1, 2], [0, 7]]);
    expect(new Set(racers.map((r) => r.color)).size).toBe(MAX_RACERS);
    expect(racers.every((r) => r.model < PLANES && r.color < MAX_RACERS)).toBe(true);
    // Not in the air.
    room.handle(pa, { t: 'plane', model: 3, color: 0 });
    expect([pa.model, pa.color]).toEqual([1, 2]);
  });

  it('shows the color of the team in a team game, whatever was chosen', () => {
    const look = (team: number) => colorOf({ team, color: 3 });
    expect([look(1), look(2)]).toEqual(TEAMS.slice(1));
    expect(look(0)).toBe(COLORS[3]);
    expect(COLORS).toHaveLength(MAX_RACERS);
    expect(MODEL_COUNT).toBe(PLANES);
  });

  it('takes only planes that exist from the network', () => {
    const parse = (msg: object) => parseClientMsg(JSON.stringify(msg));
    expect(parse({ t: 'plane' })).toEqual({ t: 'plane' });
    expect(parse({ t: 'plane', model: PLANES - 1, color: 0, evil: 1 })).toEqual({ t: 'plane', model: PLANES - 1, color: 0 });
    expect(parse({ t: 'join', settings: SETTINGS, model: 1 })).toEqual({ t: 'join', settings: SETTINGS, model: 1 });
    for (const bad of [{ model: PLANES }, { model: -1 }, { model: 0.5 }, { model: '1' }, { color: MAX_RACERS }, { color: null }, { color: '#fff' }]) {
      expect(parse({ t: 'plane', ...bad })).toBeNull();
      expect(parse({ t: 'join', settings: SETTINGS, ...bad })).toBeNull();
    }
  });

  it('passes chat on to the own team only, and only in a team match', () => {
    const room = setup({ teams: 1 });
    const boxes = [inbox(), inbox(), inbox()];
    const chats = () => boxes.map((b) => b.list.flatMap((m) => (m.t === 'chat' ? [[m.from, m.say]] : [])));
    // Teams 1, 2, 1.
    const [pa, pb, pc] = boxes.map((b) => room.join(b)!);
    room.handle(pa!, { t: 'chat', say: 'too early' });
    room.handle(pa!, { t: 'start' });
    room.handle(pa!, { t: 'chat', say: 0 });
    room.handle(pb!, { t: 'chat', say: 'secret' });
    room.handle(pc!, { t: 'chat', say: 'ok' });
    expect(chats()).toEqual([[[0, 0], [2, 'ok']], [[1, 'secret']], [[0, 0], [2, 'ok']]]);
    // Nothing is kept for someone who comes later.
    const late = inbox();
    room.join(late);
    expect(late.list.some((m) => m.t === 'chat')).toBe(false);

    const alone = setup();
    const a = inbox();
    const p = alone.join(a)!;
    alone.join(inbox());
    alone.handle(p, { t: 'start' });
    alone.handle(p, { t: 'chat', say: 0 });
    expect(a.list.some((m) => m.t === 'chat')).toBe(false);
  });

  it('slows down someone who writes too much, also after a reconnect', () => {
    const room = setup({ teams: 1 });
    const [a, c] = [inbox(), inbox()];
    const pa = room.join(a, 'key-a')!;
    room.join(inbox());
    room.join(c);
    room.handle(pa, { t: 'start' });
    const count = (box: typeof a, t: string) => box.list.filter((m) => m.t === t).length;
    for (let i = 0; i < 10; i++) room.handle(pa, { t: 'chat', say: i });
    expect([count(c, 'chat'), count(a, 'slow'), count(c, 'slow')]).toEqual([4, 6, 0]);
    room.disconnect(pa, a);
    room.rejoin(a, 'key-a');
    room.handle(pa, { t: 'chat', say: 0 });
    expect(count(c, 'chat')).toBe(4);
    run(room, 2.1);
    for (let i = 0; i < 3; i++) room.handle(pa, { t: 'chat', say: i });
    expect(count(c, 'chat')).toBe(5);
  });

  it('mutes a player for one reader until that player leaves', () => {
    const room = setup({ teams: 1 });
    const [a, c, e] = [inbox(), inbox(), inbox()];
    const pa = room.join(a, 'key-a')!;
    room.join(inbox());
    const pc = room.join(c)!;
    room.join(inbox());
    room.join(e);
    room.handle(pa, { t: 'start' });
    const got = (box: typeof a) => box.list.flatMap((m) => (m.t === 'chat' ? [m.say] : []));
    room.handle(pa, { t: 'mute', id: pc.id });
    // Not oneself and nobody who is not there.
    room.handle(pa, { t: 'mute', id: pa.id });
    room.handle(pa, { t: 'mute', id: 7 });
    expect([a.room().muted, c.room().muted]).toEqual([[pc.id], []]);
    room.handle(pc, { t: 'chat', say: 'one' });
    expect([got(a), got(c), got(e)]).toEqual([[], ['one'], ['one']]);
    room.disconnect(pa, a);
    room.rejoin(a, 'key-a');
    expect(a.room().muted).toEqual([pc.id]);
    room.handle(pa, { t: 'mute', id: pc.id });
    room.handle(pc, { t: 'chat', say: 'two' });
    expect(got(a)).toEqual(['two']);

    room.handle(pa, { t: 'mute', id: pc.id });
    room.leave(pc);
    expect(room.join(inbox())!.id).toBe(pc.id);
    expect(a.room().muted).toEqual([]);
  });

  it('cleans what people write', () => {
    expect(['  hi \n there ', 'a\u202eb\u0000c', '<b>Yes!</b> 🚀 100%', 'Привет, हिंदी?', 'x'.repeat(99), 'e\u0301\u0301\u0301\u0301\u0301'].map(cleanText)).toEqual([
      'hi there', 'abc', '<b>Yes!</b> 🚀 100%', 'Привет, हिंदी?', 'x'.repeat(80), 'é\u0301\u0301',
    ]);
    for (const empty of ['', '  \n', '\u200b\u2800\u3164', '\u0301\ufe0f', null, {}]) expect(cleanText(empty)).toBeUndefined();
  });

  it('hides the target until the countdown is over', () => {
    const room = setup();
    const a = inbox();
    room.handle(room.join(a)!, { t: 'start' });
    run(room, 3.2);
    const targets = a.list.flatMap((m) => (m.t === 'snap' ? [[m.phase, m.target >= 0]] : []));
    expect(targets).toContainEqual(['fly', true]);
    expect(targets).not.toContainEqual(['countdown', true]);
  });

  it('does not let extra or stale controls fly faster', () => {
    const room = setup();
    const p = room.join(inbox())!;
    room.handle(p, { t: 'start' });
    run(room, 3.05);
    const racer = room.match!.racers[0]!;
    const start = racer.plane.pos.clone();
    const burst: Cmd[] = Array.from({ length: 60 }, () => [0, 1, 0]);
    let seq = 1;
    for (let i = 0; i < 2 * TICK_RATE; i++) {
      room.handle(p, { t: 'fly', e: epochOf(1, 1), s: seq, c: burst });
      room.handle(p, { t: 'fly', e: epochOf(1, 2), s: seq, c: burst });
      seq += 60;
      room.tick();
    }
    expect(distanceKm(start, racer.plane.pos)).toBeLessThan(SPEED.fast * 2.4);
  });
});

describe('parseClientMsg', () => {
  it('accepts what the client sends and rejects everything odd', () => {
    const ok = [{ t: 'start' }, { t: 'team' }, { t: 'chat', say: 9 }, { t: 'chat', say: '10' }, { t: 'mute', id: 7 }, { t: 'name' }, { t: 'name', name: 'Aziz' }, { t: 'join', room: 'AB12', settings: SETTINGS }, { t: 'fly', e: 101, s: 1, c: [[1, -1, 0]] }];
    for (const m of ok) expect(parseClientMsg(JSON.stringify(m))).toEqual(m);
    const bad = [
      'x', 'null', '[]', '{}', '{"t":"join"}',
      { t: 'join', room: '<b>', settings: SETTINGS },
      { t: 'settings', settings: { ...SETTINGS, bots: 99 } },
      { t: 'settings', settings: { ...SETTINGS, rounds: 1.5 } },
      { t: 'settings', settings: { ...SETTINGS, teams: 2 } },
      { t: 'chat' }, { t: 'chat', say: 10 }, { t: 'chat', say: -1 }, { t: 'chat', say: 1.5 }, { t: 'chat', say: ' ' }, { t: 'chat', say: ['a'] },
      { t: 'mute' }, { t: 'mute', id: 8 }, { t: 'mute', id: '1' },
      { t: 'fly', e: 101, s: 1, c: [] },
      { t: 'fly', e: 101, s: 1, c: [[50, 0, 0]] },
      { t: 'fly', e: 101, s: 1, c: [[1, 0]] },
      { t: 'fly', e: 101, s: 1, c: Array(61).fill([0, 0, 0]) },
      { t: 'fly', e: 101, s: '1', c: [[0, 0, 0]] },
    ];
    for (const m of bad) expect(parseClientMsg(typeof m === 'string' ? m : JSON.stringify(m))).toBeNull();
  });
});

describe('Client over a slow network', () => {
  it('plays a whole match smoothly with 150 ms of lag and jitter', () => {
    const random = seeded(11);
    const room = new Room('TEST', cities, { ...SETTINGS, bots: 2, skill: 1 }, random);
    let now = 0;
    const wire: { at: number; deliver: () => void }[] = [];
    /** One direction: 75 ms and up to 25 ms more, order kept like TCP. */
    const lane = () => {
      let last = 0;
      return (deliver: () => void) => wire.push({ at: (last = Math.max(last, now + 0.075 + random() * 0.025)), deliver });
    };

    const people = [1 / 144, 1 / 50].map((frame) => {
      const [up, down] = [lane(), lane()];
      const misses: (string | null)[] = [];
      const client: Client = new Client(
        cities,
        (msg) => {
          const text = JSON.stringify(msg);
          up(() => room.handle(player, parseClientMsg(text)!));
        },
        (miss) => misses.push(miss && miss.city.name),
      );
      const player = room.join({
        send: (msg) => {
          const text = JSON.stringify(msg);
          down(() => client.handle(JSON.parse(text)));
        },
      })!;
      return { client, player, frame, next: 0, misses, worst: 0, jumps: 0, stalls: 0, frames: 0, triedWrong: false };
    });
    room.handle(people[0]!.player, { t: 'start' });

    const before = new Map<Racer, { x: number; y: number; z: number }>();
    for (let tick = 0; room.match!.phase !== 'over' && now < 600; tick++) {
      now = tick * TICK;
      wire.sort((a, b) => a.at - b.at);
      while (wire.length > 0 && wire[0]!.at <= now) wire.shift()!.deliver();
      room.tick();
      for (const p of people) {
        const { client } = p;
        for (; p.next <= now; p.next += p.frame) {
          const { match, me } = client;
          if (!match || !me) continue;
          const flying = match.phase === 'fly' && !me.found;
          const off = flying ? bearingTo(me.plane, match.target.pos) : 0;
          const km = flying ? distanceKm(me.plane.pos, match.target.pos) : 0;
          if (flying && match.round === 2 && !p.triedWrong && match.elapsed > 0.5) {
            p.triedWrong = true;
            client.claim();
          }
          if (flying && km < 100) client.claim();
          for (const r of match.racers) before.set(r, { ...r.plane.pos });
          const slow = km < 1200 && Math.abs(off) > 0.5;
          client.frame(p.frame, { turn: Math.abs(off) > 0.1 ? Math.sign(off) : 0, throttle: slow ? -1 : 0 });
          if (match.phase !== 'fly' || match.elapsed < 1) continue;
          p.worst = Math.max(p.worst, client.correction);
          for (const r of match.racers) {
            if (r.found || r.plane.stun > 0) continue;
            const speed = distanceKm(r.plane.pos.clone().set(before.get(r)!.x, before.get(r)!.y, before.get(r)!.z), r.plane.pos) / p.frame;
            p.frames++;
            if (speed > SPEED.fast * 1.7) p.jumps++;
            if (speed < SPEED.stunned * 0.4) p.stalls++;
          }
        }
      }
    }
    // Let the last messages arrive.
    wire.sort((a, b) => a.at - b.at).forEach((m) => m.deliver());

    expect(room.match!.phase).toBe('over');
    const truth = room.match!.racers.map((r) => [r.id, r.score, r.wins]);
    for (const { client, worst, jumps, stalls, frames, misses } of people) {
      expect(client.match!.racers.map((r) => [r.id, r.score, r.wins])).toEqual(truth);
      expect(client.me!.score).toBeGreaterThan(0);
      expect(misses.filter((m) => m !== null).length).toBeGreaterThan(0);
      // Same controls, same result: the server never has to move the plane noticeably.
      expect(worst).toBeLessThan(0.1);
      expect(frames).toBeGreaterThan(5000);
      expect(jumps / frames).toBeLessThan(0.002);
      expect(stalls / frames).toBeLessThan(0.01);
    }
  });
});
