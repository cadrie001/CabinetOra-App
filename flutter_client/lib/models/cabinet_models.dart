enum AppScreen { auth, menu, designer }

enum DesignerTab { design, cutlist, optimiser, quote, settings }

enum DesignViewportMode { view3d, view2d, split }

enum View2DMode { elevation, plan, side, exploded }

enum DisplayUnit { mm, m }

enum CabinetType {
  base('base', 'Base Unit', 'Kitchen base + worktop · 2 hinges/door'),
  wall('wall', 'Top Cupboard', 'Upper kitchen cupboard (side or gas-lift)'),
  cornerWall('corner_wall', 'Corner Top Cupboard', 'Upper 90° L-corner wall cupboard'),
  tall('tall', 'Tall Pantry', 'Full-height utility · 4 hinges/door'),
  corner('corner', 'Corner Base (L-Shape)', '900×900 L-corner · 2 hinges/door'),
  groceryCorner('grocery_corner', 'Corner Grocery Unit', '900×900 pantry · 4 hinges on door'),
  blindCorner('blind_corner', 'Blind Corner (1-Side)', 'Straight corner unit'),
  drawer('drawer', 'Base Drawer Bank', 'Bottom unit, 2–5 drawers + worktop'),
  pedestal('pedestal', 'Pedestal', 'Bedside / office 3-drawer pedestal'),
  sink('sink', 'Sink Base', 'Open top rail sink box + cutout top'),
  ovenHob('oven_hob', 'Oven & Stove Hob', 'Under-counter oven housing + hob cutout'),
  microwave('microwave', 'Microwave Cabinet', 'Open microwave recess + top gas-lift door'),
  extractorTop('extractor_top', 'Extractor Top Cupboard', 'Small upper hood recess cupboard'),
  spiceRack('spice_rack', 'Pull-Up Spice Rack', 'Narrow base pull-out spice baskets'),
  wineWood('wine_wood', 'Wine Cabinet (Wood)', 'Melamine bottle grid cubbies'),
  wineSteel('wine_steel', 'Wine Cabinet (Steel)', 'Brushed steel wire bottle frame'),
  bin('bin', 'Bin Cabinet', 'Pull-out single or dual waste bins'),
  washingMachine('washing_machine', 'Washing Machine Bay', '640mm appliance bay + worktop'),
  broomCloset('broom_closet', 'Broom Closet', 'Tall broom bay + upper shelves'),
  fridgeOpening('fridge_opening', 'Fridge Opening', 'Single or Double Door + top box'),
  wardrobe('wardrobe', 'Wardrobe', 'Built-in / freestanding wardrobe'),
  desk('desk', 'Study Desk', 'Worktop & pedestal drawers'),
  chest('chest', 'Chest of Drawers', 'Freestanding drawer chest'),
  island('island', 'Kitchen Island', 'Freestanding island + worktop');

  final String key;
  final String label;
  final String description;

  const CabinetType(this.key, this.label, this.description);

  static CabinetType fromKey(String? raw) {
    return CabinetType.values.firstWhere(
      (e) => e.key == raw,
      orElse: () => CabinetType.base,
    );
  }
}

enum HingeSide { left, right, pair }

enum DoorMount { overlay, inset }

enum BackMount { grooved, nailed }

enum HandleType { bar, knob, fingerPull, groove, pushToOpen }

enum HandleColor {
  chrome('Chrome', 0xFFD0D7DE),
  brushedNickel('Brushed Nickel', 0xFF9EA6B2),
  matteBlack('Matte Black', 0xFF1E293B),
  brassGold('Brass Gold', 0xFFC59B27),
  bronze('Bronze', 0xFF6E4E37),
  white('White', 0xFFF8FAFC);

  final String label;
  final int argb;
  const HandleColor(this.label, this.argb);
}

enum GrainDirection { lengthwise, cross, none }

enum WorktopMaterial { formica, granite, quartz }

class MelamineColor {
  final String id;
  final String name;
  final String code;
  final String hex;
  final String finish;
  final String category;
  final bool isWoodgrain;

  const MelamineColor({
    required this.id,
    required this.name,
    required this.code,
    required this.hex,
    required this.finish,
    required this.category,
    required this.isWoodgrain,
  });

  int get argb {
    final cleaned = hex.replaceAll('#', '');
    return int.parse('FF$cleaned', radix: 16);
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'code': code,
        'hex': hex,
        'finish': finish,
        'category': category,
        'isWoodgrain': isWoodgrain,
      };

  factory MelamineColor.fromJson(Map<String, dynamic> json) => MelamineColor(
        id: json['id']?.toString() ?? 'pgb-white',
        name: json['name']?.toString() ?? 'White',
        code: json['code']?.toString() ?? 'PGB-WHT',
        hex: json['hex']?.toString() ?? '#F5F6F7',
        finish: json['finish']?.toString() ?? 'Peen',
        category: json['category']?.toString() ?? 'Solid',
        isWoodgrain: json['isWoodgrain'] == true,
      );
}

class ClientUser {
  final String uid;
  final String email;
  final String fullName;
  final String phone;
  final String accountType;
  final String role;
  final String organisationName;
  final String companyDetails;
  final String subscriptionPlan;
  final String subscriptionStatus;
  final String deviceName;
  final String installationId;
  final int freeProjectLimit;
  final int freeProjectsUsed;

  const ClientUser({
    required this.uid,
    required this.email,
    required this.fullName,
    this.phone = '',
    this.accountType = 'individual',
    this.role = 'client',
    this.organisationName = '',
    this.companyDetails = '',
    this.subscriptionPlan = 'free',
    this.subscriptionStatus = 'free',
    this.deviceName = 'Flutter Mobile',
    this.installationId = '',
    this.freeProjectLimit = 2,
    this.freeProjectsUsed = 0,
  });

  ClientUser copyWith({
    String? fullName,
    String? phone,
    String? organisationName,
    String? companyDetails,
    String? subscriptionPlan,
    String? subscriptionStatus,
    int? freeProjectsUsed,
  }) {
    return ClientUser(
      uid: uid,
      email: email,
      fullName: fullName ?? this.fullName,
      phone: phone ?? this.phone,
      accountType: accountType,
      role: role,
      organisationName: organisationName ?? this.organisationName,
      companyDetails: companyDetails ?? this.companyDetails,
      subscriptionPlan: subscriptionPlan ?? this.subscriptionPlan,
      subscriptionStatus: subscriptionStatus ?? this.subscriptionStatus,
      deviceName: deviceName,
      installationId: installationId,
      freeProjectLimit: freeProjectLimit,
      freeProjectsUsed: freeProjectsUsed ?? this.freeProjectsUsed,
    );
  }
}

class KickplateSpec {
  final bool enabled;
  final String material; // 'wood' | 'aluminium'
  final double woodThickness;
  final double height;
  final double setback;

  const KickplateSpec({
    this.enabled = true,
    this.material = 'wood',
    this.woodThickness = 16,
    this.height = 120,
    this.setback = 50,
  });

  KickplateSpec copyWith({
    bool? enabled,
    String? material,
    double? woodThickness,
    double? height,
    double? setback,
  }) =>
      KickplateSpec(
        enabled: enabled ?? this.enabled,
        material: material ?? this.material,
        woodThickness: woodThickness ?? this.woodThickness,
        height: height ?? this.height,
        setback: setback ?? this.setback,
      );

  Map<String, dynamic> toJson() => {
        'enabled': enabled,
        'material': material,
        'woodThickness': woodThickness,
        'height': height,
        'setback': setback,
      };

  factory KickplateSpec.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const KickplateSpec();
    return KickplateSpec(
      enabled: json['enabled'] != false,
      material: json['material']?.toString() ?? 'wood',
      woodThickness: (json['woodThickness'] as num?)?.toDouble() ?? 16,
      height: (json['height'] as num?)?.toDouble() ?? 120,
      setback: (json['setback'] as num?)?.toDouble() ?? 50,
    );
  }
}

class TopFillerSpec {
  final bool enabled;
  final bool autoHeight;
  final double manualHeight;
  final double setback;
  final bool useDoorColor;

  const TopFillerSpec({
    this.enabled = false,
    this.autoHeight = true,
    this.manualHeight = 100,
    this.setback = 20,
    this.useDoorColor = true,
  });

  TopFillerSpec copyWith({
    bool? enabled,
    bool? autoHeight,
    double? manualHeight,
    double? setback,
    bool? useDoorColor,
  }) =>
      TopFillerSpec(
        enabled: enabled ?? this.enabled,
        autoHeight: autoHeight ?? this.autoHeight,
        manualHeight: manualHeight ?? this.manualHeight,
        setback: setback ?? this.setback,
        useDoorColor: useDoorColor ?? this.useDoorColor,
      );

  Map<String, dynamic> toJson() => {
        'enabled': enabled,
        'autoHeight': autoHeight,
        'manualHeight': manualHeight,
        'setback': setback,
        'useDoorColor': useDoorColor,
      };

  factory TopFillerSpec.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const TopFillerSpec();
    return TopFillerSpec(
      enabled: json['enabled'] == true,
      autoHeight: json['autoHeight'] != false,
      manualHeight: (json['manualHeight'] as num?)?.toDouble() ?? 100,
      setback: (json['setback'] as num?)?.toDouble() ?? 20,
      useDoorColor: json['useDoorColor'] != false,
    );
  }
}

class WorktopSpec {
  final bool enabled;
  final WorktopMaterial material;
  final String patternName;
  final String patternHex;
  final double thickness;
  final double overhangFront;
  final double overhangBack;

  const WorktopSpec({
    this.enabled = false,
    this.material = WorktopMaterial.quartz,
    this.patternName = 'Frost Carrara',
    this.patternHex = '#EAEAE6',
    this.thickness = 20,
    this.overhangFront = 20,
    this.overhangBack = 0,
  });

  WorktopSpec copyWith({
    bool? enabled,
    WorktopMaterial? material,
    String? patternName,
    String? patternHex,
    double? thickness,
    double? overhangFront,
    double? overhangBack,
  }) =>
      WorktopSpec(
        enabled: enabled ?? this.enabled,
        material: material ?? this.material,
        patternName: patternName ?? this.patternName,
        patternHex: patternHex ?? this.patternHex,
        thickness: thickness ?? this.thickness,
        overhangFront: overhangFront ?? this.overhangFront,
        overhangBack: overhangBack ?? this.overhangBack,
      );

  Map<String, dynamic> toJson() => {
        'enabled': enabled,
        'material': material.name,
        'patternName': patternName,
        'patternHex': patternHex,
        'thickness': thickness,
        'overhangFront': overhangFront,
        'overhangBack': overhangBack,
      };

  factory WorktopSpec.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const WorktopSpec();
    final mat = WorktopMaterial.values.firstWhere(
      (m) => m.name == json['material'],
      orElse: () => WorktopMaterial.quartz,
    );
    return WorktopSpec(
      enabled: json['enabled'] == true,
      material: mat,
      patternName: json['patternName']?.toString() ?? 'Frost Carrara',
      patternHex: json['patternHex']?.toString() ?? '#EAEAE6',
      thickness: (json['thickness'] as num?)?.toDouble() ?? 20,
      overhangFront: (json['overhangFront'] as num?)?.toDouble() ?? 20,
      overhangBack: (json['overhangBack'] as num?)?.toDouble() ?? 0,
    );
  }
}

class CabinetMaterialSpec {
  final String carcassColorId;
  final String doorColorId;
  final String interiorColorId;
  final String edgingColorId;
  final double carcassThickness;
  final double shelfThickness;
  final double doorThickness;
  final double backThickness;
  final BackMount backMount;
  final double edgingThickness;
  final double doorEdgingThickness;

  const CabinetMaterialSpec({
    this.carcassColorId = 'pgb-white',
    this.doorColorId = 'pgb-saxon-oak',
    this.interiorColorId = 'pgb-white',
    this.edgingColorId = 'pgb-saxon-oak',
    this.carcassThickness = 16,
    this.shelfThickness = 16,
    this.doorThickness = 16,
    this.backThickness = 3,
    this.backMount = BackMount.grooved,
    this.edgingThickness = 0.4,
    this.doorEdgingThickness = 1.0,
  });

  CabinetMaterialSpec copyWith({
    String? carcassColorId,
    String? doorColorId,
    String? interiorColorId,
    String? edgingColorId,
    double? carcassThickness,
    double? shelfThickness,
    double? doorThickness,
    double? backThickness,
    BackMount? backMount,
    double? edgingThickness,
    double? doorEdgingThickness,
  }) =>
      CabinetMaterialSpec(
        carcassColorId: carcassColorId ?? this.carcassColorId,
        doorColorId: doorColorId ?? this.doorColorId,
        interiorColorId: interiorColorId ?? this.interiorColorId,
        edgingColorId: edgingColorId ?? this.edgingColorId,
        carcassThickness: carcassThickness ?? this.carcassThickness,
        shelfThickness: shelfThickness ?? this.shelfThickness,
        doorThickness: doorThickness ?? this.doorThickness,
        backThickness: backThickness ?? this.backThickness,
        backMount: backMount ?? this.backMount,
        edgingThickness: edgingThickness ?? this.edgingThickness,
        doorEdgingThickness: doorEdgingThickness ?? this.doorEdgingThickness,
      );

  Map<String, dynamic> toJson() => {
        'carcassColorId': carcassColorId,
        'doorColorId': doorColorId,
        'interiorColorId': interiorColorId,
        'edgingColorId': edgingColorId,
        'carcassThickness': carcassThickness,
        'shelfThickness': shelfThickness,
        'doorThickness': doorThickness,
        'backThickness': backThickness,
        'backMount': backMount.name,
        'edgingThickness': edgingThickness,
        'doorEdgingThickness': doorEdgingThickness,
      };

  factory CabinetMaterialSpec.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const CabinetMaterialSpec();
    return CabinetMaterialSpec(
      carcassColorId: json['carcassColorId']?.toString() ?? 'pgb-white',
      doorColorId: json['doorColorId']?.toString() ?? 'pgb-saxon-oak',
      interiorColorId: json['interiorColorId']?.toString() ?? 'pgb-white',
      edgingColorId: json['edgingColorId']?.toString() ?? 'pgb-saxon-oak',
      carcassThickness: (json['carcassThickness'] as num?)?.toDouble() ?? 16,
      shelfThickness: (json['shelfThickness'] as num?)?.toDouble() ?? 16,
      doorThickness: (json['doorThickness'] as num?)?.toDouble() ?? 16,
      backThickness: (json['backThickness'] as num?)?.toDouble() ?? 3,
      backMount: json['backMount'] == 'nailed'
          ? BackMount.nailed
          : BackMount.grooved,
      edgingThickness: (json['edgingThickness'] as num?)?.toDouble() ?? 0.4,
      doorEdgingThickness:
          (json['doorEdgingThickness'] as num?)?.toDouble() ?? 1.0,
    );
  }
}

class CabinetSpec {
  final String id;
  final String name;
  final CabinetType type;
  final double x;
  final double z;
  final double elevation;
  final double width;
  final double height;
  final double depth;
  final int shelfCount;
  final int drawerCount;
  final List<double> drawerHeights;
  final bool drawersExternal;
  final bool hangingRail;
  final int dividers;
  final int doorCount;
  final HingeSide hingeSide;
  final DoorMount doorMount;
  final double doorGap;
  final HandleType handleType;
  final HandleColor handleColor;
  final double handleLength;
  final KickplateSpec kickplate;
  final TopFillerSpec topFiller;
  final WorktopSpec worktop;
  final CabinetMaterialSpec materials;

  const CabinetSpec({
    required this.id,
    required this.name,
    required this.type,
    this.x = 0,
    this.z = 0,
    this.elevation = 0,
    this.width = 800,
    this.height = 720,
    this.depth = 580,
    this.shelfCount = 1,
    this.drawerCount = 0,
    this.drawerHeights = const [],
    this.drawersExternal = true,
    this.hangingRail = false,
    this.dividers = 0,
    this.doorCount = 2,
    this.hingeSide = HingeSide.pair,
    this.doorMount = DoorMount.overlay,
    this.doorGap = 2,
    this.handleType = HandleType.bar,
    this.handleColor = HandleColor.chrome,
    this.handleLength = 160,
    this.kickplate = const KickplateSpec(),
    this.topFiller = const TopFillerSpec(),
    this.worktop = const WorktopSpec(),
    this.materials = const CabinetMaterialSpec(),
  });

  double get totalHeight =>
      height +
      (kickplate.enabled ? kickplate.height : 0) +
      (topFiller.enabled ? topFiller.manualHeight : 0) +
      (worktop.enabled ? worktop.thickness : 0);

  CabinetSpec copyWith({
    String? id,
    String? name,
    CabinetType? type,
    double? x,
    double? z,
    double? elevation,
    double? width,
    double? height,
    double? depth,
    int? shelfCount,
    int? drawerCount,
    List<double>? drawerHeights,
    bool? drawersExternal,
    bool? hangingRail,
    int? dividers,
    int? doorCount,
    HingeSide? hingeSide,
    DoorMount? doorMount,
    double? doorGap,
    HandleType? handleType,
    HandleColor? handleColor,
    double? handleLength,
    KickplateSpec? kickplate,
    TopFillerSpec? topFiller,
    WorktopSpec? worktop,
    CabinetMaterialSpec? materials,
  }) =>
      CabinetSpec(
        id: id ?? this.id,
        name: name ?? this.name,
        type: type ?? this.type,
        x: x ?? this.x,
        z: z ?? this.z,
        elevation: elevation ?? this.elevation,
        width: width ?? this.width,
        height: height ?? this.height,
        depth: depth ?? this.depth,
        shelfCount: shelfCount ?? this.shelfCount,
        drawerCount: drawerCount ?? this.drawerCount,
        drawerHeights: drawerHeights ?? this.drawerHeights,
        drawersExternal: drawersExternal ?? this.drawersExternal,
        hangingRail: hangingRail ?? this.hangingRail,
        dividers: dividers ?? this.dividers,
        doorCount: doorCount ?? this.doorCount,
        hingeSide: hingeSide ?? this.hingeSide,
        doorMount: doorMount ?? this.doorMount,
        doorGap: doorGap ?? this.doorGap,
        handleType: handleType ?? this.handleType,
        handleColor: handleColor ?? this.handleColor,
        handleLength: handleLength ?? this.handleLength,
        kickplate: kickplate ?? this.kickplate,
        topFiller: topFiller ?? this.topFiller,
        worktop: worktop ?? this.worktop,
        materials: materials ?? this.materials,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'type': type.key,
        'x': x,
        'z': z,
        'elevation': elevation,
        'width': width,
        'height': height,
        'depth': depth,
        'shelfCount': shelfCount,
        'drawerCount': drawerCount,
        'drawerHeights': drawerHeights,
        'drawersExternal': drawersExternal,
        'hangingRail': hangingRail,
        'dividers': dividers,
        'doorCount': doorCount,
        'hingeSide': hingeSide.name,
        'doorMount': doorMount.name,
        'doorGap': doorGap,
        'handleType': handleType.name,
        'handleColor': handleColor.name,
        'handleLength': handleLength,
        'kickplate': kickplate.toJson(),
        'topFiller': topFiller.toJson(),
        'worktop': worktop.toJson(),
        'materials': materials.toJson(),
      };

  factory CabinetSpec.fromJson(Map<String, dynamic> json) => CabinetSpec(
        id: json['id']?.toString() ?? 'cab_1',
        name: json['name']?.toString() ?? 'Cabinet',
        type: CabinetType.fromKey(json['type']?.toString()),
        x: (json['x'] as num?)?.toDouble() ?? 0,
        z: (json['z'] as num?)?.toDouble() ?? 0,
        elevation: (json['elevation'] as num?)?.toDouble() ?? 0,
        width: (json['width'] as num?)?.toDouble() ?? 800,
        height: (json['height'] as num?)?.toDouble() ?? 720,
        depth: (json['depth'] as num?)?.toDouble() ?? 580,
        shelfCount: (json['shelfCount'] as num?)?.toInt() ?? 1,
        drawerCount: (json['drawerCount'] as num?)?.toInt() ?? 0,
        drawerHeights: (json['drawerHeights'] as List<dynamic>?)
                ?.map((e) => (e as num).toDouble())
                .toList() ??
            const [],
        drawersExternal: json['drawersExternal'] != false,
        hangingRail: json['hangingRail'] == true,
        dividers: (json['dividers'] as num?)?.toInt() ?? 0,
        doorCount: (json['doorCount'] as num?)?.toInt() ?? 2,
        hingeSide: HingeSide.values.firstWhere(
          (e) => e.name == json['hingeSide'],
          orElse: () => HingeSide.pair,
        ),
        doorMount: json['doorMount'] == 'inset'
            ? DoorMount.inset
            : DoorMount.overlay,
        doorGap: (json['doorGap'] as num?)?.toDouble() ?? 2,
        handleType: HandleType.values.firstWhere(
          (e) => e.name == json['handleType'],
          orElse: () => HandleType.bar,
        ),
        handleColor: HandleColor.values.firstWhere(
          (e) => e.name == json['handleColor'],
          orElse: () => HandleColor.chrome,
        ),
        handleLength: (json['handleLength'] as num?)?.toDouble() ?? 160,
        kickplate: KickplateSpec.fromJson(
          json['kickplate'] as Map<String, dynamic>?,
        ),
        topFiller: TopFillerSpec.fromJson(
          json['topFiller'] as Map<String, dynamic>?,
        ),
        worktop: WorktopSpec.fromJson(
          json['worktop'] as Map<String, dynamic>?,
        ),
        materials: CabinetMaterialSpec.fromJson(
          json['materials'] as Map<String, dynamic>?,
        ),
      );
}

class RoomRun {
  final String id;
  final String name;
  final double wallWidth;
  final double wallHeight;
  final double roomDepth;
  final String wallColor;
  final List<CabinetSpec> cabinets;

  const RoomRun({
    required this.id,
    required this.name,
    this.wallWidth = 3600,
    this.wallHeight = 2500,
    this.roomDepth = 3000,
    this.wallColor = '#EAE8E2',
    this.cabinets = const [],
  });

  RoomRun copyWith({
    String? name,
    double? wallWidth,
    double? wallHeight,
    double? roomDepth,
    String? wallColor,
    List<CabinetSpec>? cabinets,
  }) =>
      RoomRun(
        id: id,
        name: name ?? this.name,
        wallWidth: wallWidth ?? this.wallWidth,
        wallHeight: wallHeight ?? this.wallHeight,
        roomDepth: roomDepth ?? this.roomDepth,
        wallColor: wallColor ?? this.wallColor,
        cabinets: cabinets ?? this.cabinets,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'wallWidth': wallWidth,
        'wallHeight': wallHeight,
        'roomDepth': roomDepth,
        'wallColor': wallColor,
        'cabinets': cabinets.map((c) => c.toJson()).toList(),
      };

  factory RoomRun.fromJson(Map<String, dynamic> json) => RoomRun(
        id: json['id']?.toString() ?? 'run_1',
        name: json['name']?.toString() ?? 'Main Wall',
        wallWidth: (json['wallWidth'] as num?)?.toDouble() ?? 3600,
        wallHeight: (json['wallHeight'] as num?)?.toDouble() ?? 2500,
        roomDepth: (json['roomDepth'] as num?)?.toDouble() ?? 3000,
        wallColor: json['wallColor']?.toString() ?? '#EAE8E2',
        cabinets: (json['cabinets'] as List<dynamic>?)
                ?.map((e) => CabinetSpec.fromJson(e as Map<String, dynamic>))
                .toList() ??
            const [],
      );
}

class SheetSettings {
  final double sheetLength;
  final double sheetWidth;
  final double sawKerf;
  final double trimMargin;
  final double edgingWastePercent;

  const SheetSettings({
    this.sheetLength = 2750,
    this.sheetWidth = 1830,
    this.sawKerf = 4,
    this.trimMargin = 10,
    this.edgingWastePercent = 10,
  });

  SheetSettings copyWith({
    double? sheetLength,
    double? sheetWidth,
    double? sawKerf,
    double? trimMargin,
    double? edgingWastePercent,
  }) =>
      SheetSettings(
        sheetLength: sheetLength ?? this.sheetLength,
        sheetWidth: sheetWidth ?? this.sheetWidth,
        sawKerf: sawKerf ?? this.sawKerf,
        trimMargin: trimMargin ?? this.trimMargin,
        edgingWastePercent: edgingWastePercent ?? this.edgingWastePercent,
      );

  Map<String, dynamic> toJson() => {
        'sheetLength': sheetLength,
        'sheetWidth': sheetWidth,
        'sawKerf': sawKerf,
        'trimMargin': trimMargin,
        'edgingWastePercent': edgingWastePercent,
      };

  factory SheetSettings.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const SheetSettings();
    return SheetSettings(
      sheetLength: (json['sheetLength'] as num?)?.toDouble() ?? 2750,
      sheetWidth: (json['sheetWidth'] as num?)?.toDouble() ?? 1830,
      sawKerf: (json['sawKerf'] as num?)?.toDouble() ?? 4,
      trimMargin: (json['trimMargin'] as num?)?.toDouble() ?? 10,
      edgingWastePercent:
          (json['edgingWastePercent'] as num?)?.toDouble() ?? 10,
    );
  }
}

class CostingSettings {
  final double sheetPrice16mm;
  final double masonitePrice3mm;
  final double edgingPricePerMetre;
  final double hingePrice;
  final double handlePrice;
  final double runnerPricePerPair;
  final double shelfPinPrice;
  final double screwCamSetPrice;
  final double hangingRailPricePerMetre;
  final double labourAmount;
  final double deliveryAmount;
  final double markupPercent;
  final bool includeVat;
  final double vatPercent;
  final int quoteValidityDays;
  final String businessName;

  const CostingSettings({
    this.sheetPrice16mm = 980,
    this.masonitePrice3mm = 360,
    this.edgingPricePerMetre = 14,
    this.hingePrice = 58,
    this.handlePrice = 85,
    this.runnerPricePerPair = 240,
    this.shelfPinPrice = 4,
    this.screwCamSetPrice = 12,
    this.hangingRailPricePerMetre = 135,
    this.labourAmount = 2500,
    this.deliveryAmount = 650,
    this.markupPercent = 25,
    this.includeVat = true,
    this.vatPercent = 15,
    this.quoteValidityDays = 14,
    this.businessName = 'CABINETORA Workshop',
  });

  CostingSettings copyWith({
    double? sheetPrice16mm,
    double? masonitePrice3mm,
    double? edgingPricePerMetre,
    double? hingePrice,
    double? handlePrice,
    double? runnerPricePerPair,
    double? labourAmount,
    double? deliveryAmount,
    double? markupPercent,
    bool? includeVat,
    double? vatPercent,
    String? businessName,
  }) =>
      CostingSettings(
        sheetPrice16mm: sheetPrice16mm ?? this.sheetPrice16mm,
        masonitePrice3mm: masonitePrice3mm ?? this.masonitePrice3mm,
        edgingPricePerMetre: edgingPricePerMetre ?? this.edgingPricePerMetre,
        hingePrice: hingePrice ?? this.hingePrice,
        handlePrice: handlePrice ?? this.handlePrice,
        runnerPricePerPair: runnerPricePerPair ?? this.runnerPricePerPair,
        labourAmount: labourAmount ?? this.labourAmount,
        deliveryAmount: deliveryAmount ?? this.deliveryAmount,
        markupPercent: markupPercent ?? this.markupPercent,
        includeVat: includeVat ?? this.includeVat,
        vatPercent: vatPercent ?? this.vatPercent,
        businessName: businessName ?? this.businessName,
      );

  Map<String, dynamic> toJson() => {
        'sheetPricesByThickness': {'16': sheetPrice16mm, '3': masonitePrice3mm},
        'edgingPricePerMetre': {'1': edgingPricePerMetre},
        'hingePrice': hingePrice,
        'handlePrice': handlePrice,
        'runnerPricePerPair': runnerPricePerPair,
        'shelfPinPrice': shelfPinPrice,
        'screwCamSetPrice': screwCamSetPrice,
        'hangingRailPricePerMetre': hangingRailPricePerMetre,
        'labourAmount': labourAmount,
        'deliveryAmount': deliveryAmount,
        'markupPercent': markupPercent,
        'includeVat': includeVat,
        'vatPercent': vatPercent,
        'quoteValidityDays': quoteValidityDays,
        'businessName': businessName,
      };

  factory CostingSettings.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const CostingSettings();
    final sheetMap =
        json['sheetPricesByThickness'] as Map<String, dynamic>? ?? const {};
    final edgeMap =
        json['edgingPricePerMetre'] as Map<String, dynamic>? ?? const {};
    return CostingSettings(
      sheetPrice16mm: (sheetMap['16'] as num?)?.toDouble() ?? 980,
      masonitePrice3mm: (sheetMap['3'] as num?)?.toDouble() ?? 360,
      edgingPricePerMetre: (edgeMap['1'] as num?)?.toDouble() ?? 14,
      hingePrice: (json['hingePrice'] as num?)?.toDouble() ?? 58,
      handlePrice: (json['handlePrice'] as num?)?.toDouble() ?? 85,
      runnerPricePerPair:
          (json['runnerPricePerPair'] as num?)?.toDouble() ?? 240,
      shelfPinPrice: (json['shelfPinPrice'] as num?)?.toDouble() ?? 4,
      screwCamSetPrice: (json['screwCamSetPrice'] as num?)?.toDouble() ?? 12,
      hangingRailPricePerMetre:
          (json['hangingRailPricePerMetre'] as num?)?.toDouble() ?? 135,
      labourAmount: (json['labourAmount'] as num?)?.toDouble() ?? 2500,
      deliveryAmount: (json['deliveryAmount'] as num?)?.toDouble() ?? 650,
      markupPercent: (json['markupPercent'] as num?)?.toDouble() ?? 25,
      includeVat: json['includeVat'] != false,
      vatPercent: (json['vatPercent'] as num?)?.toDouble() ?? 15,
      quoteValidityDays: (json['quoteValidityDays'] as num?)?.toInt() ?? 14,
      businessName:
          json['businessName']?.toString() ?? 'CABINETORA Workshop',
    );
  }
}

class Project {
  final String id;
  final String name;
  final String clientName;
  final String clientPhone;
  final String clientEmail;
  final String projectLocation;
  final String preferredBoardColorId;
  final String notes;
  final String updatedAt;
  final List<RoomRun> runs;
  final String activeRunId;
  final SheetSettings sheetSettings;
  final CostingSettings costing;

  const Project({
    required this.id,
    required this.name,
    this.clientName = '',
    this.clientPhone = '',
    this.clientEmail = '',
    this.projectLocation = '',
    this.preferredBoardColorId = 'pgb-saxon-oak',
    this.notes = '',
    required this.updatedAt,
    required this.runs,
    required this.activeRunId,
    this.sheetSettings = const SheetSettings(),
    this.costing = const CostingSettings(),
  });

  RoomRun get activeRun => runs.firstWhere(
        (r) => r.id == activeRunId,
        orElse: () => runs.first,
      );

  Project copyWith({
    String? name,
    String? clientName,
    String? clientPhone,
    String? clientEmail,
    String? projectLocation,
    String? preferredBoardColorId,
    String? notes,
    String? updatedAt,
    List<RoomRun>? runs,
    String? activeRunId,
    SheetSettings? sheetSettings,
    CostingSettings? costing,
  }) =>
      Project(
        id: id,
        name: name ?? this.name,
        clientName: clientName ?? this.clientName,
        clientPhone: clientPhone ?? this.clientPhone,
        clientEmail: clientEmail ?? this.clientEmail,
        projectLocation: projectLocation ?? this.projectLocation,
        preferredBoardColorId:
            preferredBoardColorId ?? this.preferredBoardColorId,
        notes: notes ?? this.notes,
        updatedAt: updatedAt ?? this.updatedAt,
        runs: runs ?? this.runs,
        activeRunId: activeRunId ?? this.activeRunId,
        sheetSettings: sheetSettings ?? this.sheetSettings,
        costing: costing ?? this.costing,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'clientName': clientName,
        'clientPhone': clientPhone,
        'clientEmail': clientEmail,
        'projectLocation': projectLocation,
        'preferredBoardColorId': preferredBoardColorId,
        'notes': notes,
        'updatedAt': updatedAt,
        'runs': runs.map((r) => r.toJson()).toList(),
        'activeRunId': activeRunId,
        'sheetSettings': sheetSettings.toJson(),
        'costing': costing.toJson(),
      };

  factory Project.fromJson(Map<String, dynamic> json) {
    final parsedRuns = (json['runs'] as List<dynamic>?)
            ?.map((e) => RoomRun.fromJson(e as Map<String, dynamic>))
            .toList() ??
        [];
    final safeRuns = parsedRuns.isNotEmpty
        ? parsedRuns
        : [const RoomRun(id: 'run_1', name: 'Main Wall')];
    return Project(
      id: json['id']?.toString() ?? 'proj_1',
      name: json['name']?.toString() ?? 'Untitled Project',
      clientName: json['clientName']?.toString() ?? '',
      clientPhone: json['clientPhone']?.toString() ?? '',
      clientEmail: json['clientEmail']?.toString() ?? '',
      projectLocation: json['projectLocation']?.toString() ?? '',
      preferredBoardColorId:
          json['preferredBoardColorId']?.toString() ?? 'pgb-saxon-oak',
      notes: json['notes']?.toString() ?? '',
      updatedAt:
          json['updatedAt']?.toString() ?? DateTime.now().toIso8601String(),
      runs: safeRuns,
      activeRunId: json['activeRunId']?.toString() ?? safeRuns.first.id,
      sheetSettings: SheetSettings.fromJson(
        json['sheetSettings'] as Map<String, dynamic>?,
      ),
      costing: CostingSettings.fromJson(
        json['costing'] as Map<String, dynamic>?,
      ),
    );
  }
}

class CuttingPart {
  final String id;
  final String cabinetId;
  final String cabinetName;
  final String runName;
  final String name;
  final String category;
  final int qty;
  final double lengthL;
  final double widthW;
  final double thickness;
  final String colorId;
  final String colorName;
  final String colorHex;
  final GrainDirection grain;
  final int wEdges;
  final int lEdges;
  final double edgeThickness;
  final String notes;

  const CuttingPart({
    required this.id,
    required this.cabinetId,
    required this.cabinetName,
    required this.runName,
    required this.name,
    required this.category,
    required this.qty,
    required this.lengthL,
    required this.widthW,
    required this.thickness,
    required this.colorId,
    required this.colorName,
    required this.colorHex,
    required this.grain,
    required this.wEdges,
    required this.lEdges,
    required this.edgeThickness,
    this.notes = '',
  });

  String get wlNotation => '${wEdges}W ${lEdges}L';

  double get singleEdgeMetres =>
      ((wEdges * widthW) + (lEdges * lengthL)) / 1000.0;
}

class PlacedPart {
  final String partId;
  final String label;
  final String cabinetName;
  final double x;
  final double y;
  final double w;
  final double h;
  final bool rotated;
  final bool oversized;
  final String colorHex;
  final String wlNotation;

  const PlacedPart({
    required this.partId,
    required this.label,
    required this.cabinetName,
    required this.x,
    required this.y,
    required this.w,
    required this.h,
    required this.rotated,
    required this.oversized,
    required this.colorHex,
    required this.wlNotation,
  });
}

class OptimisedSheet {
  final int index;
  final double sheetLength;
  final double sheetWidth;
  final double usedArea;
  final double wastePercent;
  final List<PlacedPart> parts;

  const OptimisedSheet({
    required this.index,
    required this.sheetLength,
    required this.sheetWidth,
    required this.usedArea,
    required this.wastePercent,
    required this.parts,
  });
}

class MaterialSheetGroup {
  final String groupKey;
  final double thickness;
  final String colorName;
  final String colorHex;
  final int totalParts;
  final List<OptimisedSheet> sheets;
  final double totalWastePercent;

  const MaterialSheetGroup({
    required this.groupKey,
    required this.thickness,
    required this.colorName,
    required this.colorHex,
    required this.totalParts,
    required this.sheets,
    required this.totalWastePercent,
  });
}

class HardwareSummary {
  final int hinges;
  final int drawerRunnerPairs;
  final int handles;
  final int shelfPins;
  final int assemblyFasteners;
  final double hangingRailMetres;
  final double edgingNetMetres;
  final double edgingWithWasteMetres;

  const HardwareSummary({
    required this.hinges,
    required this.drawerRunnerPairs,
    required this.handles,
    required this.shelfPins,
    required this.assemblyFasteners,
    required this.hangingRailMetres,
    required this.edgingNetMetres,
    required this.edgingWithWasteMetres,
  });
}

class QuoteBreakdown {
  final int melamineSheets;
  final int masoniteSheets;
  final double boardCost;
  final double edgingCost;
  final double hardwareCost;
  final double labourAndDelivery;
  final double subtotalCost;
  final double markupAmount;
  final double totalExclVat;
  final double vatAmount;
  final double totalInclVat;

  const QuoteBreakdown({
    required this.melamineSheets,
    required this.masoniteSheets,
    required this.boardCost,
    required this.edgingCost,
    required this.hardwareCost,
    required this.labourAndDelivery,
    required this.subtotalCost,
    required this.markupAmount,
    required this.totalExclVat,
    required this.vatAmount,
    required this.totalInclVat,
  });
}
