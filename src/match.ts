import type { Vector3 } from 'three';
import { SPEED, distanceKm, fromLatLon, northAt, stepPlane, type Input, type Plane } from './sphere';

export const COUNTDOWN = 3;
export const ROUND = 60;
/** Time left for everyone else once the first racer has landed. */
export const LAST_CALL = 15;
export const RESULT = 6;
export const STUN = 3;
export const CLAIM_KM = 300;
export const POINTS = [10, 7, 5, 4, 3, 2, 2, 2];
export const MAX_RACERS = POINTS.length;
const MIN_KM = 2500;
const MAX_KM = 9000;
const PATH_EVERY = 0.1;

/** When each hint appears, in seconds: continent, country, arrow. */
export const LEVELS = [
  { name: 'Easy', hints: [10, 20, 35] },
  { name: 'Medium', hints: [15, 30, 45] },
  { name: 'Hard', hints: [20] },
];

export interface City {
  name: string;
  continent: string;
  country: string;
  /** 1–3: asked from that difficulty up. 0: only ever a light. */
  level: number;
  pos: Vector3;
}

export interface Racer {
  id: number;
  name: string;
  bot: boolean;
  /** 1 or 2; 0 when everyone flies for themselves. */
  team: number;
  /** Numbers of the plane's shape and color; in a team game the team gives the color. */
  model: number;
  color: number;
  plane: Plane;
  /** This round's flight, for the trail. */
  path: Vector3[];
  /** Set once the racer lands on the target this round. */
  found: { place: number; points: number; at: number } | null;
  score: number;
  wins: number;
  /** Total seconds spent searching; breaks ties. */
  time: number;
  /** Cities whose names this racer has learned. */
  known: Set<City>;
  /** Connection lost, may come back. */
  away: boolean;
}

export interface Claim {
  city: City;
  /** From the claimed city to the target; 0 when it was the right one. */
  km: number;
}

type RawCity = Omit<City, 'pos'> & { lat: number; lon: number };
export function loadCities(raw: RawCity[]): City[] {
  return raw.map(({ lat, lon, ...city }) => ({ ...city, pos: fromLatLon(lat, lon) }));
}

/** Easy hides the obscure cities; from Medium up every city is a light. */
export function lightsFor(cities: City[], level: number): City[] {
  return cities.filter((c) => c.level <= level + 2);
}

export interface Options {
  cities: City[];
  /** Index into LEVELS. */
  level: number;
  rounds: number;
  racers?: { name: string; bot: boolean; team?: number }[];
  random?: () => number;
}

/** One match from first countdown to final standings. No DOM, no rendering: the server can run it too. */
export class Match {
  phase: 'countdown' | 'fly' | 'result' | 'over' = 'countdown';
  /** Seconds left in the current phase. */
  clock = COUNTDOWN;
  /** Seconds since the round's name was shown. */
  elapsed = 0;
  round = 1;
  from: City;
  target: City;
  /** Racers who have landed this round, first to last. */
  finishers: Racer[] = [];
  racers: Racer[] = [];
  readonly level: number;
  readonly rounds: number;
  readonly lights: City[];
  readonly random: () => number;

  private readonly targets: City[];
  /** Cities already visited or asked, oldest first. */
  private readonly history: City[] = [];
  private pathClock = 0;

  constructor({ cities, level, rounds, racers = [], random = Math.random }: Options) {
    this.level = level;
    this.rounds = rounds;
    this.random = random;
    this.lights = lightsFor(cities, level);
    this.targets = cities.filter((c) => c.level >= 1 && c.level <= level + 1);
    this.from = this.pick(this.targets);
    for (const r of racers) this.addRacer(r);
    this.target = this.nextTarget();
  }

  get lastRound(): boolean {
    return this.round === this.rounds;
  }

  /** How many hints this racer sees now. Once a teammate has landed, all of them, on any level. */
  hintsFor(r: Racer): number {
    if (this.phase !== 'fly') return 0;
    if (r.team && this.finishers.some((f) => f.team === r.team)) return 3;
    return LEVELS[this.level]!.hints.filter((t) => this.elapsed >= t).length;
  }

  /** `inputs` is indexed by racer id. Racers without one are moved by someone else. */
  step(dt: number, inputs: (Input | undefined)[]): void {
    if (this.phase === 'over') return;
    this.clock -= dt;
    if (this.phase === 'fly') {
      this.elapsed += dt;
      this.pathClock -= dt;
      const mark = this.pathClock <= 0;
      if (mark) this.pathClock = PATH_EVERY;
      for (const r of this.racers) {
        if (r.found) continue;
        const input = inputs[r.id];
        if (input) stepPlane(r.plane, input, dt);
        if (mark) r.path.push(r.plane.pos.clone());
      }
    }
    if (this.clock > 0) return;
    if (this.phase === 'countdown') {
      this.phase = 'fly';
      this.clock = ROUND;
      this.elapsed = 0;
    } else if (this.phase === 'fly') this.endRound();
    else if (this.lastRound) this.phase = 'over';
    else this.nextRound();
  }

  /** Joins with the lowest free id, or the given one; also possible in the middle of a round. */
  addRacer({ name, bot, team = 0, model = 0, color = 0 }: Pick<Racer, 'name' | 'bot'> & Partial<Pick<Racer, 'team' | 'model' | 'color'>>, id?: number): Racer {
    let free = 0;
    while (this.racers.some((r) => r.id === free)) free++;
    const racer: Racer = {
      id: id ?? free,
      name,
      bot,
      team,
      model,
      color,
      plane: this.planeAt(this.from),
      path: [],
      found: null,
      score: 0,
      wins: 0,
      time: 0,
      away: false,
      known: new Set([this.from]),
    };
    this.racers.push(racer);
    return racer;
  }

  removeRacer(id: number): void {
    this.racers = this.racers.filter((r) => r.id !== id);
    this.finishers = this.finishers.filter((r) => r.id !== id);
    this.endIfDone();
  }

  /** Someone whose connection dropped keeps their place, but nobody waits for them. */
  setAway(id: number, away: boolean): void {
    const racer = this.racers.find((r) => r.id === id);
    if (racer) racer.away = away;
    this.endIfDone();
  }

  /** The light that would be claimed from here. */
  nearest(pos: Vector3): City | null {
    let best: City | null = null;
    let bestKm = CLAIM_KM;
    for (const c of this.lights) {
      const km = distanceKm(c.pos, pos);
      if (km < bestKm) {
        best = c;
        bestKm = km;
      }
    }
    return best;
  }

  /** Null when there is nothing to claim: no light below, still slowed down, or already landed. */
  claim(r: Racer): Claim | null {
    if (this.phase !== 'fly' || r.found || r.plane.stun > 0) return null;
    const city = this.nearest(r.plane.pos);
    if (!city) return null;
    if (city !== this.target) {
      r.known.add(city);
      r.plane.stun = STUN;
      return { city, km: distanceKm(city.pos, this.target.pos) };
    }
    const place = this.finishers.push(r);
    const points = (POINTS[place - 1] ?? 0) * (this.lastRound ? 2 : 1);
    r.found = { place, points, at: this.elapsed };
    r.score += points;
    if (place === 1) {
      r.wins++;
      this.clock = Math.min(this.clock, LAST_CALL);
    }
    this.endIfDone();
    return { city, km: 0 };
  }

  /** Best first: points, then rounds won, then less time spent. */
  standings(): Racer[] {
    return [...this.racers].sort((a, b) => b.score - a.score || b.wins - a.wins || a.time - b.time);
  }

  /** Both teams, the better one first; empty when everyone flies for themselves. */
  teams(): { team: number; score: number; racers: Racer[] }[] {
    const all = [1, 2].map((team) => {
      const racers = this.standings().filter((r) => r.team === team);
      const sum = (of: (r: Racer) => number) => racers.reduce((n, r) => n + of(r), 0);
      return { team, racers, score: sum((r) => r.score), wins: sum((r) => r.wins), time: sum((r) => r.time) };
    });
    return all.filter((t) => t.racers.length > 0).sort((a, b) => b.score - a.score || b.wins - a.wins || a.time - b.time);
  }

  private endIfDone(): void {
    if (this.phase === 'fly' && this.finishers.length > 0 && this.racers.every((r) => r.found || r.away)) this.endRound();
  }

  private endRound(): void {
    for (const r of this.racers) {
      r.time += r.found?.at ?? ROUND;
      r.known.add(this.target);
    }
    this.phase = 'result';
    this.clock = RESULT;
  }

  private nextRound(): void {
    this.from = this.target;
    this.target = this.nextTarget();
    this.finishers = [];
    this.pathClock = 0;
    for (const r of this.racers) {
      r.plane = this.planeAt(this.from);
      r.path = [];
      r.found = null;
    }
    this.round++;
    this.phase = 'countdown';
    this.clock = COUNTDOWN;
  }

  private planeAt(city: City): Plane {
    return { pos: city.pos.clone(), dir: northAt(city.pos), speed: SPEED.cruise, bank: 0, stun: 0 };
  }

  private nextTarget(): City {
    this.history.push(this.from);
    const pool = this.targets.filter((c) => {
      const km = distanceKm(c.pos, this.from.pos);
      return km >= MIN_KM && km <= MAX_KM;
    });
    const fresh = pool.filter((c) => !this.history.includes(c));
    if (fresh.length > 0) return this.pick(fresh);
    // Remote places like Auckland have few cities in range: reuse the one asked longest ago.
    const last = (c: City) => this.history.lastIndexOf(c);
    return pool.reduce((a, b) => (last(b) < last(a) ? b : a));
  }

  private pick(pool: City[]): City {
    return pool[Math.floor(this.random() * pool.length)]!;
  }
}
