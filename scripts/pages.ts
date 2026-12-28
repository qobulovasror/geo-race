import type { Words } from '../src/i18n';

/** The address search engines should know, whichever server answers. */
export const SITE = 'https://georace.qobulov.uz';
export const address = (code: string) => `${SITE}/${code === 'en' ? '' : `${code}/`}`;

const plain = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** The built page with its texts already in one language, so it can be read without running the game. */
export function page(html: string, code: string, words: Words, codes: string[]): string {
  const text = (key: string) => plain(words[key as keyof Words] as string);
  const url = address(code);
  const game = {
    '@context': 'https://schema.org', '@type': 'VideoGame', name: 'Geo Race', url, description: words.tagline, inLanguage: codes,
    image: `${SITE}/share.jpg`, genre: ['Racing', 'Geography'], gamePlatform: 'Web browser', playMode: ['SinglePlayer', 'MultiPlayer'],
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, author: { '@type': 'Person', name: 'Asror Qobulov', url: 'https://qobulov.uz' },
  };
  const head = [
    `<link rel="canonical" href="${url}" />`,
    ...codes.map((c) => `<link rel="alternate" hreflang="${c}" href="${address(c)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${address('en')}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<script type="application/ld+json">${JSON.stringify(game).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');
  return html
    .replace('<html lang="en">', `<html lang="${code}">`)
    .replace(/<title>[^<]*/, () => `<title>${text('title')}`)
    .replace(/((?:name|property)="(?:og:)?description" content=")[^"]*/g, (_, start: string) => start + text('tagline'))
    .replace(/(property="og:title" content=")[^"]*/, (_, start: string) => start + text('title'))
    .replace(/(data-t="(\w+)"[^>]*>)[^<]*/g, (_, start: string, key: string) => start + text(key))
    .replace(/ (title|placeholder|aria-label)="[^"]*" data-t-\1="(\w+)"/g, (_, name: string, key: string) => ` ${name}="${text(key)}" data-t-${name}="${key}"`)
    .replace('</head>', () => `  ${head}\n  </head>`);
}

export const sitemap = (codes: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${codes.map((c) => `  <url><loc>${address(c)}</loc></url>`).join('\n')}\n</urlset>\n`;
export const robots = `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
