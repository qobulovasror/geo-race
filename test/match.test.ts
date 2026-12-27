import { describe, expect, it } from 'vitest';
import { Bot } from '../src/bot';
import raw from '../src/data/cities.json';
import { COUNTDOWN, LAST_CALL, LEVELS, Match, RESULT, ROUND, STUN, loadCities, type Racer } from '../src/match';
import { distanceKm, fromLatLon } from '../src/sphere';

const cities = loadCities(raw);
const DT = 1 / 30;
const STILL = Array.from({ length: 8 }, () => ({ turn: 0, throttle: 0 }));

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const setup = (n: number, { level = 1, rounds = 6, seed = 7 } = {}) => {
  const racers = Array.from({ length: n }, (_, i) => ({ name: `R${i}`, bot: false }));
  return new Match({ cities, level, rounds, racers, random: seeded(seed) });
};
const started = (n: number, options = {}) => {
  const m = setup(n, options);
  m.step(COUNTDOWN, STILL);
  expect(m.phase).toBe('fly');
  return m;
};
const land = (m: Match, r: Racer) => {
  r.plane.pos.copy(m.target.pos);
  return m.claim(r);
};

describe('Match', () => {
  it('picks targets of the right level at a fair distance, without early repeats', () => {
    for (const level of [0, 1, 2]) {
      const m = setup(1, { level, rounds: 300 });
      const seen: string[] = [];
      while (m.phase !== 'over') {
        const km = distanceKm(m.from.pos, m.target.pos);
        expect(km).toBeGreaterThanOrEqual(2500);
        expect(km).toBeLessThanOrEqual(9000);
        expect(m.target.level).toBeGreaterThanOrEqual(1);
        expect(m.target.level).toBeLessThanOrEqual(level + 1);
        expect(m.lights).toContain(m.target);
        expect(seen.slice(-4)).not.toContain(m.target.name);
        seen.push(m.target.name);
        for (const s of [COUNTDOWN, ROUND, RESULT]) m.step(s, STILL);
      }
      expect(seen).toHaveLength(300);
      expect(new Set(seen.slice(0, 20)).size).toBe(20);
    }
  });

  it('pays by place and gives the rest a last call', () => {
    const m = started(4);
    const [a, b, c, d] = m.racers as [Racer, Racer, Racer, Racer];
    m.step(5, STILL);
    land(m, b);
    expect(b.found).toEqual({ place: 1, points: 10, at: 5 });
    expect(m.clock).toBe(LAST_CALL);
    m.step(2, STILL);
    land(m, a);
    expect(a.found?.points).toBe(7);
    expect(m.clock).toBe(LAST_CALL - 2);
    land(m, d);
    m.step(LAST_CALL, STILL);
    expect(m.phase).toBe('result');
    expect(c.found).toBeNull();
    expect(m.standings().map((r) => r.id)).toEqual([1, 0, 3, 2]);
    expect(c.time).toBe(ROUND);
  });

  it('ends the round at once when everyone has landed', () => {
    const m = started(2);
    m.racers.forEach((r) => land(m, r));
    expect(m.phase).toBe('result');
  });

  it('doubles the last round and then stops', () => {
    const m = setup(1, { rounds: 2 });
    for (let i = 0; i < 2; i++) {
      m.step(COUNTDOWN, STILL);
      land(m, m.racers[0]!);
      m.step(RESULT, STILL);
    }
    expect(m.phase).toBe('over');
    expect(m.racers[0]!.score).toBe(30);
    m.step(100, STILL);
    expect(m.round).toBe(2);
  });

  it('slows the plane and tells the distance after a wrong city', () => {
    const m = started(1);
    const me = m.racers[0]!;
    const wrong = m.lights.find((c) => c !== m.target)!;
    me.plane.pos.copy(wrong.pos);
    expect(m.claim(me)).toEqual({ city: wrong, km: distanceKm(wrong.pos, m.target.pos) });
    expect(me.score).toBe(0);
    expect(m.claim(me)).toBeNull();
    for (let t = 0; t < STUN + 0.1; t += DT) m.step(DT, STILL);
    expect(me.plane.stun).toBe(0);
  });

  it('ignores claims over empty water, after landing and outside the round', () => {
    const m = setup(2);
    const me = m.racers[0]!;
    expect(m.claim(me)).toBeNull();
    m.step(COUNTDOWN, STILL);
    me.plane.pos.copy(fromLatLon(-50, -130));
    expect(m.claim(me)).toBeNull();
    expect(me.plane.stun).toBe(0);
    land(m, me);
    expect(m.claim(me)).toBeNull();
    expect(me.score).toBe(10);
  });

  it('shows hints on the schedule of the level', () => {
    LEVELS.forEach(({ hints }, level) => {
      const m = started(1, { level });
      expect(m.hintsFor(m.racers[0]!)).toBe(0);
      hints.forEach((at, i) => {
        m.step(at - m.elapsed, STILL);
        expect(m.hintsFor(m.racers[0]!)).toBe(i + 1);
      });
    });
  });

  it('can claim every light from right above it', () => {
    const m = started(1, { level: 2 });
    for (const c of m.lights) {
      expect(m.nearest(c.pos)).toBe(c);
    }
  });
});

describe('Bot', () => {
  const play = (skills: number[], level: number, seed: number) => {
    const racers = skills.map((s) => ({ name: `${s}`, bot: true }));
    const m = new Match({ cities, level, rounds: 6, racers, random: seeded(seed) });
    const bots = m.racers.map((r, i) => new Bot(m, r, skills[i]!));
    let seconds = 0;
    let legal = true;
    for (; m.phase !== 'over'; seconds += DT) {
      const inputs = bots.map((b) => b.think(DT));
      legal &&= inputs.every((x) => Math.abs(x.turn) <= 1 && Math.abs(x.throttle) <= 1);
      m.step(DT, inputs);
    }
    expect(legal).toBe(true);
    return { m, seconds };
  };

  it('wins far more often when it is a better bot, in matches under 10 minutes', () => {
    const wins = [0, 0, 0];
    for (let i = 0; i < 100; i++) {
      const order = i % 2 ? [0, 1, 2] : [2, 1, 0];
      const { m, seconds } = play(order, 1, 1000 + i * 77);
      wins[order[m.standings()[0]!.id]!]!++;
      expect(seconds).toBeLessThan(600);
    }
    expect(wins[2]).toBeGreaterThan(80);
    expect(wins[0]).toBeLessThan(5);
  });

  it('is beatable: an Easy bot needs a while and makes mistakes', () => {
    let wrong = 0;
    let time = 0;
    for (let i = 0; i < 20; i++) {
      const { m } = play([0], 0, 500 + i * 31);
      const me = m.racers[0]!;
      time += me.time / 6 / 20;
      // Start, six targets, and whatever it claimed by mistake.
      wrong += me.known.size - 7;
    }
    expect(time).toBeGreaterThan(20);
    expect(wrong).toBeGreaterThan(20);
  });
});
