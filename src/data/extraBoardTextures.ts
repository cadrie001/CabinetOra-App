import type { MelamineColor } from '../types';

// User-supplied surface scans: original JPEG pixels, original catalogue codes.
// Each image shows directional grain. Physical scale is an illustrative default,
// not manufacturer-verified; width is derived from the image aspect ratio.
export interface UploadedBoardTexture {
  id: string;
  name: string;
  code: string;
  hex: string;
  width: number;
  height: number;
  url: string;
}

const textures: UploadedBoardTexture[] = [
  {
    "id": "co-texture-a303",
    "name": "Kayin",
    "code": "A303",
    "hex": "#c89968",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a303.jpg"
  },
  {
    "id": "co-texture-a306",
    "name": "Kayin",
    "code": "A306",
    "hex": "#eab577",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a306.jpg"
  },
  {
    "id": "co-texture-a308",
    "name": "Armut",
    "code": "A308",
    "hex": "#b86e2f",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a308.jpg"
  },
  {
    "id": "co-texture-a315",
    "name": "Maun",
    "code": "A315",
    "hex": "#532016",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a315.jpg"
  },
  {
    "id": "co-texture-a316",
    "name": "Wenge",
    "code": "A316",
    "hex": "#30241e",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a316.jpg"
  },
  {
    "id": "co-texture-a318",
    "name": "Nostalji",
    "code": "A318",
    "hex": "#7c4925",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a318.jpg"
  },
  {
    "id": "co-texture-a319",
    "name": "Akca Agac",
    "code": "A319",
    "hex": "#e5d3b0",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a319.jpg"
  },
  {
    "id": "co-texture-a332",
    "name": "Koyu Kiraz",
    "code": "A332",
    "hex": "#d94907",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a332.jpg"
  },
  {
    "id": "co-texture-a333",
    "name": "Bergama",
    "code": "A333",
    "hex": "#72441b",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a333.jpg"
  },
  {
    "id": "co-texture-a338",
    "name": "Venedik Cevizi",
    "code": "A338",
    "hex": "#7a471d",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a338.jpg"
  },
  {
    "id": "co-texture-a339",
    "name": "Yenice Mese",
    "code": "A339",
    "hex": "#cbac8c",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a339.jpg"
  },
  {
    "id": "co-texture-a348",
    "name": "Ihlara",
    "code": "A348",
    "hex": "#ecdac7",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a348.jpg"
  },
  {
    "id": "co-texture-a351",
    "name": "Hus",
    "code": "A351",
    "hex": "#7a381a",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a351.jpg"
  },
  {
    "id": "co-texture-a353",
    "name": "Teak",
    "code": "A353",
    "hex": "#94673a",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a353.jpg"
  },
  {
    "id": "co-texture-a354",
    "name": "Bosfor",
    "code": "A354",
    "hex": "#31302b",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a354.jpg"
  },
  {
    "id": "co-texture-a356",
    "name": "Zebrano",
    "code": "A356",
    "hex": "#32291e",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a356.jpg"
  },
  {
    "id": "co-texture-a357",
    "name": "Ladin",
    "code": "A357",
    "hex": "#e4d8c8",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a357.jpg"
  },
  {
    "id": "co-texture-a362",
    "name": "Afrika Cevizi",
    "code": "A362",
    "hex": "#b27c35",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a362.jpg"
  },
  {
    "id": "co-texture-a363",
    "name": "Duman Mese",
    "code": "A363",
    "hex": "#6b523d",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a363.jpg"
  },
  {
    "id": "co-texture-a364",
    "name": "Marbella Kiraz",
    "code": "A364",
    "hex": "#a8845e",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a364.jpg"
  },
  {
    "id": "co-texture-a366",
    "name": "Abanoz",
    "code": "A366",
    "hex": "#382015",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a366.jpg"
  },
  {
    "id": "co-texture-a369",
    "name": "Napolyon Kirazi",
    "code": "A369",
    "hex": "#873d1e",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a369.jpg"
  },
  {
    "id": "co-texture-a373",
    "name": "Latin Ceviz",
    "code": "A373",
    "hex": "#50331d",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a373.jpg"
  },
  {
    "id": "co-texture-a377",
    "name": "Elma",
    "code": "A377",
    "hex": "#72462d",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a377.jpg"
  },
  {
    "id": "co-texture-a378",
    "name": "Anadolu Cevizi",
    "code": "A378",
    "hex": "#72523a",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a378.jpg"
  },
  {
    "id": "co-texture-a379",
    "name": "Bambu",
    "code": "A379",
    "hex": "#af784a",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a379.jpg"
  },
  {
    "id": "co-texture-a380",
    "name": "Samba",
    "code": "A380",
    "hex": "#a98160",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a380.jpg"
  },
  {
    "id": "co-texture-a384",
    "name": "Metalik Ceviz",
    "code": "A384",
    "hex": "#5c3c21",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a384.jpg"
  },
  {
    "id": "co-texture-a385",
    "name": "Beyaz Erik",
    "code": "A385",
    "hex": "#e6d3c1",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a385.jpg"
  },
  {
    "id": "co-texture-a387",
    "name": "Milas",
    "code": "A387",
    "hex": "#784f2d",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a387.jpg"
  },
  {
    "id": "co-texture-a389",
    "name": "Ak Mese",
    "code": "A389",
    "hex": "#e3c6ae",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a389.jpg"
  },
  {
    "id": "co-texture-a393",
    "name": "Dogal Hus",
    "code": "A393",
    "hex": "#eedfd1",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a393.jpg"
  },
  {
    "id": "co-texture-a394",
    "name": "Acik Zebrano",
    "code": "A394",
    "hex": "#c5ae92",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a394.jpg"
  },
  {
    "id": "co-texture-a395",
    "name": "Cordoba",
    "code": "A395",
    "hex": "#a69483",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a395.jpg"
  },
  {
    "id": "co-texture-a396",
    "name": "Carmen",
    "code": "A396",
    "hex": "#dac3b0",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a396.jpg"
  },
  {
    "id": "co-texture-a397",
    "name": "Atlantis",
    "code": "A397",
    "hex": "#52412e",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a397.jpg"
  },
  {
    "id": "co-texture-a398",
    "name": "Italyan Ceviz",
    "code": "A398",
    "hex": "#836951",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a398.jpg"
  },
  {
    "id": "co-texture-a401",
    "name": "Beyaz Alpi",
    "code": "A401",
    "hex": "#e9ddcc",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a401.jpg"
  },
  {
    "id": "co-texture-a402",
    "name": "Naturel Mese",
    "code": "A402",
    "hex": "#bfad91",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a402.jpg"
  },
  {
    "id": "co-texture-a405",
    "name": "Palisander",
    "code": "A405",
    "hex": "#5e3515",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a405.jpg"
  },
  {
    "id": "co-texture-a406",
    "name": "Milano",
    "code": "A406",
    "hex": "#704e29",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a406.jpg"
  },
  {
    "id": "co-texture-a410",
    "name": "Venezia",
    "code": "A410",
    "hex": "#826e55",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a410.jpg"
  },
  {
    "id": "co-texture-a411",
    "name": "Karya",
    "code": "A411",
    "hex": "#a7957f",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a411.jpg"
  },
  {
    "id": "co-texture-a412",
    "name": "Arkadya",
    "code": "A412",
    "hex": "#8b755b",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a412.jpg"
  },
  {
    "id": "co-texture-a414",
    "name": "Antarasit Mese",
    "code": "A414",
    "hex": "#625e57",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a414.jpg"
  },
  {
    "id": "co-texture-a415",
    "name": "Bianco",
    "code": "A415",
    "hex": "#efede1",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a415.jpg"
  },
  {
    "id": "co-texture-a416",
    "name": "Neveda",
    "code": "A416",
    "hex": "#61432b",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a416.jpg"
  },
  {
    "id": "co-texture-a417",
    "name": "Havana",
    "code": "A417",
    "hex": "#7c6b59",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a417.jpg"
  },
  {
    "id": "co-texture-a418",
    "name": "Acik Safir",
    "code": "A418",
    "hex": "#8a7768",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a418.jpg"
  },
  {
    "id": "co-texture-a419",
    "name": "Koyu Safir",
    "code": "A419",
    "hex": "#554638",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a419.jpg"
  },
  {
    "id": "co-texture-a420",
    "name": "Sahara",
    "code": "A420",
    "hex": "#7d6047",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a420.jpg"
  },
  {
    "id": "co-texture-a423",
    "name": "Sanremo",
    "code": "A423",
    "hex": "#846448",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a423.jpg"
  },
  {
    "id": "co-texture-a424",
    "name": "Lefkas Mese",
    "code": "A424",
    "hex": "#cdb38f",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a424.jpg"
  },
  {
    "id": "co-texture-a426",
    "name": "Pasifik Ceviz",
    "code": "A426",
    "hex": "#836246",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a426.jpg"
  },
  {
    "id": "co-texture-a427",
    "name": "Barok",
    "code": "A427",
    "hex": "#694327",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a427.jpg"
  },
  {
    "id": "co-texture-a428",
    "name": "Antik Beyaz",
    "code": "A428",
    "hex": "#e5e1da",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a428.jpg"
  },
  {
    "id": "co-texture-a429",
    "name": "Etna",
    "code": "A429",
    "hex": "#ae9e94",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a429.jpg"
  },
  {
    "id": "co-texture-a430",
    "name": "Siena",
    "code": "A430",
    "hex": "#a18775",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a430.jpg"
  },
  {
    "id": "co-texture-a431",
    "name": "Monza",
    "code": "A431",
    "hex": "#645a53",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a431.jpg"
  },
  {
    "id": "co-texture-a432",
    "name": "Panama",
    "code": "A432",
    "hex": "#8b6b55",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a432.jpg"
  },
  {
    "id": "co-texture-a433",
    "name": "Evora",
    "code": "A433",
    "hex": "#72553d",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a433.jpg"
  },
  {
    "id": "co-texture-a434",
    "name": "Toronto",
    "code": "A434",
    "hex": "#ccbfb4",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a434.jpg"
  },
  {
    "id": "co-texture-a435",
    "name": "Florida",
    "code": "A435",
    "hex": "#786e64",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a435.jpg"
  },
  {
    "id": "co-texture-a436",
    "name": "Montana",
    "code": "A436",
    "hex": "#916542",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a436.jpg"
  },
  {
    "id": "co-texture-a437",
    "name": "Nebraska",
    "code": "A437",
    "hex": "#67564a",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a437.jpg"
  },
  {
    "id": "co-texture-a438",
    "name": "Salvador",
    "code": "A438",
    "hex": "#754f2a",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a438.jpg"
  },
  {
    "id": "co-texture-a439",
    "name": "Ibiza",
    "code": "A439",
    "hex": "#f5f1e4",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a439.jpg"
  },
  {
    "id": "co-texture-a440",
    "name": "Pera",
    "code": "A440",
    "hex": "#92734b",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a440.jpg"
  },
  {
    "id": "co-texture-a441",
    "name": "Flora",
    "code": "A441",
    "hex": "#c5ab92",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a441.jpg"
  },
  {
    "id": "co-texture-a442",
    "name": "Malta",
    "code": "A442",
    "hex": "#a18d7a",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a442.jpg"
  },
  {
    "id": "co-texture-a444",
    "name": "Colombia",
    "code": "A444",
    "hex": "#6a4c38",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a444.jpg"
  },
  {
    "id": "co-texture-a445",
    "name": "Merkur",
    "code": "A445",
    "hex": "#765a4b",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a445.jpg"
  },
  {
    "id": "co-texture-a446",
    "name": "Venus",
    "code": "A446",
    "hex": "#767368",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a446.jpg"
  },
  {
    "id": "co-texture-a447",
    "name": "Samara",
    "code": "A447",
    "hex": "#aaa395",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a447.jpg"
  },
  {
    "id": "co-texture-a448",
    "name": "Odesa",
    "code": "A448",
    "hex": "#998879",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a448.jpg"
  },
  {
    "id": "co-texture-a449",
    "name": "Nepal",
    "code": "A449",
    "hex": "#92826d",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a449.jpg"
  },
  {
    "id": "co-texture-a450",
    "name": "Dakota",
    "code": "A450",
    "hex": "#886d64",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a450.jpg"
  },
  {
    "id": "co-texture-a452",
    "name": "Inegol",
    "code": "A452",
    "hex": "#674135",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a452.jpg"
  },
  {
    "id": "co-texture-a453",
    "name": "Iznik",
    "code": "A453",
    "hex": "#6a412b",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a453.jpg"
  },
  {
    "id": "co-texture-a454",
    "name": "Sogut",
    "code": "A454",
    "hex": "#8c6456",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a454.jpg"
  },
  {
    "id": "co-texture-a455",
    "name": "Garda",
    "code": "A455",
    "hex": "#816254",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a455.jpg"
  },
  {
    "id": "co-texture-a456",
    "name": "Urgup",
    "code": "A456",
    "hex": "#7b5937",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a456.jpg"
  },
  {
    "id": "co-texture-a457",
    "name": "Rio",
    "code": "A457",
    "hex": "#613e1b",
    "width": 500,
    "height": 500,
    "url": "/textures/board-finishes/a457.jpg"
  },
  {
    "id": "co-texture-a530",
    "name": "Cadorna",
    "code": "A530",
    "hex": "#ad7b59",
    "width": 1200,
    "height": 709,
    "url": "/textures/board-finishes/a530.jpg"
  },
  {
    "id": "co-texture-a531",
    "name": "Torino",
    "code": "A531",
    "hex": "#79553b",
    "width": 383,
    "height": 800,
    "url": "/textures/board-finishes/a531.jpg"
  },
  {
    "id": "co-texture-a534",
    "name": "Nagano Mese",
    "code": "A534",
    "hex": "#866d4f",
    "width": 300,
    "height": 625,
    "url": "/textures/board-finishes/a534.jpg"
  },
  {
    "id": "co-texture-a809",
    "name": "Akasya",
    "code": "A809",
    "hex": "#e0cbb8",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a809.jpg"
  },
  {
    "id": "co-texture-a847",
    "name": "Alaska",
    "code": "A847",
    "hex": "#ab9077",
    "width": 400,
    "height": 699,
    "url": "/textures/board-finishes/a847.jpg"
  }
];

const byId = new Map(textures.map((texture) => [texture.id, texture]));
export function getUploadedBoardTexture(id: string): UploadedBoardTexture | undefined {
  return byId.get(id);
}

export const UPLOADED_BOARD_COLORS: MelamineColor[] = textures.map((texture) => ({
  id: texture.id,
  name: texture.name,
  code: texture.code,
  hex: texture.hex,
  finish: 'Unknown',
  category: 'Woodgrain',
  isWoodgrain: true,
  ranges: ['Uploaded Textures'],
}));

export function withUploadedBoardTextures(colors: MelamineColor[]): MelamineColor[] {
  return [...colors.filter((color) => !byId.has(color.id)), ...UPLOADED_BOARD_COLORS];
}

// Rendering-only grain projection. The board images are vertical-grained.
// Sample dimensions are illustrative, not manufacturer-certified physical repeats.
// A single pixels-per-metre factor preserves each image's native aspect ratio.
export type BoardGrainScale = 'fine' | 'natural' | 'large';
export type GrainAxis = 0 | 1 | 2; // local X, Y, Z
export type GrainVec3 = [number, number, number];
export type BoardTextureSize = { width: number; height: number };
export const BOARD_GRAIN_TEXELS_PER_METRE = 700;
const SCALE_FACTOR: Record<BoardGrainScale, number> = {
  fine: 0.7, natural: 1, large: 1.5,
};

export function dominantAxis(vector: GrainVec3): GrainAxis {
  const x = Math.abs(vector[0]), y = Math.abs(vector[1]), z = Math.abs(vector[2]);
  return x >= y && x >= z ? 0 : y >= z ? 1 : 2;
}

// Use the physically thinnest dimension to identify the broad faces.
// Equal-size edge cases use the panel's inferred orientation as a tie-break.
export function boardBroadNormal(dimensions: GrainVec3, preferred: GrainAxis): GrainAxis {
  const min = Math.min(...dimensions);
  if (Math.abs(dimensions[preferred] - min) < 1e-6) return preferred;
  return dimensions[0] === min ? 0 : dimensions[1] === min ? 1 : 2;
}

export function boardPanelGrainAxis(
  dimensions: GrainVec3,
  preferredNormal: GrainAxis,
  grain: 'lengthwise' | 'cross' | 'none',
  swapWL = false,
): GrainAxis {
  const normal = boardBroadNormal(dimensions, preferredNormal);
  // For broad XZ planes L is X; for broad XY and ZY planes L is Y.
  const length: GrainAxis = normal === 1 ? 0 : 1;
  const width: GrainAxis = normal === 0 ? 2 : normal === 1 ? 2 : 0;
  if (grain === 'none') return dimensions[length] >= dimensions[width] ? length : width;
  return ((grain === 'cross') !== swapWL) ? width : length;
}

export function stableBoardPhase(cabinetId: string): [number, number] {
  let a = 2166136261, b = 0x6d2b79f5;
  for (let i = 0; i < cabinetId.length; i++) {
    a = Math.imul(a ^ cabinetId.charCodeAt(i), 16777619);
    b = Math.imul(b ^ cabinetId.charCodeAt(i), 1597334677);
  }
  return [(a >>> 0) / 4294967296, (b >>> 0) / 4294967296];
}

export function boardGrainUV(
  texture: BoardTextureSize,
  pointM: GrainVec3,
  faceNormal: GrainAxis,
  panelGrain: GrainAxis,
  dimensions: GrainVec3,
  scale: BoardGrainScale = 'natural',
  phase: [number, number] = [0, 0],
): [number, number] {
  const axes = ([0, 1, 2] as GrainAxis[]).filter((axis) => axis !== faceNormal);
  // A narrow cut edge whose normal points along the grain uses its longer axis.
  const grainAxis = panelGrain === faceNormal
    ? (dimensions[axes[0]] >= dimensions[axes[1]] ? axes[0] : axes[1])
    : panelGrain;
  const acrossAxis = axes[0] === grainAxis ? axes[1] : axes[0];
  const pixelsPerMetre = BOARD_GRAIN_TEXELS_PER_METRE / SCALE_FACTOR[scale];
  // Source U is across the wood fibres, source V is along them.
  // Coordinates are physical distances, not panel-normalized UVs.
  return [
    phase[0] + pointM[acrossAxis] * pixelsPerMetre / texture.width,
    phase[1] + pointM[grainAxis] * pixelsPerMetre / texture.height,
  ];
}
