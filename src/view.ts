import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  type Points,
  RingGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { Globe, createLights } from './globe';
import { place, words } from './i18n';
import { createLandmarks } from './landmarks';
import type { Style } from './map';
import { ROUND, type City, type Match, type Racer } from './match';
import { colorOf, createPlane } from './planes';
import { Sky } from './sky';
import { distanceKm, headingOf, northAt } from './sphere';

/** What each player chooses for their own screen. */
export interface Look {
  map: Style;
  borders: boolean;
  landmarks: boolean;
}

const ALTITUDE = 1.03;
const PLANE_SCALE = 0.0125;
const MAX_PATH = ROUND * 12;

/** Traffic around the globe in the menu: three planes with fading trails and a satellite. */
function createTraffic(): Group[] {
  const orbit = (what: Group, height: number, tilt: number, turn: number) => {
    const pivot = new Group();
    pivot.rotation.set(tilt, turn, 0);
    // Turning around Y moves things on the equator to the east.
    what.position.set(0, 0, height);
    pivot.add(what);
    return pivot;
  };
  const planes = ['#e4572e', '#ffd23f', '#2fd08c'].map((color, i) => {
    const plane = createPlane(i, color);
    plane.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(-1, 0, 0)));
    plane.scale.setScalar(PLANE_SCALE);
    const pivot = orbit(plane, ALTITUDE, 0.5 + i * 1.1, i * 2.2);
    const arc = Array.from({ length: 40 }, (_, k) => -k * 0.02);
    const trail = new BufferGeometry();
    trail.setAttribute('position', new Float32BufferAttribute(arc.flatMap((a) => [Math.sin(a) * ALTITUDE, 0, Math.cos(a) * ALTITUDE]), 3));
    const { r, g, b } = new Color(color);
    trail.setAttribute('color', new Float32BufferAttribute(arc.flatMap((_, k) => [r, g, b, 1 - k / 40]), 4));
    pivot.add(new Line(trail, new LineBasicMaterial({ vertexColors: true, transparent: true })));
    return pivot;
  });
  const satellite = new Group();
  satellite.add(
    new Mesh(new BoxGeometry(0.014, 0.014, 0.022), new MeshBasicMaterial({ color: '#e8e2d0' })),
    new Mesh(new BoxGeometry(0.016, 0.05, 0.002).translate(0, 0.036, 0), new MeshBasicMaterial({ color: '#4b86d8' })),
    new Mesh(new BoxGeometry(0.016, 0.05, 0.002).translate(0, -0.036, 0), new MeshBasicMaterial({ color: '#4b86d8' })),
  );
  return [...planes, orbit(satellite, 1.24, -0.6, 1)];
}

function createTrail(color: string): Line {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(MAX_PATH * 3), 3));
  const line = new Line(geometry, new LineBasicMaterial({ color, transparent: true, opacity: 0.85 }));
  // The buffer keeps growing, so a cached bounding sphere would cull it wrongly.
  line.frustumCulled = false;
  return line;
}

/** Blend between two directions along the surface. */
function mixDir(a: Vector3, b: Vector3, t: number): Vector3 {
  const v = a.clone().lerp(b, t);
  return v.lengthSq() < 1e-6 ? a.clone() : v.normalize();
}

interface Seat {
  racer: Racer;
  plane: Group;
  trail: Line;
  /** Path points already copied to the GPU buffer. */
  drawn: number;
  label: HTMLElement;
}

export class View {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(55, 1, 0.01, 100);
  private readonly ring: Mesh;
  private readonly beacon: Mesh;
  private readonly globe: Globe;
  private readonly sky = new Sky();
  private readonly landmarks = createLandmarks();
  private readonly traffic = createTraffic();
  private look: Look | null = null;
  private level = 0;
  private lights: Points | null = null;
  private seats: Seat[] = [];
  private readonly cityLabels = new Map<City, HTMLElement>();

  /** Share of the height to move the picture up, so that buttons at the bottom do not cover the plane. */
  lift = 0;
  /** 0 = behind the plane, 1 = whole globe. */
  private zoom = 1;
  /** Share of the full resolution, lowered when the graphics cannot keep up. */
  private quality = 1;
  private readonly pace = { frames: [] as number[], before: 0, settled: false };
  private readonly smoothDir = new Vector3(0, 1, 0);
  private readonly overDir = new Vector3(0.8, 0.35, 0.5).normalize();

  constructor(
    canvas: HTMLCanvasElement,
    private readonly labelRoot: HTMLElement,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor('#050b16');
    this.globe = new Globe(this.renderer);
    this.scene.add(this.globe, this.sky, this.landmarks, ...this.traffic);

    const ring = (inner: number, outer: number, color: string) => {
      const mesh = new Mesh(
        new RingGeometry(inner, outer, 40),
        new MeshBasicMaterial({ color, side: DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }),
      );
      mesh.visible = false;
      this.scene.add(mesh);
      return mesh;
    };
    this.ring = ring(0.017, 0.0205, '#ffffff');
    this.beacon = ring(0.026, 0.036, '#5dffa0');

    addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize(): void {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * this.quality);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Slow graphics: draw fewer pixels instead of fewer frames. */
  private keepPace(dt: number): void {
    const { pace } = this;
    if (pace.settled || pace.frames.push(dt) < 60) return;
    // Leave out the slowest tenth: one hiccup says nothing about the graphics.
    const usual = pace.frames.sort((a, b) => a - b).slice(0, 54).reduce((a, b) => a + b) / 54;
    pace.frames = [];
    let { quality } = this;
    if (quality < 1 && usual > pace.before * 0.94) {
      // The last step did not help, so something else is slow: a power saver, for example.
      quality /= 0.8;
      pace.settled = true;
    } else if (usual > 1 / 48 && quality > 0.55) {
      quality *= 0.8;
      pace.before = usual;
    } else pace.settled = quality < 1;
    if (quality === this.quality) return;
    this.quality = quality;
    this.resize();
  }

  setLook(look: Look): void {
    if (look.map !== this.look?.map || look.borders !== this.look.borders) this.globe.paint(look.map, look.borders);
    this.look = { ...look };
    this.showLandmarks();
  }

  /** On Hard the globe gives nothing away. */
  private showLandmarks(): void {
    this.landmarks.visible = this.look?.landmarks === true && this.level < 2;
  }

  setLights(cities: City[]): void {
    if (this.lights) {
      this.scene.remove(this.lights);
      this.lights.geometry.dispose();
    }
    this.lights = createLights(cities);
    this.scene.add(this.lights);
  }

  /** Puts the racers of a new match on the globe, or clears it. */
  setMatch(match: Match | null): void {
    this.syncRacers([]);
    this.cityLabels.clear();
    this.labelRoot.replaceChildren();
    this.ring.visible = this.beacon.visible = false;
    this.level = match?.level ?? 0;
    this.showLandmarks();
    for (const t of this.traffic) t.visible = !match;
    if (!match) return;
    this.setLights(match.lights);
    this.syncRacers(match.racers);
  }

  /** People can come and go during a match. */
  syncRacers(racers: Racer[]): void {
    for (const seat of this.seats.filter((s) => !racers.includes(s.racer))) {
      this.scene.remove(seat.plane, seat.trail);
      seat.trail.geometry.dispose();
      seat.label.remove();
    }
    this.seats = racers.map((racer) => {
      const old = this.seats.find((s) => s.racer === racer);
      if (old) return old;
      const color = colorOf(racer);
      const plane = createPlane(racer.model, color);
      const trail = createTrail(color);
      const label = document.createElement('span');
      label.className = 'racer';
      label.style.color = color;
      label.textContent = racer.name;
      if (racer.bot) label.insertAdjacentHTML('beforeend', ` <b class="bot" data-t="bot">${words.bot}</b>`);
      this.scene.add(plane, trail);
      this.labelRoot.append(label);
      return { racer, plane, trail, drawn: 0, label };
    });
  }

  /** Slowly turning globe behind the menu, moved aside where there is room for both. */
  renderIdle(dt: number): void {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.overDir.applyAxisAngle(new Vector3(0, 1, 0), dt * 0.06);
      this.traffic.forEach((t, i) => t.rotateY(dt * (0.16 + i * 0.03)));
    }
    this.zoom = 1;
    const aside = this.camera.aspect > 1.25 ? innerWidth * 0.21 : 0;
    this.camera.setViewOffset(innerWidth, innerHeight, -aside, 0, innerWidth, innerHeight);
    this.camera.position.copy(this.overDir).multiplyScalar(this.farRadius);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0, 0);
    this.draw(dt, 1);
  }

  render(match: Match, me: Racer, overview: boolean, dt: number): void {
    const done = match.phase === 'result' || match.phase === 'over';
    for (const seat of this.seats) {
      this.placePlane(seat, me);
      this.drawTrail(seat, seat.racer === me || done || me.found !== null);
    }
    this.placeMarkers(match, me, done);
    this.moveCamera(match, me, done, overview, dt);
    this.camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * this.lift * (1 - this.zoom), innerWidth, innerHeight);
    this.placeLabels(match, me, done);
    this.draw(dt, 0.35);
    this.keepPace(dt);
  }

  private draw(dt: number, shootingStars: number): void {
    this.camera.updateMatrixWorld();
    this.sky.update(this.camera, dt, shootingStars, this.renderer.getPixelRatio());
    this.renderer.render(this.scene, this.camera);
  }

  private placePlane({ racer, plane }: Seat, me: Racer): void {
    const { pos, dir, bank, stun } = racer.plane;
    let size = 1;
    if (racer !== me) {
      // Everyone starts from one point: rivals grow as they pull away instead of overlapping.
      size = me.found ? 1 : Math.min(0.85, (distanceKm(pos, me.plane.pos) - 120) / 600);
      // A rival that has landed would give the place away.
      plane.visible = !racer.found && size > 0.05;
      if (!plane.visible) return;
    }
    const right = new Vector3().crossVectors(dir, pos);
    plane.position.copy(pos).multiplyScalar(ALTITUDE);
    plane.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(right, pos, dir.clone().negate()));
    plane.rotateZ(-bank * 0.75 + (stun > 0 ? Math.sin(stun * 22) * 0.18 : 0));
    plane.scale.setScalar(PLANE_SCALE * size);
  }

  private drawTrail(seat: Seat, visible: boolean): void {
    const { path } = seat.racer;
    const attr = seat.trail.geometry.getAttribute('position');
    // A new round starts a new, shorter path.
    if (path.length < seat.drawn) seat.drawn = 0;
    const end = Math.min(path.length, MAX_PATH);
    if (seat.drawn < end) {
      for (let i = seat.drawn; i < end; i++) attr.setXYZ(i, path[i]!.x * 1.008, path[i]!.y * 1.008, path[i]!.z * 1.008);
      seat.drawn = end;
      attr.needsUpdate = true;
    }
    seat.trail.geometry.setDrawRange(0, end);
    seat.trail.visible = visible && end > 1;
  }

  private placeMarkers(match: Match, me: Racer, done: boolean): void {
    const stick = (mesh: Mesh, city: City | null) => {
      mesh.visible = city !== null;
      if (!city) return;
      mesh.position.copy(city.pos).multiplyScalar(1.006);
      mesh.lookAt(city.pos.clone().multiplyScalar(2));
    };
    const flying = match.phase === 'fly' && !me.found;
    stick(this.ring, flying && me.plane.stun === 0 ? match.nearest(me.plane.pos) : null);
    stick(this.beacon, done || me.found ? match.target : null);
    this.beacon.scale.setScalar(1.1 + Math.sin(match.clock * 6) * 0.2);
  }

  /** Portrait windows need more distance to fit the globe. */
  private get farRadius(): number {
    return 2.75 / Math.min(1, this.camera.aspect);
  }

  private moveCamera(match: Match, me: Racer, done: boolean, overview: boolean, dt: number): void {
    const { pos, dir } = me.plane;
    const wide = overview || done || me.found !== null || (match.phase === 'countdown' && match.clock > 1.6);
    this.zoom += (Number(wide) - this.zoom) * (1 - Math.exp(-dt * 4.5));
    const z = this.zoom;

    // After a round show both the plane and the city it was looking for.
    const over = done ? mixDir(pos, match.target.pos, 0.5) : pos;
    this.overDir.copy(mixDir(this.overDir, over, 1 - Math.exp(-dt * 5)));
    this.smoothDir.copy(mixDir(this.smoothDir, dir, 1 - Math.exp(-dt * 6)));

    const chase = pos.clone().multiplyScalar(1.3).addScaledVector(this.smoothDir, -0.22);
    const radius = chase.length() * (1 - z) + this.farRadius * z;
    this.camera.position.copy(mixDir(chase.normalize(), this.overDir, z)).multiplyScalar(radius);

    // Turning "up" from the heading to north keeps the wide view readable as a map.
    const at = mixDir(pos, this.overDir, z);
    this.camera.up.copy(northAt(at)).applyAxisAngle(at, -headingOf(pos, this.smoothDir) * (1 - z));
    this.camera.lookAt(pos.clone().addScaledVector(this.smoothDir, 0.13).multiplyScalar(1 - z));
  }

  /** After a change of language: the next frame writes the city names again. */
  forgetNames(): void {
    for (const el of this.cityLabels.values()) el.remove();
    this.cityLabels.clear();
  }

  /** Names as HTML so they stay sharp: cities the player has learned, and rivals in the air. */
  private placeLabels(match: Match, me: Racer, done: boolean): void {
    this.camera.updateMatrixWorld();
    for (const city of me.known) {
      let el = this.cityLabels.get(city);
      if (!el) {
        el = document.createElement('span');
        el.textContent = place(city.name);
        this.labelRoot.append(el);
        this.cityLabels.set(city, el);
      }
      el.classList.toggle('target', (done || me.found !== null) && city === match.target);
      this.pin(el, city.pos, city.pos, 'translate(-50%, 10px)');
    }
    for (const { racer, plane, label } of this.seats) {
      // A rival still tiny next to the player would put its name on the player's plane.
      if (racer === me || done || !plane.visible || plane.scale.x < PLANE_SCALE * 0.3) label.hidden = true;
      else this.pin(label, plane.position, racer.plane.pos, 'translate(-50%, calc(-100% - 12px))');
    }
  }

  private pin(el: HTMLElement, point: Vector3, ground: Vector3, shift: string): void {
    const screen = point.clone().project(this.camera);
    // A point on a unit sphere is in front of the horizon when its dot with the camera exceeds 1.
    const visible = ground.dot(this.camera.position) > 1.01 && Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1;
    el.hidden = !visible;
    if (!visible) return;
    const x = ((screen.x + 1) / 2) * innerWidth;
    const y = ((1 - screen.y) / 2) * innerHeight;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) ${shift}`;
  }
}
