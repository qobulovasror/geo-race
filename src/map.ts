import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  type Texture,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import coast from './data/land.json';
import extra from './data/map.json';

export const STYLES = ['terrain', 'people', 'simple'] as const;
export type Style = (typeof STYLES)[number];

type Ring = number[][];
type Pen = CanvasRenderingContext2D;

/** A canvas to draw on in degrees, north up; line widths are degrees too. */
function sheet(width: number): Pen {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = width / 2;
  const g = canvas.getContext('2d')!;
  g.scale(width / 360, -width / 360);
  g.translate(180, -90);
  g.lineJoin = 'round';
  return g;
}

function trace(g: Pen, rings: Ring[], closed = true): void {
  g.beginPath();
  for (const ring of rings) {
    ring.forEach(([lon, lat], i) => (i ? g.lineTo(lon!, lat!) : g.moveTo(lon!, lat!)));
    if (closed) g.closePath();
  }
}

function vertical(g: Pen, stops: [lat: number, color: string][]): CanvasGradient {
  const fill = g.createLinearGradient(0, 90, 0, -90);
  for (const [lat, color] of stops) fill.addColorStop((90 - lat) / 180, color);
  return fill;
}

/** Sea, coast, lakes and borders. The land itself is a hole for the ground below, unless the style is simple. */
function paintLines(width: number, style: Style, borders: boolean): HTMLCanvasElement {
  const g = sheet(width);
  const land = coast.land as Ring[][];
  const sea = style === 'people' ? ['#0b1a2c', '#0c2036', '#0d2540'] : ['#16324f', '#123a63', '#14507c'];
  g.fillStyle = vertical(g, [[90, sea[0]!], [45, sea[1]!], [0, sea[2]!], [-45, sea[1]!], [-90, sea[0]!]]);
  g.fillRect(-180, -90, 360, 180);

  // A faint grid gives a sense of speed over open ocean.
  g.strokeStyle = 'rgba(255,255,255,0.07)';
  g.lineWidth = 0.12;
  g.beginPath();
  for (let lon = -180; lon <= 180; lon += 10) (g.moveTo(lon, -80), g.lineTo(lon, 80));
  for (let lat = -80; lat <= 80; lat += 10) (g.moveTo(-180, lat), g.lineTo(180, lat));
  g.stroke();

  for (const [w, color] of [[3, 'rgba(90,190,220,0.10)'], [1.4, 'rgba(110,210,230,0.16)']] as const) {
    g.lineWidth = w;
    g.strokeStyle = color;
    // One path, so the glow does not pile up between close islands.
    trace(g, land.flat());
    g.stroke();
  }
  g.fillStyle = vertical(g, [
    [90, '#dfe9ee'], [72, '#a9bdb9'], [58, '#4f7a5f'], [42, '#5c8a54'], [27, '#a08d56'], [12, '#5f8a48'],
    [0, '#3c7c48'], [-14, '#5f8a48'], [-26, '#a08d56'], [-42, '#5c8a54'], [-62, '#cfdde3'], [-90, '#eef4f7'],
  ]);
  g.globalCompositeOperation = style === 'simple' ? 'source-over' : 'destination-out';
  for (const poly of land) (trace(g, poly), g.fill('evenodd'));
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = 'rgba(225,240,215,0.55)';
  g.lineWidth = 0.1;
  for (const poly of land) (trace(g, poly), g.stroke());
  g.fillStyle = sea[2]!;
  for (const poly of coast.lakes as Ring[][]) (trace(g, poly), g.fill('evenodd'));

  if (borders) {
    g.strokeStyle = style === 'people' ? 'rgba(214,228,255,0.6)' : 'rgba(38,22,14,0.62)';
    g.lineWidth = 0.14;
    trace(g, extra.borders, false);
    g.stroke();
    g.setLineDash([0.5, 0.45]);
    trace(g, extra.disputed, false);
    g.stroke();
  }
  return g.canvas;
}

/** Up to three kinds of ground, one per colour channel, with soft edges. */
function paintGround(kinds: [color: string, rings: Ring[]][]): HTMLCanvasElement {
  const g = sheet(1024);
  g.fillStyle = '#000';
  g.fillRect(-180, -90, 360, 180);
  g.globalCompositeOperation = 'lighter';
  for (const [color, rings] of kinds) {
    g.fillStyle = color;
    trace(g, rings);
    g.fill('nonzero');
  }
  return soften(g.canvas, 3);
}

/** A blur every browser has: shrink and let the graphics card stretch it back. */
function soften(from: HTMLCanvasElement, times: number): HTMLCanvasElement {
  const small = document.createElement('canvas');
  small.width = from.width / times;
  small.height = from.height / times;
  const g = small.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(from, 0, 0, small.width, small.height);
  return small;
}

/** Every big town as a soft spot; where they overlap it gets brighter. */
function paintPeople(): HTMLCanvasElement {
  const spot = document.createElement('canvas');
  spot.width = spot.height = 64;
  const s = spot.getContext('2d')!;
  const glow = s.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255,255,255,0.5)');
  glow.addColorStop(0.3, 'rgba(255,255,255,0.2)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  s.fillStyle = glow;
  s.fillRect(0, 0, 64, 64);

  const g = sheet(2048);
  g.fillStyle = '#000';
  g.fillRect(-180, -90, 360, 180);
  g.globalCompositeOperation = 'lighter';
  for (const [lon, lat, thousands] of extra.people as [number, number, number][]) {
    const r = 0.55 * thousands ** 0.22;
    // Degrees of longitude shrink toward the poles.
    const wide = r / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    g.globalAlpha = Math.min(1, 0.25 + thousands / 6000);
    g.drawImage(spot, lon - wide, lat - r, wide * 2, r * 2);
  }
  return g.canvas;
}

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D lines, wild, soft, people;
  varying vec2 vUv;

#ifdef TERRAIN
  uniform float steep;
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1) * 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 o = vec2(0.0, 1.0);
    return mix(
      mix(mix(hash(i), hash(i + o.yxx), f.x), mix(hash(i + o.xyx), hash(i + o.yyx), f.x), f.y),
      mix(mix(hash(i + o.xxy), hash(i + o.yxy), f.x), mix(hash(i + o.xyy), hash(i + o.yyy), f.x), f.y),
      f.z);
  }
  float clouds(vec3 p) {
    return noise(p) * 0.55 + noise(p * 2.1) * 0.28 + noise(p * 4.3) * 0.17;
  }
  float ridges(vec3 p) {
    float sum = 0.0, size = 0.5;
    for (int i = 0; i < 5; i++) {
      float n = 1.0 - abs(2.0 * noise(p) - 1.0);
      sum += n * n * size;
      p *= 2.03;
      size *= 0.5;
    }
    return sum;
  }
  // On the sphere, so the pattern has no seam and is not stretched near the poles.
  vec3 spot(vec2 uv) {
    float lon = (uv.x - 0.5) * 6.2831853, lat = (uv.y - 0.5) * 3.1415927;
    return vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon)) + 3.0;
  }
  // Smoother than the card's own stretching, which would leave steps on the slopes.
  vec3 blend(sampler2D map, vec2 uv) {
    vec2 size = vec2(textureSize(map, 0)), p = uv * size - 0.5, i = floor(p), f = p - i;
    vec2 g = 1.0 - f, w0 = g * g * g / 6.0, w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f), w3 = f * f * f / 6.0;
    vec2 w2 = 1.0 - w0 - w1 - w3, a = w0 + w1, b = w2 + w3;
    vec2 low = (i - 0.5 + w1 / a) / size, high = (i + 1.5 + w3 / b) / size;
    return (texture2D(map, low).rgb * a.x + texture2D(map, vec2(high.x, low.y)).rgb * b.x) * a.y
      + (texture2D(map, vec2(low.x, high.y)).rgb * a.x + texture2D(map, high).rgb * b.x) * b.y;
  }
  float height(vec2 uv) {
    float peaks = blend(wild, uv).r, high = blend(soft, uv).r;
    return peaks * (0.12 + ridges(spot(uv) * 21.0)) + high * 0.22 * clouds(spot(uv) * 40.0);
  }

  vec3 ground(vec2 uv) {
    float h = height(uv);
    // How the height changes from pixel to pixel; one degree of longitude is shorter near the poles.
    vec2 slope = vec2(dFdx(h) / max(0.15, cos((uv.y - 0.5) * 3.1415927)), dFdy(h));
    vec3 at = spot(uv);
    float patchy = clouds(at * 14.0) - 0.5, fine = clouds(at * 70.0) - 0.5;
    float lat = (uv.y - 0.5) * 180.0 + patchy * 9.0, far = abs(lat);
    // A little off its place, so that no edge is a straight line.
    vec2 near = uv + vec2(patchy, fine) * 0.012;
    vec3 a = blend(wild, near).rgb, b = blend(soft, near).rgb;

    vec3 c = mix(vec3(0.24, 0.45, 0.24), vec3(0.42, 0.53, 0.28), smoothstep(4.0, 15.0, far));
    c = mix(c, vec3(0.38, 0.53, 0.31), smoothstep(26.0, 42.0, far));
    c = mix(c, vec3(0.23, 0.41, 0.30), smoothstep(48.0, 58.0, far));
    c = mix(c, vec3(0.48, 0.51, 0.42), smoothstep(62.0, 69.0, far));
    c = mix(c, vec3(0.88, 0.92, 0.94), smoothstep(lat < 0.0 ? 60.0 : 73.0, lat < 0.0 ? 64.0 : 80.0, far));
    c = mix(c, vec3(0.13, 0.36, 0.19), b.g * 0.8);
    c = mix(c, vec3(0.67, 0.61, 0.38), b.b * 0.75);
    c = mix(c, mix(vec3(0.85, 0.72, 0.47), vec3(0.78, 0.60, 0.38), patchy + 0.5), smoothstep(0.1, 0.75, a.g + patchy * 0.35));
    c *= 1.0 + fine * 0.16;

    if (h > 0.01) {
      c = mix(c, vec3(0.52, 0.42, 0.30), smoothstep(0.10, 0.42, h) * 0.85);
      c = mix(c, vec3(0.58, 0.55, 0.52), smoothstep(0.42, 0.62, h));
      float snow = mix(0.76, 0.5, smoothstep(20.0, 65.0, far));
      c = mix(c, vec3(0.95, 0.97, 0.99), smoothstep(snow, snow + 0.12, h));
      // Lit from the north-west, as on paper maps.
      c *= clamp(1.0 + (slope.x - slope.y) * steep, 0.5, 1.45);
    }
    return mix(c, vec3(0.92, 0.95, 0.97) + fine * 0.05, smoothstep(0.25, 0.7, a.b));
  }
#endif

#ifdef PEOPLE
  vec3 crowds(vec2 uv) {
    float n = texture2D(people, uv).r;
    vec3 c = mix(vec3(0.13, 0.19, 0.27), vec3(0.27, 0.24, 0.50), smoothstep(0.0, 0.18, n));
    c = mix(c, vec3(0.68, 0.22, 0.47), smoothstep(0.15, 0.5, n));
    return mix(c, vec3(0.95, 0.42, 0.30), smoothstep(0.5, 1.0, n));
  }
#endif

  void main() {
    vec4 top = texture2D(lines, vUv);
    vec3 c = top.rgb;
#ifdef TERRAIN
    c += ground(vUv) * (1.0 - top.a);
#endif
#ifdef PEOPLE
    c += crowds(vUv) * (1.0 - top.a);
#endif
    // The target stores sRGB and encodes on its own, so it wants linear light.
    gl_FragColor = vec4(mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)), 1.0);
  }`;

const STRIPS = 16;

/** Draws the whole map once on the graphics card; the game then only shows the finished picture. */
export function bakeMap(renderer: WebGLRenderer, width: number, style: Style, borders: boolean): WebGLRenderTarget {
  const textures: Texture[] = [];
  const texture = (canvas: HTMLCanvasElement) => {
    const t = new CanvasTexture(canvas);
    t.premultiplyAlpha = true;
    t.generateMipmaps = false;
    t.minFilter = LinearFilter;
    textures.push(t);
    return t;
  };
  const { mountain, hills, desert, ice, plateau, jungle, dry } = extra.ground;
  const terrain = style === 'terrain';
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      lines: { value: texture(paintLines(width, style, borders)) },
      wild: { value: terrain ? texture(paintGround([['#f00', mountain], ['#800', hills], ['#0f0', desert], ['#00f', ice]])) : null },
      soft: { value: terrain ? texture(paintGround([['#f00', plateau], ['#0f0', jungle], ['#00f', dry]])) : null },
      people: { value: style === 'people' ? texture(paintPeople()) : null },
      // The same slope is spread over more pixels on a bigger map.
      steep: { value: width / 800 },
    },
    defines: terrain ? { TERRAIN: 1 } : style === 'people' ? { PEOPLE: 1 } : {},
  });
  const target = new WebGLRenderTarget(width, width / 2, {
    colorSpace: SRGBColorSpace,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    depthBuffer: false,
  });
  const page = new Mesh(new PlaneGeometry(2, 2), material);
  page.frustumCulled = false;
  // In strips: one long job could make a weak graphics card give up.
  const camera = new OrthographicCamera();
  target.scissorTest = true;
  for (let i = 0; i < STRIPS; i++) {
    target.scissor.set((i * width) / STRIPS, 0, width / STRIPS, width / 2);
    // Mipmaps are made after each pass, so only the last one needs them.
    target.texture.generateMipmaps = i === STRIPS - 1;
    renderer.setRenderTarget(target);
    renderer.render(page, camera);
    renderer.setRenderTarget(null);
  }
  page.geometry.dispose();
  material.dispose();
  for (const t of textures) t.dispose();
  return target;
}
