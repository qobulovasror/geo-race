import { expect, it } from 'vitest';
import raw from '../src/data/cities.json';
import { LANDMARKS, createLandmarks } from '../src/landmarks';
import { loadCities } from '../src/match';
import { distanceKm, fromLatLon } from '../src/sphere';

it('keeps landmarks off the city lights and below the planes', () => {
  const cities = loadCities(raw);
  const close = LANDMARKS.flatMap(({ name, lat, lon }) =>
    cities.filter((c) => distanceKm(c.pos, fromLatLon(lat, lon)) < 105).map((c) => `${name} covers ${c.name}`),
  );
  expect(close).toEqual([]);
  const mesh = createLandmarks();
  const at = mesh.geometry.getAttribute('position');
  let top = 0;
  for (let i = 0; i < at.count; i++) top = Math.max(top, Math.hypot(at.getX(i), at.getY(i), at.getZ(i)));
  expect(top).toBeLessThan(1.03);
});
