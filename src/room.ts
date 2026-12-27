import { BOT_NAMES, Bot } from './bot';
import { MAX_RACERS, Match, type City, type Racer } from './match';
import {
  PLANES,
  SNAP_EVERY,
  TICK,
  TICK_RATE,
  epochOf,
  type ClientMsg,
  type Cmd,
  type RacerState,
  type ServerMsg,
  type Settings,
  type Vec,
  type Wish,
} from './protocol';
import { stepPlane } from './sphere';

/** Controls may arrive in bursts after a network hiccup, but never add up to more flying time than has passed. */
const MAX_CREDIT = 20;
const MAX_QUEUE = 120;
/** When all the others want another match, a silent host has this long to look at the results. */
const HOST_WAIT = 10 * TICK_RATE;
/** How long someone who lost the connection keeps their place and points. */
const KEEP_SEAT = 60 * TICK_RATE;
/** One chat message every 2 seconds in the long run, up to 4 at once. */
const CHAT_EVERY = 2 * TICK_RATE;
const CHAT_BURST = 4;

const FIRST = ['Swift', 'Brave', 'Lucky', 'Sunny', 'Clever', 'Cosmic', 'Jolly', 'Mighty', 'Quiet', 'Speedy', 'Fuzzy', 'Golden'];
const LAST = ['Puffin', 'Otter', 'Falcon', 'Panda', 'Gecko', 'Badger', 'Toucan', 'Lynx', 'Walrus', 'Heron', 'Koala', 'Yak'];

export interface Link {
  send(msg: ServerMsg): void;
  close?(): void;
}

export interface Player {
  id: number;
  name: string;
  /** 1 or 2, used when the room plays in teams. */
  team: number;
  model: number;
  color: number;
  /** Has asked for another match. */
  again: boolean;
  key: string;
  /** Null while the connection is lost, for `away` ticks so far. */
  link: Link | null;
  away: number;
  queue: { seq: number; cmd: Cmd }[];
  ack: number;
  credit: number;
  /** Ids of players this one does not want to read. */
  muted: Set<number>;
  /** Tick at which all earlier chat messages are paid off. */
  chatty: number;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Players, bots and the match they share. Knows nothing about sockets: a solo game runs one in the browser. */
export class Room {
  /** In order of arrival; the first one still connected is the host. */
  readonly players: Player[] = [];
  match: Match | null = null;
  private matchNo = 0;
  private bots: Bot[] = [];
  private tickNo = 0;
  private sent = '';
  /** Ticks since the match ended. */
  private overFor = 0;

  constructor(
    readonly code: string,
    private readonly cities: City[],
    private settings: Settings,
    private readonly random: () => number = Math.random,
  ) {}

  /** Null when the room is full of people. Someone arriving mid-match takes over a bot's place. */
  join(link: Link, key = '', name?: string, wish: Wish = {}): Player | null {
    if (this.players.length >= MAX_RACERS) {
      const lost = this.players.find((p) => !p.link);
      if (!lost) return null;
      this.leave(lost);
    }
    const bot = this.match && this.match.racers.length >= MAX_RACERS ? this.dropBot() : undefined;
    const taken = new Set([...this.players, ...(this.match?.racers ?? [])].map((r) => r.id));
    let id = 0;
    while (taken.has(id)) id++;
    const team = bot?.team || this.smallerTeam(this.match?.racers ?? this.players);
    const player: Player = {
      id, name: this.freeName(name), team, model: this.anyModel(wish), color: this.freeColor(id, wish), again: false, key, link, away: 0, queue: [], ack: 0, credit: 0, muted: new Set(), chatty: 0,
    };
    this.players.push(player);
    this.match?.addRacer({ ...player, bot: false, team: this.settings.teams && team }, id);
    this.welcome();
    return player;
  }

  /** Gives a returning player the same place, points and plane. */
  rejoin(link: Link, key: string): Player | null {
    const player = this.players.find((p) => p.key === key);
    if (!player) return null;
    player.link?.send({ t: 'error', why: 'otherTab' });
    player.link?.close?.();
    Object.assign(player, { link, queue: [], ack: 0 });
    this.match?.setAway(player.id, false);
    this.welcome();
    return player;
  }

  /** The connection dropped. `link` tells an old connection from the one that replaced it. */
  disconnect(player: Player, link: Link): void {
    if (player.link !== link) return;
    player.link = null;
    player.away = 0;
    this.match?.setAway(player.id, true);
    this.announce();
  }

  /** Is anyone here to play for? */
  get online(): boolean {
    return this.players.some((p) => p.link);
  }

  private get host(): Player | undefined {
    return this.players.find((p) => p.link) ?? this.players[0];
  }

  leave(player: Player): void {
    const at = this.players.indexOf(player);
    if (at < 0) return;
    this.players.splice(at, 1);
    // The next one to get this id is somebody else.
    for (const p of this.players) p.muted.delete(player.id);
    this.match?.removeRacer(player.id);
    this.announce();
  }

  handle(player: Player, msg: ClientMsg): void {
    const host = player === this.host;
    const idle = !this.match || this.match.phase === 'over';
    if (msg.t === 'fly') this.queue(player, msg.e, msg.s, msg.c);
    else if (msg.t === 'chat') this.chat(player, msg.say);
    else if (msg.t === 'mute' && msg.id !== player.id && this.players.some((p) => p.id === msg.id)) {
      if (!player.muted.delete(msg.id)) player.muted.add(msg.id);
      this.announce();
    } else if (msg.t === 'name' && !this.match) {
      player.name = '';
      player.name = this.freeName(msg.name);
      this.announce();
    } else if (msg.t === 'plane' && !this.match) {
      player.model = this.anyModel(msg);
      player.color = this.freeColor(player.id, msg);
      this.announce();
    } else if (msg.t === 'team' && !this.match) {
      player.team = 3 - player.team;
      this.announce();
    } else if (msg.t === 'settings' && host && !this.match) {
      this.settings = msg.settings;
      this.announce();
    } else if (msg.t === 'start' && host && idle) this.start();
    else if (msg.t === 'start' && idle && this.match) {
      player.again = true;
      this.announce();
    }
    else if (msg.t === 'lobby' && host && idle && this.match) {
      this.match = null;
      this.bots = [];
      for (const p of this.players) p.again = false;
      this.announce();
    }
  }

  /** Call TICK_RATE times a second. */
  tick(): void {
    for (const p of [...this.players]) if (!p.link && ++p.away > KEEP_SEAT) this.leave(p);
    const { match } = this;
    if (!match) return;
    this.tickNo++;
    if (match.phase === 'over' && ++this.overFor > HOST_WAIT) {
      const others = this.players.filter((p) => p.link && p !== this.host);
      if (others.length > 0 && others.every((p) => p.again)) return this.start();
    }
    for (const p of this.players) this.fly(match, p);
    const inputs = [];
    for (const bot of this.bots) inputs[bot.racer.id] = bot.think(TICK);
    match.step(TICK, inputs);
    // A change of phase or a landing must not wait for the next regular snapshot.
    const news = `${this.epoch} ${match.phase} ${match.finishers.length}`;
    if (news === this.sent && (match.phase === 'over' || this.tickNo % SNAP_EVERY !== 0)) return;
    this.sent = news;
    this.snapshot(match);
  }

  private get epoch(): number {
    return epochOf(this.matchNo, this.match?.round ?? 0);
  }

  private start(): void {
    const { level, rounds, skill, teams } = this.settings;
    this.matchNo++;
    this.overFor = 0;
    this.match = new Match({ cities: this.cities, level, rounds, random: this.random });
    for (const p of this.players) {
      this.match.addRacer({ ...p, bot: false, team: teams && p.team }, p.id).away = !p.link;
      p.queue = [];
      p.again = false;
    }
    const names = [...BOT_NAMES].sort(() => this.random() - 0.5);
    let seats = this.settings.bots;
    if (teams) {
      // Even teams matter more than the exact number of bots.
      const first = this.players.filter((p) => p.team === 1).length;
      seats = Math.max(seats, Math.abs(this.players.length - 2 * first));
      seats += (this.players.length + seats) % 2;
    }
    this.bots = names.slice(0, Math.min(seats, MAX_RACERS - this.players.length)).map((name) => {
      const team = teams && this.smallerTeam(this.match!.racers);
      return new Bot(this.match!, this.match!.addRacer({ name, bot: true, team, model: this.anyModel(), color: this.freeColor() }), skill);
    });
    this.announce();
  }

  private smallerTeam(members: { team: number }[]): number {
    const first = members.filter((m) => m.team === 1).length;
    return first > members.length - first ? 2 : 1;
  }

  private dropBot(): Racer | undefined {
    const bot = this.bots.pop();
    if (bot) this.match?.removeRacer(bot.racer.id);
    return bot?.racer;
  }

  private queue(player: Player, epoch: number, first: number, cmds: Cmd[]): void {
    if (!this.match || epoch !== this.epoch) return;
    cmds.forEach((cmd, i) => {
      if (first + i > player.ack && player.queue.length < MAX_QUEUE) player.queue.push({ seq: first + i, cmd });
    });
  }

  /** Passes a message on to the own team and forgets it. */
  private chat(player: Player, say: number | string): void {
    if (!this.match || !this.settings.teams) return;
    const chatty = Math.max(player.chatty, this.tickNo) + CHAT_EVERY;
    if (chatty > this.tickNo + CHAT_EVERY * CHAT_BURST) return player.link?.send({ t: 'slow' });
    player.chatty = chatty;
    for (const p of this.players) {
      if (p.team === player.team && !p.muted.has(player.id)) p.link?.send({ t: 'chat', from: player.id, say });
    }
  }

  /** Flies the controls a player has sent, at most as fast as time passes. */
  private fly(match: Match, player: Player): void {
    player.credit = Math.min(player.credit + 1, MAX_CREDIT);
    const racer = match.racers.find((r) => r.id === player.id);
    if (!racer || match.phase !== 'fly') {
      player.queue = [];
      return;
    }
    while (player.credit > 0 && player.queue.length > 0) {
      const { seq, cmd } = player.queue.shift()!;
      player.credit--;
      player.ack = seq;
      if (cmd[2]) match.claim(racer);
      if (racer.found) return;
      stepPlane(racer.plane, { turn: cmd[0], throttle: cmd[1] }, TICK);
    }
  }

  private anyModel({ model }: Wish = {}): number {
    return model ?? Math.floor(this.random() * PLANES);
  }

  /** The wanted color if nobody else here has it, or a random free one. */
  private freeColor(id?: number, { color }: Wish = {}): number {
    const taken = new Set([...this.players, ...(this.match?.racers ?? [])].filter((r) => r.id !== id).map((r) => r.color));
    if (color !== undefined && !taken.has(color)) return color;
    const free = Array.from({ length: MAX_RACERS }, (_, c) => c).filter((c) => !taken.has(c));
    return free[Math.floor(this.random() * free.length)]!;
  }

  /** The wanted name, numbered if someone here has it already, or a random one. */
  private freeName(wanted?: string): string {
    const taken = (name: string) => this.players.some((p) => p.name.toLowerCase() === name.toLowerCase());
    if (wanted) {
      for (let n = 1; ; n++) {
        const name = n === 1 ? wanted : `${wanted} ${n}`;
        if (!taken(name)) return name;
      }
    }
    const pick = (list: string[]) => list[Math.floor(this.random() * list.length)]!;
    for (;;) {
      const name = `${pick(FIRST)} ${pick(LAST)}`;
      if (!taken(name)) return name;
    }
  }

  /** Announces, and makes sure a newcomer sees the match at once. */
  private welcome(): void {
    this.announce();
    this.sent = '';
  }

  private announce(): void {
    const { match, code, settings } = this;
    const lost = new Set(this.players.filter((p) => !p.link).map((p) => p.id));
    const again = new Set(this.players.filter((p) => p.again).map((p) => p.id));
    const players = (match?.racers ?? this.players).map((r) => ({
      id: r.id,
      name: r.name,
      bot: 'bot' in r && r.bot,
      team: match || settings.teams ? r.team : 0,
      model: r.model,
      color: r.color,
      away: lost.has(r.id),
      again: again.has(r.id),
    }));
    for (const p of this.players) {
      p.link?.send({
        t: 'room',
        code,
        key: p.key,
        you: p.id,
        host: this.host!.id,
        settings,
        players,
        match: match && { no: this.matchNo, level: match.level, rounds: match.rounds },
        muted: [...p.muted],
      });
    }
  }

  // ponytail: the full state every time, 20 KB/s for each of 8 racers. If traffic gets expensive,
  // perMessageDeflate { threshold: 200 } in server.ts sends 4 times less for 5 times the processor time.
  private snapshot(match: Match): void {
    const vec = (v: { x: number; y: number; z: number }): Vec => [round6(v.x), round6(v.y), round6(v.z)];
    const racers: RacerState[] = match.racers.map(({ id, plane, score, wins, time, found }) => ({
      i: id,
      p: vec(plane.pos),
      d: vec(plane.dir),
      v: round6(plane.speed),
      b: round6(plane.bank),
      // Exact: rounding could end the stun a tick later in the client.
      u: plane.stun,
      score,
      wins,
      time,
      found,
    }));
    for (const p of this.players) {
      p.link?.send({
        t: 'snap',
        k: this.tickNo,
        e: this.epoch,
        phase: match.phase,
        clock: match.clock,
        elapsed: match.elapsed,
        round: match.round,
        from: this.cities.indexOf(match.from),
        target: match.phase === 'countdown' ? -1 : this.cities.indexOf(match.target),
        finishers: match.finishers.map((r) => r.id),
        racers,
        ack: p.ack,
      });
    }
  }
}
