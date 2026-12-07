import * as THREE from 'three';
import { WorktopMaterial, WorktopPattern, WorktopProfile } from '../types';

export const WORKTOP_PATTERNS: WorktopPattern[] = [
  // Authentic PG Bison Formica® LifeSeal® Worktops (27 decors from attached PG Bison Formica LifeSeal Worktops palette)
  // --- Woodgrains ---
  {
    id: 'pgb-fls-lnh',
    material: 'formica',
    name: 'Lannach',
    code: 'PGB-LNH',
    hex: '#C8A97E',
    accentHex: '#94744B',
    finish: 'Textured',
    style: 'woodgrain',
    category: 'Woodgrains',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-tor',
    material: 'formica',
    name: 'Torra',
    code: 'PGB-TOR',
    hex: '#9C8068',
    accentHex: '#6E5541',
    finish: 'Lifeseal',
    style: 'woodgrain',
    category: 'Woodgrains',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-sax',
    material: 'formica',
    name: 'Saxon Oak',
    code: 'PGB-SAX',
    hex: '#B89B72',
    accentHex: '#876B46',
    finish: 'Lifeseal',
    style: 'woodgrain',
    category: 'Woodgrains',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-mar',
    material: 'formica',
    name: 'Martinique',
    code: 'PGB-MAR',
    hex: '#7A5C45',
    accentHex: '#4F3827',
    finish: 'Lifeseal',
    style: 'woodgrain',
    category: 'Woodgrains',
    range: 'Formica Lifeseal Worktops',
  },

  // --- Stones & Structure ---
  {
    id: 'pgb-fls-lnk',
    material: 'formica',
    name: 'Laniakea',
    code: 'PGB-LNK',
    hex: '#8E8C88',
    accentHex: '#5F5D59',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-far',
    material: 'formica',
    name: 'Faroe',
    code: 'PGB-FAR',
    hex: '#E4DCCB',
    accentHex: '#B6A891',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-oli',
    material: 'formica',
    name: 'Oliana',
    code: 'PGB-OLI',
    hex: '#EDEBE6',
    accentHex: '#B7B1A7',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-ela',
    material: 'formica',
    name: 'Elara',
    code: 'PGB-ELA',
    hex: '#6B5242',
    accentHex: '#443227',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-mer',
    material: 'formica',
    name: 'Meribel',
    code: 'PGB-MER',
    hex: '#E8E6E1',
    accentHex: '#AEABA3',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-pan',
    material: 'formica',
    name: 'Pantanal',
    code: 'PGB-PAN',
    hex: '#3F5A4B',
    accentHex: '#B7AA8F',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-brl',
    material: 'formica',
    name: 'Brooklyn Loft',
    code: 'PGB-BRL',
    hex: '#8A8985',
    accentHex: '#5D5C58',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-mal',
    material: 'formica',
    name: 'Malbacco',
    code: 'PGB-MAL',
    hex: '#D8CDB8',
    accentHex: '#A2937A',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-kri',
    material: 'formica',
    name: 'Kristall',
    code: 'PGB-KRI',
    hex: '#D9D7D2',
    accentHex: '#9E9B94',
    finish: 'Lifeseal',
    style: 'speckle',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-cat',
    material: 'formica',
    name: 'Catalan',
    code: 'PGB-CAT',
    hex: '#A89F94',
    accentHex: '#7A7167',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-ant',
    material: 'formica',
    name: 'Antares',
    code: 'PGB-ANT',
    hex: '#4A4A4C',
    accentHex: '#78787C',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-veb',
    material: 'formica',
    name: 'Vento Blu',
    code: 'PGB-VEB',
    hex: '#4C6478',
    accentHex: '#2E4050',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-mor',
    material: 'formica',
    name: 'Moreno',
    code: 'PGB-MOR',
    hex: '#5A4A40',
    accentHex: '#3B2F28',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-aka',
    material: 'formica',
    name: 'Akashi',
    code: 'PGB-AKA',
    hex: '#BDB8B0',
    accentHex: '#8C877E',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-vol',
    material: 'formica',
    name: 'Volans',
    code: 'PGB-VOL',
    hex: '#76736F',
    accentHex: '#4E4B47',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-cas',
    material: 'formica',
    name: 'Cassiopeia',
    code: 'PGB-CAS',
    hex: '#2F2F31',
    accentHex: '#636368',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-tuc',
    material: 'formica',
    name: 'Tucana',
    code: 'PGB-TUC',
    hex: '#9A968F',
    accentHex: '#6B6760',
    finish: 'Lifeseal',
    style: 'marble',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-com',
    material: 'formica',
    name: 'Comet Granite',
    code: 'PGB-COM',
    hex: '#55545A',
    accentHex: '#A7A6AC',
    finish: 'Lifeseal',
    style: 'speckle',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-bls',
    material: 'formica',
    name: 'Black Slate',
    code: 'PGB-BLS',
    hex: '#2B2B2D',
    accentHex: '#47474A',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-aqu',
    material: 'formica',
    name: 'Aquila',
    code: 'PGB-AQU',
    hex: '#6F6B66',
    accentHex: '#4A4743',
    finish: 'Lifeseal',
    style: 'slate',
    category: 'Stones & Structure',
    range: 'Formica Lifeseal Worktops',
  },

  // --- Solid Colours ---
  {
    id: 'pgb-fls-whi',
    material: 'formica',
    name: 'White',
    code: 'PGB-WHI',
    hex: '#F4F4F2',
    accentHex: '#DCDCD8',
    finish: 'Lifeseal',
    style: 'solid',
    category: 'Solid Colours',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-dun',
    material: 'formica',
    name: 'Dunblane Grey',
    code: 'PGB-DUN',
    hex: '#8C8E90',
    accentHex: '#6B6D70',
    finish: 'Lifeseal',
    style: 'solid',
    category: 'Solid Colours',
    range: 'Formica Lifeseal Worktops',
  },
  {
    id: 'pgb-fls-blk',
    material: 'formica',
    name: 'Black',
    code: 'PGB-BLK',
    hex: '#1C1C1E',
    accentHex: '#333336',
    finish: 'Lifeseal',
    style: 'solid',
    category: 'Solid Colours',
    range: 'Formica Lifeseal Worktops',
  },

  // South African Granite Slabs
  {
    id: 'granite-rustenburg',
    material: 'granite',
    name: 'Rustenburg Grey (Impala)',
    code: 'GRN-RST',
    hex: '#56595C',
    accentHex: '#2C2E30',
    finish: 'Polished',
    style: 'speckle',
    category: 'SA Natural Granite',
  },
  {
    id: 'granite-nero-zimbabwe',
    material: 'granite',
    name: 'Nero Zimbabwe',
    code: 'GRN-NZW',
    hex: '#1D1E20',
    accentHex: '#3A3D42',
    finish: 'Honed',
    style: 'speckle',
    category: 'SA Natural Granite',
  },
  {
    id: 'granite-black-pearl',
    material: 'granite',
    name: 'Black Pearl',
    code: 'GRN-BPR',
    hex: '#2B2D32',
    accentHex: '#7A808A',
    finish: 'Polished',
    style: 'speckle',
    category: 'SA Natural Granite',
  },
  {
    id: 'granite-bianco-romano',
    material: 'granite',
    name: 'Bianco Romano',
    code: 'GRN-BRC',
    hex: '#DFDDD8',
    accentHex: '#6F6A66',
    finish: 'Polished',
    style: 'speckle',
    category: 'SA Natural Granite',
  },
  {
    id: 'granite-african-red',
    material: 'granite',
    name: 'African Red',
    code: 'GRN-AFR',
    hex: '#6E352C',
    accentHex: '#291715',
    finish: 'Polished',
    style: 'speckle',
    category: 'SA Natural Granite',
  },
  {
    id: 'granite-verde-ubatuba',
    material: 'granite',
    name: 'Verde Ubatuba',
    code: 'GRN-VUB',
    hex: '#2A3B31',
    accentHex: '#526A58',
    finish: 'Polished',
    style: 'speckle',
    category: 'SA Natural Granite',
  },

  // Engineered Quartz Slabs (Authentic Caesarstone & Eezi Quartz SA ranges)
  {
    id: 'quartz-pure-white',
    material: 'quartz',
    name: 'Pure White (1141)',
    code: 'CS-1141',
    hex: '#F5F5F2',
    accentHex: '#E3E3DE',
    finish: 'Polished',
    style: 'solid',
    category: 'Caesarstone · Solid',
  },
  {
    id: 'quartz-frosty-carrina',
    material: 'quartz',
    name: 'Frosty Carrina (5141)',
    code: 'CS-5141',
    hex: '#F2EFE9',
    accentHex: '#CFC8BC',
    finish: 'Polished',
    style: 'marble',
    category: 'Caesarstone · Veined',
  },
  {
    id: 'quartz-empira-white',
    material: 'quartz',
    name: 'Empira White (5151)',
    code: 'CS-5151',
    hex: '#EFECE6',
    accentHex: '#8C8E91',
    finish: 'Polished',
    style: 'marble',
    category: 'Caesarstone · Veined',
  },
  {
    id: 'quartz-calacatta-gold',
    material: 'quartz',
    name: 'Calacatta Gold / Nuvo',
    code: 'CS-5131',
    hex: '#F3EFE7',
    accentHex: '#B89862',
    finish: 'Polished',
    style: 'marble',
    category: 'Caesarstone · Veined',
  },
  {
    id: 'quartz-statuario',
    material: 'quartz',
    name: 'Bianco Statuario',
    code: 'EZ-STAT',
    hex: '#ECEEEF',
    accentHex: '#7D838D',
    finish: 'Polished',
    style: 'marble',
    category: 'Eezi Quartz · Veined',
  },
  {
    id: 'quartz-white-attica',
    material: 'quartz',
    name: 'White Attica (5143)',
    code: 'CS-5143',
    hex: '#EFEFED',
    accentHex: '#484C54',
    finish: 'Polished',
    style: 'marble',
    category: 'Caesarstone · Bold Vein',
  },
  {
    id: 'quartz-bianco-drift',
    material: 'quartz',
    name: 'Bianco Drift (6131)',
    code: 'CS-6131',
    hex: '#DDD6CB',
    accentHex: '#9E9180',
    finish: 'Polished',
    style: 'marble',
    category: 'Caesarstone · Veined',
  },
  {
    id: 'quartz-sahara-cream',
    material: 'quartz',
    name: 'Sahara Cream / Shimmer',
    code: 'EZ-SAH',
    hex: '#D4C5AE',
    accentHex: '#A69378',
    finish: 'Polished',
    style: 'speckle',
    category: 'Eezi Quartz · Warm',
  },
  {
    id: 'quartz-noble-grey',
    material: 'quartz',
    name: 'Noble Grey (5211)',
    code: 'CS-5211',
    hex: '#A7A9AC',
    accentHex: '#73767B',
    finish: 'Polished',
    style: 'marble',
    category: 'Caesarstone · Grey',
  },
  {
    id: 'quartz-urban-concrete',
    material: 'quartz',
    name: 'Rugged Concrete (4033)',
    code: 'CS-4033',
    hex: '#8E8F8C',
    accentHex: '#626360',
    finish: 'Matt',
    style: 'slate',
    category: 'Caesarstone · Industrial',
  },
  {
    id: 'quartz-thunder-grey',
    material: 'quartz',
    name: 'Thunder Grey',
    code: 'EZ-THG',
    hex: '#66696D',
    accentHex: '#45484C',
    finish: 'Polished',
    style: 'slate',
    category: 'Eezi Quartz · Grey',
  },
  {
    id: 'quartz-pietra-grey',
    material: 'quartz',
    name: 'Pietra Grey (5003)',
    code: 'CS-5003',
    hex: '#4A4B4E',
    accentHex: '#EAECEF',
    finish: 'Polished',
    style: 'marble',
    category: 'Caesarstone · Dark Vein',
  },
  {
    id: 'quartz-raven',
    material: 'quartz',
    name: 'Raven (4120)',
    code: 'CS-4120',
    hex: '#3B3D40',
    accentHex: '#202225',
    finish: 'Honed',
    style: 'speckle',
    category: 'Caesarstone · Dark',
  },
  {
    id: 'quartz-nero-marquina',
    material: 'quartz',
    name: 'Nero Venato / Marquina',
    code: 'CS-5100',
    hex: '#1F2023',
    accentHex: '#EBEBE6',
    finish: 'Polished',
    style: 'marble',
    category: 'Caesarstone · Dark Vein',
  },
  {
    id: 'quartz-jet-black',
    material: 'quartz',
    name: 'Jet Black (3100)',
    code: 'CS-3100',
    hex: '#191A1C',
    accentHex: '#34363A',
    finish: 'Polished',
    style: 'solid',
    category: 'Caesarstone · Solid',
  },
];

const LEGACY_WORKTOP_ID_MAP: Record<string, string> = {
  'formica-kristall': 'pgb-fls-kri',
  'formica-cassiopeia': 'pgb-fls-cas',
  'formica-oliana': 'pgb-fls-oli',
  'formica-rosetta': 'pgb-fls-cat',
  'formica-tucana': 'pgb-fls-tuc',
  'formica-aquila': 'pgb-fls-aqu',
  'formica-black-slate': 'pgb-fls-bls',
  'formica-raven-slate': 'pgb-fls-ant',
  'formica-dunblane-grey': 'pgb-fls-dun',
  'formica-brooklyn-loft': 'pgb-fls-brl',
  'formica-pantanal': 'pgb-fls-pan',
  'formica-mocha-granite': 'pgb-fls-mor',
  'formica-saxon-oak': 'pgb-fls-sax',
  'formica-downtown': 'pgb-fls-tor',
  'formica-woodland-fusion': 'pgb-fls-lnh',
  'formica-malbacco': 'pgb-fls-mal',
};

export const FORMICA_PROFILES: { id: WorktopProfile; label: string; thickness: number }[] = [
  { id: 'squareline_22', label: 'LifeSeal 22mm Tight-Radius Squareline', thickness: 22 },
  { id: 'bullnose_32', label: 'LifeSeal 32mm Postform Bullnose', thickness: 32 },
];

export const STONE_PROFILES: { id: WorktopProfile; label: string; thickness: number }[] = [
  { id: 'pencil_20', label: '20mm Pencil / Arris Edge Slab', thickness: 20 },
  { id: 'bullnose_30', label: '30mm Half-Bullnose Slab', thickness: 30 },
  { id: 'mitred_40', label: '40mm Mitred Waterfall Apron', thickness: 40 },
];

export function getDefaultPatternForWorktop(material: WorktopMaterial): WorktopPattern {
  return (
    WORKTOP_PATTERNS.find((p) => p.material === material) ??
    WORKTOP_PATTERNS[0]
  );
}

export function getWorktopPattern(patternId?: string): WorktopPattern {
  const mapped = patternId ? LEGACY_WORKTOP_ID_MAP[patternId] ?? patternId : undefined;
  return (
    WORKTOP_PATTERNS.find((p) => p.id === patternId) ??
    WORKTOP_PATTERNS.find((p) => p.id === mapped) ??
    WORKTOP_PATTERNS[0]
  );
}

export function getWorktopProfileLabel(profile?: WorktopProfile): string {
  const all = [...FORMICA_PROFILES, ...STONE_PROFILES];
  return all.find((p) => p.id === profile)?.label ?? '22mm Squareline';
}

export function createWorktopTexture(
  pattern: WorktopPattern,
  maxAniso = 4,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = pattern.hex;
  ctx.fillRect(0, 0, 512, 512);

  if (pattern.style === 'marble') {
    ctx.lineCap = 'round';
    for (let v = 0; v < 16; v++) {
      ctx.strokeStyle = pattern.accentHex;
      ctx.globalAlpha = 0.16 + (v % 4) * 0.08;
      ctx.lineWidth = v % 3 === 0 ? 3.1 : 1.2;
      ctx.beginPath();
      let x = (v * 67) % 512;
      let y = 0;
      ctx.moveTo(x, y);
      for (let step = 1; step <= 8; step++) {
        x += Math.sin(v * 1.9 + step * 1.3) * 44;
        y = (step / 8) * 512;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (pattern.style === 'speckle') {
    let seed = 1337 + pattern.name.length * 91;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 2400; i++) {
      const px = rand() * 512;
      const py = rand() * 512;
      const sz = 1 + rand() * 3.2;
      ctx.fillStyle = i % 3 === 0 ? pattern.accentHex : i % 5 === 0 ? '#ffffff' : '#18181b';
      ctx.globalAlpha = 0.14 + rand() * 0.34;
      ctx.fillRect(px, py, sz, sz);
    }
    ctx.globalAlpha = 1;
  } else if (pattern.style === 'slate') {
    for (let i = 0; i < 160; i++) {
      const rx = (i * 83) % 512;
      const ry = (i * 139) % 512;
      ctx.fillStyle = i % 2 === 0 ? pattern.accentHex : '#ffffff';
      ctx.globalAlpha = 0.06;
      ctx.beginPath();
      ctx.ellipse(rx, ry, 28 + (i % 24), 14 + (i % 12), (i % 5) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (pattern.style === 'woodgrain') {
    for (let i = 0; i < 95; i++) {
      const y = (i / 95) * 512;
      ctx.strokeStyle = pattern.accentHex;
      ctx.globalAlpha = 0.1 + ((i * 7) % 5) * 0.035;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(
        170,
        y + Math.sin(i * 0.5) * 6,
        340,
        y + Math.cos(i * 0.3) * 6,
        512,
        y,
      );
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}
