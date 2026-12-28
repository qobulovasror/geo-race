import { afterEach, expect, it } from 'vitest';
import page from '../index.html?raw';
import { page as translate } from '../scripts/pages';
import raw from '../src/data/cities.json';
import names from '../src/data/names.json';
import { LANGS, lang, pickLang, place, setLang, words, type Words } from '../src/i18n';
import en from '../src/lang/en';
import { MAX_RACERS } from '../src/match';
import { PHRASES, PLANES } from '../src/protocol';

afterEach(() => setLang('en'));

/** The shape of a language: its keys, what kind of value each has, and how long the lists are. */
const shape = (texts: Words) =>
  Object.fromEntries(
    Object.entries(texts).map(([key, v]) => [key, Array.isArray(v) ? v.length : typeof v === 'object' ? Object.keys(v).sort() : typeof v]),
  );
/** Every text of a language, the ones with a value inside too. */
function all(texts: Words): string[] {
  const { waitGuest, waitHost, wantMore, ...rest } = texts;
  const some = [waitGuest(2, MAX_RACERS, 'Anna'), waitHost(2, MAX_RACERS, true), waitHost(2, MAX_RACERS, false), wantMore(['Anna']), wantMore(['Anna', 'Bob'])];
  for (const v of Object.values(rest)) {
    if (typeof v === 'string') some.push(v);
    else if (typeof v === 'object') some.push(...Object.values(v));
    // Whatever goes in has to come out: a forgotten city or name would go unnoticed.
    else {
      const given = ['11', '22', '33'].slice(0, v.length);
      const text = (v as (...values: string[]) => string)(...given);
      for (const value of given) expect(text).toContain(value);
      some.push(text);
    }
  }
  return some;
}

it('has every text in every language', () => {
  expect([...LANGS.keys()]).toEqual(expect.arrayContaining(['en', 'es', 'ru', 'tr', 'uz']));
  expect(en.phrases).toHaveLength(PHRASES);
  expect(en.planes).toHaveLength(PLANES);
  expect(en.colors).toHaveLength(MAX_RACERS);
  for (const [code, texts] of LANGS) {
    expect(shape(texts), code).toEqual(shape(en));
    for (const text of all(texts)) expect(text.trim(), code).not.toBe('');
  }
});

it('keeps the English of the page the same as in the list', () => {
  const texts = [...page.matchAll(/data-t="(\w+)"[^>]*>([^<]*)</g)].map(([, key, text]) => [key, text]);
  const attributes = [...page.matchAll(/ (title|placeholder|aria-label)="([^"]*)" data-t-\1="(\w+)"/g)].map(([, , text, key]) => [key, text]);
  expect(texts).toHaveLength(page.match(/data-t="/g)!.length);
  expect(attributes).toHaveLength(page.match(/data-t-[a-z-]+="/g)!.length);
  for (const [key, text] of [...texts, ...attributes]) expect(en[key as keyof Words], key).toBe(text);
});

it('names all countries, continents and nearly all cities, no two cities alike', () => {
  const cities = [...new Set(raw.map((c) => c.name))];
  const countries = [...new Set(raw.map((c) => c.country))];
  for (const { continent } of raw) expect(Object.keys(en.continents)).toContain(continent);
  for (const code of LANGS.keys()) {
    setLang(code);
    expect(new Set(cities.map(place)).size, code).toBe(cities.length);
    if (code === 'en') continue;
    const known = (names as Record<string, Record<string, string>>)[code] ?? {};
    expect(countries.filter((c) => !known[c]), `${code}: npm run data gets the names`).toEqual([]);
    expect(cities.filter((c) => !known[c]).length, code).toBeLessThan(cities.length * 0.1);
  }
});

it('writes Uzbek in Latin letters with one kind of apostrophe', () => {
  const texts = [...all(LANGS.get('uz')!), ...Object.values(names.uz)];
  expect(texts.filter((s) => /[ʻʼ‘’`´]|\p{Script=Cyrillic}/u.test(s))).toEqual([]);
});

it('picks the language of the browser, or English', () => {
  expect(pickLang(['uz-Latn-UZ', 'en-US'])).toBe('uz');
  expect(pickLang(['', 'kk', 'ru-RU'])).toBe('ru');
  expect(pickLang(['xx', 'yy-YY'])).toBe('en');
  setLang('tr');
  expect([lang, words.play, place('Moscow'), place('Asia')]).toEqual(['tr', 'Oyna', 'Moskova', 'Asya']);
  setLang('xx');
  expect([lang, place('Moscow')]).toEqual(['en', 'Moscow']);
});

it('builds a page that can be read in each language without running the game', () => {
  const codes = [...LANGS.keys()];
  for (const [code, texts] of LANGS) {
    const html = translate(page, code, texts, codes);
    expect(html).toContain(`<html lang="${code}">`);
    expect(html).toContain(`<title>${texts.title}</title>`);
    expect(html).toContain(texts.learnText);
    if (code !== 'en') expect(html).not.toContain(en.learnText);
    expect(html).toContain(`rel="canonical" href="https://georace.qobulov.uz/${code === 'en' ? '' : `${code}/`}"`);
    expect(html.match(/hreflang=/g)).toHaveLength(codes.length + 1);
  }
});
