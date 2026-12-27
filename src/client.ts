import { Match, STUN, type City, type Claim, type Racer } from './match';
import { TICK, TICK_RATE, epochOf, type ClientMsg, type Cmd, type RacerState, type RoomMsg, type ServerMsg, type Snap } from './protocol';
import { copyPlane, distanceKm, mixPlane, stepPlane, type Input, type Plane } from './sphere';

/** Rivals are drawn this many ticks in the past, so there is nearly always a next snapshot to move toward. */
const DELAY = 8;
const PATH_EVERY = 0.1;
/** Controls go out in pairs of ticks: half the messages for 16 ms. */
const BATCH = 2;

function newPlane(from: Plane): Plane {
  return { ...from, pos: from.pos.clone(), dir: from.dir.clone() };
}

function readPlane(s: RacerState, out: Plane): void {
  out.pos.set(...s.p);
  out.dir.set(...s.d);
  out.speed = s.v;
  out.bank = s.b;
  out.stun = s.u;
}

/**
 * The player's side of a room. Keeps a copy of the match for the screen: the own plane is flown at once and
 * corrected by the server, rivals are smoothed between snapshots. No DOM.
 */
export class Client {
  room: RoomMsg | null = null;
  match: Match | null = null;
  me: Racer | null = null;
  /** How far the last snapshot moved the own plane, in km. */
  correction = 0;

  private matchNo = 0;
  private epoch = -1;

  private readonly pending: { seq: number; cmd: Cmd }[] = [];
  private batch: Cmd[] = [];
  private seq = 0;
  private spare = 0;
  private wantClaim = false;
  /** Number of the controls that claimed the right city, until the server agrees. */
  private landing = 0;
  private sim: Plane | null = null;
  private last: Plane | null = null;

  private snaps: Snap[] = [];
  private showTick = 0;
  private pathClock = 0;

  constructor(
    private readonly cities: City[],
    readonly send: (msg: ClientMsg) => void,
    /** A wrong city, or null when there was no light to claim. */
    private readonly onMiss: (claim: Claim | null) => void = () => {},
  ) {}

  /** False until the first snapshot of a match has arrived. */
  get ready(): boolean {
    return this.match !== null && this.me !== null && this.epoch !== -1;
  }

  get isHost(): boolean {
    return this.room !== null && this.room.host === this.room.you;
  }

  handle(msg: ServerMsg): void {
    if (msg.t === 'room') this.onRoom(msg);
    else if (msg.t === 'snap') this.onSnap(msg);
  }

  claim(): void {
    if (this.match?.phase === 'fly' && !this.me?.found && !this.landing) this.wantClaim = true;
  }

  /** Call once per drawn frame. */
  frame(dt: number, input: Input): void {
    const { match, me } = this;
    if (!match || !me) return;
    match.clock = Math.max(0, match.clock - dt);
    if (match.phase === 'fly') match.elapsed += dt;
    this.flyOwn(match, me, dt, input);
    this.moveRivals(match, me, dt);

    this.pathClock -= dt;
    if (match.phase !== 'fly' || this.pathClock > 0) return;
    this.pathClock = PATH_EVERY;
    for (const r of match.racers) if (!r.found) r.path.push(r.plane.pos.clone());
  }

  private onRoom(msg: RoomMsg): void {
    this.room = msg;
    if (!msg.match) {
      this.match = this.me = null;
      return;
    }
    if (!this.match || msg.match.no !== this.matchNo) {
      this.matchNo = msg.match.no;
      this.match = new Match({ cities: this.cities, level: msg.match.level, rounds: msg.match.rounds });
      this.epoch = -1;
    }
    const { match } = this;
    match.racers = msg.players.map((p) => {
      let racer = match.racers.find((r) => r.id === p.id && r.name === p.name && r.model === p.model && r.color === p.color);
      if (!racer) {
        racer = match.addRacer(p, p.id);
        // Our copy of the match started somewhere else.
        racer.known.clear();
      }
      racer.away = p.away;
      return racer;
    });
    this.me = match.racers.find((r) => r.id === msg.you) ?? null;
  }

  private onSnap(s: Snap): void {
    const { match, me } = this;
    // One from the match before the current one can still be on its way.
    if (!match || !me || s.e !== epochOf(this.matchNo, s.round)) return;
    match.from = this.cities[s.from]!;
    if (s.target >= 0) match.target = this.cities[s.target]!;
    if (s.e !== this.epoch) this.newRound(match, me, s);
    match.phase = s.phase;
    match.clock = s.clock;
    match.elapsed = s.elapsed;
    match.round = s.round;
    if (s.phase === 'result' || s.phase === 'over') me.known.add(match.target);

    for (const r of match.racers) {
      const state = s.racers.find((x) => x.i === r.id);
      if (!state) continue;
      r.score = state.score;
      r.wins = state.wins;
      r.time = state.time;
      r.found = state.found;
      if (r === me) this.reconcile(match, state, s.ack);
    }
    match.finishers = s.finishers.flatMap((id) => match.racers.find((r) => r.id === id) ?? []);

    this.snaps.push(s);
    if (this.snaps.length > 40) this.snaps.shift();
    const lead = s.k - DELAY - this.showTick;
    // Ease over jitter, jump after a stall.
    this.showTick += Math.abs(lead) > 30 ? lead : lead * 0.1;
  }

  private newRound(match: Match, me: Racer, s: Snap): void {
    this.epoch = s.e;
    this.pending.length = 0;
    this.batch = [];
    this.snaps = [];
    this.spare = this.landing = this.pathClock = 0;
    this.wantClaim = false;
    for (const r of match.racers) {
      r.path = [];
      const state = s.racers.find((x) => x.i === r.id);
      if (state) readPlane(state, r.plane);
    }
    me.known.add(match.from);
    this.sim = newPlane(me.plane);
    this.last = newPlane(me.plane);
  }

  /** Takes the server's plane and flies the controls it has not seen yet on top. */
  private reconcile(match: Match, state: RacerState, ack: number): void {
    const { sim, last, pending } = this;
    if (!sim || !last) return;
    const before = sim.pos.clone();
    readPlane(state, sim);
    while (pending.length > 0 && pending[0]!.seq <= ack) pending.shift();
    // The server saw the claim and did not accept it, for example because the round had just ended.
    if (this.landing && ack >= this.landing && !state.found) this.landing = 0;
    for (const { cmd } of pending) if (!this.fly(match, sim, cmd)) break;
    this.correction = distanceKm(before, sim.pos);
    if (this.correction > 5) copyPlane(sim, last);
  }

  /** Mirrors what the server does with the same controls. False when this claimed the right city. */
  private fly(match: Match, plane: Plane, cmd: Cmd): boolean {
    if (cmd[2] && plane.stun === 0) {
      const city = match.nearest(plane.pos);
      if (city === match.target) return false;
      if (city) plane.stun = STUN;
    }
    stepPlane(plane, { turn: cmd[0], throttle: cmd[1] }, TICK);
    return true;
  }

  private flyOwn(match: Match, me: Racer, dt: number, input: Input): void {
    const { sim, last } = this;
    if (!sim || !last) return;
    if (match.phase !== 'fly' || me.found || this.landing) {
      this.wantClaim = false;
      copyPlane(sim, me.plane);
      return;
    }
    this.spare += dt;
    while (this.spare >= TICK && !this.landing) {
      this.spare -= TICK;
      const cmd: Cmd = [Math.sign(input.turn), Math.sign(input.throttle), this.wantClaim ? 1 : 0];
      this.wantClaim = false;
      this.pending.push({ seq: ++this.seq, cmd });
      this.batch.push(cmd);
      if (cmd[2] && sim.stun === 0) this.reportMiss(match, me, sim);
      copyPlane(sim, last);
      if (!this.fly(match, sim, cmd)) this.landing = this.seq;
    }
    if (this.batch.length >= BATCH || this.landing) {
      this.send({ t: 'fly', e: this.epoch, s: this.seq - this.batch.length + 1, c: this.batch });
      this.batch = [];
    }
    mixPlane(last, sim, this.landing ? 1 : this.spare / TICK, me.plane);
  }

  private reportMiss(match: Match, me: Racer, plane: Plane): void {
    const city = match.nearest(plane.pos);
    if (city === match.target) return;
    if (city) me.known.add(city);
    this.onMiss(city && { city, km: distanceKm(city.pos, match.target.pos) });
  }

  private moveRivals(match: Match, me: Racer, dt: number): void {
    this.showTick += dt * TICK_RATE;
    let i = this.snaps.length - 1;
    while (i > 0 && this.snaps[i]!.k > this.showTick) i--;
    const a = this.snaps[i];
    if (!a) return;
    const b = this.snaps[i + 1] ?? a;
    const t = b === a ? 0 : Math.max(0, Math.min(1, (this.showTick - a.k) / (b.k - a.k)));
    for (const r of match.racers) {
      if (r === me) continue;
      const from = a.racers.find((x) => x.i === r.id);
      const to = b.racers.find((x) => x.i === r.id) ?? from;
      if (!to) continue;
      readPlane(from ?? to, r.plane);
      const target = newPlane(r.plane);
      readPlane(to, target);
      mixPlane(r.plane, target, t, r.plane);
    }
  }
}
