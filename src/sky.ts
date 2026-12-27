import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  type PerspectiveCamera,
  Points,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';

const FAR = 40;
const STARS = 1500;
const TINTS = [[0.78, 0.86, 1], [1, 1, 1], [1, 0.9, 0.74], [0.7, 0.8, 1]];

function createStars(): Points<BufferGeometry, ShaderMaterial> {
  const at: number[] = [];
  const look: number[] = [];
  const tint: number[] = [];
  const tilt = new Vector3(0.45, 0.8, -0.4).normalize();
  const v = new Vector3();
  for (let i = 0; i < STARS; i++) {
    v.randomDirection();
    // A third of them gather in a band, like the Milky Way.
    const band = i % 3 === 0;
    if (band) v.addScaledVector(tilt, -v.dot(tilt) * (0.75 + Math.random() * 0.25)).normalize();
    at.push(v.x * FAR, v.y * FAR, v.z * FAR);
    look.push(band ? 1 + Math.random() * 0.8 : 1.3 + Math.random() ** 4 * 3, Math.random() * 6.28);
    tint.push(...TINTS[i % TINTS.length]!);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(at, 3));
  geometry.setAttribute('look', new Float32BufferAttribute(look, 2));
  geometry.setAttribute('tint', new Float32BufferAttribute(tint, 3));
  return new Points(
    geometry,
    new ShaderMaterial({
      uniforms: { time: { value: 0 }, scale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec2 look;
        attribute vec3 tint;
        uniform float time, scale;
        varying vec3 vColor;
        void main() {
          vColor = tint * (0.62 + 0.38 * sin(time * (0.6 + look.y * 0.35) + look.y * 9.0));
          gl_PointSize = look.x * scale * 1.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(vColor, smoothstep(0.5, 0.15, d));
        }`,
      transparent: true,
      depthWrite: false,
    }),
  );
}

function createMoon(): Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#b9bcc4';
  g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 90; i++) {
    const r = 1.5 + Math.random() ** 3 * 14;
    g.fillStyle = i % 3 ? 'rgba(120,124,136,0.35)' : 'rgba(222,224,230,0.4)';
    g.beginPath();
    g.arc(Math.random() * 256, 16 + Math.random() * 96, r, 0, 7);
    g.fill();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const moon = new Mesh(new SphereGeometry(0.8, 32, 16), new MeshBasicMaterial({ map }));
  moon.position.set(-11, 5, -13);
  return moon;
}

interface Streak {
  mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  from: Vector3;
  way: Vector3;
  /** Seconds since it lit up; past LIFE it waits for its turn. */
  age: number;
}
const LIFE = 1.1;

/** Everything behind the globe: stars, the Moon and shooting stars. */
export class Sky extends Group {
  private readonly stars = createStars();
  private readonly moon = createMoon();
  private readonly streaks: Streak[] = [];
  private next = 1.2;

  constructor() {
    super();
    this.add(this.stars, this.moon);
    for (let i = 0; i < 3; i++) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(9), 3));
      geometry.setAttribute('color', new Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 0.35, 0.6, 1, 0], 4));
      const mesh = new Mesh(
        geometry,
        new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: 2 }),
      );
      mesh.frustumCulled = mesh.visible = false;
      this.streaks.push({ mesh, from: new Vector3(), way: new Vector3(), age: LIFE });
      this.add(mesh);
    }
  }

  /** `rate`: shooting stars per second, about. `scale`: screen pixels per CSS pixel. */
  update(camera: PerspectiveCamera, dt: number, rate: number, scale: number): void {
    const { time, scale: size } = this.stars.material.uniforms;
    size!.value = scale;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    time!.value += dt;
    this.moon.rotateY(dt * 0.03);
    this.next -= dt * rate;
    if (this.next <= 0) {
      this.next = 0.4 + Math.random() * 1.2;
      const free = this.streaks.find((s) => s.age >= LIFE);
      if (free) this.launch(free, camera);
    }
    for (const s of this.streaks) if (s.age < LIFE) this.fly(s, camera, dt);
  }

  private launch(s: Streak, camera: PerspectiveCamera): void {
    // From somewhere in view, or nobody would ever see one.
    const point = (x: number, y: number) =>
      new Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(30).add(camera.position);
    const x = Math.random() * 1.8 - 0.9;
    const y = 0.35 + Math.random() * 0.6;
    s.from = point(x, y);
    s.way = point(x + (x > 0 ? -1 : 1) * (0.45 + Math.random() * 0.35), y - 0.35 - Math.random() * 0.3).sub(s.from);
    s.age = 0;
  }

  private fly(s: Streak, camera: PerspectiveCamera, dt: number): void {
    s.age += dt;
    const t = s.age / LIFE;
    s.mesh.visible = t < 1;
    s.mesh.material.opacity = Math.sin(Math.min(1, t) * Math.PI);
    const head = s.from.clone().addScaledVector(s.way, t);
    const tail = s.from.clone().addScaledVector(s.way, Math.max(0, t - 0.28));
    const side = head.clone().sub(camera.position).cross(s.way).normalize().multiplyScalar(0.06);
    const attr = s.mesh.geometry.getAttribute('position');
    attr.setXYZ(0, head.x + side.x, head.y + side.y, head.z + side.z);
    attr.setXYZ(1, head.x - side.x, head.y - side.y, head.z - side.z);
    attr.setXYZ(2, tail.x, tail.y, tail.z);
    attr.needsUpdate = true;
  }
}
