// Builds src/data from Natural Earth (public domain) and Wikidata (CC0). Run: npm run data
import { readdirSync, writeFileSync } from 'node:fs';

const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/';
const MIN_GAP_KM = 150;

/** Outdated, misspelled or non-English names in the source. */
const RENAME = {
  'Nur-Sultan': 'Astana',
  København: 'Copenhagen',
  Ōsaka: 'Osaka',
  'Washington,  D.C.': 'Washington, D.C.',
  'St.  Petersburg': 'Saint Petersburg',
  Archangel: 'Arkhangelsk',
  Xian: "Xi'an",
  Shenyeng: 'Shenyang',
  Vishakhapatnam: 'Visakhapatnam',
  Banghazi: 'Benghazi',
  Bogota: 'Bogotá',
  'Santa Cruz': 'Santa Cruz de la Sierra',
};

const COUNTRY = {
  'United States of America': 'United States',
  'Congo (Kinshasa)': 'DR Congo',
  'Congo (Brazzaville)': 'Republic of the Congo',
  'Hong Kong S.A.R.': 'China',
};
/** By city: overseas places, and a city on two continents. */
const PLACE = {
  Honolulu: { continent: 'Oceania' },
  Istanbul: { continent: 'Europe and Asia' },
  Cayenne: { continent: 'South America', country: 'French Guiana' },
};
const CONTINENT = { MUS: 'Africa', SYC: 'Africa', MDV: 'Asia', SSD: 'Africa' };

/** Translated names that are wrong, outdated or clumsy in the source. */
const FIX = {
  ru: {
    Astana: 'Астана', 'DR Congo': 'ДР Конго', Myanmar: 'Мьянма', 'Ivory Coast': 'Кот-д\'Ивуар', 'Solomon Islands': 'Соломоновы Острова',
    'South Africa': 'ЮАР', 'South Korea': 'Южная Корея', 'North Korea': 'Северная Корея', 'United States': 'США',
  },
  tr: {
    Astana: 'Astana', 'Cape Town': 'Cape Town', Bucharest: 'Bükreş', 'Da Nang': 'Da Nang', Cebu: 'Cebu', Davao: 'Davao', Cali: 'Cali',
    Medellín: 'Medellín', Concepción: 'Concepción', Belmopan: 'Belmopan', 'DR Congo': 'Demokratik Kongo Cumhuriyeti', Myanmar: 'Myanmar',
    'Ivory Coast': 'Fildişi Sahili', 'East Timor': 'Doğu Timor', 'United States': 'ABD',
  },
  es: {
    Astana: 'Astaná', 'Da Nang': 'Da Nang', Cebu: 'Cebú', Davao: 'Davao', 'Dar es Salaam': 'Dar es Salaam', Acapulco: 'Acapulco',
    Myanmar: 'Myanmar', 'Ivory Coast': 'Costa de Marfil', 'East Timor': 'Timor Oriental',
  },
  uz: {
    // Another word or another place.
    Kabul: 'Kobul', Belém: 'Belen', Marrakesh: 'Marrakesh', Jeddah: 'Jidda', Tripoli: 'Tripoli', Alexandria: 'Iskandariya',
    'Dar es Salaam': 'Dorussalom', 'New Delhi': 'Nyu-Dehli', Almaty: 'Olmaota', 'New York': 'Nyu-York', 'Mexico City': 'Mexiko', Davao: 'Davao',
    // Spelling.
    Santiago: 'Santyago', Bucharest: 'Buxarest', Halifax: 'Galifaks', Bridgetown: 'Brijtaun', Kunming: 'Kunmin', Curitiba: 'Kuritiba',
    'St. Louis': 'Sent-Luis', "St. John's": 'Sent-Jons', 'New Orleans': 'Yangi Orlean', Luxor: 'Al-Uqsur', 'Port Sudan': 'Port-Sudan',
    'Port Vila': 'Port-Vila', 'Port Moresby': 'Port-Morsbi', 'Port-of-Spain': 'Port-of-Speyn', 'Porto Alegre': 'Portu-Alegri',
    'Santa Cruz de la Sierra': 'Santa-Krus', 'Bahía Blanca': 'Baiya-Blanka', 'Santo Domingo': 'Santo-Domingo', 'Los Angeles': 'Los-Anjeles',
    'San Francisco': 'San-Fransisko', 'San Diego': 'San-Diego', 'San José': 'San-Xose', 'San Juan': 'San-Xuan', 'São Paulo': 'San-Paulu',
    'Buenos Aires': 'Buenos-Ayres', 'La Paz': 'La-Pas', 'Las Vegas': 'Las-Vegas', 'Kuala Lumpur': 'Kuala-Lumpur', 'Punta Arenas': 'Punta-Arenas',
    'Puerto Montt': 'Puerto-Montt',
    'DR Congo': 'Kongo Demokratik Respublikasi', Myanmar: 'Myanma', 'East Timor': 'Sharqiy Timor', 'United States': 'AQSH',
    'Papua New Guinea': 'Papua-Yangi Gvineya',
  },
};

/**
 * Hand-picked cities by country code. Index 0 is only ever a light, 1–3 can be asked from that level up.
 * Places with disputed status are left out of 1–3. The code tells same-named cities apart.
 */
const LEVELS = [
  { TWN: 'Taipei' },
  {
    JPN: 'Tokyo', CHN: 'Shanghai|Beijing', HKG: 'Hong Kong', KOR: 'Seoul', MNG: 'Ulaanbaatar', IND: 'Mumbai|New Delhi',
    NPL: 'Kathmandu', THA: 'Bangkok', VNM: 'Hanoi', PHL: 'Manila', IDN: 'Jakarta', SGP: 'Singapore', UZB: 'Tashkent',
    AFG: 'Kabul', IRN: 'Tehran', IRQ: 'Baghdad', SAU: 'Riyadh', ARE: 'Dubai', TUR: 'Istanbul', RUS: 'Moscow',
    UKR: 'Kyiv', GRC: 'Athens', ITA: 'Rome', FRA: 'Paris', ESP: 'Madrid', PRT: 'Lisbon', GBR: 'London', IRL: 'Dublin',
    NLD: 'Amsterdam', DEU: 'Berlin', AUT: 'Vienna', POL: 'Warsaw', SWE: 'Stockholm', NOR: 'Oslo', FIN: 'Helsinki',
    ISL: 'Reykjavík', EGY: 'Cairo', MAR: 'Casablanca', SEN: 'Dakar', NGA: 'Lagos', ETH: 'Addis Ababa', KEN: 'Nairobi',
    ZAF: 'Cape Town|Johannesburg', MDG: 'Antananarivo', AUS: 'Sydney|Melbourne', NZL: 'Auckland',
    USA: 'New York|Los Angeles|Chicago|Miami|San Francisco|Washington, D.C.', CAN: 'Toronto|Vancouver',
    MEX: 'Mexico City', CUB: 'Havana', COL: 'Bogotá', PER: 'Lima', CHL: 'Santiago', ARG: 'Buenos Aires',
    BRA: 'São Paulo|Rio de Janeiro',
  },
  {
    JPN: 'Osaka|Sapporo|Hiroshima', CHN: "Chengdu|Wuhan|Xi'an|Harbin|Lhasa|Ürümqi", PRK: 'Pyongyang',
    IND: 'Kolkata|Bengaluru|Chennai|Hyderabad', PAK: 'Karachi|Lahore|Islamabad', BGD: 'Dhaka', LKA: 'Colombo',
    MMR: 'Yangon', KHM: 'Phnom Penh', VNM: 'Ho Chi Minh City', MYS: 'Kuala Lumpur', KAZ: 'Astana|Almaty',
    UZB: 'Samarkand', TKM: 'Ashgabat', AZE: 'Baku', GEO: 'Tbilisi', TUR: 'Ankara', LBN: 'Beirut', JOR: 'Amman',
    KWT: 'Kuwait City', QAT: 'Doha', OMN: 'Muscat', YEM: 'Sanaa', SAU: 'Jeddah',
    RUS: 'Saint Petersburg|Vladivostok|Novosibirsk|Yekaterinburg|Kazan|Irkutsk', BLR: 'Minsk', LVA: 'Riga',
    LTU: 'Vilnius', CZE: 'Prague', HUN: 'Budapest', ROU: 'Bucharest', BGR: 'Sofia', SRB: 'Belgrade', HRV: 'Zagreb',
    DNK: 'Copenhagen', BEL: 'Brussels', CHE: 'Geneva', DEU: 'Munich|Hamburg', ITA: 'Milan|Naples', ESP: 'Barcelona',
    GBR: 'Glasgow', TUN: 'Tunis', DZA: 'Algiers', LBY: 'Tripoli', EGY: 'Alexandria', SDN: 'Khartoum', MAR: 'Marrakesh',
    MLI: 'Timbuktu|Bamako', GHA: 'Accra', CIV: 'Abidjan', NGA: 'Abuja', COD: 'Kinshasa', AGO: 'Luanda', UGA: 'Kampala',
    TZA: 'Dar es Salaam', ZMB: 'Lusaka', ZWE: 'Harare', MOZ: 'Maputo', NAM: 'Windhoek', ZAF: 'Durban',
    AUS: 'Perth|Brisbane|Adelaide|Canberra|Darwin', NZL: 'Wellington|Christchurch', FJI: 'Suva', PNG: 'Port Moresby',
    USA: 'Boston|Detroit|Dallas|Houston|Phoenix|Las Vegas|Seattle|Denver|Atlanta|New Orleans|Minneapolis|Anchorage|Honolulu|San Diego',
    CAN: 'Montréal|Ottawa|Calgary|Winnipeg|Halifax|Québec', MEX: 'Monterrey|Guadalajara|Cancún', GTM: 'Guatemala City',
    CRI: 'San José', PAN: 'Panama City', JAM: 'Kingston', DOM: 'Santo Domingo', HTI: 'Port-au-Prince', PRI: 'San Juan',
    BHS: 'Nassau', VEN: 'Caracas', COL: 'Medellín', ECU: 'Quito', BOL: 'La Paz', PER: 'Cusco',
    BRA: 'Brasília|Salvador|Recife|Fortaleza|Manaus|Porto Alegre', URY: 'Montevideo', PRY: 'Asunción',
    ARG: 'Córdoba|Mendoza', CHL: 'Punta Arenas', GRL: 'Nuuk',
  },
  {
    JPN: 'Nagasaki|Sendai', CHN: 'Chongqing|Kunming|Nanjing|Qingdao|Shenyang|Lanzhou|Nanning|Kashgar|Hohhot',
    IND: 'Jaipur|Ahmedabad|Nagpur|Varanasi|Bhubaneswar|Visakhapatnam|Kochi', BTN: 'Thimphu', BGD: 'Chattogram',
    MDV: 'Malé', PAK: 'Multan', AFG: 'Kandahar', IRN: 'Mashhad|Isfahan|Shiraz|Tabriz', SYR: 'Aleppo', IRQ: 'Mosul',
    YEM: 'Aden', SAU: 'Medina', KGZ: 'Bishkek', TJK: 'Dushanbe', ARM: 'Yerevan', TUR: 'İzmir|Adana', MMR: 'Mandalay',
    LAO: 'Vientiane', VNM: 'Da Nang', IDN: 'Medan|Palembang|Surabaya|Makassar', PHL: 'Cebu|Davao',
    BRN: 'Bandar Seri Begawan', TLS: 'Dili',
    RUS: 'Murmansk|Arkhangelsk|Samara|Volgograd|Perm|Ufa|Omsk|Krasnoyarsk|Yakutsk|Magadan|Petropavlovsk-Kamchatsky|Anadyr|Chita|Surgut|Tiksi',
    MDA: 'Chișinău', ALB: 'Tirana', BIH: 'Sarajevo', GRC: 'Thessaloniki', ITA: 'Palermo', FRA: 'Marseille|Cayenne',
    ESP: 'Seville|Valencia', NOR: 'Bergen|Trondheim|Tromsø', GBR: 'Birmingham',
    MAR: 'Fez', DZA: 'Oran|Tamanrasset', LBY: 'Benghazi', EGY: 'Luxor', SDN: 'Port Sudan', ERI: 'Asmara', DJI: 'Djibouti',
    SOM: 'Mogadishu', SSD: 'Juba', RWA: 'Kigali', KEN: 'Mombasa', COD: 'Lubumbashi', MWI: 'Lilongwe', MOZ: 'Beira',
    ZWE: 'Bulawayo', BWA: 'Gaborone', LSO: 'Maseru', GAB: 'Libreville', CMR: 'Yaoundé', CAF: 'Bangui', TCD: "N'Djamena",
    NER: 'Niamey|Agadez', BFA: 'Ouagadougou', NGA: 'Kano', MRT: 'Nouakchott', GIN: 'Conakry', GNB: 'Bissau',
    LBR: 'Monrovia', TGO: 'Lomé', MUS: 'Port Louis', CPV: 'Praia', STP: 'São Tomé',
    AUS: 'Hobart|Alice Springs|Townsville', SLB: 'Honiara', VUT: 'Port Vila', WSM: 'Apia', TON: "Nuku'alofa",
    CAN: "Edmonton|Regina|St. John's|Whitehorse|Yellowknife|Churchill|Thunder Bay",
    USA: 'Kansas City|St. Louis|Salt Lake City|Portland|Memphis|Raleigh|Tampa|San Antonio|Santa Fe|Oklahoma City|Pittsburgh|Boise|Fairbanks|Juneau|Nome',
    MEX: 'Acapulco|Mérida|Veracruz|Chihuahua|Mazatlán', BLZ: 'Belmopan', SLV: 'San Salvador', HND: 'Tegucigalpa',
    NIC: 'Managua', COL: 'Cartagena|Cali', VEN: 'Maracaibo', GUY: 'Georgetown', SUR: 'Paramaribo', TTO: 'Port-of-Spain',
    BRB: 'Bridgetown', ECU: 'Guayaquil', BOL: 'Santa Cruz de la Sierra', PER: 'Trujillo',
    CHL: 'Antofagasta|Concepción|Puerto Montt', ARG: 'Rosario|Bahía Blanca|Comodoro Rivadavia',
    BRA: 'Belém|Curitiba|Belo Horizonte|Natal|Campo Grande',
  },
];

const load = async (name) => {
  const res = await fetch(`${BASE}${name}.geojson`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return (await res.json()).features;
};

/** Drops points closer than one texture pixel to the previous one, and islands that vanish because of it. */
const MIN_STEP = 0.05;
const thin = (ring) => {
  const kept = [];
  for (const [lon, lat] of ring) {
    const last = kept.at(-1);
    if (!last || Math.hypot(lon - last[0], lat - last[1]) >= MIN_STEP) kept.push([+lon.toFixed(2), +lat.toFixed(2)]);
  }
  return kept;
};
const rings = (features) =>
  features
    .flatMap(({ geometry: g }) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates))
    .map((poly) => poly.map(thin).filter((ring) => ring.length > 3))
    .filter((poly) => poly.length > 0);

const km = (a, b) => {
  const r = Math.PI / 180;
  const cos =
    Math.sin(a.lat * r) * Math.sin(b.lat * r) +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.cos((a.lon - b.lon) * r);
  return Math.acos(Math.min(1, cos)) * 6371;
};

const [land, lakes, places, countries, borders, regions, ice, towns] = await Promise.all([
  load('ne_50m_land'),
  load('ne_50m_lakes'),
  load('ne_50m_populated_places_simple'),
  load('ne_50m_admin_0_countries'),
  load('ne_50m_admin_0_boundary_lines_land'),
  load('ne_50m_geography_regions_polys'),
  load('ne_110m_glaciated_areas'),
  load('ne_10m_populated_places'),
]);

const continents = new Map(countries.map(({ properties: p }) => [p.ADM0_A3, p.CONTINENT]));
const byKey = new Map();
// Some countries hold two cities of one name; the bigger one is meant.
for (const { properties: p } of [...places].sort((a, b) => a.properties.pop_max - b.properties.pop_max)) {
  byKey.set(`${p.adm0_a3} ${RENAME[p.name] ?? p.name}`, p);
}

/** The big file has the names in many languages and the number in Wikidata. */
const details = new Map(towns.map(({ properties: p }) => [p.NE_ID, p]));

const problems = [];
const cities = [];
/** For the translations: the source row of each city and the code of each country. */
const rows = new Map();
const codes = new Map();
LEVELS.forEach((group, level) => {
  for (const [code, names] of Object.entries(group)) {
    for (const name of names.split('|')) {
      const p = byKey.get(`${code} ${name}`);
      if (!p) {
        problems.push(`${code} ${name}: not in the data`);
        continue;
      }
      const lon = +p.longitude.toFixed(2);
      const city = {
        name,
        lat: +p.latitude.toFixed(2),
        lon,
        level,
        // The source counts all of Russia as Europe; the Urals end near 60°E.
        continent: CONTINENT[code] ?? (code === 'RUS' && (lon > 60 || lon < 0) ? 'Asia' : continents.get(code)),
        country: COUNTRY[p.adm0name] ?? p.adm0name,
        ...PLACE[name],
      };
      // Closer lights cannot be told apart from the air.
      for (const c of cities) {
        if (km(c, city) < MIN_GAP_KM) problems.push(`${name}: ${Math.round(km(c, city))} km from ${c.name}`);
        if (c.name === name) problems.push(`${name}: listed twice`);
      }
      cities.push(city);
      rows.set(name, details.get(p.ne_id));
      // The first one counts: Hong Kong comes after the rest of China.
      if (!codes.has(city.country)) codes.set(city.country, p.iso_a2);
    }
  }
});
if (problems.length) throw new Error(`Fix LEVELS:\n${problems.join('\n')}`);

/** City names that Natural Earth does not have, for example the Uzbek ones. */
async function wikidata(lang) {
  const ids = cities.map((c) => rows.get(c.name).WIKIDATAID);
  const labels = {};
  for (let i = 0; i < ids.length; i += 50) {
    const query = new URLSearchParams({
      action: 'wbgetentities', format: 'json', props: 'labels', languages: lang, ids: ids.slice(i, i + 50).join('|'),
    });
    const res = await fetch(`https://www.wikidata.org/w/api.php?${query}`, { headers: { 'user-agent': 'city-names-script/1.0' } });
    if (!res.ok) throw new Error(`Wikidata: HTTP ${res.status}`);
    for (const [id, { labels: found }] of Object.entries((await res.json()).entities)) labels[id] = found?.[lang]?.value;
  }
  return (row) => labels[row.WIKIDATAID];
}

/** By language, for every file in src/lang: English name → translated name. Without one the game shows the English name. */
const names = {};
for (const file of readdirSync(new URL('../src/lang/', import.meta.url)).sort()) {
  const lang = file.replace('.ts', '');
  if (lang === 'en') continue;
  const column = `NAME_${lang.toUpperCase()}`;
  const nameOf = column in towns[0].properties ? (row) => row[column] : await wikidata(lang);
  const region = new Intl.DisplayNames(lang, { type: 'region', fallback: 'none' });
  const found = [...cities.map((c) => [c.name, nameOf(rows.get(c.name))]), ...[...codes].map(([country, code]) => [country, region.of(code)])];
  // One kind of apostrophe, the one on every keyboard.
  names[lang] = Object.fromEntries(found.map(([name, to]) => [name, (FIX[lang]?.[name] ?? to)?.replace(/[ʻʼ‘’`]/g, "'")]));
  const missing = found.filter(([name]) => !names[lang][name]).map(([name]) => name);
  console.log(`${lang}: ${found.length - missing.length} names, still English: ${missing.join(', ') || 'none'}`);
}

/** Lines rather than areas, so nothing is closed or dropped. */
const lines = (features) =>
  features
    .flatMap(({ geometry: g }) => (g.type === 'LineString' ? [g.coordinates] : g.coordinates))
    .map(thin)
    .filter((line) => line.length > 1);
const agreed = (f) => f.properties.FEATURECLA.startsWith('International');

/** What the ground looks like. Regions blur into each other on the map, so their edges can be rough. */
const GROUND = {
  mountain: ['Range/mtn'],
  plateau: ['Plateau', 'Foothills'],
  desert: ['Desert'],
  // By name from here on: a class in the source mixes high with low and wet with dry.
  hills: [
    'Ural Mountains', 'Appalachian Mountains', 'Great Dividing Range', 'Western Ghats', 'Eastern Ghats', 'Vindhya Range', 'Satpura Range',
    'Annamite Range', 'Serra do Mar', 'Serra Geral', 'Serra da Mantiquiera', 'Dalou Mountains', 'Nanling Mountains', 'Wuyi Mountains',
    'Dabie Mountains', 'Lesser Khingan', 'Greater Khingan', 'Sikhote-Alin', 'Sierra Morena', 'Dângrêk Mountains', 'Khasi Hills', 'Chin Hills',
    'Naga hills', 'Arakan Mountains', 'Muchinga Mountains', 'Mitumba Mountains', 'Guiana Highlands', 'Central Highlands', 'Stanovoy Range',
    'Yablonoi Mountains', 'Torngat Mountains', 'Aïr Mountains', 'Ahag', 'Salt Range', 'Hadhramaut', 'Crystal Mountain', 'Lüliang Mountains',
    'Tibetan Plateau', 'Altiplano',
  ],
  jungle: ['Congo basin', 'Amazon basin', 'Selva', 'Yungas'],
  dry: ['Sahel', 'Great Basin', 'Kazakh Steppe', 'Turan Depression', 'Nullabor Plain', 'Great Artesian Basin', 'Tarim Basin', 'Ustyurt Plateau', 'Caatinga'],
};
// Listed in the source as a plateau or a desert, but green or flat on the ground.
const NOT = new Set(['Iberian Peninsula', 'Punjab', 'Antarctic Plateau', 'Brazilian Highlands', 'Central Russian Upland']);
/** Dry places the source has no region for; outlined by hand. */
const BY_HAND = {
  desert: [
    [[36, 30], [44, 31], [48, 28], [51, 24], [56, 23], [54, 18], [46, 17], [42, 19], [38, 25]],
    [[30, 31], [34, 30], [36, 23], [32, 22]],
  ],
  dry: [
    [[37, 36], [44, 36], [48, 31], [48, 28], [36, 28], [36, 33]], [[50, 36], [61, 37], [69, 35], [70, 28], [62, 25], [52, 28]],
    [[41, 12], [51, 12], [48, 4], [41, -1], [38, 4], [42, 9]], [[-118, 41], [-104, 40], [-101, 30], [-106, 25], [-114, 30]],
    [[-71, -37], [-64, -38], [-66, -48], [-70, -52], [-72, -48]], [[114, -21], [139, -18], [145, -32], [121, -31]], [[88, 48], [114, 47], [108, 39], [90, 42]],
    [[14, -19], [25, -19], [24, -31], [17, -31]],
  ],
};
const ROUGH = 0.3;
const rough = (features) =>
  features
    .flatMap(({ geometry: g }) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates))
    .map(([outer]) => {
      const kept = [];
      for (const [lon, lat] of outer) {
        const last = kept.at(-1);
        if (!last || Math.hypot(lon - last[0], lat - last[1]) >= ROUGH) kept.push([+lon.toFixed(1), +lat.toFixed(1)]);
      }
      return kept;
    })
    .filter((ring) => ring.length > 3);
const ground = Object.fromEntries(
  Object.entries(GROUND).map(([kind, wanted]) => [
    kind,
    rough(
      regions.filter(({ properties: p }) => {
        const name = p.NAME_EN || p.NAME;
        if (NOT.has(name)) return false;
        return wanted.includes(name) || (wanted.includes(p.FEATURECLA) && ![...GROUND.hills, ...GROUND.dry].includes(name));
      }),
    ).concat(BY_HAND[kind] ?? []),
  ]),
);
ground.ice = rough(ice);

/** Where people live: the biggest towns, with their size in thousands. */
const people = towns
  .map(({ properties: p }) => [+p.LONGITUDE.toFixed(1), +p.LATITUDE.toFixed(1), Math.round(p.POP_MAX / 1000)])
  .filter(([, , size]) => size >= 100)
  .sort((a, b) => b[2] - a[2]);

const out = new URL('../src/data/', import.meta.url);
writeFileSync(new URL('land.json', out), JSON.stringify({ land: rings(land), lakes: rings(lakes) }));
writeFileSync(
  new URL('map.json', out),
  JSON.stringify({
    borders: lines(borders.filter(agreed)),
    disputed: lines(borders.filter((f) => !agreed(f))),
    ground,
    people,
  }),
);
writeFileSync(new URL('cities.json', out), `[\n${cities.map((c) => JSON.stringify(c)).join(',\n')}\n]\n`);
writeFileSync(new URL('names.json', out), `${JSON.stringify(names, null, 1)}\n`);
console.log('cities per level:', [0, 1, 2, 3].map((l) => cities.filter((c) => c.level === l).length).join(' / '));
