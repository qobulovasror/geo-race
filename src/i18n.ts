import names from './data/names.json';
import en from './lang/en';

export type Words = typeof en;
/** The words that are plain text: for these an element can carry the key in `data-t`. */
export type Word = { [K in keyof Words]: Words[K] extends string ? K : never }[keyof Words];

const files = import.meta.glob<Words>('./lang/*.ts', { eager: true, import: 'default' });
/** Every file in src/lang is a language, and its name is the language code. */
export const LANGS = new Map(Object.entries(files).map(([path, texts]) => [path.slice('./lang/'.length, -'.ts'.length), texts]));

export let lang = 'en';
export let words: Words = en;
export function setLang(code: string): void {
  lang = LANGS.has(code) ? code : 'en';
  words = LANGS.get(lang)!;
}

/** The first of these, for example ['pt-BR', 'ru'], that the game speaks. */
export const pickLang = (wanted: readonly string[]) => wanted.map((w) => w.toLowerCase().split('-')[0]!).find((w) => LANGS.has(w)) ?? 'en';

/** A city, country or continent in the chosen language. */
export const place = (name: string): string =>
  (words.continents as Record<string, string>)[name] ?? (names as Record<string, Record<string, string>>)[lang]?.[name] ?? name;
