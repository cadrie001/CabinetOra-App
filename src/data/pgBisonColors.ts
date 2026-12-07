import {
  CabinetMaterialSpec,
  CabinetSpec,
  CostingSettings,
  MelamineColor,
  Project,
  RoomRun,
  SheetSettings,
} from '../types';

export const MASONITE_STANDARD_COLOR_NAME = 'Natural Brown (Hardboard)';
export const MASONITE_STANDARD_COLOR_CODE = 'MAS-NAT';
export const MASONITE_STANDARD_COLOR_HEX = '#7E5233';
export const MASONITE_BACK_MESH_HEX = '#613C24';
export const MASONITE_WHITE_FACE_COLOR_NAME = 'White Face / Natural Back (Hardboard)';
export const MASONITE_WHITE_FACE_COLOR_CODE = 'MAS-WHT';
export const MASONITE_WHITE_FACE_HEX = '#F5F5F3';

interface RawPgBisonEntry {
  id: string;
  name: string;
  code: string;
  finish: MelamineColor['finish'];
  hex: string;
  ranges: string[];
  finishes: string[];
}

const WOODGRAIN_IDS = new Set([
  'pgb-african-wenge',
  'pgb-alegria',
  'pgb-american-walnut',
  'pgb-arden',
  'pgb-banbridge',
  'pgb-bellavista',
  'pgb-black-cherry',
  'pgb-brookhill',
  'pgb-camden',
  'pgb-clydeshaw',
  'pgb-coimbra',
  'pgb-congo',
  'pgb-earlswood',
  'pgb-esperanza-oak',
  'pgb-farasan',
  'pgb-harvard-cherry',
  'pgb-kirkwall',
  'pgb-lannach',
  'pgb-laredo',
  'pgb-luca-polenta',
  'pgb-martinique',
  'pgb-monument-oak',
  'pgb-northridge',
  'pgb-nosara',
  'pgb-pasadena',
  'pgb-saxon-oak',
  'pgb-shale-oak',
  'pgb-thornbury',
  'pgb-torra',
  'pgb-treviso',
  'pgb-vieste',
]);

const ACCENT_IDS = new Set([
  'pgb-kara-blu',
  'pgb-pantanal',
  'pgb-petrol-blue',
  'pgb-rioverde',
  'pgb-vento-blu',
]);

const SOLID_IDS = new Set([
  'pgb-black',
  'pgb-iceberg-white',
  'pgb-summer-white',
  'pgb-super-black',
  'pgb-white',
]);

export function inferMelamineCategory(
  id: string,
  name: string,
): { category: MelamineColor['category']; isWoodgrain: boolean } {
  const lower = name.toLowerCase();
  const isWood =
    WOODGRAIN_IDS.has(id) ||
    /oak|walnut|cherry|wenge|timber|lannach|saxon|torra|martinique|bellavista|coimbra/.test(lower);
  if (isWood) return { category: 'Woodgrain', isWoodgrain: true };
  if (ACCENT_IDS.has(id) || /blu|verde|green|blue/.test(lower)) {
    return { category: 'Accent', isWoodgrain: false };
  }
  if (SOLID_IDS.has(id) || /white|black/.test(lower)) {
    return { category: 'Solid', isWoodgrain: false };
  }
  return { category: 'Neutral', isWoodgrain: false };
}

const RAW_PG_BISON_LIBRARY: RawPgBisonEntry[] = [
  { id: 'pgb-african-wenge', name: 'African Wenge', code: 'PGB-AFR', finish: 'Matt', hex: '#3B2B24', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-akashi', name: 'Akashi', code: 'PGB-AKA', finish: 'Formica', hex: '#BDB8B0', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-alegria', name: 'Alegria', code: 'PGB-ALE', finish: 'Matt', hex: '#C9A27A', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-alyko', name: 'Alyko', code: 'PGB-ALY', finish: 'Luxora Premium Worktops', hex: '#5D5A57', ranges: ['Luxora Premium Worktops'], finishes: [] },
  { id: 'pgb-american-walnut', name: 'American Walnut', code: 'PGB-AME', finish: 'Matt', hex: '#5E4332', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-anchor-point', name: 'Anchor Point', code: 'PGB-ANC', finish: 'Matt', hex: '#7A7E80', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-antares', name: 'Antares', code: 'PGB-ANT', finish: 'Formica', hex: '#4A4A4C', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-aquila', name: 'Aquila', code: 'PGB-AQU', finish: 'Formica', hex: '#6F6B66', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-arden', name: 'Arden', code: 'PGB-ARD', finish: 'Matt', hex: '#7B6A58', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-astana', name: 'Astana', code: 'PGB-AST', finish: 'Gloss', hex: '#B0A89C', ranges: ['Supagloss'], finishes: ['Gloss'] },
  { id: 'pgb-azzano', name: 'Azzano', code: 'PGB-AZZ', finish: 'Matt', hex: '#8A8F8A', ranges: ['Supamatt', 'Supagloss'], finishes: ['Matt', 'Gloss'] },
  { id: 'pgb-banbridge', name: 'Banbridge', code: 'PGB-BAN', finish: 'Gloss', hex: '#7E7468', ranges: ['Supagloss', 'Supamatt', 'Supatexture'], finishes: ['Gloss', 'Matt', 'Peen'] },
  { id: 'pgb-barchand', name: 'Barchand', code: 'PGB-BAR', finish: 'Luxora Premium Worktops', hex: '#B7AEA2', ranges: ['Luxora Premium Worktops'], finishes: [] },
  { id: 'pgb-bellavista', name: 'Bellavista', code: 'PGB-BEL', finish: 'Peen', hex: '#BDA580', ranges: ['Supatexture', 'Monteo', 'Melawood'], finishes: ['Peen', 'Matt'] },
  { id: 'pgb-black', name: 'Black', code: 'PGB-BLA', finish: 'Lifeseal', hex: '#1C1C1E', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-black-cherry', name: 'Black Cherry', code: 'PGB-BLY', finish: 'Matt', hex: '#3A2220', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-black-slate', name: 'Black Slate', code: 'PGB-BLE', finish: 'Formica', hex: '#2B2B2D', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-brookhill', name: 'Brookhill', code: 'PGB-BRO', finish: 'Matt', hex: '#9A9288', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-brooklyn-loft', name: 'Brooklyn Loft', code: 'PGB-BRT', finish: 'Formica', hex: '#8A8985', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-calais', name: 'Calais', code: 'PGB-CAL', finish: 'Gloss', hex: '#6A6E72', ranges: ['Supagloss', 'Supatexture'], finishes: ['Gloss', 'Peen'] },
  { id: 'pgb-camden', name: 'Camden', code: 'PGB-CAM', finish: 'Matt', hex: '#A08B73', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-cappuccino', name: 'Cappuccino', code: 'PGB-CAP', finish: 'Matt', hex: '#A58E7A', ranges: ['Carcassing', 'Melawood'], finishes: ['Matt'] },
  { id: 'pgb-caraz', name: 'Caraz', code: 'PGB-CAR', finish: 'Matt', hex: '#7C7F7A', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-carisbrooke', name: 'Carisbrooke', code: 'PGB-CAE', finish: 'Luxora Premium Worktops', hex: '#6E655C', ranges: ['Luxora Premium Worktops'], finishes: [] },
  { id: 'pgb-cassiopeia', name: 'Cassiopeia', code: 'PGB-CAS', finish: 'Formica', hex: '#2F2F31', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-catalan', name: 'Catalan', code: 'PGB-CAT', finish: 'Formica', hex: '#A89F94', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-clydeshaw', name: 'Clydeshaw', code: 'PGB-CLY', finish: 'Matt', hex: '#85796B', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-coimbra', name: 'Coimbra', code: 'PGB-COI', finish: 'Matt', hex: '#9A7A5A', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-comet-granite', name: 'Comet Granite', code: 'PGB-COM', finish: 'Formica', hex: '#55545A', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-congo', name: 'Congo', code: 'PGB-CON', finish: 'Matt', hex: '#4A3A32', ranges: ['Carcassing', 'Melawood'], finishes: ['Matt'] },
  { id: 'pgb-dunblane-grey', name: 'Dunblane Grey', code: 'PGB-DUN', finish: 'Peen', hex: '#8C8E90', ranges: ['Formica Lifeseal Worktops', 'Supatexture', 'Monteo', 'Melawood', 'Supamatt', 'Supagloss'], finishes: ['Peen', 'Matt', 'Gloss'] },
  { id: 'pgb-earlswood', name: 'Earlswood', code: 'PGB-EAR', finish: 'Peen', hex: '#A38C70', ranges: ['Supatexture'], finishes: ['Peen'] },
  { id: 'pgb-elara', name: 'Elara', code: 'PGB-ELA', finish: 'Lifeseal', hex: '#6B5242', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-esperanza-oak', name: 'Esperanza Oak', code: 'PGB-ESP', finish: 'Matt', hex: '#B39A74', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-farasan', name: 'Farasan', code: 'PGB-FAR', finish: 'Matt', hex: '#9E8A6E', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-faroe', name: 'Faroe', code: 'PGB-FAE', finish: 'Lifeseal', hex: '#E4DCCB', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-folkstone-grey', name: 'Folkstone Grey', code: 'PGB-FOL', finish: 'Matt', hex: '#A9A9A6', ranges: ['Carcassing', 'Melawood'], finishes: ['Matt'] },
  { id: 'pgb-greythorne', name: 'Greythorne', code: 'PGB-GRE', finish: 'Matt', hex: '#5E6366', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-harvard-cherry', name: 'Harvard Cherry', code: 'PGB-HAR', finish: 'Matt', hex: '#7A3E2E', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-haven', name: 'Haven', code: 'PGB-HAV', finish: 'Matt', hex: '#C2B8A6', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-iceberg-white', name: 'Iceberg White', code: 'PGB-ICE', finish: 'Gloss', hex: '#F2F3F1', ranges: ['Monteo', 'Supagloss', 'Supamatt', 'Melawood'], finishes: ['Gloss', 'Matt'] },
  { id: 'pgb-kalapana', name: 'Kalapana', code: 'PGB-KAL', finish: 'Gloss', hex: '#8F8478', ranges: ['Monteo', 'Supagloss', 'Supamatt', 'Melawood'], finishes: ['Gloss', 'Matt'] },
  { id: 'pgb-kara-blu', name: 'Kara Blu', code: 'PGB-KAR', finish: 'Matt', hex: '#3E5262', ranges: ['Melawood', 'Supatexture', 'Supagloss', 'Supamatt'], finishes: ['Matt', 'Peen', 'Gloss'] },
  { id: 'pgb-kirkwall', name: 'Kirkwall', code: 'PGB-KIR', finish: 'Matt', hex: '#8A7F72', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-kristall', name: 'Kristall', code: 'PGB-KRI', finish: 'Formica', hex: '#D9D7D2', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-laniakea', name: 'Laniakea', code: 'PGB-LNK', finish: 'Lifeseal', hex: '#8E8C88', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-lannach', name: 'Lannach', code: 'PGB-LNH', finish: 'Textured', hex: '#C8A97E', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-laredo', name: 'Laredo', code: 'PGB-LAR', finish: 'Peen', hex: '#8F7B66', ranges: ['Supatexture'], finishes: ['Peen'] },
  { id: 'pgb-lockeport', name: 'Lockeport', code: 'PGB-LOC', finish: 'Matt', hex: '#8C8F8E', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-luca-polenta', name: 'Luca Polenta', code: 'PGB-LUC', finish: 'Matt', hex: '#C9B48A', ranges: ['Carcassing', 'Melawood'], finishes: ['Matt'] },
  { id: 'pgb-luca-urban', name: 'Luca Urban', code: 'PGB-LUN', finish: 'Matt', hex: '#8A8780', ranges: ['Carcassing', 'Melawood'], finishes: ['Matt'] },
  { id: 'pgb-malbacco', name: 'Malbacco', code: 'PGB-MAL', finish: 'Formica', hex: '#D8CDB8', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-martinique', name: 'Martinique', code: 'PGB-MAR', finish: 'Lifeseal', hex: '#7A5C45', ranges: ['Formica', 'Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-meribel', name: 'Meribel', code: 'PGB-MER', finish: 'Lifeseal', hex: '#E8E6E1', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-monument-oak', name: 'Monument Oak', code: 'PGB-MON', finish: 'Matt', hex: '#A98D68', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-moreno', name: 'Moreno', code: 'PGB-MOR', finish: 'Formica', hex: '#5A4A40', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-muidan', name: 'Muidan', code: 'PGB-MUI', finish: 'Gloss', hex: '#D2C9BA', ranges: ['Supagloss', 'Supamatt', 'Melawood'], finishes: ['Gloss', 'Matt'] },
  { id: 'pgb-napoca', name: 'Napoca', code: 'PGB-NAP', finish: 'Gloss', hex: '#9B9488', ranges: ['Supagloss', 'Supatexture'], finishes: ['Gloss', 'Peen'] },
  { id: 'pgb-naran', name: 'Naran', code: 'PGB-NAR', finish: 'Gloss', hex: '#B8A38A', ranges: ['Supagloss', 'Supamatt', 'Melawood'], finishes: ['Gloss', 'Matt'] },
  { id: 'pgb-nata', name: 'Nata', code: 'PGB-NAT', finish: 'Peen', hex: '#E6E2D6', ranges: ['Supatexture', 'Melawood'], finishes: ['Peen', 'Matt'] },
  { id: 'pgb-northridge', name: 'Northridge', code: 'PGB-NOR', finish: 'Matt', hex: '#A68F73', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-nosara', name: 'Nosara', code: 'PGB-NOS', finish: 'Matt', hex: '#C8B28C', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-oliana', name: 'Oliana', code: 'PGB-OLI', finish: 'Lifeseal', hex: '#EDEBE6', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-pantanal', name: 'Pantanal', code: 'PGB-PAN', finish: 'Lifeseal', hex: '#3F5A4B', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-pasadena', name: 'Pasadena', code: 'PGB-PAS', finish: 'Matt', hex: '#B9A485', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-petrol-blue', name: 'Petrol Blue', code: 'PGB-PET', finish: 'Matt', hex: '#2F5560', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-rioverde', name: 'Rioverde', code: 'PGB-RIO', finish: 'Peen', hex: '#6F7F6C', ranges: ['Supatexture', 'Melawood'], finishes: ['Peen', 'Matt'] },
  { id: 'pgb-saxon-oak', name: 'Saxon Oak', code: 'PGB-SAX', finish: 'Lifeseal', hex: '#B89B72', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-shale-oak', name: 'Shale Oak', code: 'PGB-SHA', finish: 'Matt', hex: '#8E8576', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-soria', name: 'Soria', code: 'PGB-SOR', finish: 'Luxora Premium Worktops', hex: '#7F7A74', ranges: ['Luxora Premium Worktops'], finishes: [] },
  { id: 'pgb-stonetown', name: 'Stonetown', code: 'PGB-STO', finish: 'Matt', hex: '#8D8A84', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-storm-grey', name: 'Storm Grey', code: 'PGB-STY', finish: 'Peen', hex: '#6E7173', ranges: ['Supatexture', 'Carcassing', 'Melawood'], finishes: ['Peen', 'Matt'] },
  { id: 'pgb-summer-white', name: 'Summer White', code: 'PGB-SUM', finish: 'Gloss', hex: '#F5F3EC', ranges: ['Supagloss', 'Supamatt'], finishes: ['Gloss', 'Matt'] },
  { id: 'pgb-super-black', name: 'Super Black', code: 'PGB-SUP', finish: 'Peen', hex: '#1E1E20', ranges: ['Supatexture', 'Melawood', 'Supagloss'], finishes: ['Peen', 'Matt', 'Gloss'] },
  { id: 'pgb-thornbury', name: 'Thornbury', code: 'PGB-THO', finish: 'Monteo', hex: '#9C8A74', ranges: ['Monteo'], finishes: [] },
  { id: 'pgb-torra', name: 'Torra', code: 'PGB-TOR', finish: 'Lifeseal', hex: '#9C8068', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-treviso', name: 'Treviso', code: 'PGB-TRE', finish: 'Gloss', hex: '#B4A58F', ranges: ['Supagloss', 'Supatexture'], finishes: ['Gloss', 'Peen'] },
  { id: 'pgb-tucana', name: 'Tucana', code: 'PGB-TUC', finish: 'Formica', hex: '#9A968F', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-tunari', name: 'Tunari', code: 'PGB-TUN', finish: 'Gloss', hex: '#A8A196', ranges: ['Supagloss', 'Supamatt', 'Supatexture'], finishes: ['Gloss', 'Matt', 'Peen'] },
  { id: 'pgb-urbino', name: 'Urbino', code: 'PGB-URB', finish: 'Gloss', hex: '#CFC6B8', ranges: ['Supagloss'], finishes: ['Gloss'] },
  { id: 'pgb-vardo', name: 'Vardo', code: 'PGB-VAR', finish: 'Matt', hex: '#6F6A63', ranges: ['Melawood'], finishes: ['Matt'] },
  { id: 'pgb-vence', name: 'Vence', code: 'PGB-VEN', finish: 'Unknown', hex: '#A89C8C', ranges: [], finishes: [] },
  { id: 'pgb-vento-blu', name: 'Vento Blu', code: 'PGB-VEU', finish: 'Formica', hex: '#4C6478', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-vesuvio', name: 'Vesuvio', code: 'PGB-VES', finish: 'Luxora Premium Worktops', hex: '#3D3B3A', ranges: ['Luxora Premium Worktops'], finishes: [] },
  { id: 'pgb-vieste', name: 'Vieste', code: 'PGB-VIE', finish: 'Peen', hex: '#C4B49C', ranges: ['Supatexture'], finishes: ['Peen'] },
  { id: 'pgb-volans', name: 'Volans', code: 'PGB-VOL', finish: 'Formica', hex: '#76736F', ranges: ['Formica'], finishes: [] },
  { id: 'pgb-white', name: 'White', code: 'PGB-WHI', finish: 'Lifeseal', hex: '#F4F4F2', ranges: ['Formica Lifeseal Worktops'], finishes: [] },
  { id: 'pgb-zaros', name: 'Zaros', code: 'PGB-ZAR', finish: 'Luxora Premium Worktops', hex: '#A9A7A3', ranges: ['Luxora Premium Worktops'], finishes: [] },
];

export const DEFAULT_PG_BISON_COLORS: MelamineColor[] = RAW_PG_BISON_LIBRARY.map((entry) => {
  const { category, isWoodgrain } = inferMelamineCategory(entry.id, entry.name);
  return {
    ...entry,
    category,
    isWoodgrain,
  };
});

export const LEGACY_COLOR_ID_MAP: Record<string, string> = {
  'pg-nata': 'pgb-nata',
  'pg-rioverde': 'pgb-rioverde',
  'pg-bellavista': 'pgb-bellavista',
  'pg-karablu': 'pgb-kara-blu',
  'pg-supawhite': 'pgb-white',
  'pg-iceberg': 'pgb-iceberg-white',
  'pg-folkstone': 'pgb-folkstone-grey',
  'pg-storm': 'pgb-storm-grey',
  'pg-charcoal': 'pgb-greythorne',
  'pg-black': 'pgb-super-black',
  'pg-oiled-oak': 'pgb-monument-oak',
  'pg-alpine-oak': 'pgb-esperanza-oak',
  'pg-verona-walnut': 'pgb-american-walnut',
  'pg-brooklyn': 'pgb-brookhill',
  'pg-sable': 'pgb-congo',
  'pg-supa-gloss-white': 'pgb-summer-white',
};

export function resolveColorId(colorId?: string): string {
  if (!colorId) return 'pgb-nata';
  return LEGACY_COLOR_ID_MAP[colorId] ?? colorId;
}

export function resolveMelamineColor(
  colors: MelamineColor[],
  colorId?: string,
): MelamineColor {
  const mappedId = resolveColorId(colorId);
  return (
    colors.find((c) => c.id === colorId) ??
    colors.find((c) => c.id === mappedId) ??
    DEFAULT_PG_BISON_COLORS.find((c) => c.id === mappedId) ??
    colors[0] ??
    DEFAULT_PG_BISON_COLORS[0]
  );
}

export function buildColorLookupMap(colors: MelamineColor[]): Map<string, MelamineColor> {
  const map = new Map<string, MelamineColor>();
  for (const c of DEFAULT_PG_BISON_COLORS) map.set(c.id, c);
  for (const c of colors) map.set(c.id, c);
  for (const [legacyId, targetId] of Object.entries(LEGACY_COLOR_ID_MAP)) {
    const resolved = map.get(targetId);
    if (resolved && !map.has(legacyId)) {
      map.set(legacyId, resolved);
    }
  }
  return map;
}

export const DEFAULT_SHEET_SETTINGS: SheetSettings = {
  sheetLength: 2750,
  sheetWidth: 1830,
  sawKerf: 4,
  trimMargin: 10,
  edgingWastePercent: 10,
};

export const DEFAULT_COSTING_SETTINGS: CostingSettings = {
  sheetPricesByThickness: {
    3: 340,
    6: 490,
    12: 780,
    16: 960,
    18: 1120,
    22: 1450,
    32: 1980,
  },
  edgingPricePerMetre: {
    0.4: 8,
    1: 12,
    2: 18,
    3: 24,
    4: 30,
    5: 36,
  },
  hingePrice: 48,
  handlePrice: 115,
  pushLatchPrice: 38,
  runnerPricePerPair: 285,
  shelfPinPrice: 3.5,
  screwCamSetPrice: 4.5,
  hangingRailPricePerMetre: 145,
  aluKickplatePricePerMetre: 220,
  formicaPricePerMetre: 1450,
  granitePricePerSqm: 3200,
  quartzPricePerSqm: 4200,
  labourAmount: 4500,
  deliveryAmount: 1200,
  markupPercent: 25,
  includeVat: true,
  vatPercent: 15,
  quoteValidityDays: 14,
  businessName: 'Custom Joinery Studio',
};

export function buildMaterialsForPreferredColor(
  preferredColorId = 'pgb-white',
): CabinetMaterialSpec {
  const outsideId = preferredColorId || 'pgb-white';
  return {
    carcassColorId: 'pgb-white',
    doorColorId: outsideId,
    interiorColorId: 'pgb-white',
    edgingColorId: outsideId,
    gableColorId: outsideId,
    gableEdgingColorId: outsideId,
    carcassThickness: 16,
    shelfThickness: 16,
    doorThickness: 16,
    gableThickness: 16,
    topFillerThickness: 16,
    kickplateThickness: 16,
    backThickness: 3,
    backMount: 'grooved',
    grooveWidth: 4,
    grooveDepth: 8,
    grooveSetback: 10,
    nailedBackClearance: 1,
    grooveAssemblyClearance: 2,
    edgingThickness: 0.4,
    doorEdgingThickness: 1,
    gableEdgingThickness: 0.4,
    topFillerEdgingThickness: 0.4,
    kickplateEdgingThickness: 0.4,
  };
}

export function createDefaultCabinet(
  type: CabinetSpec['type'],
  x = 0,
  overrides: Partial<CabinetSpec> = {},
  preferredColorId = 'pgb-white',
): CabinetSpec {
  const id = `cab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const baseDefaults: CabinetSpec = {
    id,
    name: 'Base Unit',
    type,
    x,
    z: 0,
    elevation: 0,
    rotationY: 0,
    width: 800,
    height: 720,
    depth: 580,
    shelfCount: 1,
    shelvesAdjustable: true,
    drawerCount: 0,
    drawerHeights: [],
    drawersExternal: false,
    hangingRail: false,
    hangingRailHeight: 1550,
    dividers: 0,
    suitcaseBox: { enabled: false, height: 0, doorCount: 0 },
    doorCount: 2,
    doorStyle: 'solid_wood',
    doorOpeningDirection: 'hinged',
    hingeCountOverride: 'auto',
    hingeSide: 'pair',
    doorWidthMode: 'equal',
    customDoorWidths: [],
    doorMount: 'overlay',
    doorGap: 2,
    leftFiller: { enabled: false, width: 50 },
    rightFiller: { enabled: false, width: 50 },
    leftExposedGable: { enabled: false, exposedFrontBack: false },
    rightExposedGable: { enabled: false, exposedFrontBack: false },
    exposedGableMatchDoor: true,
    handleType: 'bar',
    handleColor: 'chrome',
    handlePosition: 'top',
    handleLength: 160,
    hingeType: 'soft_close_110',
    runnerType: 'ball_bearing_full',
    kickplate: {
      enabled: true,
      material: 'wood',
      woodThickness: 16,
      aluminiumFinish: 'brushed',
      height: 120,
      setback: 50,
    },
    topFiller: {
      enabled: false,
      autoHeight: true,
      manualHeight: 100,
      scribeAllowance: 8,
      setback: 20,
      useDoorColor: true,
    },
    materials: buildMaterialsForPreferredColor(preferredColorId),
    partOverrides: {},
  };

  switch (type) {
    case 'wardrobe':
      return {
        ...baseDefaults,
        name: 'Wardrobe',
        width: 1000,
        height: 2200,
        depth: 600,
        shelfCount: 0,
        drawerCount: 0,
        drawerHeights: [],
        drawersExternal: false,
        hangingRail: false,
        hangingRailHeight: 1700,
        dividers: 0,
        suitcaseBox: { enabled: false, height: 400, doorCount: 2 },
        doorCount: 2,
        hingeSide: 'pair',
        handleType: 'bar',
        handleColor: 'chrome',
        handlePosition: 'middle',
        handleLength: 224,
        kickplate: { ...baseDefaults.kickplate, enabled: true, height: 100, setback: 40 },
        topFiller: {
          ...baseDefaults.topFiller,
          enabled: true,
          autoHeight: false,
          manualHeight: 100,
          scribeAllowance: 8,
          setback: 20,
          useDoorColor: true,
        },
        ...overrides,
      };
    case 'wall':
      return {
        ...baseDefaults,
        name: 'Top Cupboard',
        elevation: 1450,
        width: 800,
        height: 720,
        depth: 330,
        shelfCount: 2,
        doorCount: 2,
        handlePosition: 'bottom',
        kickplate: { ...baseDefaults.kickplate, enabled: false },
        topFiller: { ...baseDefaults.topFiller, enabled: true },
        ...overrides,
      };
    case 'corner_wall':
      return {
        ...baseDefaults,
        name: 'Corner Top Cupboard',
        elevation: 1450,
        width: 600,
        height: 720,
        depth: 330,
        cornerReturnLength: 600,
        cornerLeadDoor: 'left',
        shelfCount: 2,
        shelvesAdjustable: true,
        doorCount: 2,
        hingeSide: 'pair',
        doorWidthMode: 'custom',
        customDoorWidths: [267, 249],
        hingeType: 'corner_165',
        handlePosition: 'bottom',
        handleLength: 128,
        kickplate: { ...baseDefaults.kickplate, enabled: false },
        topFiller: { ...baseDefaults.topFiller, enabled: true },
        ...overrides,
      };
    case 'pedestal':
      return {
        ...baseDefaults,
        name: 'Pedestal',
        width: 450,
        height: 550,
        depth: 450,
        shelfCount: 0,
        drawerCount: 3,
        drawerHeights: [135, 165, 165],
        drawersExternal: true,
        doorCount: 0,
        handlePosition: 'top',
        handleLength: 128,
        kickplate: { ...baseDefaults.kickplate, enabled: true, height: 60, setback: 25 },
        ...overrides,
      };
    case 'blind_corner':
      return {
        ...baseDefaults,
        name: 'Blind Corner Cabinet',
        width: 1000,
        height: 720,
        depth: 580,
        shelfCount: 1,
        doorCount: 1,
        hingeSide: 'left',
        blindSide: 'left',
        blindPanelWidth: 550,
        hingeType: 'corner_165',
        handlePosition: 'top',
        handleLength: 160,
        ...overrides,
      };
    case 'spice_rack':
      return {
        ...baseDefaults,
        name: 'Pull-Out Spice Rack',
        width: 200,
        height: 720,
        depth: 580,
        shelfCount: 0,
        drawerCount: 1,
        drawerHeights: [714],
        drawersExternal: true,
        doorCount: 0,
        spiceTierCount: 3,
        handlePosition: 'top',
        handleLength: 128,
        ...overrides,
      };
    case 'wine_wood':
      return {
        ...baseDefaults,
        name: 'Wine Cabinet (Wood)',
        width: 300,
        height: 720,
        depth: 580,
        shelfCount: 4,
        shelvesAdjustable: false,
        doorCount: 0,
        wineRackRows: 4,
        wineRackCols: 2,
        ...overrides,
      };
    case 'wine_steel':
      return {
        ...baseDefaults,
        name: 'Wine Cabinet (Steel Rack)',
        width: 450,
        height: 720,
        depth: 580,
        shelfCount: 0,
        shelvesAdjustable: false,
        doorCount: 0,
        wineRackRows: 4,
        wineRackCols: 4,
        ...overrides,
      };
    case 'microwave':
      return {
        ...baseDefaults,
        name: 'Microwave Cabinet',
        elevation: 1450,
        width: 600,
        height: 720,
        depth: 400,
        shelfCount: 1,
        shelvesAdjustable: false,
        doorCount: 1,
        doorOpeningDirection: 'top_lift_gas',
        hingeType: 'gas_lift_top',
        hingeSide: 'left',
        handlePosition: 'bottom',
        kickplate: { ...baseDefaults.kickplate, enabled: false },
        topFiller: { ...baseDefaults.topFiller, enabled: true },
        appliance: { enabled: true, kind: 'microwave', recessHeightMm: 380 },
        ...overrides,
      };
    case 'extractor_top':
      return {
        ...baseDefaults,
        name: 'Extractor Top Cupboard',
        elevation: 1550,
        width: 600,
        height: 620,
        depth: 330,
        shelfCount: 1,
        doorCount: 2,
        handlePosition: 'bottom',
        kickplate: { ...baseDefaults.kickplate, enabled: false },
        topFiller: { ...baseDefaults.topFiller, enabled: true },
        appliance: {
          enabled: true,
          kind: 'extractor',
          cutoutWidthMm: 520,
          cutoutDepthMm: 260,
        },
        ...overrides,
      };
    case 'bin':
      return {
        ...baseDefaults,
        name: 'Bin Cabinet (Pull-Out)',
        width: 450,
        height: 720,
        depth: 580,
        shelfCount: 0,
        drawerCount: 1,
        drawerHeights: [714],
        drawersExternal: true,
        doorCount: 0,
        binCount: 2,
        handlePosition: 'top',
        handleLength: 160,
        ...overrides,
      };
    case 'washing_machine':
      return {
        ...baseDefaults,
        name: 'Washing Machine Bay',
        width: 640,
        height: 750,
        depth: 600,
        shelfCount: 0,
        doorCount: 0,
        kickplate: { ...baseDefaults.kickplate, enabled: false, height: 120, setback: 50 },
        appliance: { enabled: true, kind: 'washing_machine' },
        ...overrides,
      };
    case 'broom_closet':
      return {
        ...baseDefaults,
        name: 'Broom Closet',
        width: 800,
        height: 2040,
        depth: 580,
        shelfCount: 4,
        dividers: 1,
        doorCount: 2,
        hingeSide: 'pair',
        handlePosition: 'middle',
        topFiller: { ...baseDefaults.topFiller, enabled: true },
        ...overrides,
      };
    case 'fridge_opening':
      return {
        ...baseDefaults,
        name: 'Fridge Opening',
        width: 780,
        height: 2040,
        depth: 620,
        shelfCount: 0,
        doorCount: 2,
        doorOpeningDirection: 'top_lift_gas',
        hingeType: 'gas_lift_top',
        fridgeMode: 'single',
        fridgeTopBox: true,
        fridgeTopBoxHeight: 380,
        handlePosition: 'bottom',
        kickplate: { ...baseDefaults.kickplate, enabled: false },
        topFiller: { ...baseDefaults.topFiller, enabled: true },
        appliance: { enabled: true, kind: 'fridge_single' },
        ...overrides,
      };
    case 'oven_hob':
      return {
        ...baseDefaults,
        name: 'Oven & Stove Hob',
        width: 600,
        height: 720,
        depth: 580,
        shelfCount: 0,
        drawerCount: 1,
        drawerHeights: [120],
        drawersExternal: true,
        doorCount: 0,
        handlePosition: 'middle',
        handleLength: 160,
        appliance: {
          enabled: true,
          kind: 'oven_hob',
          cutoutWidthMm: 560,
          cutoutDepthMm: 490,
        },
        ...overrides,
      };
    case 'tall':
      return {
        ...baseDefaults,
        name: 'Tall Pantry',
        width: 600,
        height: 2040,
        depth: 580,
        shelfCount: 5,
        doorCount: 1,
        hingeSide: 'left',
        handlePosition: 'middle',
        topFiller: { ...baseDefaults.topFiller, enabled: true },
        ...overrides,
      };
    case 'drawer':
      return {
        ...baseDefaults,
        name: '3-Drawer Bank',
        width: 800,
        height: 720,
        depth: 580,
        shelfCount: 0,
        drawerCount: 3,
        drawerHeights: [160, 276, 276],
        drawersExternal: true,
        doorCount: 0,
        handlePosition: 'top',
        ...overrides,
      };
    case 'sink':
      return {
        ...baseDefaults,
        name: 'Sink Base',
        width: 900,
        height: 720,
        depth: 580,
        shelfCount: 0,
        doorCount: 2,
        handlePosition: 'top',
        ...overrides,
      };
    case 'corner':
      return {
        ...baseDefaults,
        name: 'Corner Base 900×900',
        width: 900,
        height: 720,
        depth: 580,
        cornerReturnLength: 900,
        cornerLeadDoor: 'left',
        shelfCount: 1,
        shelvesAdjustable: false,
        doorCount: 2,
        hingeSide: 'pair',
        doorWidthMode: 'custom',
        customDoorWidths: [317, 299],
        hingeType: 'corner_165',
        handlePosition: 'top',
        handleLength: 128,
        ...overrides,
      };
    case 'grocery_corner':
      return {
        ...baseDefaults,
        name: 'Grocery Corner 900×900',
        width: 900,
        height: 2040,
        depth: 580,
        cornerReturnLength: 900,
        shelfCount: 4,
        shelvesAdjustable: true,
        doorCount: 1,
        hingeSide: 'left',
        hingeType: 'corner_165',
        handlePosition: 'middle',
        handleLength: 224,
        topFiller: { ...baseDefaults.topFiller, enabled: true, scribeAllowance: 10 },
        ...overrides,
      };
    case 'desk':
      return {
        ...baseDefaults,
        name: 'Study Desk',
        width: 1400,
        height: 750,
        depth: 600,
        shelfCount: 0,
        drawerCount: 3,
        drawerHeights: [160, 190, 220],
        drawersExternal: true,
        deskPedestalSide: 'right',
        doorCount: 0,
        handlePosition: 'top',
        handleLength: 128,
        kickplate: { ...baseDefaults.kickplate, enabled: true, height: 80, setback: 25 },
        ...overrides,
      };
    case 'chest':
      return {
        ...baseDefaults,
        name: 'Chest of Drawers',
        width: 900,
        height: 1000,
        depth: 480,
        shelfCount: 0,
        drawerCount: 4,
        drawerHeights: [160, 200, 230, 260],
        drawersExternal: true,
        doorCount: 0,
        handlePosition: 'top',
        handleLength: 160,
        kickplate: { ...baseDefaults.kickplate, enabled: true, height: 80, setback: 30 },
        ...overrides,
      };
    case 'island':
      return {
        ...baseDefaults,
        name: 'Kitchen Island (900mm)',
        width: 1800,
        height: 760,
        depth: 900,
        z: 1450,
        islandZ: 1450,
        islandSizePreset: '900',
        shelfCount: 1,
        dividers: 1,
        doorCount: 4,
        hingeSide: 'pair',
        handlePosition: 'top',
        kickplate: { ...baseDefaults.kickplate, enabled: true, height: 120, setback: 50 },
        worktop: {
          enabled: true,
          material: 'quartz',
          profile: 'pencil_20',
          patternId: 'quartz-calacatta-gold',
          thickness: 20,
          overhangFront: 20,
          overhangBack: 300,
          overhangLeft: 0,
          overhangRight: 0,
          backsplashHeight: 0,
        },
        ...overrides,
      };
    case 'base':
    default:
      return {
        ...baseDefaults,
        name: 'Base Unit',
        ...overrides,
      };
  }
}

export function createTemplateRun(
  template: 'wardrobe_4door' | 'kitchen_base_wall' | 'blank_wall',
  preferredColorId = 'pgb-white',
): RoomRun {
  const id = `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (template === 'wardrobe_4door') {
    const sharedMat: CabinetSpec['materials'] = buildMaterialsForPreferredColor(preferredColorId);
    const wardrobeLeft = createDefaultCabinet(
      'wardrobe',
      0,
      {
        name: 'Wardrobe Left',
        width: 1100,
        height: 2200,
        depth: 600,
        doorCount: 2,
        hingeSide: 'pair',
        leftFiller: { enabled: true, width: 45 },
        rightFiller: { enabled: false, width: 45 },
        materials: { ...sharedMat },
      },
      preferredColorId,
    );
    const wardrobeRight = createDefaultCabinet(
      'wardrobe',
      1145,
      {
        name: 'Wardrobe Right',
        width: 1100,
        height: 2200,
        depth: 600,
        doorCount: 2,
        hingeSide: 'pair',
        leftFiller: { enabled: false, width: 45 },
        rightFiller: { enabled: true, width: 45 },
        materials: { ...sharedMat },
      },
      preferredColorId,
    );
    return {
      id,
      name: 'Main Bedroom Wardrobe',
      wallWidth: 2290,
      wallHeight: 2400,
      roomDepth: 2200,
      backWall: false,
      leftWall: false,
      rightWall: false,
      wallColor: '#EFECE4',
      cabinets: [wardrobeLeft, wardrobeRight],
    };
  }

  if (template === 'kitchen_base_wall') {
    const baseMat: CabinetSpec['materials'] = buildMaterialsForPreferredColor(preferredColorId);
    const wallMat: CabinetSpec['materials'] = buildMaterialsForPreferredColor(preferredColorId);
    const c1 = createDefaultCabinet(
      'drawer',
      0,
      {
        name: 'Pot Drawer Bank',
        width: 800,
        materials: { ...baseMat },
      },
      preferredColorId,
    );
    const c2 = createDefaultCabinet(
      'sink',
      800,
      {
        name: 'Sink Base',
        width: 900,
        materials: { ...baseMat },
      },
      preferredColorId,
    );
    const c3 = createDefaultCabinet(
      'base',
      1700,
      {
        name: 'Base Cupboards',
        width: 800,
        materials: { ...baseMat },
      },
      preferredColorId,
    );
    const c4 = createDefaultCabinet(
      'tall',
      2500,
      {
        name: 'Tall Pantry',
        width: 600,
        height: 2040,
        materials: { ...baseMat },
      },
      preferredColorId,
    );
    const w1 = createDefaultCabinet(
      'wall',
      0,
      {
        name: 'Top Cupboard Left',
        width: 800,
        elevation: 1440,
        height: 720,
        materials: { ...wallMat },
      },
      preferredColorId,
    );
    const w2 = createDefaultCabinet(
      'wall',
      800,
      {
        name: 'Top Cupboard Mid',
        width: 900,
        elevation: 1440,
        height: 720,
        materials: { ...wallMat },
      },
      preferredColorId,
    );
    const w3 = createDefaultCabinet(
      'wall',
      1700,
      {
        name: 'Top Cupboard Right',
        width: 800,
        elevation: 1440,
        height: 720,
        materials: { ...wallMat },
      },
      preferredColorId,
    );
    return {
      id,
      name: 'Kitchen Base & Wall Run',
      wallWidth: 3200,
      wallHeight: 2480,
      roomDepth: 2400,
      backWall: false,
      leftWall: false,
      rightWall: false,
      wallColor: '#EDEAE3',
      cabinets: [c1, c2, c3, c4, w1, w2, w3],
    };
  }

  return {
    id,
    name: 'New Wall Run',
    wallWidth: 3000,
    wallHeight: 2450,
    roomDepth: 2200,
    backWall: false,
    leftWall: false,
    rightWall: false,
    wallColor: '#EDEAE3',
    cabinets: [createDefaultCabinet('base', 0, {}, preferredColorId)],
  };
}

export function createInitialProject(): Project {
  const wardrobeRun = createTemplateRun('wardrobe_4door');
  const kitchenRun = createTemplateRun('kitchen_base_wall');
  return {
    id: 'proj-default-1',
    name: 'Sandton Residence Joinery',
    clientName: 'Thabo & Lerato Mokoena',
    clientPhone: '',
    clientEmail: '',
    projectLocation: 'Sandton, Johannesburg',
    preferredBoardColorId: 'pgb-white',
    notes: 'Main bedroom built-in wardrobe in Bellavista / White + Kitchen remodel in Rioverde / White.',
    updatedAt: new Date().toISOString(),
    runs: [wardrobeRun, kitchenRun],
    activeRunId: wardrobeRun.id,
    sheetSettings: { ...DEFAULT_SHEET_SETTINGS },
    costing: { ...DEFAULT_COSTING_SETTINGS },
    doorSizingStandard: 'edge1_side2',
  };
}

export function normalizeProjectDoorSizing(project: Project): Project {
  if (project.doorSizingStandard === 'edge1_side2' || project.doorSizingStandard === 'custom') {
    return project;
  }
  const fromTempEdge2 = project.doorSizingStandard === 'edge2_gap2';
  return {
    ...project,
    doorSizingStandard: 'edge1_side2',
    runs: (project.runs ?? []).map((r) => ({
      ...r,
      cabinets: (r.cabinets ?? []).map((cab) => ({
        ...cab,
        doorGap: cab.doorGap === 3 || cab.doorGap === undefined ? 2 : cab.doorGap,
        materials: {
          ...cab.materials,
          doorEdgingThickness:
            cab.materials?.doorEdgingThickness === undefined ||
            (fromTempEdge2 && cab.materials?.doorEdgingThickness === 2)
              ? 1
              : cab.materials.doorEdgingThickness,
        },
      })),
    })),
  };
}
