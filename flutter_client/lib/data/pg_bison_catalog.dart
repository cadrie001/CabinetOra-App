import 'dart:math';

import '../models/cabinet_models.dart';

const List<MelamineColor> kDefaultPgBisonColors = [
  MelamineColor(
    id: 'pgb-white',
    name: 'White',
    code: 'PGB-WHT',
    hex: '#F7F8FA',
    finish: 'Peen',
    category: 'Solid',
    isWoodgrain: false,
  ),
  MelamineColor(
    id: 'pgb-iceberg-white',
    name: 'Iceberg White',
    code: 'PGB-ICE',
    hex: '#F1F4F8',
    finish: 'Matt',
    category: 'Solid',
    isWoodgrain: false,
  ),
  MelamineColor(
    id: 'pgb-super-black',
    name: 'Super Black',
    code: 'PGB-BLK',
    hex: '#1F2329',
    finish: 'Matt',
    category: 'Solid',
    isWoodgrain: false,
  ),
  MelamineColor(
    id: 'pgb-folkstone-grey',
    name: 'Folkstone Grey',
    code: 'PGB-FLK',
    hex: '#9DA2A6',
    finish: 'Peen',
    category: 'Neutral',
    isWoodgrain: false,
  ),
  MelamineColor(
    id: 'pgb-storm-grey',
    name: 'Storm Grey',
    code: 'PGB-STM',
    hex: '#6B727A',
    finish: 'Matt',
    category: 'Neutral',
    isWoodgrain: false,
  ),
  MelamineColor(
    id: 'pgb-saxon-oak',
    name: 'Saxon Oak',
    code: 'PGB-SAX',
    hex: '#C49E72',
    finish: 'Textured',
    category: 'Woodgrain',
    isWoodgrain: true,
  ),
  MelamineColor(
    id: 'pgb-monument-oak',
    name: 'Monument Oak',
    code: 'PGB-MON',
    hex: '#8C6D4F',
    finish: 'Textured',
    category: 'Woodgrain',
    isWoodgrain: true,
  ),
  MelamineColor(
    id: 'pgb-shale-oak',
    name: 'Shale Oak',
    code: 'PGB-SHL',
    hex: '#7C6E63',
    finish: 'Textured',
    category: 'Woodgrain',
    isWoodgrain: true,
  ),
  MelamineColor(
    id: 'pgb-american-walnut',
    name: 'American Walnut',
    code: 'PGB-WAL',
    hex: '#5C4030',
    finish: 'Matt',
    category: 'Woodgrain',
    isWoodgrain: true,
  ),
  MelamineColor(
    id: 'pgb-african-wenge',
    name: 'African Wenge',
    code: 'PGB-AFR',
    hex: '#3B2B24',
    finish: 'Matt',
    category: 'Woodgrain',
    isWoodgrain: true,
  ),
  MelamineColor(
    id: 'pgb-alegria',
    name: 'Alegria',
    code: 'PGB-ALE',
    hex: '#C9A27A',
    finish: 'Matt',
    category: 'Woodgrain',
    isWoodgrain: true,
  ),
  MelamineColor(
    id: 'pgb-esperanza-oak',
    name: 'Esperanza Oak',
    code: 'PGB-ESP',
    hex: '#B38D63',
    finish: 'Textured',
    category: 'Woodgrain',
    isWoodgrain: true,
  ),
  MelamineColor(
    id: 'pgb-petrol-blue',
    name: 'Petrol Blue',
    code: 'PGB-PTB',
    hex: '#20495C',
    finish: 'Matt',
    category: 'Accent',
    isWoodgrain: false,
  ),
  MelamineColor(
    id: 'pgb-rioverde',
    name: 'Rioverde',
    code: 'PGB-RIO',
    hex: '#355A4A',
    finish: 'Matt',
    category: 'Accent',
    isWoodgrain: false,
  ),
];

MelamineColor resolveColorById(
  String colorId,
  List<MelamineColor> library,
) {
  return library.firstWhere(
    (c) => c.id == colorId,
    orElse: () => kDefaultPgBisonColors.first,
  );
}

String _nextId(String prefix) {
  final rand = Random().nextInt(99999).toString().padLeft(5, '0');
  return '${prefix}_${DateTime.now().millisecondsSinceEpoch}_$rand';
}

CabinetSpec createDefaultCabinet(
  CabinetType type, {
  String preferredColorId = 'pgb-saxon-oak',
  double x = 0,
}) {
  final id = _nextId('cab');
  final materials = CabinetMaterialSpec(
    carcassColorId: 'pgb-white',
    doorColorId: preferredColorId,
    interiorColorId: 'pgb-white',
    edgingColorId: preferredColorId,
  );

  switch (type) {
    case CabinetType.wardrobe:
      return CabinetSpec(
        id: id,
        name: 'Wardrobe',
        type: type,
        x: x,
        width: 1000,
        height: 2200,
        depth: 600,
        shelfCount: 1,
        hangingRail: true,
        doorCount: 2,
        handleLength: 224,
        kickplate: const KickplateSpec(enabled: true, height: 100, setback: 40),
        topFiller: const TopFillerSpec(enabled: true, manualHeight: 100),
        materials: materials,
      );
    case CabinetType.wall:
      return CabinetSpec(
        id: id,
        name: 'Top Cupboard',
        type: type,
        x: x,
        elevation: 1450,
        width: 800,
        height: 720,
        depth: 330,
        shelfCount: 2,
        doorCount: 2,
        kickplate: const KickplateSpec(enabled: false),
        topFiller: const TopFillerSpec(enabled: true, manualHeight: 100),
        materials: materials,
      );
    case CabinetType.cornerWall:
      return CabinetSpec(
        id: id,
        name: 'Corner Top Cupboard',
        type: type,
        x: x,
        elevation: 1450,
        width: 600,
        height: 720,
        depth: 330,
        shelfCount: 2,
        doorCount: 2,
        kickplate: const KickplateSpec(enabled: false),
        materials: materials,
      );
    case CabinetType.drawer:
      return CabinetSpec(
        id: id,
        name: 'Base Drawer Bank',
        type: type,
        x: x,
        width: 800,
        height: 720,
        depth: 580,
        shelfCount: 0,
        drawerCount: 3,
        drawerHeights: const [160, 275, 275],
        drawersExternal: true,
        doorCount: 0,
        worktop: const WorktopSpec(enabled: true),
        materials: materials,
      );
    case CabinetType.pedestal:
      return CabinetSpec(
        id: id,
        name: 'Pedestal',
        type: type,
        x: x,
        width: 450,
        height: 550,
        depth: 450,
        shelfCount: 0,
        drawerCount: 3,
        drawerHeights: const [135, 165, 165],
        drawersExternal: true,
        doorCount: 0,
        kickplate: const KickplateSpec(enabled: true, height: 60, setback: 25),
        materials: materials,
      );
    case CabinetType.tall:
      return CabinetSpec(
        id: id,
        name: 'Tall Pantry',
        type: type,
        x: x,
        width: 600,
        height: 2100,
        depth: 580,
        shelfCount: 4,
        doorCount: 2,
        materials: materials,
      );
    case CabinetType.sink:
      return CabinetSpec(
        id: id,
        name: 'Sink Base',
        type: type,
        x: x,
        width: 900,
        height: 720,
        depth: 580,
        shelfCount: 0,
        doorCount: 2,
        worktop: const WorktopSpec(enabled: true),
        materials: materials,
      );
    case CabinetType.island:
      return CabinetSpec(
        id: id,
        name: 'Kitchen Island',
        type: type,
        x: x,
        z: 1200,
        width: 1800,
        height: 750,
        depth: 900,
        shelfCount: 1,
        doorCount: 4,
        dividers: 1,
        worktop: const WorktopSpec(
          enabled: true,
          material: WorktopMaterial.quartz,
          overhangBack: 250,
        ),
        materials: materials,
      );
    case CabinetType.desk:
      return CabinetSpec(
        id: id,
        name: 'Study Desk',
        type: type,
        x: x,
        width: 1400,
        height: 750,
        depth: 600,
        shelfCount: 0,
        drawerCount: 3,
        drawerHeights: const [150, 180, 220],
        doorCount: 0,
        kickplate: const KickplateSpec(enabled: false),
        materials: materials,
      );
    case CabinetType.chest:
      return CabinetSpec(
        id: id,
        name: 'Chest of Drawers',
        type: type,
        x: x,
        width: 900,
        height: 950,
        depth: 480,
        shelfCount: 0,
        drawerCount: 4,
        drawerHeights: const [180, 210, 210, 230],
        doorCount: 0,
        kickplate: const KickplateSpec(enabled: true, height: 80, setback: 30),
        materials: materials,
      );
    default:
      return CabinetSpec(
        id: id,
        name: type.label,
        type: type,
        x: x,
        width: 800,
        height: 720,
        depth: 580,
        shelfCount: 1,
        doorCount: 2,
        worktop: WorktopSpec(
          enabled: type == CabinetType.base ||
              type == CabinetType.ovenHob ||
              type == CabinetType.corner ||
              type == CabinetType.blindCorner ||
              type == CabinetType.washingMachine,
        ),
        materials: materials,
      );
  }
}

Project createInitialProject({
  String name = 'Modern Kitchen Run',
  String clientName = '',
  String preferredColorId = 'pgb-saxon-oak',
  String template = 'kitchen',
}) {
  final runId = _nextId('run');
  final List<CabinetSpec> cabs;
  String runName = 'Main Kitchen Wall';

  if (template == 'wardrobe') {
    runName = 'Master Bedroom Wall';
    cabs = [
      createDefaultCabinet(
        CabinetType.wardrobe,
        preferredColorId: preferredColorId,
        x: 0,
      ),
      createDefaultCabinet(
        CabinetType.wardrobe,
        preferredColorId: preferredColorId,
        x: 1000,
      ).copyWith(
        name: 'Wardrobe (Drawer Bay)',
        drawerCount: 3,
        drawerHeights: const [160, 160, 160],
      ),
    ];
  } else if (template == 'blank') {
    runName = 'Main Wall';
    cabs = [];
  } else {
    cabs = [
      createDefaultCabinet(
        CabinetType.base,
        preferredColorId: preferredColorId,
        x: 0,
      ),
      createDefaultCabinet(
        CabinetType.sink,
        preferredColorId: preferredColorId,
        x: 800,
      ),
      createDefaultCabinet(
        CabinetType.drawer,
        preferredColorId: preferredColorId,
        x: 1700,
      ),
      createDefaultCabinet(
        CabinetType.wall,
        preferredColorId: preferredColorId,
        x: 0,
      ),
      createDefaultCabinet(
        CabinetType.wall,
        preferredColorId: preferredColorId,
        x: 800,
      ),
    ];
  }

  return Project(
    id: _nextId('proj'),
    name: name,
    clientName: clientName,
    preferredBoardColorId: preferredColorId,
    updatedAt: DateTime.now().toIso8601String(),
    runs: [
      RoomRun(
        id: runId,
        name: runName,
        wallWidth: 3600,
        wallHeight: 2500,
        roomDepth: 3000,
        cabinets: cabs,
      ),
    ],
    activeRunId: runId,
  );
}
