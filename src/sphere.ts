import { Vector3 } from 'three';

export const EARTH_KM = 6371;
/** Game speeds in km/s. */
export const SPEED = { stunned: 90, slow: 200, cruise: 350, fast: 500 };
const TURN_RATE = 1.5; // rad/s at full bank

/** `pos` and `dir` are orthogonal unit vectors on the unit sphere. */
export interface Plane {
  pos: Vector3;
  dir: Vector3;
  /** km/s */
  speed: number;
  /** -1 left … 1 right; eases toward the input so turns feel like flying. */
  bank: number;
  /** Seconds left of the slow-down after a wrong guess. */
  stun: number;
}

export interface Input {
  turn: number;
  throttle: number;
}

/** Same axes as the UVs of a Three.js SphereGeometry, so the map texture lines up. */
export function fromLatLon(lat: number, lon: number): Vector3 {
  const a = (lat * Math.PI) / 180;
  const o = (lon * Math.PI) / 180;
  return new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o));
}

export function distanceKm(a: Vector3, b: Vector3): number {
  return a.angleTo(b) * EARTH_KM;
}

/** Unit tangent pointing to the north pole. */
export function northAt(pos: Vector3): Vector3 {
  const n = new Vector3(0, 1, 0).addScaledVector(pos, -pos.y);
  // At the poles every direction is south; pick one instead of dividing by zero.
  if (n.lengthSq() < 1e-8) n.set(1, 0, 0).addScaledVector(pos, -pos.x);
  return n.normalize();
}

/** Radians clockwise from north. */
export function headingOf(pos: Vector3, dir: Vector3): number {
  const north = northAt(pos);
  const east = new Vector3().crossVectors(north, pos);
  return Math.atan2(dir.dot(east), dir.dot(north));
}

const axis = new Vector3();

export function stepPlane(p: Plane, input: Input, dt: number): void {
  p.stun = Math.max(0, p.stun - dt);
  const wanted =
    p.stun > 0
      ? SPEED.stunned
      : input.throttle > 0
        ? SPEED.fast
        : input.throttle < 0
          ? SPEED.slow
          : SPEED.cruise;
  p.speed += (wanted - p.speed) * (1 - Math.exp(-dt * 3));
  p.bank += (input.turn - p.bank) * (1 - Math.exp(-dt * 7));

  p.dir.applyAxisAngle(p.pos, -p.bank * TURN_RATE * dt);
  axis.crossVectors(p.pos, p.dir).normalize();
  const angle = (p.speed / EARTH_KM) * dt;
  p.pos.applyAxisAngle(axis, angle).normalize();
  p.dir.applyAxisAngle(axis, angle);
  // Rounding slowly tilts the heading off the surface; put it back.
  p.dir.addScaledVector(p.pos, -p.dir.dot(p.pos)).normalize();
}

/** Radians to turn right (negative: left) to face `to` along the shortest way. */
export function bearingTo(p: Plane, to: Vector3): number {
  const right = new Vector3().crossVectors(p.dir, p.pos);
  return Math.atan2(to.dot(right), to.dot(p.dir));
}

export function copyPlane(from: Plane, to: Plane): void {
  to.pos.copy(from.pos);
  to.dir.copy(from.dir);
  to.speed = from.speed;
  to.bank = from.bank;
  to.stun = from.stun;
}

/** Writes the plane a share `t` of the way from `a` to `b`; meant for moments a fraction of a second apart. */
export function mixPlane(a: Plane, b: Plane, t: number, out: Plane): void {
  const mix = (x: number, y: number) => x + (y - x) * t;
  out.pos.lerpVectors(a.pos, b.pos, t).normalize();
  out.dir.lerpVectors(a.dir, b.dir, t);
  out.dir.addScaledVector(out.pos, -out.dir.dot(out.pos)).normalize();
  out.speed = mix(a.speed, b.speed);
  out.bank = mix(a.bank, b.bank);
  out.stun = mix(a.stun, b.stun);
}
