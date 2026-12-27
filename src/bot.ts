import { Vector3 } from 'three';
import { CLAIM_KM, type City, type Match, type Racer } from './match';
import { EARTH_KM, bearingTo, distanceKm, northAt, type Input } from './sphere';

/** Bots fly exactly like people; skill is only how well they know the map and how fast they decide. */
export const SKILLS = [
  { name: 'Easy', errorKm: 1500, think: [4, 8], fullSpeedAbove: Infinity, wobble: 0.3 },
  { name: 'Medium', errorKm: 600, think: [2, 5], fullSpeedAbove: 2500, wobble: 0.18 },
  { name: 'Hard', errorKm: 150, think: [1, 2], fullSpeedAbove: 700, wobble: 0.08 },
] as const;

/** Seven are enough for a full room. */
export const BOT_NAMES = ['Kiwi', 'Comet', 'Mango', 'Pixel', 'Bongo', 'Waffle', 'Turbo'];

/** Famous cities are easier to place on a map: factor by city level. */
const FAME = [1, 0.6, 1, 1.6];
/** After the continent, country and arrow hints nobody is further off than this. */
const HINT_KM = [1800, 600, 0];

export class Bot {
  private round = 0;
  private guess: City | null = null;
  private readonly ruledOut = new Set<City>();
  private errorKm = 0;
  private wait = 0;
  private hints = 0;
  private time = 0;

  constructor(
    private readonly match: Match,
    readonly racer: Racer,
    private readonly skill: number,
  ) {}

  /** Controls for this step; also claims a city when over it. */
  think(dt: number): Input {
    const { match, racer } = this;
    if (match.phase !== 'fly' || racer.found) return { turn: 0, throttle: 0 };
    if (this.round !== match.round) this.startRound();
    const hints = match.hintsFor(racer);
    if (hints > this.hints) {
      this.hints = hints;
      this.errorKm = Math.min(this.errorKm, HINT_KM[this.hints - 1]!);
      if (this.guess !== match.target) this.rethink(0.5);
    }

    this.time += dt;
    this.wait -= dt;
    if (!this.guess && this.wait <= 0) this.guess = this.recall();
    if (!this.guess) return { turn: 0, throttle: -1 };

    const { plane } = racer;
    const km = distanceKm(plane.pos, this.guess.pos);
    if (km < CLAIM_KM * 0.6 && plane.stun === 0 && match.nearest(plane.pos) === this.guess) {
      const claim = match.claim(racer);
      if (claim && claim.km > 0) {
        this.ruledOut.add(this.guess);
        this.errorKm *= 0.4;
        this.rethink(0.6);
      }
      return { turn: 0, throttle: 0 };
    }

    const { wobble, fullSpeedAbove } = SKILLS[this.skill]!;
    const drift = km > 900 ? wobble * Math.sin(this.time * 0.9 + racer.id * 2) : 0;
    const off = bearingTo(plane, this.guess.pos) + drift;
    return {
      turn: Math.max(-1, Math.min(1, off * 3)),
      // Slow down for tight turns near the light, or the plane would circle it forever.
      throttle: km < 900 && Math.abs(off) > 0.6 ? -1 : km > fullSpeedAbove ? 1 : 0,
    };
  }

  private startRound(): void {
    const { match, racer } = this;
    this.round = match.round;
    this.hints = 0;
    this.ruledOut.clear();
    for (const c of racer.known) if (c !== match.target) this.ruledOut.add(c);
    // A city it has already been told the name of is easy to find again.
    this.errorKm = racer.known.has(match.target) ? 0 : SKILLS[this.skill]!.errorKm * FAME[match.target.level]!;
    this.rethink(1);
  }

  private rethink(share: number): void {
    const [min, max] = SKILLS[this.skill]!.think;
    this.guess = null;
    this.wait = (min + this.match.random() * (max - min)) * share;
  }

  /** The light closest to where the bot believes the city is. */
  private recall(): City {
    const { random, target, lights } = this.match;
    // Log-normal: usually near the skill's typical error, now and then far off.
    const gauss = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    const angle = Math.min(this.errorKm * Math.exp(0.7 * gauss), 9000) / EARTH_KM;
    const axis = northAt(target.pos).applyAxisAngle(target.pos, random() * 2 * Math.PI);
    const spot = new Vector3().copy(target.pos).applyAxisAngle(axis, angle);
    let best = target;
    let bestKm = Infinity;
    for (const c of lights) {
      const km = distanceKm(c.pos, spot);
      if (km < bestKm && !this.ruledOut.has(c)) {
        best = c;
        bestKm = km;
      }
    }
    return best;
  }
}
