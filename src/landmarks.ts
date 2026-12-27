import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fromLatLon, northAt } from './sphere';

/** Height of a model that is 1 unit tall; the planes fly just above. */
const SIZE = 0.026;
const SUN = new Vector3(-0.5, 0.75, 0.45).normalize();

/** Shading is painted in once, so no lights are needed. */
function paint(shape: BufferGeometry, color: string): BufferGeometry {
  const g = shape.index ? shape.toNonIndexed() : shape;
  g.computeVertexNormals();
  const normals = g.getAttribute('normal');
  const base = new Color(color);
  const colors: number[] = [];
  const n = new Vector3();
  for (let i = 0; i < normals.count; i++) {
    const light = 0.62 + 0.42 * Math.max(0, n.fromBufferAttribute(normals, i).dot(SUN));
    colors.push(base.r * light, base.g * light, base.b * light);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

// Every shape stands on `y`; x is east and z is south.
const box = (color: string, w: number, h: number, d: number, x = 0, y = 0, z = 0) =>
  paint(new BoxGeometry(w, h, d).translate(x, y + h / 2, z), color);
const tube = (color: string, top: number, bottom: number, h: number, x = 0, y = 0, z = 0, sides = 10) =>
  paint(new CylinderGeometry(top, bottom, h, sides).translate(x, y + h / 2, z), color);
const cone = (color: string, r: number, h: number, x = 0, y = 0, z = 0, sides = 10) =>
  paint(new ConeGeometry(r, h, sides).translate(x, y + h / 2, z), color);
/** Four-sided, with its sides facing the compass points. */
const roof = (color: string, w: number, h: number, x = 0, y = 0, z = 0) =>
  paint(new ConeGeometry(w * Math.SQRT1_2, h, 4).rotateY(Math.PI / 4).translate(x, y + h / 2, z), color);
const ball = (color: string, r: number, x = 0, y = 0, z = 0, tall = 1) =>
  paint(new SphereGeometry(r, 10, 7).scale(1, tall, 1).translate(x, y, z), color);
const beam = (color: string, a: number[], b: number[], thick: number) => {
  const [from, to] = [new Vector3(...a), new Vector3(...b)];
  const middle = from.clone().add(to).divideScalar(2);
  const shape = new CylinderGeometry(thick, thick, from.distanceTo(to), 5).rotateX(Math.PI / 2);
  return paint(shape.applyMatrix4(new Matrix4().lookAt(to, from, new Vector3(0.01, 1, 0.02)).setPosition(middle)), color);
};
const corners = (r: number, make: (x: number, z: number) => BufferGeometry[]) =>
  [[-r, -r], [r, -r], [-r, r], [r, r]].flatMap(([x, z]) => make(x!, z!));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Set a little away from the city, so that its light stays free. */
export const LANDMARKS: { name: string; lat: number; lon: number; model: () => BufferGeometry[] }[] = [
  {
    name: 'Eiffel Tower', lat: 47.7, lon: 0.9,
    model: () => [
      ...corners(1, (x, z) => [
        beam('#a07a50', [x * 0.3, 0, z * 0.3], [x * 0.13, 0.4, z * 0.13], 0.045),
        beam('#a07a50', [x * 0.12, 0.4, z * 0.12], [x * 0.02, 0.95, z * 0.02], 0.03),
      ]),
      box('#c09664', 0.4, 0.05, 0.4, 0, 0.37), box('#c09664', 0.22, 0.04, 0.22, 0, 0.64), cone('#a07a50', 0.04, 0.24, 0, 0.9),
    ],
  },
  {
    name: 'Big Ben', lat: 51.2, lon: -2.4,
    model: () => [
      box('#c8a869', 0.24, 0.62, 0.24), box('#f5edd6', 0.28, 0.2, 0.28, 0, 0.62), roof('#4b5a66', 0.3, 0.28, 0, 0.82),
      box('#b89a5f', 0.75, 0.24, 0.2, 0.42), roof('#4b5a66', 0.16, 0.12, 0.7, 0.24),
    ],
  },
  {
    name: 'Windmill', lat: 52.9, lon: 6.9,
    model: () => [
      tube('#8a5a3c', 0.13, 0.24, 0.6), cone('#4d3a30', 0.17, 0.18, 0, 0.6),
      beam('#f1e8d8', [-0.36, 0.3, 0.2], [0.36, 1.02, 0.2], 0.035), beam('#f1e8d8', [0.36, 0.3, 0.2], [-0.36, 1.02, 0.2], 0.035),
    ],
  },
  {
    name: 'Colosseum', lat: 42.9, lon: 13.1,
    model: () => [tube('#cfae7d', 0.5, 0.52, 0.26, 0, 0, 0, 18), tube('#b8976a', 0.5, 0.5, 0.14, 0, 0.26, 0, 18), tube('#5f4a34', 0.36, 0.36, 0.01, 0, 0.4, 0, 18), tube('#d9c39a', 0.2, 0.2, 0.012, 0, 0.402, 0, 14)],
  },
  {
    name: 'Parthenon', lat: 39.2, lon: 22.2,
    model: () => [
      box('#d8cbb0', 0.95, 0.09, 0.6),
      ...range(5).flatMap((i) => [tube('#f2e8d2', 0.045, 0.05, 0.36, -0.38 + i * 0.19, 0.09, 0.22), tube('#f2e8d2', 0.045, 0.05, 0.36, -0.38 + i * 0.19, 0.09, -0.22)]),
      box('#d8cbb0', 0.9, 0.08, 0.56, 0, 0.45), paint(new CylinderGeometry(0.3, 0.3, 0.9, 3).rotateZ(Math.PI / 2).scale(1, 0.55, 0.95).translate(0, 0.6, 0), '#e6d9bd'),
    ],
  },
  {
    name: 'Hagia Sophia', lat: 40.0, lon: 30.4,
    model: () => [
      box('#c98f76', 0.66, 0.3, 0.6), ball('#9fb0ba', 0.27, 0, 0.32), ball('#9fb0ba', 0.17, -0.27, 0.26), ball('#9fb0ba', 0.17, 0.27, 0.26),
      ...corners(0.42, (x, z) => [tube('#efe2cf', 0.035, 0.045, 0.68, x, 0, z), cone('#6d7f8a', 0.05, 0.16, x, 0.68, z)]),
    ],
  },
  {
    name: "Saint Basil's Cathedral", lat: 54.6, lon: 39.4,
    model: () => [
      box('#b5523f', 0.6, 0.2, 0.6), tube('#c9614a', 0.12, 0.16, 0.42, 0, 0.2), cone('#d9775c', 0.14, 0.32, 0, 0.62), ball('#f0c24b', 0.05, 0, 0.98),
      ...corners(0.22, (x, z) => [tube('#e8dcc8', 0.09, 0.09, 0.26, x, 0.2, z), ball(x * z > 0 ? '#3f9e6b' : '#3b78c9', 0.13, x, 0.54, z, 1.25), cone('#f0c24b', 0.02, 0.12, x, 0.68, z)]),
    ],
  },
  {
    name: 'Pyramids of Giza', lat: 28.7, lon: 29.4,
    model: () => [roof('#e8c27a', 0.72, 0.52, -0.2, 0, -0.18), roof('#dcb46b', 0.56, 0.42, 0.34, 0, 0.12), roof('#cfa65e', 0.34, 0.25, 0.02, 0, 0.46)],
  },
  {
    name: 'Great Mosque of Djenné', lat: 14.6, lon: -5.6,
    model: () => [
      box('#c99a5e', 0.9, 0.34, 0.5),
      ...range(3).flatMap((i) => [box('#d6a869', 0.16, 0.56, 0.16, -0.3 + i * 0.3, 0, 0.26), cone('#d6a869', 0.08, 0.16, -0.3 + i * 0.3, 0.56, 0.26, 6)]),
      ...range(6).map((i) => cone('#b98a50', 0.04, 0.12, -0.4 + i * 0.16, 0.34, -0.22, 5)),
    ],
  },
  {
    name: 'Burj Khalifa', lat: 23.7, lon: 54.2,
    model: () => [tube('#9db7c9', 0.19, 0.22, 0.3, 0, 0, 0, 6), tube('#b3cad9', 0.14, 0.16, 0.26, 0, 0.3, 0, 6), tube('#c6d9e5', 0.09, 0.11, 0.24, 0, 0.56, 0, 6), cone('#e4eef4', 0.05, 0.34, 0, 0.8, 0, 6)],
  },
  {
    name: 'Registan', lat: 38.6, lon: 65.2,
    model: () => [
      box('#d2a86a', 0.52, 0.56, 0.18), box('#2a5d8f', 0.4, 0.44, 0.02, 0, 0.02, 0.095), box('#1d3550', 0.24, 0.34, 0.02, 0, 0, 0.11), box('#c99c5d', 1, 0.28, 0.26, 0, 0, -0.1),
      ball('#2fb4b8', 0.15, -0.3, 0.32, -0.1, 1.2), ball('#2fb4b8', 0.15, 0.3, 0.32, -0.1, 1.2),
      ...[-0.56, 0.56].flatMap((x) => [tube('#dcb77c', 0.05, 0.07, 0.68, x), tube('#2fa3b0', 0.075, 0.05, 0.08, x, 0.68)]),
    ],
  },
  {
    name: 'Taj Mahal', lat: 26.4, lon: 79.4,
    model: () => [
      box('#d9cfc4', 0.95, 0.08, 0.95), box('#fbf8f2', 0.5, 0.32, 0.5, 0, 0.08), ball('#ffffff', 0.21, 0, 0.52, 0, 1.2), cone('#e8c86a', 0.03, 0.12, 0, 0.76),
      ...corners(0.18, (x, z) => [ball('#ffffff', 0.08, x, 0.44, z, 1.2)]),
      ...corners(0.42, (x, z) => [tube('#fbf8f2', 0.035, 0.045, 0.56, x, 0.08, z), ball('#ffffff', 0.05, x, 0.66, z)]),
    ],
  },
  {
    name: 'Great Wall', lat: 41.3, lon: 113.9,
    model: () => {
      const bends = [[-0.75, 0.2], [-0.35, -0.08], [0.05, 0.14], [0.4, -0.16], [0.8, 0.04]];
      return bends.flatMap(([x, z], i) => {
        const next = bends[i + 1];
        const tower = [box('#b7a588', 0.17, 0.36, 0.17, x, 0, z), box('#d3c3a4', 0.2, 0.05, 0.2, x, 0.36, z)];
        return next ? [...tower, beam('#c4b393', [x!, 0.12, z!], [next[0]!, 0.12, next[1]!], 0.1)] : tower;
      });
    },
  },
  {
    name: 'Pagoda', lat: 36.3, lon: 137.6,
    model: () => [
      ...range(4).flatMap((i) => [box('#c8402f', 0.36 - i * 0.06, 0.14, 0.36 - i * 0.06, 0, i * 0.21), roof('#39434f', 0.62 - i * 0.09, 0.11, 0, 0.12 + i * 0.21)]),
      cone('#e8c05a', 0.025, 0.24, 0, 0.86),
    ],
  },
  {
    name: 'Angkor Wat', lat: 14.2, lon: 103.9,
    model: () => [
      box('#8f8266', 1, 0.1, 0.8), box('#a39474', 0.66, 0.14, 0.52, 0, 0.1), tube('#b3a37f', 0.05, 0.13, 0.4, 0, 0.24), cone('#b3a37f', 0.09, 0.2, 0, 0.6),
      ...corners(0.22, (x, z) => [tube('#a89876', 0.04, 0.1, 0.26, x, 0.22, z), cone('#a89876', 0.07, 0.14, x, 0.46, z)]),
    ],
  },
  {
    name: 'Marina Bay Sands', lat: 1.9, lon: 102.2,
    model: () => [...range(3).map((i) => box('#a9c4d6', 0.16, 0.58, 0.22, -0.34 + i * 0.34)), box('#f0f3f5', 1.05, 0.07, 0.26, 0.03, 0.58), box('#4f9e62', 0.9, 0.03, 0.16, 0.03, 0.65)],
  },
  {
    name: 'Sydney Opera House', lat: -33.2, lon: 148.8,
    model: () => [
      box('#c9a78a', 1.1, 0.1, 0.55),
      ...range(4).map((i) =>
        paint(new SphereGeometry(0.34 - i * 0.045, 8, 8, 0, Math.PI, 0, Math.PI / 2).scale(0.62, 1.5, 1).rotateY(Math.PI / 2).translate(-0.4 + i * 0.25, 0.1, 0), i % 2 ? '#eef0ee' : '#ffffff'),
      ),
    ],
  },
  {
    name: 'Statue of Liberty', lat: 42.2, lon: -75.9,
    model: () => [
      box('#b9a98c', 0.36, 0.14, 0.36), box('#c9baa0', 0.24, 0.22, 0.24, 0, 0.14), cone('#6fb59a', 0.16, 0.5, 0, 0.34), ball('#7cc3a7', 0.07, 0, 0.8),
      beam('#6fb59a', [0.04, 0.66, 0], [0.17, 0.98, 0], 0.03), cone('#ffd25e', 0.05, 0.12, 0.18, 0.98), tube('#7cc3a7', 0.11, 0.07, 0.03, 0, 0.84, 0, 7),
    ],
  },
  {
    name: 'CN Tower', lat: 44.9, lon: -80.6,
    model: () => [tube('#c3c8cc', 0.05, 0.11, 0.66), tube('#e3e6e8', 0.17, 0.1, 0.08, 0, 0.62), tube('#7d8a94', 0.12, 0.17, 0.05, 0, 0.7), cone('#dfe3e6', 0.035, 0.4, 0, 0.75)],
  },
  {
    name: 'Gateway Arch', lat: 37.4, lon: -91.9,
    model: () => [paint(new TorusGeometry(0.34, 0.045, 5, 18, Math.PI).scale(1, 2.2, 1), '#d7dfe6')],
  },
  {
    name: 'Golden Gate Bridge', lat: 38.9, lon: -121.0,
    model: () => {
      const [red, top] = ['#d2482f', 0.72];
      const span = [[-0.85, 0.24], [-0.4, top], [-0.2, 0.42], [0, 0.32], [0.2, 0.42], [0.4, top], [0.85, 0.24]];
      return [
        box(red, 1.8, 0.05, 0.2, 0, 0.2),
        ...[-0.4, 0.4].flatMap((x) => [box(red, 0.07, top, 0.05, x, 0, 0.1), box(red, 0.07, top, 0.05, x, 0, -0.1), box(red, 0.06, 0.05, 0.2, x, 0.55)]),
        ...span.slice(1).flatMap((b, i) => [0.1, -0.1].map((z) => beam('#e0593d', [...span[i]!, z], [...b, z], 0.014))),
      ];
    },
  },
  {
    name: 'Chichén Itzá', lat: 19.8, lon: -89.6,
    model: () => [...range(5).map((i) => box(i % 2 ? '#b8ab8c' : '#c8bb9a', 0.86 - i * 0.14, 0.1, 0.86 - i * 0.14, 0, i * 0.1)), box('#ddd1b0', 0.24, 0.13, 0.24, 0, 0.5), box('#e6dab9', 0.14, 0.5, 0.9, 0, 0, 0)],
  },
  {
    name: 'Machu Picchu', lat: -12.2, lon: -73.8,
    model: () => [
      cone('#4f7a45', 0.34, 0.85, -0.3, 0, -0.1, 6), cone('#5d8a4e', 0.24, 0.5, -0.02, 0, -0.3, 6), cone('#456e3e', 0.44, 0.36, 0.2, 0, 0.1, 7),
      ...range(3).map((i) => box(i % 2 ? '#b0aa98' : '#c4beab', 0.44 - i * 0.1, 0.07, 0.4 - i * 0.1, 0.22, 0.2 + i * 0.07, 0.14)),
    ],
  },
  {
    name: 'Christ the Redeemer', lat: -21.5, lon: -44.5,
    model: () => [
      cone('#4d7f47', 0.44, 0.52, 0, 0, 0, 7), box('#cfd3d0', 0.12, 0.08, 0.12, 0, 0.46), tube('#f3f4f1', 0.05, 0.075, 0.36, 0, 0.52),
      box('#f3f4f1', 0.5, 0.06, 0.06, 0, 0.77), ball('#ffffff', 0.05, 0, 0.93),
    ],
  },
  {
    name: 'Moai', lat: -27.1, lon: -109.3,
    model: () => [
      box('#7f7a70', 1.05, 0.08, 0.34),
      ...range(3).flatMap((i) => {
        const x = -0.33 + i * 0.33;
        return [box('#6d675d', 0.2, 0.26, 0.18, x, 0.08), box('#7a7469', 0.17, 0.32, 0.17, x, 0.34), box('#686258', 0.05, 0.15, 0.06, x, 0.42, 0.1), box('#585349', 0.19, 0.05, 0.2, x, 0.56, 0.01)];
      }),
    ],
  },
];

/** All of them as one mesh: a single draw call. */
export function createLandmarks(): Mesh {
  const parts = LANDMARKS.flatMap(({ lat, lon, model }) => {
    const up = fromLatLon(lat, lon);
    const north = northAt(up);
    const east = new Vector3().crossVectors(north, up);
    const stand = new Matrix4()
      .makeBasis(east, up, north.negate())
      .scale(new Vector3(SIZE, SIZE, SIZE))
      // Sunk in slightly: the ground curves away under the edges.
      .setPosition(up.multiplyScalar(0.9995));
    return model().map((part) => part.applyMatrix4(stand));
  });
  return new Mesh(mergeGeometries(parts), new MeshBasicMaterial({ vertexColors: true, side: 2 }));
}
