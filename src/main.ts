import { Client } from './client';
import raw from './data/cities.json';
import { LANGS, lang, pickLang, place, setLang, words, type Word } from './i18n';
import { MAX_RACERS, lightsFor, loadCities, type Claim, type Match, type Racer } from './match';
import { PLANES, TICK, cleanText, type ChatMsg, type RoomMsg, type ServerMsg, type Settings, type Wish } from './protocol';
import { COLORS, Preview, TEAMS, colorOf } from './planes';
import { Room } from './room';
import * as sound from './sound';
import { bearingTo, distanceKm, headingOf } from './sphere';
import { View, type Look } from './view';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Where the rooms are and where links lead: the page itself may be on itch.io. */
const HOME: string = import.meta.env.VITE_HOME || location.origin;

const cities = loadCities(raw);
const view = new View($<HTMLCanvasElement>('scene'), $('labels'));
view.setLights(lightsFor(cities, 0));

let client: Client | null = null;
/** The room of a solo game lives here; with friends it is on the server, behind the socket. */
let solo: Room | null = null;
let socket: WebSocket | null = null;
/** The match now on the screen. */
let shown: Match | null = null;

/** Storage can be forbidden, for example inside a frame on another site. */
function memory(kind: 'localStorage' | 'sessionStorage', name: string, value?: string): string | undefined {
  try {
    if (value !== undefined) window[kind].setItem(`geo-race:${name}`, value);
    return window[kind].getItem(`geo-race:${name}`) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Writes a text that also follows a later change of language, or clears it. */
function put(el: Element, key?: Word): void {
  if (key) el.setAttribute('data-t', key);
  else el.removeAttribute('data-t');
  el.textContent = key ? words[key] : '';
}

/** For everything another player has typed. */
const plain = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function show(screen: 'menu' | 'hud' | 'over'): void {
  for (const id of ['menu', 'hud', 'over']) $(id).hidden = id !== screen;
  $('labels').hidden = screen === 'menu';
}

// --- Input ---

const keys = new Set<string>();
/** For each finger on the screen, the key its button stands for. */
const fingers = new Map<number, string>();
const held = (...codes: string[]) => Number(codes.some((c) => keys.has(c) || [...fingers.values()].includes(c)));
const USED = new Set(['Space', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.target === textBox) {
    // Letters are only text now. Enter sends, but not over and over while it is held.
    if (e.code === 'Escape' || e.code === 'Tab' || (e.key === 'Enter' && e.repeat)) e.preventDefault();
    if (e.code === 'Escape') textBox.blur();
    return;
  }
  if (!playing() || dialogOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
  setTouch(false);
  if (USED.has(e.code)) e.preventDefault();
  if (e.code === 'Escape') {
    // Or the same key press would close the question again.
    e.preventDefault();
    return askToLeave();
  }
  if (e.code === 'Space' && !e.repeat) client?.claim();
  if (e.code === 'KeyM' && !e.repeat) toggleSound();
  if (!$('chat').hidden && !e.repeat) {
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
    if (digit) tell((Number(digit) + 9) % 10);
    if (e.key === 'Enter') {
      e.preventDefault();
      textBox.focus();
    }
  }
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', release);
addEventListener('pointerdown', (e) => {
  sound.unlock();
  setTouch(e.pointerType !== 'mouse');
});
addEventListener('click', () => sound.unlock());

/** Lets go of everything, or it would stay pressed when its end goes unnoticed. */
function release(): void {
  keys.clear();
  fingers.clear();
  drawPad();
}

const pad = $('pad');
function drawPad(): void {
  for (const button of pad.querySelectorAll('button')) button.classList.toggle('on', [...fingers.values()].includes(button.value));
}
/** A finger presses what is under it now, so sliding off a button lets go of it. */
function press(e: PointerEvent): void {
  const down = e.buttons > 0 && e.type !== 'lostpointercapture' && playing();
  const button = down && document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLButtonElement>('#pad button');
  if (button) fingers.set(e.pointerId, button.value);
  else fingers.delete(e.pointerId);
  if (e.type === 'pointerdown') {
    // From now on this finger reports here, wherever it goes.
    pad.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (button && button.value === 'Space') client?.claim();
  }
  drawPad();
}
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(type, press);
// A long press would open a menu.
pad.addEventListener('contextmenu', (e) => e.preventDefault());
$('pause').addEventListener('click', () => {
  $('pause').blur();
  if (playing()) askToLeave();
});

/** Buttons and their tips, or the keyboard's: whatever the player used last. */
let touch = false;
function setTouch(on: boolean): void {
  if (on === touch) return;
  touch = on;
  document.body.classList.toggle('touch', on);
  view.lift = on ? 0.13 : 0;
  const hint: Word = on ? 'writeLabel' : 'write';
  $('text').setAttribute('data-t-placeholder', hint);
  $('text').setAttribute('placeholder', words[hint]);
  fingers.clear();
}
setTouch(matchMedia('(pointer: coarse)').matches);

function toggleSound(): void {
  const off = $('sound').ariaPressed === 'false';
  $('sound').ariaPressed = String(off);
  sound.mute(off);
  memory('localStorage', 'muted', String(off));
}
if (memory('localStorage', 'muted') === 'true') toggleSound();
$('sound').addEventListener('click', () => {
  toggleSound();
  // Otherwise Space in the air would press it again.
  $('sound').blur();
});

// --- Team chat ---

const textBox = $<HTMLInputElement>('text');
/** The text just sent, in case it comes too soon for the server. */
let unsent = '';
function tell(say: number | string): void {
  unsent = typeof say === 'string' ? say : '';
  client?.send({ t: 'chat', say });
  $('chat').classList.remove('open');
}
$('talk').addEventListener('click', () => $('chat').classList.add('open'));
// On a touch screen the phrases cover the buttons, so a touch anywhere else puts them away.
$('scene').addEventListener('pointerdown', () => {
  textBox.blur();
  $('chat').classList.remove('open');
});
const isMate = (r: { id: number; bot: boolean; team: number }, me: Racer) => !r.bot && r.id !== me.id && r.team > 0 && r.team === me.team;

/** Lets go of the button too, or Space in the air would press it again. */
function onButton(id: string, act: (value: number) => void): void {
  $(id).addEventListener('click', (e) => {
    const button = (e.target as Element).closest('button');
    button?.blur();
    if (button) act(Number(button.value));
  });
}
onButton('phrases', tell);
onButton('board', (id) => client?.send({ t: 'mute', id }));

textBox.addEventListener('focus', release);
$('write').addEventListener('submit', (e) => {
  e.preventDefault();
  // Without a connection the text waits in the box.
  if (lostAt) return;
  const say = cleanText(textBox.value);
  if (say) tell(say);
  textBox.value = '';
  textBox.blur();
});

/** A line that fades by itself; `html` has to be escaped already. */
function log(html: string): void {
  const line = document.createElement('li');
  line.innerHTML = html;
  line.addEventListener('animationend', () => line.remove());
  $('log').append(line);
  if ($('log').children.length > 4) $('log').firstElementChild!.remove();
}

function onChat(room: RoomMsg, { from, say }: ChatMsg): void {
  const sender = room.players.find((p) => p.id === from);
  const text = typeof say === 'number' ? words.phrases[say] : say;
  if (!sender || !text) return;
  log(`<b style="color:${colorOf(sender)}">${from === room.you ? words.you : plain(sender.name)}</b> ${plain(text)}`);
  if (from !== room.you) sound.play('chat');
}

function onSlow(): void {
  log(`<i>${words.slow}</i>`);
  textBox.value ||= unsent;
}

// --- Menu and lobby ---

const setup = $<HTMLFormElement>('setup');
const nameBox = $<HTMLInputElement>('name');
nameBox.value = memory('localStorage', 'name') ?? '';

function settings(): Settings {
  // Not FormData: it skips the choices while they are disabled for a guest.
  const pick = (name: string) => Number(setup.querySelector<HTMLInputElement>(`[name=${name}]:checked`)!.value);
  return { level: pick('level'), rounds: pick('rounds'), bots: pick('bots'), skill: pick('skill'), teams: pick('teams') };
}

/** Remembers the name; in a room the others see it at once. */
function rename(name: string): void {
  memory('localStorage', 'name', name);
  client?.send({ t: 'name', name });
}
$('who').addEventListener('submit', (e) => {
  e.preventDefault();
  nameBox.blur();
});
nameBox.addEventListener('change', () => rename(nameBox.value));
$('dice').addEventListener('click', () => rename(''));

// --- Your plane ---

const paint = $<HTMLFormElement>('paint');
/** What was chosen last time; nothing means a random one. */
const wish: Wish = {};
for (const [name, count] of [['model', PLANES], ['color', COLORS.length]] as const) {
  const kept = memory('localStorage', name);
  if (kept && /^\d$/.test(kept) && Number(kept) < count) wish[name] = Number(kept);
}

function drawChoices(): void {
  const { room } = client ?? {};
  const mine = room?.players.find((p) => p.id === room.you);
  const choice = (name: 'model' | 'color', value: number | '', inside: string, label: string, off = false) => {
    // A taken color was swapped for a free one: show the one you really have.
    const now = name === 'color' && wish.color !== undefined && mine ? mine.color : wish[name] ?? '';
    return `<label title="${label}"><input type="radio" name="${name}" value="${value}" aria-label="${label}"${value === now ? ' checked' : ''}${off ? ' disabled' : ''} />${inside}</label>`;
  };
  const dice = '<span><svg class="icon" aria-hidden="true"><use href="#i-dice" /></svg></span>';
  $('models').innerHTML = `<legend>${words.model}</legend>` + choice('model', '', dice, words.random)
    + words.planes.map((text, i) => choice('model', i, `<span>${text}</span>`, text)).join('');
  $('colors').innerHTML = `<legend>${words.color}</legend>` + choice('color', '', dice, words.random)
    + COLORS.map((color, i) => choice('color', i, `<span style="--c:${color}"></span>`, words.colors[i]!, room?.players.some((p) => p !== mine && p.color === i))).join('');
  const teams = settings().teams > 0;
  $('colors').hidden = teams;
  $('team-color').hidden = !teams;
}

const hangar = $<HTMLDialogElement>('hangar');
let preview: Preview | null = null;
$('fleet').addEventListener('click', () => {
  drawChoices();
  openDialog(hangar);
  preview ??= new Preview($<HTMLCanvasElement>('preview'));
});
paint.addEventListener('change', (e) => {
  const { name, value } = e.target as HTMLInputElement;
  memory('localStorage', name, value);
  wish[name as 'model' | 'color'] = value === '' ? undefined : Number(value);
  client?.send({ t: 'plane', ...wish });
});
/** The plane you have in this room, or the one you want; a random one keeps changing. */
function drawPreview(now: number, dt: number): void {
  const { room } = client ?? {};
  const mine = room?.players.find((p) => p.id === room.you);
  const any = Math.floor(now / 1500);
  const team = settings().teams && (mine?.team || 1);
  const color = mine?.color ?? wish.color ?? any % COLORS.length;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  preview?.draw(mine?.model ?? wish.model ?? any % PLANES, colorOf({ team, color }), still ? 0 : dt * 0.9);
}

$('swap').addEventListener('click', () => client?.send({ t: 'team' }));

setup.addEventListener('submit', (e) => {
  e.preventDefault();
  if (client) client.send({ t: 'start' });
  else playSolo();
});
setup.addEventListener('change', () => client?.send({ t: 'settings', settings: settings() }));
$('friends').addEventListener('click', () => connect());
$('join').addEventListener('submit', (e) => {
  e.preventDefault();
  connect($<HTMLInputElement>('enter').value.toUpperCase());
});
$('copy').addEventListener('click', () => {
  $<HTMLInputElement>('link').select();
  // The newer clipboard API does not exist on plain http, which is how friends on the same Wi-Fi play.
  put($('copy').lastElementChild!, document.execCommand('copy') ? 'copied' : 'copyKeys');
});
$('again').addEventListener('click', () => client?.send({ t: 'start' }));
$('settings').addEventListener('click', () => (solo ? quit() : client?.send({ t: 'lobby' })));
for (const id of ['leave', 'exit']) $(id).addEventListener('click', () => quit());

// --- Leaving and settings ---

const ask = $<HTMLDialogElement>('ask');
const options = $<HTMLDialogElement>('options');
const how = $<HTMLDialogElement>('how');
const playing = () => shown !== null && shown.phase !== 'over';
const dialogOpen = () => ask.open || options.open || hangar.open || how.open;

function openDialog(dialog: HTMLDialogElement): void {
  release();
  dialog.showModal();
}

function askToLeave(): void {
  put($('ask-text'), solo ? 'paused' : 'goesOn');
  $('restart').hidden = solo === null;
  openDialog(ask);
}
$('stay').addEventListener('click', () => ask.close());
$('restart').addEventListener('click', () => {
  ask.close();
  playSolo();
});
$('go').addEventListener('click', () => quit());
$('gear').addEventListener('click', () => {
  $('gear').blur();
  openDialog(options);
});
$('help').addEventListener('click', () => openDialog(how));
$('got').addEventListener('click', () => how.close());
for (const d of [ask, options, hangar, how]) d.addEventListener('click', (e) => e.target === d && inBackdrop(d, e) && d.close());
const inBackdrop = (d: HTMLElement, { clientX: x, clientY: y }: MouseEvent) => {
  const r = d.getBoundingClientRect();
  return x < r.left || x > r.right || y < r.top || y > r.bottom;
};

/** The browser asks with its own words. */
addEventListener('beforeunload', (e) => {
  if (playing() || socket) e.preventDefault();
});

const look = $<HTMLFormElement>('look');
const KEPT = ['map', 'borders', 'landmarks', 'volume'];
for (const name of KEPT) {
  const value = memory('localStorage', name);
  const field = look.elements.namedItem(name) as HTMLInputElement | RadioNodeList;
  if (value) field.value = value;
}
function applyLook(): void {
  const data = new FormData(look);
  for (const name of KEPT) memory('localStorage', name, String(data.get(name)));
  view.setLook({ map: data.get('map') as Look['map'], borders: data.get('borders') === '1', landmarks: data.get('landmarks') === '1' });
  sound.setVolume(Number(data.get('volume')) / 100);
}
look.addEventListener('input', applyLook);
applyLook();

const linkCode = () => /^#([A-Z0-9]{4})$/i.exec(location.hash)?.[1]?.toUpperCase();
addEventListener('hashchange', () => linkCode() && connect(linkCode()));

function playSolo(): void {
  const room = (solo = new Room('', cities, settings()));
  client = new Client(cities, (msg) => room.handle(player, msg), onMiss);
  const player = room.join({ send: receive }, '', undefined, wish)!;
  room.handle(player, { t: 'start' });
}

/** Opens a new room, or the one with this code. */
function connect(code?: string): void {
  quit('connecting');
  dial(code);
}

const GIVE_UP_MS = 60_000;
/** During a match the server talks 15 times a second; this much silence means the line is dead. */
const SILENCE_MS = 5_000;
let lostAt = 0;
let heardAt = 0;
let redial = 0;

function dial(code?: string): void {
  const ws = (socket = new WebSocket(`${HOME.replace(/^http/, 'ws')}/ws`));
  const next = new Client(cities, (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg)), onMiss);
  heardAt = performance.now();
  ws.onopen = () => next.send({ t: 'join', room: code, key: code && memory('sessionStorage', code), name: nameBox.value, settings: settings(), ...wish });
  ws.onmessage = (e) => {
    if (socket !== ws) return;
    heardAt = performance.now();
    // Until now the old match stayed on the screen.
    client = next;
    setLost(0);
    receive(JSON.parse(e.data));
  };
  ws.onclose = () => socket === ws && hangUp();
}

/** The line is dead: keep trying to get the same place back. */
function hangUp(): void {
  const code = client?.room?.code;
  const old = socket;
  socket = null;
  old?.close();
  if (!code) return quit('noConnection');
  setLost(lostAt || performance.now());
  if (performance.now() - lostAt > GIVE_UP_MS) return quit('gone');
  redial = window.setTimeout(() => dial(code), 1000);
}

function setLost(at: number): void {
  lostAt = at;
  $('lost').hidden = at === 0;
}

setInterval(() => {
  const talking = lostAt > 0 || (shown !== null && shown.phase !== 'over');
  if (socket && client && talking && performance.now() - heardAt > SILENCE_MS) hangUp();
}, 1000);

/** Back to the menu, whatever was going on. */
function quit(status?: Word): void {
  if (socket) client?.send({ t: 'leave' });
  ask.close();
  hangar.close();
  clearTimeout(redial);
  setLost(0);
  const old = socket;
  client = solo = socket = shown = null;
  old?.close();
  view.setMatch(null);
  sound.engine(null);
  history.replaceState(null, '', location.pathname);
  drawMenu(null);
  put($('status'), status);
  $('play').focus();
}

function receive(msg: ServerMsg): void {
  if (msg.t === 'error') return quit(msg.why);
  client!.handle(msg);
  if (msg.t === 'room') onRoom(client!, msg);
  if (msg.t === 'chat') onChat(client!.room!, msg);
  if (msg.t === 'slow') onSlow();
}

function onRoom(c: Client, room: RoomMsg): void {
  if (!solo) {
    history.replaceState(null, '', `#${room.code}`);
    memory('sessionStorage', room.code, room.key);
  }
  const { match, me } = c;
  // Bots do not read, so without a teammate there is nobody to write to.
  $('chat').hidden = !match?.racers.some((r) => isMate(r, me!));
  if (!match) {
    shown = null;
    view.setMatch(null);
    drawMenu(room);
  } else if (match !== shown) {
    shown = match;
    view.setMatch(match);
    phase = board = '';
    release();
    hangar.close();
    $('chat').classList.remove('open');
    $('log').replaceChildren();
    show('hud');
    // Otherwise Space would press the hidden button again.
    (document.activeElement as HTMLElement | null)?.blur();
  } else {
    view.syncRacers(match.racers);
    if (match.phase === 'over') drawFinal(match);
  }
}

const hostName = (room: RoomMsg) => room.players.find((p) => p.id === room.host)?.name ?? '';
const teamLine = (team: number, extra: string) => `<li class="team" style="color:${TEAMS[team]}"><span>${words.teamNames[team - 1]}</span>${extra}</li>`;

/** The same screen is the start menu and, with a room, its lobby. */
function drawMenu(room: RoomMsg | null): void {
  const guest = room !== null && room.host !== room.you;
  $('intro').hidden = $('join').hidden = $('links').hidden = room !== null;
  $('invite').hidden = $('lobby').hidden = $('leave').hidden = $('dice').hidden = $('waiting').hidden = room === null;
  $('menu').firstElementChild!.classList.toggle('room', room !== null);
  $('play').hidden = guest;
  put($('play').lastElementChild!, room ? 'start' : 'play');
  $<HTMLFieldSetElement>('choices').disabled = guest;
  put($('status'));
  if (room) drawLobby(room, guest);
  else nameBox.value = memory('localStorage', 'name') ?? '';
  if ($('menu').hidden) {
    put($('copy').lastElementChild!, 'copy');
    show('menu');
  }
}

let guests = 0;
function drawLobby(room: RoomMsg, guest: boolean): void {
  const { players, settings: chosen } = room;
  if (players.length > guests && guests > 0) sound.play('join');
  guests = players.length;
  $('code').textContent = room.code;
  $<HTMLInputElement>('link').value = `${HOME}/#${room.code}`;
  if (hangar.open) drawChoices();
  if (document.activeElement !== nameBox) nameBox.value = players.find((p) => p.id === room.you)!.name;
  const line = (p: RoomMsg['players'][number]) => {
    const role = p.away ? words.away : p.id === room.you ? words.me : p.id === room.host ? words.host : '';
    return `<li class="${p.away ? 'away' : ''}"><s style="background:${colorOf(p)}"></s><span>${plain(p.name)}</span><i>${role}</i></li>`;
  };
  const listed = chosen.teams
    ? [1, 2].map((team) => teamLine(team, '') + players.filter((p) => p.team === team).map(line).join(''))
    : players.map(line);
  const free = MAX_RACERS - players.length;
  $('players').innerHTML = listed.join('') + (free ? `<li class="empty"><s></s><span>${words.freeSeat}</span></li>` : '');
  $('swap').hidden = !chosen.teams;
  $('waiting').textContent = guest
    ? words.waitGuest(players.length, MAX_RACERS, hostName(room))
    : players.length === 1
      ? words.waitAlone
      : words.waitHost(players.length, MAX_RACERS, chosen.teams > 0);
  for (const [name, value] of Object.entries(chosen)) {
    setup.querySelector<HTMLInputElement>(`[name=${name}][value="${value}"]`)!.checked = true;
  }
}

// --- HUD ---

let noteTimer = 0;
/** A function, so the note can be written again in another language. */
let noteText = () => '';
function note(text: () => string, kind: 'good' | 'bad' | 'info', seconds: number): void {
  noteText = text;
  noteTimer = seconds;
  $('note').className = kind;
  drawNote();
}
/** "Washington, D.C." brings its own full stop. */
const drawNote = () => ($('note').textContent = noteText().replace('..', '.'));


function onMiss(miss: Claim | null): void {
  if (!miss) return note(() => words.noLight, 'info', 1.2);
  const { target } = shown!;
  note(() => words.missed(place(miss.city.name), place(target.name), words.km(Math.round(miss.km / 10) * 10)), 'bad', 4);
  sound.play('wrong');
}

// --- First flight ---

/** Until the first landing ever, short tips follow what the player has not tried yet. */
let novice = !memory('localStorage', 'landed');
const tried = { turn: false, globe: false };
const key = (...names: string[]) => names.map((n) => `<kbd>${n}</kbd>`).join(' ');
/** The picture of a button on the screen. */
const pic = (name: string) => key(`<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`);

function tip(m: Match, me: Racer): string {
  const name = place(m.target.name);
  tried.turn ||= held('KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight') > 0;
  tried.globe ||= held('Tab') > 0;
  if (m.phase !== 'fly' || me.found) return '';
  const light = m.nearest(me.plane.pos);
  // The city is never this close to the start, so earlier lights would only mislead.
  const farEnough = distanceKm(me.plane.pos, m.from.pos) > 2000;
  if (light && farEnough && !me.known.has(light)) return words.tipHere(name, touch ? pic('pin') : key(words.space));
  if (!tried.turn) return words.tipTurn(touch ? `${pic('left')} ${pic('right')}` : `${key('A', 'D')} ${words.or} ${key('←', '→')}`);
  if (!tried.globe) return words.tipGlobe(name, touch ? pic('map') : key('Tab'));
  return words.tipFast(name, touch ? pic('fast') : key('W'));
}

function row(r: Racer, me: Racer, extra: string): string {
  const chip = r.bot ? `<b class="bot">${words.bot}</b>` : '';
  return `<li class="${r === me ? 'me' : r.away ? 'away' : ''}"><s style="background:${colorOf(r)}"></s><span>${r === me ? words.you : plain(r.name)} ${chip}</span><i>${extra}</i><strong>${r.score}</strong></li>`;
}

/** Best first, by team if there are teams. */
function table(m: Match, me: Racer, extra: (r: Racer) => string): string {
  const rows = (racers: Racer[]) => racers.map((r) => row(r, me, extra(r))).join('');
  if (!me.team) return rows(m.standings());
  return m.teams().map((t) => teamLine(t.team, `<strong>${t.score}</strong>`) + rows(t.racers)).join('');
}

/** For teammates, next to their points. */
function muteButton(r: Racer, me: Racer): string {
  if (!isMate(r, me)) return '';
  const off = client!.room!.muted.includes(r.id);
  const label = plain(off ? words.unmuteName(r.name) : words.muteName(r.name));
  return ` <button type="button" value="${r.id}" title="${label}" aria-label="${label}"><svg class="icon" aria-hidden="true"><use href="#i-${off ? 'muted' : 'chat'}" /></svg></button>`;
}

let phase = '';
let landed = 0;
let second = 0;
let board = '';
function updateHud(m: Match, me: Racer, dt: number): void {
  const { target, from } = m;
  if (m.phase !== phase) {
    phase = m.phase;
    if (phase === 'countdown') {
      landed = 0;
      note(() => (novice ? words.firstStart : words.over)(place(from.name)), 'info', 3);
    }
    if (phase === 'fly') {
      sound.play('go');
      if (m.round === 1 && !novice) note(() => words.flyTo(touch ? `“${words.keyHere}”` : words.space), 'info', 6);
      else if (novice) noteTimer = 0.01;
    }
  }
  for (const r of m.finishers.slice(landed)) {
    if (r === me) {
      const { place: rank, points } = r.found!;
      note(() => words.found(place(target.name), rank, points), 'good', 60);
      sound.play('found');
      novice = false;
      memory('localStorage', 'landed', 'yes');
    } else if (!me.found && m.phase === 'fly') {
      const friend = me.team > 0 && r.team === me.team;
      note(() => (friend ? words.mateFound : words.rivalFound)(r.name), friend ? 'good' : 'info', 3);
      sound.play(friend ? 'join' : 'rival');
    }
  }
  if (phase === 'result' && !me.found) note(() => words.timeUp(place(target.name)), 'bad', 1);
  landed = m.finishers.length;
  if (noteTimer > 0 && (noteTimer -= dt) <= 0) $('note').textContent = '';
  if (novice && noteTimer <= 0) {
    const text = tip(m, me);
    if ($('note').innerHTML !== text) $('note').innerHTML = text;
    $('note').className = 'tip';
  }

  const flying = phase === 'fly';
  const left = Math.ceil(m.clock);
  if (left !== second && left > 0 && (phase === 'countdown' || (flying && left <= 5 && !me.found))) sound.play('tick');
  second = left;
  sound.engine(flying && !me.found ? me.plane.speed : null);
  $('round').textContent = m.lastRound ? words.finalRound : words.round(m.round, m.rounds);
  $('city').textContent = phase === 'countdown' ? String(Math.ceil(m.clock)) : place(target.name);
  $('time').textContent = flying ? String(Math.ceil(m.clock)) : '';
  $('time').classList.toggle('low', m.clock <= 10);

  const hints = me.found ? 0 : m.hintsFor(me);
  $('hint').textContent = [target.continent, target.country].slice(0, hints).map(place).join(' · ');
  // An SVG has no `hidden` property, only the attribute.
  $('arrow').toggleAttribute('hidden', hints < 3);
  $('arrow').style.transform = `rotate(${bearingTo(me.plane, target.pos)}rad)`;
  $('needle').style.transform = `rotate(${-headingOf(me.plane.pos, me.plane.dir)}rad)`;
  $('speed').textContent = `${Math.round(me.plane.speed)} ${words.kms}`;

  const gained = (r: Racer) => (r.found ? `+${r.found.points}` : r.away ? words.away : phase === 'result' ? '–' : '');
  const next = table(m, me, (r) => gained(r) + muteButton(r, me));
  if (next !== board) $('board').innerHTML = board = next;
}

function drawFinal(m: Match): void {
  const { room, me, isHost } = client!;
  const [first] = m.teams();
  const best = m.standings()[0]!;
  if (me!.team) $('winner').textContent = first!.team === me!.team ? words.yourTeamWins : words.teamWins[first!.team - 1]!;
  else $('winner').textContent = best === me ? words.youWin : words.wins(best.name);
  $('final').innerHTML = table(m, me!, (r) => (r.wins ? words.firsts(r.wins) : ''));
  const others = room!.players.filter((p) => p.again && p.id !== room!.you).map((p) => p.name);
  const asked = room!.players.find((p) => p.id === room!.you)?.again === true;
  $('settings').hidden = !isHost;
  $('exit').hidden = solo !== null;
  $<HTMLButtonElement>('again').disabled = asked;
  $('patience').textContent = [
    others.length ? words.wantMore(others) : '',
    asked ? words.hostStarts(hostName(room!)) : '',
  ].join(' ').trim();
}

const won = (m: Match, me: Racer) => (me.team ? m.teams()[0]!.team === me.team : m.standings()[0] === me);

// --- Language ---

/** Changes everything already on the screen; the rest is written with the new words anyway. */
function speak(code: string): void {
  setLang(code);
  document.documentElement.lang = lang;
  document.title = words.title;
  for (const el of document.querySelectorAll('[data-t]')) put(el, el.getAttribute('data-t') as Word);
  for (const name of ['title', 'placeholder', 'aria-label']) {
    for (const el of document.querySelectorAll(`[data-t-${name}]`)) el.setAttribute(name, words[el.getAttribute(`data-t-${name}`) as Word]);
  }
  $('phrases').innerHTML = words.phrases.map((text, i) => `<button type="button" value="${i}"><kbd>${(i + 1) % 10}</kbd>${text}</button>`).join('');
  view.forgetNames();
  if (noteTimer > 0) drawNote();
  const { room, match } = client ?? {};
  if (room && !match) drawMenu(room);
  if (match && phase === 'over') drawFinal(match);
}
const langBox = $<HTMLSelectElement>('lang');
langBox.innerHTML = [...LANGS].map(([code, { name }]) => `<option value="${code}" lang="${code}">${name}</option>`).join('');
langBox.addEventListener('change', () => {
  memory('localStorage', 'lang', langBox.value);
  // An address like /uz/ asks for one language, so it no longer fits.
  if (asked) history.replaceState(null, '', `/${location.hash}`);
  speak(langBox.value);
});
const asked = /^\/([a-z]{2})\/$/.exec(location.pathname)?.[1];
speak(pickLang([asked ?? '', memory('localStorage', 'lang') ?? '', ...navigator.languages]));
langBox.value = lang;

// --- Loop ---

let last = performance.now();
let owed = 0;
view.renderer.setAnimationLoop((now) => {
  // A hidden tab stops frames; do not fly blind for all that time when it returns.
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  // Alone there is nobody to keep waiting.
  const paused = solo !== null && dialogOpen();
  if (solo && !paused) for (owed += dt; owed >= TICK; owed -= TICK) solo.tick();
  if (hangar.open) drawPreview(now, dt);
  if (!client?.ready) return view.renderIdle(dt);
  const { match, me } = client as { match: Match; me: Racer };
  if (lostAt || paused) sound.engine(null);
  else if (match.phase !== 'over') {
    client.frame(dt, {
      turn: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
      throttle: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'),
    });
    updateHud(match, me, dt);
  } else if (phase !== 'over') {
    phase = 'over';
    drawFinal(match);
    show('over');
    sound.engine(null);
    sound.play(won(match, me) ? 'win' : 'end');
    // The heading, not the button: a player still pressing Space must not skip the results.
    $('winner').focus();
  }
  view.render(match, me, held('Tab') > 0, dt);
});

if (linkCode()) connect(linkCode());

if (import.meta.env.DEV) Object.assign(window, { geo: { view, get client() { return client; }, get match() { return client?.ready ? client.match : null; }, get me() { return client?.me; }, get solo() { return solo; } } });
