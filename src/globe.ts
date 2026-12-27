import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
  type WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { bakeMap, type Style } from './map';
import type { City } from './match';

function glowSprite(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const glow = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.28, 'rgba(255,240,190,0.95)');
  glow.addColorStop(0.42, 'rgba(255,205,110,0.35)');
  glow.addColorStop(1, 'rgba(255,190,90,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const RIM_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const RIM_FRAGMENT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float rim = clamp(-dot(vNormal, vView), 0.0, 1.0);
    gl_FragColor = vec4(0.35, 0.72, 1.0, pow(rim, 1.6) * 0.9);
  }`;

const glow = glowSprite();

export function createLights(cities: City[]): Points {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(cities.flatMap((c) => c.pos.clone().multiplyScalar(1.012).toArray()), 3),
  );
  return new Points(geometry, new PointsMaterial({ map: glow, size: 0.034, transparent: true, depthWrite: false }));
}

/** The sharp map takes ~180 MB of video memory: too much for a phone or weak laptop, too slow without a graphics card. */
function mapWidth(renderer: WebGLRenderer): number {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  // An iPhone does not tell how much memory it has.
  const phone = matchMedia('(pointer: coarse)').matches;
  const width = /swiftshader|llvmpipe|basic render/i.test(card) || memory <= 2 ? 2048 : memory >= 8 && !phone ? 8192 : 4096;
  return Math.min(width, renderer.capabilities.maxTextureSize);
}

export class Globe extends Group {
  private readonly ground = new MeshBasicMaterial();
  private baked: WebGLRenderTarget | null = null;

  constructor(private readonly renderer: WebGLRenderer) {
    super();
    this.add(
      new Mesh(new SphereGeometry(1, 128, 64), this.ground),
      new Mesh(
        new SphereGeometry(1.06, 64, 32),
        new ShaderMaterial({
          vertexShader: RIM_VERTEX,
          fragmentShader: RIM_FRAGMENT,
          side: BackSide,
          blending: AdditiveBlending,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
  }

  paint(style: Style, borders: boolean): void {
    this.baked?.dispose();
    this.baked = bakeMap(this.renderer, mapWidth(this.renderer), style, borders);
    this.ground.map = this.baked.texture;
    this.ground.needsUpdate = true;
  }
}
