import { HandleColor, WallPaintSwatch } from '../types';

export interface HandleColorOption {
  id: HandleColor;
  label: string;
  hex: string;
  metalness: number;
  roughness: number;
}

export const HANDLE_COLOR_OPTIONS: HandleColorOption[] = [
  { id: 'chrome', label: 'Polished Chrome', hex: '#D4D8DE', metalness: 0.92, roughness: 0.16 },
  { id: 'brushed_nickel', label: 'Brushed Nickel', hex: '#A9ADB3', metalness: 0.85, roughness: 0.34 },
  { id: 'matte_black', label: 'Matte Black', hex: '#222428', metalness: 0.35, roughness: 0.55 },
  { id: 'brass_gold', label: 'Brushed Gold', hex: '#C8A252', metalness: 0.86, roughness: 0.28 },
  { id: 'bronze', label: 'Oil Bronze', hex: '#6B5240', metalness: 0.72, roughness: 0.42 },
  { id: 'white', label: 'Matte White', hex: '#F3F4F6', metalness: 0.15, roughness: 0.48 },
];

export function getHandleColorOption(color?: HandleColor): HandleColorOption {
  return (
    HANDLE_COLOR_OPTIONS.find((c) => c.id === color) ?? HANDLE_COLOR_OPTIONS[0]
  );
}

// Curated South African wall paint palettes (Dulux, Plascon, Duram) - hex values are approximate
export const WALL_PAINT_SWATCHES: WallPaintSwatch[] = [
  // Dulux
  { id: 'dlx-brilliant-white', brand: 'Dulux', name: 'Brilliant White', code: 'DLX-BW', hex: '#F7F7F4' },
  { id: 'dlx-timeless', brand: 'Dulux', name: 'Timeless', code: 'DLX-TML', hex: '#EFECE4' },
  { id: 'dlx-egyptian-cotton', brand: 'Dulux', name: 'Egyptian Cotton', code: 'DLX-EGC', hex: '#DDD5C7' },
  { id: 'dlx-pebble-shore', brand: 'Dulux', name: 'Pebble Shore', code: 'DLX-PBS', hex: '#CFCBC2' },
  { id: 'dlx-polished-pebble', brand: 'Dulux', name: 'Polished Pebble', code: 'DLX-PPB', hex: '#CAC8C3' },
  { id: 'dlx-tranquil-dawn', brand: 'Dulux', name: 'Tranquil Dawn', code: 'DLX-TRD', hex: '#BAC5BC' },
  { id: 'dlx-sage-green', brand: 'Dulux', name: 'Willow Tree', code: 'DLX-WLT', hex: '#8FA18E' },
  { id: 'dlx-mineral-mist', brand: 'Dulux', name: 'Mineral Mist', code: 'DLX-MNM', hex: '#94A6B5' },
  { id: 'dlx-chic-shadow', brand: 'Dulux', name: 'Chic Shadow', code: 'DLX-CHS', hex: '#A7A6A3' },
  { id: 'dlx-urban-obsession', brand: 'Dulux', name: 'Urban Obsession', code: 'DLX-URB', hex: '#50555B' },

  // Plascon
  { id: 'pls-pure-white', brand: 'Plascon', name: 'Pure White', code: 'PLS-PW', hex: '#F5F6F3' },
  { id: 'pls-cashmere-cream', brand: 'Plascon', name: 'Cream Silk', code: 'PLS-Y2-E2-3', hex: '#EDE6D6' },
  { id: 'pls-elephant-tusk', brand: 'Plascon', name: 'Elephant Tusk', code: 'PLS-Y1-D2-3', hex: '#DCD2BE' },
  { id: 'pls-dandelion-dust', brand: 'Plascon', name: 'Warm Stone', code: 'PLS-O3-E1-3', hex: '#C8B9A6' },
  { id: 'pls-monsoon', brand: 'Plascon', name: 'Monsoon Mist', code: 'PLS-GR-M2', hex: '#B4B7B5' },
  { id: 'pls-urban-slate', brand: 'Plascon', name: 'Urban Slate', code: 'PLS-GR-D1', hex: '#70757A' },
  { id: 'pls-eucalyptus', brand: 'Plascon', name: 'Soft Eucalyptus', code: 'PLS-G4-C2-2', hex: '#9FB0A1' },
  { id: 'pls-kalahari-sand', brand: 'Plascon', name: 'Kalahari Sand', code: 'PLS-O5-C2-2', hex: '#D4B699' },
  { id: 'pls-denim-drift', brand: 'Plascon', name: 'Atlantic Fog', code: 'PLS-B4-C1-2', hex: '#6E8596' },
  { id: 'pls-ravens-wing', brand: 'Plascon', name: 'Raven Charcoal', code: 'PLS-EC-54', hex: '#3D4043' },

  // Duram
  { id: 'drm-limestone', brand: 'Duram', name: 'Limestone', code: 'DRM-LMS', hex: '#EAE5DA' },
  { id: 'drm-pure-chalk', brand: 'Duram', name: 'Chalk White', code: 'DRM-CHW', hex: '#F4F2EC' },
  { id: 'drm-dune', brand: 'Duram', name: 'Dune Beige', code: 'DRM-DUN', hex: '#D6CBB8' },
  { id: 'drm-karoo-clay', brand: 'Duram', name: 'Karoo Clay', code: 'DRM-KRC', hex: '#C49A82' },
  { id: 'drm-sea-mist', brand: 'Duram', name: 'Sea Mist', code: 'DRM-SMT', hex: '#C3CFD0' },
  { id: 'drm-fynbos-sage', brand: 'Duram', name: 'Fynbos Sage', code: 'DRM-FYN', hex: '#889989' },
  { id: 'drm-driftwood', brand: 'Duram', name: 'Driftwood Grey', code: 'DRM-DRF', hex: '#A59E94' },
  { id: 'drm-pewter', brand: 'Duram', name: 'Pewter Grey', code: 'DRM-PWT', hex: '#7D8286' },
  { id: 'drm-graphite', brand: 'Duram', name: 'Graphite', code: 'DRM-GRP', hex: '#4B4F54' },
  { id: 'drm-storm-blue', brand: 'Duram', name: 'Storm Blue', code: 'DRM-STB', hex: '#546A7B' },
];
