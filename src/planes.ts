import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Shape,
  WebGLRenderer,
} from 'three';

/** By number, in the order of `colors` in src/lang. */
export const COLORS = ['#e4572e', '#3fa7ff', '#ffd23f', '#a77bff', '#2fd08c', '#ff7dbd', '#f2f2f2', '#b4e04a'];
/** By team number; 0 is no team. */
export const TEAMS = ['', '#ff8a4c', '#4aa8ff'];
export const colorOf = (r: { color: number; team: number }) => TEAMS[r.team] || COLORS[r.color]!;

type Tone = 'body' | 'paint' | 'shade' | 'glass' | 'dark';
type Part = [Tone, BufferGeometry];

// Nose points to -Z, up is +Y. Every plane flies the same; only the look differs.
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
const tube = (front: number, back: number, length: number, x: number, y: number, z: number) =>
  new CylinderGeometry(front, back, length, 10).rotateX(-Math.PI / 2).translate(x, y, z);
const nose = (r: number, length: number, z: number) => new ConeGeometry(r, length, 10).rotateX(-Math.PI / 2).translate(0, 0, z);
/** A flat wing from the outline of its right half: pairs of x and z, front to back. */
const wing = (half: [number, number][], y: number) => {
  const outline = new Shape();
  half.forEach(([x, z], i) => (i ? outline.lineTo(x, z) : outline.moveTo(x, z)));
  for (const [x, z] of [...half].reverse()) outline.lineTo(-x, z);
  return new ExtrudeGeometry(outline, { depth: 0.1, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y, 0);
};

/** In the order of `planes` in src/lang. */
const MODELS: Part[][] = [
  // Classic
  [
    ['body', tube(0.42, 0.26, 3.2, 0, 0, 0)],
    ['paint', nose(0.42, 0.7, -1.95)],
    ['paint', box(5, 0.1, 0.95, 0, 0.12, -0.35)],
    ['shade', box(1.9, 0.08, 0.55, 0, 0.1, 1.4)],
    ['paint', box(0.09, 0.85, 0.6, 0, 0.45, 1.4)],
    ['glass', box(0.5, 0.32, 0.8, 0, 0.36, -0.55)],
  ],
  // Airliner
  [
    ['body', tube(0.4, 0.4, 2.9, 0, 0, -0.35)],
    ['body', nose(0.4, 0.6, -2.1)],
    ['body', tube(0.4, 0.14, 1.1, 0, 0.05, 1.65)],
    ['glass', box(0.5, 0.2, 0.3, 0, 0.25, -1.75)],
    ['paint', wing([[0.2, -0.9], [2.7, 0.55], [2.7, 0.95], [0.2, 0.35]], 0)],
    ['shade', wing([[0.1, 1.45], [1.1, 1.95], [1.1, 2.2], [0.1, 2.05]], 0.15)],
    ['paint', box(0.1, 1, 0.6, 0, 0.6, 1.85)],
    ['dark', tube(0.2, 0.16, 0.75, 1.15, -0.2, -0.3)],
    ['dark', tube(0.2, 0.16, 0.75, -1.15, -0.2, -0.3)],
  ],
  // Biplane
  [
    ['paint', tube(0.44, 0.2, 2.8, 0, 0, 0.1)],
    ['dark', tube(0.3, 0.44, 0.3, 0, 0, -1.45)],
    ['body', box(1.7, 0.12, 0.05, 0, 0, -1.68)],
    ['body', box(4.6, 0.09, 0.8, 0, 0.85, -0.6)],
    ['shade', box(4.2, 0.09, 0.8, 0, -0.25, -0.4)],
    ...[-1.7, -0.45, 0.45, 1.7].map((x): Part => ['dark', box(0.07, 1.1, 0.07, x, 0.3, -0.5)]),
    ['glass', box(0.42, 0.25, 0.4, 0, 0.42, 0.35)],
    ['body', box(1.7, 0.08, 0.5, 0, 0.1, 1.4)],
    ['body', box(0.09, 0.75, 0.55, 0, 0.42, 1.45)],
  ],
  // Jet
  [
    ['body', tube(0.32, 0.38, 2.6, 0, 0, 0.35)],
    ['paint', nose(0.32, 1.4, -1.65)],
    ['glass', box(0.34, 0.28, 0.95, 0, 0.3, -0.75)],
    ['paint', wing([[0.2, -0.9], [2.1, 1.05], [2.1, 1.4], [0.2, 1.3]], 0.05)],
    ['shade', box(0.09, 0.85, 0.65, 0.55, 0.45, 1.25)],
    ['shade', box(0.09, 0.85, 0.65, -0.55, 0.45, 1.25)],
    ['dark', tube(0.3, 0.24, 0.3, 0, 0, 1.75)],
  ],
  // Glider
  [
    ['body', tube(0.3, 0.09, 3.3, 0, 0, 0.35)],
    ['body', nose(0.3, 0.55, -1.55)],
    ['glass', box(0.36, 0.26, 0.85, 0, 0.2, -0.95)],
    ['paint', wing([[0.1, -0.7], [3.3, -0.35], [3.3, -0.1], [0.1, 0]], 0.2)],
    ['paint', box(0.08, 0.9, 0.5, 0, 0.45, 1.8)],
    ['shade', box(1.5, 0.08, 0.4, 0, 0.9, 1.85)],
  ],
  // Seaplane
  [
    ['body', tube(0.38, 0.2, 2.9, 0, 0.15, 0.1)],
    ['paint', tube(0.24, 0.38, 0.35, 0, 0.15, -1.5)],
    ['dark', box(0.08, 1.5, 0.05, 0, 0.15, -1.7)],
    ['glass', box(0.56, 0.3, 0.7, 0, 0.42, -0.75)],
    ['paint', box(4.8, 0.1, 0.9, 0, 0.66, -0.45)],
    ...[-0.85, 0.85].flatMap((x): Part[] => [
      ['shade', tube(0.2, 0.12, 2.5, x, -0.65, -0.3)],
      ['dark', box(0.08, 1.2, 0.08, x, 0.02, -0.45)],
    ]),
    ['shade', box(1.8, 0.08, 0.5, 0, 0.25, 1.4)],
    ['paint', box(0.09, 0.85, 0.55, 0, 0.6, 1.4)],
  ],
];
export const MODEL_COUNT = MODELS.length;

/** Flat shades instead of lights: cheaper and never dark. */
export function createPlane(model: number, color: string): Group {
  const tones: Record<Tone, MeshBasicMaterial> = {
    body: new MeshBasicMaterial({ color: '#f4f1e8' }),
    paint: new MeshBasicMaterial({ color }),
    shade: new MeshBasicMaterial({ color: new Color(color).multiplyScalar(0.72) }),
    glass: new MeshBasicMaterial({ color: '#26415c' }),
    dark: new MeshBasicMaterial({ color: '#4a5563' }),
  };
  return new Group().add(...MODELS[model]!.map(([tone, shape]) => new Mesh(shape, tones[tone])));
}

/** The turning plane in the picker, on a small canvas of its own. */
export class Preview {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(30, 1, 1, 50);
  private plane = new Group();
  private shown = '';
  private turn = 0.6;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.camera.position.set(0, 3.6, 8.4);
    this.camera.lookAt(0, 0, 0);
  }

  draw(model: number, color: string, turn: number): void {
    const { domElement } = this.renderer;
    this.renderer.setSize(domElement.clientWidth, domElement.clientHeight, false);
    this.camera.aspect = domElement.clientWidth / domElement.clientHeight;
    this.camera.updateProjectionMatrix();
    if (this.shown !== `${model} ${color}`) {
      this.shown = `${model} ${color}`;
      this.scene.remove(this.plane);
      this.scene.add((this.plane = createPlane(model, color)));
    }
    this.plane.rotation.y = this.turn += turn;
    this.renderer.render(this.scene, this.camera);
  }
}
