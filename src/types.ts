export type CabinetType =
  | 'base'
  | 'wall'
  | 'corner_wall'
  | 'tall'
  | 'corner'
  | 'grocery_corner'
  | 'blind_corner'
  | 'drawer'
  | 'pedestal'
  | 'sink'
  | 'oven_hob'
  | 'microwave'
  | 'extractor_top'
  | 'spice_rack'
  | 'wine_wood'
  | 'wine_steel'
  | 'bin'
  | 'washing_machine'
  | 'broom_closet'
  | 'fridge_opening'
  | 'wardrobe'
  | 'desk'
  | 'chest'
  | 'island';

export type DoorStyle =
  | 'solid_wood'
  | 'alu_tinted_glass'
  | 'wood_clear_glass'
  | 'wood_tinted_glass';

export type HingeSide = 'left' | 'right' | 'pair';
export type DoorMount = 'overlay' | 'inset';
export type BackMount = 'grooved' | 'nailed';
export interface GrooveMachiningSpec {
  enabled: boolean;
  masoniteThickness: number;
  grooveWidth: number;
  grooveDepth: number;
  grooveSetback: number;
  edge: 'back';
  description: string;
}
export type HandleType = 'bar' | 'knob' | 'finger_pull' | 'groove' | 'push_to_open';
export type HandleColor =
  | 'chrome'
  | 'brushed_nickel'
  | 'matte_black'
  | 'brass_gold'
  | 'bronze'
  | 'white';
export type HandlePosition = 'top' | 'middle' | 'bottom';
export type PaintBrand = 'Dulux' | 'Plascon' | 'Duram';

export type WorktopMaterial = 'formica' | 'granite' | 'quartz';
export type WorktopProfile =
  | 'squareline_22'
  | 'bullnose_32'
  | 'pencil_20'
  | 'bullnose_30'
  | 'mitred_40';

export interface WorktopPattern {
  id: string;
  material: WorktopMaterial;
  name: string;
  code: string;
  hex: string;
  accentHex: string;
  finish: 'Gloss' | 'Textured' | 'Polished' | 'Honed' | 'Matt' | 'Lifeseal';
  style: 'marble' | 'speckle' | 'slate' | 'woodgrain' | 'solid';
  category?: string;
  range?: string;
}

export interface WorktopSpec {
  enabled: boolean;
  material: WorktopMaterial;
  profile: WorktopProfile;
  patternId: string;
  thickness: number; // mm (22/32 Formica, 20/30/40 Stone)
  overhangFront: number; // mm
  overhangBack: number; // mm (e.g. seating overhang on island)
  overhangLeft: number; // mm
  overhangRight: number; // mm
  backsplashHeight?: number; // mm upstand against back wall
  slabLengthMm?: number; // standard stock slab length e.g. 3600 mm
  slabWidthMm?: number; // standard slab width 600..900 mm (default 600)
}

export type ApplianceKind =
  | 'none'
  | 'microwave'
  | 'oven_hob'
  | 'extractor'
  | 'washing_machine'
  | 'fridge_single'
  | 'fridge_double';

export interface ApplianceSpec {
  enabled: boolean;
  kind: ApplianceKind;
  recessHeightMm?: number; // e.g. 380 for microwave recess
  cutoutWidthMm?: number;
  cutoutDepthMm?: number;
}

export interface WallPaintSwatch {
  id: string;
  brand: PaintBrand;
  name: string;
  code: string;
  hex: string;
}
export type HingeHardwareType =
  | 'soft_close_110'
  | 'standard_110'
  | 'corner_165'
  | 'push_tip_on'
  | 'gas_lift_top';
export type RunnerHardwareType =
  | 'ball_bearing_full'
  | 'soft_close_undermount'
  | 'standard_roller';
export type HingeBrand = 'blum' | 'hettich' | 'grass' | 'generic';
export type RunnerBrand = 'accuride' | 'kingslide' | 'blum' | 'hettich' | 'generic';
export type PlinthMaterial = 'melamine' | 'timber';
export type PlinthFixingMethod =
  | 'screwed_down_pocket'
  | 'corner_brackets'
  | 'l_brackets'
  | 'cam_dowel';
export type KickplateMountMode = 'flush' | 'recessed' | 'custom';
export type CleatProfilePreset = 'light_70x35' | 'heavy_90x45' | 'melamine_100' | 'custom';
export type CleatMaterial = 'melamine' | 'timber';
export type KickplateMaterial = 'wood' | 'aluminium';
export type AluminiumFinish = 'black' | 'silver' | 'brushed';
export type GrainDirection = 'lengthwise' | 'cross' | 'none';
export type LightingPreset = 'studio' | 'warm' | 'showroom';
export type View2DMode =
  | 'elevation'
  | 'plan'
  | 'side'
  | 'exploded'
  | 'plinth'
  | 'cleats'
  | 'drilling'
  | 'runners';
export type DisplayUnit = 'mm' | 'm';
export type AppTab = 'design' | 'cutlist' | 'optimiser' | 'quote' | 'settings';
export type DesignViewportMode = '3d' | '2d' | 'split';

export interface ViewportVisibility {
  plinthBox: boolean;
  kickplate: boolean;
  cleats: boolean;
  handles: boolean;
  hinges: boolean;
  drawersRunners: boolean;
}

export interface MelamineColor {
  id: string;
  name: string;
  code: string;
  hex: string;
  finish:
    | 'Peen'
    | 'Textured'
    | 'Gloss'
    | 'Linear'
    | 'Matt'
    | 'Formica'
    | 'Lifeseal'
    | 'Monteo'
    | 'Luxora Premium Worktops'
    | 'Unknown';
  category: 'Solid' | 'Neutral' | 'Woodgrain' | 'Accent';
  isWoodgrain: boolean;
  ranges?: string[];
  finishes?: string[];
}

export type ComponentOrientation = 'vertical' | 'horizontal';
export type VerticalFaceAxis = 'front' | 'side';
export type WLNotation =
  | '0W 0L'
  | '1W 0L'
  | '2W 0L'
  | '0W 1L'
  | '0W 2L'
  | '1W 1L'
  | '1W 2L'
  | '2W 1L'
  | '2W 2L';

export interface EdgeSpec {
  front: boolean;
  back: boolean;
  top?: boolean;
  bottom?: boolean;
  left: boolean;
  right: boolean;
  thickness: number; // 0.4 to 10 mm (or 2*t when doubleBoard laminated)
  wideThickness?: number; // combined big edging width for joined 2-board lamination (e.g. 32 mm)
  colorId: string;
}

export interface PartOverride {
  grain?: GrainDirection;
  edging?: Partial<EdgeSpec>;
  orientationOverride?: ComponentOrientation;
  swapWL?: boolean;
  doubleBoard?: boolean; // join 2 boards into 1 double-thickness laminated piece with 1 wide edge
}

export interface KickplateSpec {
  enabled: boolean;
  material: KickplateMaterial;
  woodThickness: number; // 12 - 32 mm
  aluminiumFinish: AluminiumFinish;
  height: number; // e.g. 100 - 150 mm
  setback: number; // mm from front face
  mountMode?: KickplateMountMode; // 'flush' | 'recessed' | 'custom'
  customInset?: number; // mm when mountMode === 'custom'
  includeReturns?: 'auto' | 'both' | 'left' | 'right' | 'none';
}

export interface PlinthSpec {
  enabled: boolean;
  height: number; // mm (synced with kickplate height when enabled)
  material: PlinthMaterial;
  boardThickness: number; // mm (16-25mm melamine, 22-45mm timber)
  railDepth?: number; // mm section depth for timber rails (defaults to boardThickness or 35/45)
  frontInset: number; // mm from carcass front (usually equals kickplate setback)
  sideInset: number; // mm from left/right outer carcass edges
  rearInset: number; // mm from rear edge of carcass
  crossSupportSpacing: number; // mm max spacing between cross supports (default 600mm)
  fixingMethod: PlinthFixingMethod;
  levellingFeet: boolean;
  levellingFootHeight: number; // mm (e.g. 15mm adjust or full leg height)
}

export interface CleatSpec {
  enabled: boolean;
  profile: CleatProfilePreset;
  material: CleatMaterial;
  width: number; // mm (e.g. 70 or 90 or 100)
  thickness: number; // mm (e.g. 35 or 45 or 16)
  rearTopCleat: boolean;
  rearBottomCleat: boolean;
  fixedShelfCleats: boolean; // ONLY applied to fixed shelves, never adjustable shelves
  wardrobeAntiRackCleat: boolean;
  sinkTopCleatWidth?: number; // default 70 mm
  baseTopCleatWidth?: number; // default 100 mm
  screwSpacingMm?: number; // default 300 mm
  wallSubstrate?: 'brick_masonry' | 'timber_frame'; // brick wall = 8mm Fischer plugs; timber frame = 4x60mm screws
  visible: boolean; // independent visibility toggle without deleting cleats
}

export interface SmartJoinSpec {
  enabled: boolean;
  combineKickplates: boolean;
  combinePlinthRails: boolean;
  combineTopFillers: boolean;
  combineCleats: boolean;
  manualJointOffsetsMm?: number[];
  jointsApproved?: boolean;
}

export interface HardwareSelectionSpec {
  hingeBrand?: HingeBrand;
  hingeModelId?: string;
  hingeScrewSize?: '3.5x16' | '4.0x16';
  runnerBrand?: RunnerBrand;
  runnerModelId?: string;
  runnerClosingAction?: 'standard' | 'soft_close';
  runnerLengthOverrideMm?: number | 'auto';
  handleCtcMm?: number;
  dualHandlesOnWide?: boolean;
  wideHandleThresholdMm?: number; // default 800mm
  handleFinishAuto?: boolean;
  ergonomicHandleHeightMm?: number; // default 1050mm from floor
}

export interface TopFillerSpec {
  enabled: boolean;
  autoHeight: boolean;
  manualHeight: number;
  scribeAllowance: number; // e.g. 5 - 15 mm
  setback: number; // mm from door front
  useDoorColor: boolean;
  colorId?: string; // optional explicit PG Bison melamine colour override
}

export interface CustomShelfSpec {
  id: string;
  bay: 'full' | 'left' | 'right' | number; // 'full' = spans full interior, 'left'/'right' or bay index = one side of divider
  y: number; // mm height from bottom of carcass bottom board (inner space starts at tc)
  depth?: number; // optional custom depth in mm (default = full usable inner shelf depth)
  width?: number; // optional custom width in mm (used on full shelves or when dividers === 0)
}

export interface SuitcaseBoxSpec {
  enabled: boolean;
  height: number; // mm
  doorCount: number; // 0 to 2
}

export interface FillerPanelSpec {
  enabled: boolean;
  width: number; // mm
}

export interface ExposedGableSpec {
  enabled: boolean;
  exposedFrontBack?: boolean; // when true (e.g. island / freestanding end), edge BOTH Front & Back (0W 2L)
}

export interface CabinetMaterialSpec {
  carcassColorId: string;
  doorColorId: string;
  interiorColorId: string;
  edgingColorId: string;
  gableColorId?: string;
  gableEdgingColorId?: string;
  carcassThickness: number; // 12-32 mm (default 16)
  shelfThickness: number; // 12-32 mm (default 16)
  doorThickness: number; // 12-32 mm (default 16)
  gableThickness?: number; // 12-32 mm (default 16, falls back to carcassThickness)
  topFillerThickness?: number; // 12-32 mm (default 16, falls back to carcassThickness)
  kickplateThickness?: number; // 12-32 mm (default 16, synced with kickplate.woodThickness)
  backThickness: number; // Masonite thickness in mm (default 3)
  backMount: BackMount;
  grooveWidth?: number; // mm channel width (default 4)
  grooveDepth?: number; // mm channel depth into board face (default 8)
  grooveSetback?: number; // mm from rear edge to start of groove (default 10)
  nailedBackClearance?: number; // mm inset per edge for nailed Masonite (default 1)
  grooveAssemblyClearance?: number; // total mm width/height assembly clearance inside grooves (default 2)
  edgingThickness: number; // 0.4-10 mm (default 0.4 for boards)
  doorEdgingThickness?: number; // 0.4-10 mm (default 1 for doors)
  gableEdgingThickness?: number; // 0.4-10 mm (default 0.4, falls back to edgingThickness)
  topFillerEdgingThickness?: number; // 0.4-10 mm (default 0.4, falls back to edgingThickness)
  kickplateEdgingThickness?: number; // 0.4-10 mm (default 0.4, falls back to edgingThickness)
}

export interface CabinetSpec {
  id: string;
  name: string;
  type: CabinetType;
  // Position in room run (mm)
  x: number; // distance from left wall (left - right)
  z?: number; // distance from back wall (front - back, default 0)
  elevation: number; // height from floor to bottom of kickplate (up - down)
  rotationY?: number; // rotation around vertical Y axis in degrees (0-360)
  islandZ?: number; // legacy/alias mm distance from back wall for freestanding island units
  islandSizePreset?: '600' | '900' | 'custom';
  // Box dimensions (mm) - carcass height excluding kickplate & top filler (for islands, depth = total top depth)
  width: number;
  height: number;
  depth: number;
  cornerReturnLength?: number; // L-corner return leg length (default 900mm)
  cornerLeadDoor?: 'left' | 'right'; // Which corner door opens first (overlaps the other)
  // Interior
  shelfCount: number;
  shelfDepth?: number; // optional custom shelf depth mm (clamped to usable inner depth)
  shelfWidth?: number; // optional custom shelf width mm when dividers === 0
  shelvesAdjustable: boolean;
  customShelves?: CustomShelfSpec[]; // custom full-width and left/right-of-divider shelves
  drawerCount: number;
  drawerHeights: number[]; // mm per drawer front
  drawersExternal: boolean; // true = drawers exposed below doors or full drawer bank; false = internal behind doors
  internalDrawerWidthMode?: 'full' | 'partial'; // full = bay width + top shelf; partial = custom width + vertical side & top divider
  internalDrawerWidth?: number; // mm when internalDrawerWidthMode === 'partial'
  internalDrawerSide?: 'left' | 'right'; // placement inside bay when partial
  hangingRail: boolean;
  hangingRailHeight: number; // mm from carcass bottom
  dividers: number; // 0-3 vertical dividers
  dividerHeightMode?: 'full' | 'custom';
  dividerHeight?: number; // custom divider height mm when dividerHeightMode === 'custom'
  dividerDepth?: number; // optional custom divider depth mm
  dividerOffsetMm?: number; // optional X offset from inside of left gable for 1st divider
  suitcaseBox: SuitcaseBoxSpec;
  // Doors
  doorCount: number; // 0 to 6
  doorStyle?: DoorStyle;
  doorOpeningDirection?: 'hinged' | 'top_lift_gas';
  hingeCountOverride?: 'auto' | number;
  hingeSide: HingeSide;
  doorWidthMode: 'equal' | 'custom';
  customDoorWidths: number[]; // mm
  doorMount: DoorMount;
  doorGap: number; // default 2mm per side (4mm width/height allowance per door)
  deskPedestalSide?: 'left' | 'right' | 'none';
  // Specialized cabinet & appliance options
  blindSide?: 'left' | 'right'; // for non-turning blind corner cabinet
  blindPanelWidth?: number; // mm blank panel width before access door
  fridgeMode?: 'single' | 'double';
  fridgeTopBox?: boolean;
  fridgeTopBoxHeight?: number;
  wineRackRows?: number;
  wineRackCols?: number;
  binCount?: number; // 1 or 2 internal pull-out bins
  spiceTierCount?: number; // 2 or 3 pull-out spice tiers
  microwaveRecessHeight?: number; // mm microwave opening height
  appliance?: ApplianceSpec;
  leftFiller: FillerPanelSpec;
  rightFiller: FillerPanelSpec;
  leftExposedGable?: ExposedGableSpec;
  rightExposedGable?: ExposedGableSpec;
  exposedGableMatchDoor?: boolean;
  // Hardware & handles
  handleType: HandleType;
  handleColor?: HandleColor;
  handlePosition: HandlePosition;
  handleLength: number; // mm (e.g. 160)
  hingeType: HingeHardwareType;
  runnerType: RunnerHardwareType;
  hardwareConfig?: HardwareSelectionSpec;
  // Plinth, Cleats, Smart Joining, Countertop & Top Filler
  kickplate: KickplateSpec;
  plinth?: PlinthSpec;
  cleatConfig?: CleatSpec;
  smartJoin?: SmartJoinSpec;
  topFiller: TopFillerSpec;
  worktop?: WorktopSpec;
  // Materials
  materials: CabinetMaterialSpec;
  // Per-part cutting list overrides keyed by partKey
  partOverrides: Record<string, PartOverride>;
}

export interface RoomOpening {
  id: string;
  kind: 'window' | 'door';
  wall: 'back' | 'left' | 'right';
  offset: number; // mm from start of wall
  width: number; // mm
  height: number; // mm
  sillHeight: number; // mm from floor (0 for doors)
}

export interface RoomRun {
  id: string;
  name: string;
  wallWidth: number; // mm
  wallHeight: number; // ceiling height mm
  roomDepth: number; // mm
  backWall?: boolean;
  leftWall: boolean;
  rightWall: boolean;
  wallColor: string;
  cabinets: CabinetSpec[];
  openings?: RoomOpening[];
}

export interface SheetSettings {
  sheetLength: number; // default 2750 mm
  sheetWidth: number; // default 1830 mm
  sawKerf: number; // default 4 mm
  trimMargin: number; // default 10 mm per edge (or 0)
  edgingWastePercent: number; // default 10%
}

export interface CostingSettings {
  sheetPricesByThickness: Record<number, number>; // ZAR per sheet e.g. 16mm: 980, 18mm: 1120, 3mm: 360, 6mm: 520
  edgingPricePerMetre: Record<number, number>; // ZAR per m e.g. 1mm: 12, 2mm: 18
  hingePrice: number;
  handlePrice: number;
  pushLatchPrice?: number;
  runnerPricePerPair: number;
  shelfPinPrice: number;
  screwCamSetPrice: number;
  hangingRailPricePerMetre: number;
  aluKickplatePricePerMetre: number;
  plinthTimberPricePerMetre?: number;
  cleatTimberPricePerMetre?: number;
  levellingFootPrice?: number;
  formicaPricePerMetre?: number;
  granitePricePerSqm?: number;
  quartzPricePerSqm?: number;
  labourAmount: number;
  deliveryAmount: number;
  markupPercent: number;
  includeVat: boolean;
  vatPercent: number;
  quoteValidityDays: number;
  businessName: string;
}

export interface HardwareOverrideEntry {
  qty?: number;
  specOverride?: string;
  note?: string;
}

export type UserRole = 'client' | 'company_admin' | 'admin' | 'support_staff';
export type LoginRoleSelection = 'client' | 'admin' | 'support_staff';
export type AccountType = 'individual' | 'company';
export type CompanyPackageType = 'pkg_5' | 'pkg_10' | 'pkg_10_plus';
export type BillingCycle = 'monthly' | 'annual';
export type SubscriptionStatus = 'trial' | 'active' | 'grace_period' | 'expired' | 'cancelled';

export interface CompanyProfile {
  organisationName: string;
  details: string;
  phone: string;
  email: string;
  logoDataUrl: string | null;
}

export type SubscriptionPlan = 'free' | 'monthly' | 'annual';

export interface SubscriptionState {
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  packageCode?: string;
  seatCount?: number;
  billingCycle?: BillingCycle;
  freeProjectsUsed: number;
  freeProjectLimit: number;
  renewedAt: string | null;
  expiresAt: string | null;
  graceEndsAt?: string | null;
}

export interface RegisteredDeviceRecord {
  id: string;
  userId: string;
  installationId: string;
  deviceName: string;
  platformLabel: string;
  hasHardwareKey: boolean;
  hasPasskey: boolean;
  status: 'active' | 'revoked';
  activatedAt: string;
  lastActiveAt: string;
  revokedAt?: string | null;
  revokedReason?: string | null;
}

export interface DeviceChangeRecord {
  id: string;
  userId: string;
  previousDeviceId: string | null;
  previousDeviceName: string;
  newDeviceId: string;
  newDeviceName: string;
  changeDate: string;
  billingMonthKey: string;
  reason: string;
  isFree: boolean;
  feePaid: number;
  currency: string;
  paymentReference: string | null;
  adminOverrideByUserId: string | null;
}

export interface SubscriptionPricingConfig {
  currency: string;
  taxPercent: number;
  gracePeriodDays: number;
  individualMonthlyPrice: number;
  individualAnnualPrice: number;
  company5MonthlyPrice: number;
  company5AnnualPrice: number;
  company10MonthlyPrice: number;
  company10AnnualPrice: number;
  company10PlusPerSeatMonthlyPrice: number;
  company10PlusPerSeatAnnualPrice: number;
  company10PlusVolumeDiscountPercent: number;
  extraDeviceChangeFee: number;
  deviceChangeSubscriptionDurationDays: number;
  promoLabel: string;
  promoDiscountPercent: number;
  enabledPaymentMethods: string[];
  notificationTiming: {
    expiryReminderDaysBefore: number[];
    sendWelcomeEmail: boolean;
    sendSecurityAlerts: boolean;
  };
}

export interface CompanyPricingBreakdown {
  packageType: CompanyPackageType;
  seatCount: number;
  billingCycle: BillingCycle;
  currency: string;
  normalPrice: number;
  discountPercent: number;
  discountAmount: number;
  finalPriceExclTax: number;
  taxAmount: number;
  finalPriceInclTax: number;
  totalSavings: number;
  costPerEmployee: number;
}

export interface CompanyMemberRecord {
  id: string;
  companyId: string;
  userId: string | null;
  email: string;
  fullName: string;
  companyRole: 'company_admin' | 'employee';
  status: 'invited' | 'active' | 'disabled' | 'revoked';
  invitedAt: string;
  joinedAt: string | null;
  revokedAt: string | null;
  lastLoginAt: string | null;
  activeDeviceName?: string | null;
  activeDeviceActivatedAt?: string | null;
}

export interface CompanyLicenceRecord {
  id: string;
  companyId: string;
  seatNumber: number;
  assignedMemberId: string | null;
  assignedUserId: string | null;
  status: 'available' | 'assigned';
  assignedAt: string | null;
}

export interface CompanySummary {
  id: string;
  name: string;
  packageType: CompanyPackageType;
  seatLimit: number;
  seatsUsed: number;
  seatsAvailable: number;
  members: CompanyMemberRecord[];
  licences: CompanyLicenceRecord[];
  subscription: SubscriptionState;
}

export interface PaymentRecord {
  id: string;
  ownerType: AccountType;
  ownerId: string;
  userId: string;
  purpose: 'subscription' | 'company_package' | 'extra_seats' | 'device_change' | 'renewal';
  provider: string;
  amount: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
  status: 'pending' | 'confirmed' | 'failed' | 'refunded';
  providerTxId: string;
  webhookVerified: boolean;
  description: string;
  createdAt: string;
  confirmedAt: string | null;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  paymentId: string;
  recipientName: string;
  recipientEmail: string;
  description: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
  status: 'paid' | 'pending' | 'void';
  issuedAt: string;
}

export type SupportTicketStatus =
  | 'New'
  | 'Waiting for Agent'
  | 'Assigned'
  | 'In Progress'
  | 'Waiting for Customer'
  | 'Escalated to Admin'
  | 'Resolved'
  | 'Closed';

export type SupportCategory =
  | 'general'
  | 'design_help'
  | 'cutting_list'
  | 'payment'
  | 'security'
  | 'missing_data'
  | 'bug';

export interface SupportMessageRecord {
  id: string;
  ticketId: string;
  senderRole: 'customer' | 'ai' | 'agent' | 'admin' | 'system';
  senderId: string | null;
  senderName: string;
  body: string;
  isInternalNote: boolean;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  ticketNumber: string;
  userId: string;
  userEmail: string;
  userName: string;
  companyName: string;
  subscriptionSummary: string;
  category: SupportCategory;
  subject: string;
  status: SupportTicketStatus;
  assignedAgentId: string | null;
  assignedAgentName?: string | null;
  aiEscalated: boolean;
  escalationReason: string;
  stepsAttempted: string[];
  errorContext: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  messages?: SupportMessageRecord[];
}

export interface SecurityAuditLogRecord {
  id: string;
  timestamp: string;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  eventType: string;
  severity: 'info' | 'warning' | 'critical';
  summary: string;
  details: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  recipientEmail: string;
  channel: 'email' | 'in_app';
  category: string;
  subject: string;
  bodyPreview: string;
  read: boolean;
  createdAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  role: UserRole;
  accountType: AccountType;
  companyId: string | null;
  emailVerified: boolean;
  mfaEnabled: boolean;
  totpEnabled?: boolean;
  billingTimezone: string;
  status: 'pending_verification' | 'active' | 'suspended' | 'locked';
  company: CompanyProfile;
  subscription: SubscriptionState;
  activeDevice: RegisteredDeviceRecord | null;
  deviceChangesThisMonth: number;
  freeDeviceChangesRemaining: number;
  createdAt: string;
}

export interface Project {
  id: string;
  name: string;
  clientName: string;
  clientPhone?: string;
  clientEmail?: string;
  projectLocation?: string;
  preferredBoardColorId?: string;
  notes: string;
  updatedAt: string;
  runs: RoomRun[];
  activeRunId: string;
  sheetSettings: SheetSettings;
  costing: CostingSettings;
  hardwareOverrides?: Record<string, HardwareOverrideEntry>;
  doorSizingStandard?: 'edge1_side2' | 'edge2_gap2' | 'custom';
}

export interface ScrewFixingPoint {
  x: number; // mm local to cabinet or assembly
  y: number;
  z: number;
  face: string;
  screwSpec: string;
  avoidHardwareNote?: string;
}

export interface JointDetail {
  assemblyId: string;
  role: string;
  totalSpanMm: number;
  sections: {
    partKey: string;
    name: string;
    lengthMm: number;
    xOffsetMm: number;
  }[];
  jointPositionsMm: number[];
  jointMethod: string;
  hardwareRequired: string;
  instructions: string;
  isSinglePiece: boolean;
  isManualJoint: boolean;
}

export interface SafetyWarning {
  id: string;
  cabinetId: string;
  cabinetName: string;
  severity: 'error' | 'warning' | 'info';
  category: 'hinge' | 'runner' | 'plinth' | 'cleat' | 'groove' | 'joining';
  message: string;
  recommendation: string;
}

export interface GeneratedPanel {
  partKey: string;
  cabinetId: string;
  cabinetName: string;
  runId: string;
  runName: string;
  name: string;
  category:
    | 'carcass'
    | 'shelf'
    | 'door'
    | 'drawer'
    | 'back'
    | 'kickplate'
    | 'plinth'
    | 'cleat'
    | 'filler'
    | 'worktop'
    | 'hardware_visual';
  boardMaterialKind?: 'melamine' | 'masonite' | 'timber' | 'aluminium' | 'worktop';
  // Local 3D box coordinates relative to cabinet origin (left-bottom-back at 0,0,0) in mm
  x: number;
  y: number;
  z: number;
  w: number; // X dimension (width)
  h: number; // Y dimension (height)
  d: number; // Z dimension (depth/thickness)
  // Cutting dimensions
  cutLength: number;
  cutWidth: number;
  widthW: number;
  lengthL: number;
  orientation: ComponentOrientation;
  verticalFaceAxis: VerticalFaceAxis;
  swapWL?: boolean;
  thickness: number;
  colorId: string;
  edging: EdgeSpec;
  grain: GrainDirection;
  backMethod?: BackMount;
  grooveSpec?: GrooveMachiningSpec;
  isAluminium?: boolean;
  aluminiumFinish?: AluminiumFinish;
  isTimber?: boolean;
  assemblyId?: string;
  sectionIndex?: number;
  sectionTotal?: number;
  jointMethod?: string;
  fixingInstructions?: string;
  fixingPoints?: ScrewFixingPoint[];
  plinthRole?: string;
  cleatRole?: string;
  doorStyle?: DoorStyle;
  isGlazingOnly?: boolean;
  hingeCount?: number;
  hingeYs?: number[]; // world/local Y centers (mm from floor) for each door hinge
  hingeSideDir?: 'left' | 'right';
  worktopMaterial?: WorktopMaterial;
  worktopProfile?: WorktopProfile;
  worktopPatternId?: string;
  hasSinkCutout?: boolean;
  hasHobCutout?: boolean;
  hasExtractorCutout?: boolean;
  isDoubleBoard?: boolean;
  doubleBoardQty?: number;
  doorOpeningDirection?: 'hinged' | 'top_lift_gas';
  // L-corner or 5-sided polygon extrusion (XZ footprint in mm)
  lShape?: {
    totalW: number;
    totalD: number;
    wingDepth: number;
    wingWidth?: number;
  };
  polygonShape?: [number, number][];
  // Interactive animation metadata
  animRole?:
    | 'door_left'
    | 'door_right'
    | 'door_top_lift'
    | 'drawer'
    | 'top_door_left'
    | 'top_door_right'
    | 'corner_door_z'
    | 'corner_door_x';
  animId?: string;
  hasHandle?: boolean;
  cornerDoorOrder?: 'lead' | 'second';
  doorAngleY?: number; // base rotation around Y axis in radians (for 45deg grocery corner door)
  pivotX?: number;
  pivotY?: number;
  pivotZ?: number;
}

export interface CuttingPart {
  id: string;
  partKey: string;
  runId: string;
  runName: string;
  cabinetId: string;
  cabinetName: string;
  name: string;
  category?: GeneratedPanel['category'];
  boardMaterialKind?: GeneratedPanel['boardMaterialKind'];
  qty: number;
  length: number; // matches lengthL
  width: number;  // matches widthW
  widthW: number;
  lengthL: number;
  orientation: ComponentOrientation;
  verticalFaceAxis: VerticalFaceAxis;
  swapWL?: boolean;
  thickness: number;
  boardMaterialLabel: string;
  colorId: string;
  colorName: string;
  colorCode: string;
  colorFinish: string;
  colorHex: string;
  grain: GrainDirection;
  edging: EdgeSpec;
  wlNotation: WLNotation;
  physicalEdgeLabels: string[];
  edgingColorName: string;
  edgingColorHex: string;
  backMethod?: BackMount;
  grooveSpec?: GrooveMachiningSpec;
  assemblyId?: string;
  jointMethod?: string;
  fixingInstructions?: string;
  isDoubleBoard?: boolean;
  wideEdgeThickness?: number;
}

export interface PlacedPart {
  partId: string;
  label: string;
  cabinetName: string;
  x: number;
  y: number;
  w: number; // along sheetLength
  h: number; // along sheetWidth
  rotated: boolean;
  oversized?: boolean;
  colorHex: string;
  edgingSummary: string;
  origWidthW: number;
  origLengthL: number;
  origWLNotation: WLNotation;
  sheetWidthW: number;
  sheetLengthL: number;
  sheetWLNotation: WLNotation;
  grain: GrainDirection;
  physicalEdgeLabels: string[];
  edgeRect: {
    top: boolean;
    bottom: boolean;
    left: boolean;
    right: boolean;
    topLabel?: string;
    bottomLabel?: string;
    leftLabel?: string;
    rightLabel?: string;
  };
  backMethod?: BackMount;
  grooveRect?: {
    side: 'top' | 'bottom' | 'left' | 'right';
    setback: number;
    width: number;
    depth: number;
    description: string;
  };
}

export interface OptimisedSheet {
  index: number;
  sheetLength: number;
  sheetWidth: number;
  usedArea: number;
  wastePercent: number;
  oversizedCount?: number;
  parts: PlacedPart[];
}

export interface MaterialSheetGroup {
  groupKey: string;
  thickness: number;
  boardMaterialLabel: string;
  colorId: string;
  colorName: string;
  colorCode: string;
  colorHex: string;
  totalParts: number;
  oversizedCount?: number;
  sheets: OptimisedSheet[];
  totalWastePercent: number;
}

export interface EdgingSummaryItem {
  colorId: string;
  colorName: string;
  colorHex: string;
  thickness: number;
  netMetres: number;
  withWasteMetres: number;
  isWideDouble?: boolean;
}

export interface WorktopCutPiece {
  pieceLabel: string;
  startMm: number;
  endMm: number;
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  joinAfterMm: number | null;
  cutoutNotes: string[];
}

export interface WorktopCutPlan {
  runId: string;
  runName: string;
  patternName: string;
  material: WorktopMaterial;
  totalRunLengthMm: number;
  stockSlabLengthMm: number; // e.g. 3600
  stockSlabWidthMm: number;  // 600..900
  stockSlabsRequired: number;
  pieces: WorktopCutPiece[];
  offcutsMm: number[];
  joinOffsetsMm: number[];
  wastePercent: number;
  savingNotes: string[];
}

export interface WorktopSummaryItem {
  id: string;
  cabinetName: string;
  runName: string;
  material: WorktopMaterial;
  profile: WorktopProfile;
  profileLabel: string;
  patternId: string;
  patternName: string;
  patternHex: string;
  length: number; // mm
  width: number; // mm
  thickness: number; // mm
  slabLengthMm?: number;
  slabWidthMm?: number;
  linearMetres: number;
  areaSqm: number;
  hasSinkCutout: boolean;
  hasHobCutout?: boolean;
  isIsland: boolean;
  isUpstand?: boolean;
  isLShape?: boolean;
}

export interface PlinthScheduleRow {
  cabinetId: string;
  cabinetName: string;
  partName: string;
  role: string;
  qty: number;
  length: number;
  width: number;
  thickness: number;
  material: string;
  edging: string;
  assemblyId?: string;
  fixingInstructions: string;
}

export interface CleatScheduleRow {
  cabinetId: string;
  cabinetName: string;
  partName: string;
  role: string;
  profileLabel: string;
  qty: number;
  length: number;
  width: number;
  thickness: number;
  material: string;
  screwCount: number;
  fixingInstructions: string;
}

export interface HandleDrillingEntry {
  cabinetId: string;
  cabinetName: string;
  frontLabel: string;
  frontWidthMm: number;
  frontHeightMm: number;
  handleType: HandleType;
  handleCount: number;
  ctcMm: number;
  overallLengthMm: number;
  finish: HandleColor;
  finishLabel: string;
  isAutoRecommendedFinish: boolean;
  holes: { xFromLeftMm: number; yFromBottomMm: number }[];
  notes: string;
}

export interface HingeBoringSpec {
  partId: string;
  partKey: string;
  runName: string;
  finishedWidthMm: number;
  finishedHeightMm: number;
  rawWidthW: number;
  rawLengthL: number;
  frontHingeSide: 'left' | 'right' | null;
  edgeToCentreMm: number | null;
  status: 'ready' | 'review' | 'manual';
  holes: {
    number: number;
    xFromBackLeftMm: number;
    yFromBottomMm: number;
    yFromTopMm: number;
  }[];
  notes: string[];
}

export interface HingeSpecEntry {
  boring?: HingeBoringSpec;
  cabinetId: string;
  cabinetName: string;
  doorLabel: string;
  doorWidthMm: number;
  doorHeightMm: number;
  estimatedWeightKg: number;
  brand: HingeBrand;
  modelName: string;
  openingAngleDeg: number;
  qty: number;
  cupDiameterMm: number;
  cupSetbackMm: number;
  mountingPlateSpec: string;
  hingePositionsFromBottomMm: number[];
  warnings: string[];
}

export interface RunnerSpecEntry {
  cabinetId: string;
  cabinetName: string;
  drawerLabel: string;
  brand: RunnerBrand;
  modelName: string;
  mountKind: 'side_mount' | 'undermount' | 'roller';
  softClose: boolean;
  recommendedLengthMm: number;
  runnerLengthMm: number;
  usableInnerDepthMm: number;
  boxWidthMm: number;
  boxDepthMm: number;
  widthClearanceMm: number;
  sideClearanceMm: number;
  rearClearanceMm: number;
  qtyPairs: number;
  accessories: string;
  warnings: string[];
}

export interface HardwareScheduleRow {
  key: string;
  category:
    | 'hinge'
    | 'runner'
    | 'handle'
    | 'latch'
    | 'stay'
    | 'fastener'
    | 'screw'
    | 'plug'
    | 'bit'
    | 'cover'
    | 'support'
    | 'rail'
    | 'rack'
    | 'bin'
    | 'kickplate'
    | 'foot'
    | 'joint';
  name: string;
  specification: string;
  sizeLabel?: string;
  calculatedQty: number;
  overrideQty?: number;
  effectiveQty: number;
  unit: string;
  isOverridden: boolean;
  note?: string;
  unitPrice: number;
  totalCost: number;
  cabinetBreakdown: string[];
}

export interface ScrewScheduleItem {
  key: string;
  name: string;
  size: string;
  qty: number;
  purpose: string;
}

export interface DrillBitScheduleItem {
  key: string;
  name: string;
  bitType: string;
  qty: number;
  purpose: string;
}

export interface StickerCoverScheduleItem {
  colorName: string;
  colorHex: string;
  diameterMm: number;
  qty: number;
  sheetsNeeded: number;
  purpose: string;
}

export interface HardwareSummary {
  hinges: { type: HingeHardwareType; label: string; qty: number }[];
  runners: { type: RunnerHardwareType; label: string; closingAction: 'standard' | 'soft_close'; runnerLengthMm: number; pairs: number }[];
  handles: {
    type: HandleType;
    color: HandleColor;
    colorLabel: string;
    colorHex: string;
    label: string;
    length: number;
    ctcMm?: number;
    overallLengthMm?: number;
    qty: number;
  }[];
  pushLatches: number;
  shelfPins: number;
  assemblyFasteners: number;
  hangingRailMetres: number;
  railBrackets: number;
  aluKickplateMetres: number;
  kickplateClips: number;
  levellingFeet?: number;
  plinthScrews?: number;
  cleatScrews?: number;
  fischerPlugs8mm?: number;
  timberFrameScrews40x60?: number;
  kickplateScrews?: number;
  jointConnectors?: number;
  screwsBreakdown?: ScrewScheduleItem[];
  bitsBreakdown?: DrillBitScheduleItem[];
  stickerCoversBreakdown?: StickerCoverScheduleItem[];
  detailedSchedule?: HardwareScheduleRow[];
}


