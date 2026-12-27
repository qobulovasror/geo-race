import { describe, expect, it } from 'vitest';
import { EARTH_KM, SPEED, bearingTo, distanceKm, fromLatLon, headingOf, northAt, stepPlane, type Plane } from '../src/sphere';

const DT = 1 / 60;
const STRAIGHT = { turn: 0, throttle: 0 };
const planeAt = (lat: number, lon: number): Plane => {
  const pos = fromLatLon(lat, lon);
  return { pos, dir: northAt(pos), speed: SPEED.cruise, bank: 0, stun: 0 };
};
const fly = (p: Plane, seconds: number, input = STRAIGHT) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) stepPlane(p, input, DT);
};

describe('stepPlane', () => {
  it('covers speed × time along a great circle', () => {
    const p = planeAt(0, 0);
    const start = p.pos.clone();
    fly(p, 10);
    expect(distanceKm(start, p.pos)).toBeCloseTo(3500, 0);
  });

  it('comes back to the start after a full circle over both poles', () => {
    const p = planeAt(10, 20);
    const start = p.pos.clone();
    fly(p, (2 * Math.PI * EARTH_KM) / SPEED.cruise);
    expect(distanceKm(start, p.pos)).toBeLessThan(10);
  });

  it('turns right toward the east when heading north', () => {
    const p = planeAt(0, 0);
    fly(p, 0.5, { turn: 1, throttle: 0 });
    expect(headingOf(p.pos, p.dir)).toBeGreaterThan(0.3);
    expect(p.pos.dot(fromLatLon(0, 90))).toBeGreaterThan(0);
  });

  it('keeps position and heading orthogonal unit vectors', () => {
    const p = planeAt(89.9, 0);
    for (let i = 0; i < 20000; i++) stepPlane(p, { turn: Math.sin(i / 50), throttle: Math.cos(i / 90) }, DT);
    expect(p.pos.length()).toBeCloseTo(1, 9);
    expect(p.dir.length()).toBeCloseTo(1, 9);
    expect(p.pos.dot(p.dir)).toBeCloseTo(0, 9);
  });

  it('gives the turn needed to face a point', () => {
    const p = planeAt(0, 0);
    expect(bearingTo(p, fromLatLon(0, 40))).toBeCloseTo(Math.PI / 2, 6);
    expect(bearingTo(p, fromLatLon(0, -40))).toBeCloseTo(-Math.PI / 2, 6);
    expect(bearingTo(p, fromLatLon(50, 0))).toBeCloseTo(0, 6);
  });
});
