import { LEVELS, MAX_RACERS } from './match';
import { SKILLS } from './bot';

/** Simulation steps per second, the same for players and server. */
export const TICK_RATE = 60;
export const TICK = 1 / TICK_RATE;
/** A snapshot goes out every this many ticks (15 per second). */
export const SNAP_EVERY = 4;

export interface Settings {
  /** Index into LEVELS. */
  level: number;
  rounds: number;
  bots: number;
  /** Index into SKILLS. */
  skill: number;
  /** 1: two teams, 0: everyone for themselves. */
  teams: number;
}

/** How many ready messages the team chat has. Their numbers travel; the texts are in src/lang. */
export const PHRASES = 10;

/** How many plane models there are. Their shapes are in planes.ts, the names in src/lang. */
export const PLANES = 6;

/** What a player wants to fly; without a number the room picks one at random. */
export interface Wish {
  model?: number;
  /** There are as many colors as places in a room, so one is always free. */
  color?: number;
}

/** One tick of controls; the last number is 1 when Space was pressed. */
export type Cmd = [turn: number, throttle: number, claim: number];

export type ClientMsg =
  /** `key` is from an earlier `room` message and gives back the same place. */
  | ({ t: 'join'; room?: string; key?: string; name?: string; settings: Settings } & Wish)
  | { t: 'leave' }
  | { t: 'settings'; settings: Settings }
  /** From the host. After a match anyone can send it, which counts as a vote for another one. */
  | { t: 'start' }
  /** Back from the final standings to the lobby. */
  | { t: 'lobby' }
  /** The name the player typed, or none for a random one. */
  | { t: 'name'; name?: string }
  /** Another plane, in the lobby. The room gives a free color if this one is taken. */
  | ({ t: 'plane' } & Wish)
  /** Over to the other team, in the lobby. */
  | { t: 'team' }
  /** To the own team, during a match: the number of a phrase, or typed text. */
  | { t: 'chat'; say: number | string }
  /** Stops the messages of this player, or lets them through again. */
  | { t: 'mute'; id: number }
  /** Controls since the last message. `s` numbers the first one; `e` is the round they were meant for. */
  | { t: 'fly'; e: number; s: number; c: Cmd[] };

export interface RoomMsg {
  t: 'room';
  code: string;
  /** Secret of this player only. */
  key: string;
  you: number;
  host: number;
  settings: Settings;
  /** `again`: wants another match. */
  players: { id: number; name: string; bot: boolean; team: number; model: number; color: number; away: boolean; again: boolean }[];
  match: { no: number; level: number; rounds: number } | null;
  /** Players whose messages you do not get. */
  muted: number[];
}

/** From a teammate, or your own coming back. */
export interface ChatMsg {
  t: 'chat';
  from: number;
  say: number | string;
}

export type Vec = [number, number, number];

export interface RacerState {
  i: number;
  /** Position, heading, km/s, bank, stun. */
  p: Vec;
  d: Vec;
  v: number;
  b: number;
  u: number;
  score: number;
  wins: number;
  time: number;
  found: { place: number; points: number; at: number } | null;
}

export interface Snap {
  t: 'snap';
  /** Server tick. */
  k: number;
  /** Changes with every round of every match. */
  e: number;
  phase: 'countdown' | 'fly' | 'result' | 'over';
  clock: number;
  elapsed: number;
  round: number;
  /** Index into the city list. The target stays -1 until its name is announced. */
  from: number;
  target: number;
  finishers: number[];
  racers: RacerState[];
  /** Number of the last controls the server has flown for you. */
  ack: number;
}

/** Why the server let you go. The page has a text for each in src/lang. */
export type Refusal = 'otherTab' | 'noRoom' | 'roomFull';

/** `slow`: your last chat message came too soon and went to nobody. */
export type ServerMsg = RoomMsg | Snap | ChatMsg | { t: 'slow' } | { t: 'error'; why: Refusal };

export const epochOf = (match: number, round: number) => match * 100 + round;

const MAX_RAW = 4096;
const MAX_CMDS = 60;

const int = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

function parseSettings(v: unknown): Settings | null {
  if (typeof v !== 'object' || v === null) return null;
  const { level, rounds, bots, skill, teams } = v as Record<string, unknown>;
  if (!int(level, 0, LEVELS.length - 1) || !int(rounds, 1, 10) || !int(bots, 0, 7)) return null;
  if (!int(skill, 0, SKILLS.length - 1) || !int(teams, 0, 1)) return null;
  return { level, rounds, bots, skill, teams };
}

function parseWish({ model, color }: Record<string, unknown>): Wish | null {
  if (model !== undefined && !int(model, 0, PLANES - 1)) return null;
  if (color !== undefined && !int(color, 0, MAX_RACERS - 1)) return null;
  return { ...(model !== undefined && { model }), ...(color !== undefined && { color }) };
}

export const MAX_NAME = 16;
export const MAX_TEXT = 80;

/** Takes out `odd`, letters that look like nothing, and piles of accents. */
function clean(v: unknown, odd: RegExp, max: number): string {
  if (typeof v !== 'string') return '';
  const kept = v.normalize('NFC').replace(odd, '').replace(/[\u115F\u1160\u2800\u3164\uFFA0]/g, '').replace(/(\p{M}{2})\p{M}+/gu, '$1');
  return [...kept.replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();
}

/** Letters of any language, digits and a few signs; nothing that could be markup or upset the layout. Undefined if nothing is left. */
export function cleanName(v: unknown): string | undefined {
  const name = clean(v, /[^\p{L}\p{M}\p{N} .'_-]/gu, MAX_NAME);
  return /[\p{L}\p{N}]/u.test(name) ? name : undefined;
}

/** For chat, any visible sign may stay, so the page has to escape it. */
export function cleanText(v: unknown): string | undefined {
  const text = clean(v, /[^\p{L}\p{M}\p{N}\p{P}\p{S}\s]/gu, MAX_TEXT);
  return /[^\p{M} ]/u.test(text) ? text : undefined;
}

/** Everything from a socket is untrusted: anything odd drops the whole message. */
export function parseClientMsg(raw: string): ClientMsg | null {
  if (raw.length > MAX_RAW) return null;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  switch (m.t) {
    case 'join':
    case 'settings': {
      const settings = parseSettings(m.settings);
      const wish = parseWish(m);
      if (!settings || !wish) return null;
      if (m.t === 'settings') return { t: 'settings', settings };
      const { room, key } = m;
      if (room !== undefined && !(typeof room === 'string' && /^[A-Z0-9]{4}$/.test(room))) return null;
      if (key !== undefined && !(typeof key === 'string' && /^[0-9a-f-]{36}$/.test(key))) return null;
      const name = cleanName(m.name);
      return { t: 'join', settings, ...(room && { room }), ...(key && { key }), ...(name && { name }), ...wish };
    }
    case 'plane': {
      const wish = parseWish(m);
      return wish && { t: 'plane', ...wish };
    }
    case 'name': {
      const name = cleanName(m.name);
      return { t: 'name', ...(name && { name }) };
    }
    case 'chat': {
      const say = int(m.say, 0, PHRASES - 1) ? m.say : cleanText(m.say);
      return say === undefined ? null : { t: 'chat', say };
    }
    case 'mute':
      return int(m.id, 0, MAX_RACERS - 1) ? { t: 'mute', id: m.id } : null;
    case 'leave':
    case 'start':
    case 'lobby':
    case 'team':
      return { t: m.t };
    case 'fly': {
      const { e, s, c } = m;
      if (!int(e, 0, 1e12) || !int(s, 0, 1e12) || !Array.isArray(c) || c.length === 0 || c.length > MAX_CMDS) return null;
      const ok = c.every((x) => Array.isArray(x) && x.length === 3 && int(x[0], -1, 1) && int(x[1], -1, 1) && int(x[2], 0, 1));
      return ok ? { t: 'fly', e, s, c: c as Cmd[] } : null;
    }
    default:
      return null;
  }
}
