import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Crown,
  FolderOpen,
  LayoutGrid,
  Moon,
  Palette,
  Plus,
  Redo2,
  Settings,
  SlidersHorizontal,
  Sun,
  Undo2,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { BrandLogo } from './components/BrandLogo';
import { Canvas2D } from './components/Canvas2D';
import { ColorLibraryModal, ColorTargetRole } from './components/ColorLibraryModal';
import { CuttingListView } from './components/CuttingListView';
import { InspectorSheet } from './components/InspectorSheet';
import { MainMenu, MenuTemplateId } from './components/MainMenu';
import { NewProjectModal } from './components/NewProjectModal';
import { OptimiserView } from './components/OptimiserView';
import { OfflineBanner, PWAInstallButton } from './components/PWAControls';
import { ProjectModal } from './components/ProjectModal';
import { QuoteView } from './components/QuoteView';
import { SettingsView } from './components/SettingsView';
import { SubscriptionModal } from './components/SubscriptionModal';
import { SupportChatWidget } from './components/SupportChatWidget';
import { Viewport3D } from './components/Viewport3D';
import {
  DEFAULT_PG_BISON_COLORS,
  buildMaterialsForPreferredColor,
  createDefaultCabinet,
  createInitialProject,
  createTemplateRun,
  normalizeProjectDoorSizing,
} from './data/pgBisonColors';
import { buildCuttingReportForProjects } from './engine/cuttingList';
import { getCabinetTotalFootprint } from './engine/geometry';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';
import {
  firebaseLogout,
  fsDeleteProject,
  fsGetPalettes,
  fsListProjects,
  fsSavePalettes,
  fsSaveProject,
  fsUpdateCompanyProfile,
  isFirebaseSessionActive,
  syncFirebaseUserRecord,
} from './services/firebaseBackend';
import {
  ApiError,
  apiDeleteProject,
  apiGetPalettes,
  apiListProjects,
  apiLogout,
  apiSavePalettes,
  apiSaveProject,
  apiUpdateCompany,
  setAuthToken,
} from './services/api';
import {
  deleteProjectById,
  getActiveProjectId,
  loadAllProjects,
  loadColorLibrary,
  loadThemePreference,
  loadUnitPreference,
  saveColorLibrary,
  saveProject,
  saveThemePreference,
  saveUnitPreference,
  setActiveProjectId,
} from './storage/db';
import {
  AppTab,
  AuthUser,
  CabinetSpec,
  CabinetType,
  CompanyProfile,
  ComponentOrientation,
  DesignViewportMode,
  DisplayUnit,
  EdgeSpec,
  GrainDirection,
  HardwareOverrideEntry,
  MelamineColor,
  Project,
  RoomRun,
} from './types';
import { formatDim } from './utils/units';
import {
  initNativeShell,
  registerNativeBackButton,
  syncNativeStatusBar,
} from './services/nativeBridge';

const CABINET_CATALOG: { type: CabinetType; label: string; desc: string }[] = [
  { type: 'wardrobe', label: 'Wardrobe', desc: 'Built-in / freestanding · 3–5 hinges/door' },
  { type: 'base', label: 'Base Unit', desc: 'Kitchen base + worktop · 2 hinges/door' },
  { type: 'drawer', label: 'Base Drawer Bank', desc: 'Bottom unit, 2–5 drawers + worktop' },
  { type: 'wall', label: 'Top Cupboard', desc: 'Upper kitchen cupboard (side or gas-lift)' },
  { type: 'corner_wall', label: 'Corner Top Cupboard', desc: 'Upper 90° L-corner wall cupboard' },
  { type: 'pedestal', label: 'Pedestal', desc: 'Bedside / office 2-drawer pedestal' },
  { type: 'tall', label: 'Tall Pantry', desc: 'Full-height utility · 4 hinges/door' },
  { type: 'sink', label: 'Sink Base', desc: 'Open top rail sink box + cutout top' },
  { type: 'oven_hob', label: 'Oven & Stove Hob', desc: 'Under-counter oven housing + hob cutout' },
  { type: 'microwave', label: 'Microwave Cabinet', desc: 'Open microwave recess + top gas-lift door' },
  { type: 'extractor_top', label: 'Extractor Top Cupboard', desc: 'Small upper hood recess cupboard' },
  { type: 'fridge_opening', label: 'Fridge Opening', desc: 'Single (780mm) or Double Door (980mm) + top box' },
  { type: 'corner', label: 'Corner Base (L-Shape)', desc: '900×900 L-corner · 2 hinges/door' },
  { type: 'blind_corner', label: 'Blind Corner (1-Side)', desc: 'Straight corner (does not turn) beside stove/washer' },
  { type: 'grocery_corner', label: 'Corner Grocery Unit', desc: '900×900 pantry · 4 hinges on door' },
  { type: 'broom_closet', label: 'Broom Closet', desc: 'Tall broom bay + upper shelves' },
  { type: 'spice_rack', label: 'Pull-Up Spice Rack', desc: 'Narrow base pull-out 2–3 wire baskets' },
  { type: 'wine_wood', label: 'Wine Cabinet (Wood Rack)', desc: 'Melamine bottle grid cubbies' },
  { type: 'wine_steel', label: 'Wine Cabinet (Steel Rack)', desc: 'Brushed steel wire bottle frame' },
  { type: 'bin', label: 'Bin Cabinet', desc: 'Pull-out single or dual recycling waste bins' },
  { type: 'washing_machine', label: 'Washing Machine Housing', desc: '650mm appliance bay + worktop' },
  { type: 'island', label: 'Kitchen Island (900mm)', desc: '600/900/Custom · Quartz & Granite only' },
  { type: 'desk', label: 'Study Desk', desc: 'Worktop & pedestal drawers' },
  { type: 'chest', label: 'Chest of Drawers', desc: 'Freestanding drawer chest' },
];

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<'auth' | 'menu' | 'designer'>('auth');
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectIdState, setActiveProjectIdState] = useState<string>('');
  const [colors, setColors] = useState<MelamineColor[]>(() => loadColorLibrary());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [unit, setUnit] = useState<DisplayUnit>(() => loadUnitPreference());

  const [tab, setTab] = useState<AppTab>('design');
  const [viewportMode, setViewportMode] = useState<DesignViewportMode>('3d');
  const [presentationMode, setPresentationMode] = useState(false);
  const [selectedCabinetId, setSelectedCabinetId] = useState<string | null>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [showAddUnitMenu, setShowAddUnitMenu] = useState(false);
  const [showColorModal, setShowColorModal] = useState(false);
  const [colorRole, setColorRole] = useState<ColorTargetRole>('doorColorId');
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [newProjectTemplate, setNewProjectTemplate] = useState<MenuTemplateId>('kitchen_base_wall');
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [subscriptionTab, setSubscriptionTab] = useState<
    'plans' | 'team' | 'device' | 'invoices' | 'notifications'
  >('plans');
  const [subscriptionReason, setSubscriptionReason] = useState<string | null>(null);
  const [pendingSaveProject, setPendingSaveProject] = useState<Project | null>(null);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [cutFilterRunId, setCutFilterRunId] = useState<string>('all');
  const [extraProjectIds, setExtraProjectIds] = useState<string[]>([]);
  const [supportOpen, setSupportOpen] = useState(false);

  // Undo / Redo stacks for active project
  const [undoStack, setUndoStack] = useState<Project[]>([]);
  const [redoStack, setRedoStack] = useState<Project[]>([]);
  const cloudSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fallback workspace project if opening Settings from Menu before creating Project #1
  const fallbackProject = useMemo(() => createInitialProject(), []);

  // Apply dark mode class to <html> and keep native status bar matched
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveThemePreference(theme);
    void syncNativeStatusBar(theme);
  }, [theme]);

  // Initialize Capacitor native shell (splash screen, status bar, keyboard) once mounted
  useEffect(() => {
    void initNativeShell(theme);
  }, []);

  // Android hardware back button navigation (modal -> sheet -> presentation -> tab -> menu -> minimize)
  useEffect(() => {
    return registerNativeBackButton(() => {
      if (showAddUnitMenu) {
        setShowAddUnitMenu(false);
        return true;
      }
      if (showColorModal) {
        setShowColorModal(false);
        return true;
      }
      if (showNewProjectModal) {
        setShowNewProjectModal(false);
        return true;
      }
      if (showProjectModal) {
        setShowProjectModal(false);
        return true;
      }
      if (showSubscriptionModal) {
        setShowSubscriptionModal(false);
        return true;
      }
      if (supportOpen) {
        setSupportOpen(false);
        return true;
      }
      if (mobileInspectorOpen) {
        setMobileInspectorOpen(false);
        return true;
      }
      if (presentationMode) {
        setPresentationMode(false);
        return true;
      }
      if (screen === 'designer' && tab !== 'design') {
        setTab('design');
        return true;
      }
      if (screen === 'designer') {
        setScreen('menu');
        return true;
      }
      return false;
    });
  }, [
    showAddUnitMenu,
    showColorModal,
    showNewProjectModal,
    showProjectModal,
    showSubscriptionModal,
    supportOpen,
    mobileInspectorOpen,
    presentationMode,
    screen,
    tab,
  ]);

  useEffect(() => {
    saveUnitPreference(unit);
  }, [unit]);

  // Seed IndexedDB cache safely after load
  useEffect(() => {
    loadAllProjects().catch(() => {});
  }, []);

  // Auth Readiness Gate: restore persistent Firebase Auth session on startup
  const [authReady, setAuthReady] = useState(false);
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && fbUser.emailVerified) {
        try {
          const user = await syncFirebaseUserRecord(fbUser);
          await handleAuthenticated(user);
        } catch (err) {
          console.error('Firebase session restore failed:', err);
        }
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const activeProject = useMemo(() => {
    return (
      projects.find((p) => p.id === activeProjectIdState) ??
      projects[0] ??
      fallbackProject
    );
  }, [activeProjectIdState, fallbackProject, projects]);

  const activeRun: RoomRun = useMemo(() => {
    return (
      activeProject.runs.find((r) => r.id === activeProject.activeRunId) ??
      activeProject.runs[0]
    );
  }, [activeProject]);

  const selectedCabinet: CabinetSpec | null = useMemo(() => {
    if (!selectedCabinetId) return null;
    return activeRun.cabinets.find((c) => c.id === selectedCabinetId) ?? null;
  }, [activeRun.cabinets, selectedCabinetId]);

  const syncProjectToCloudImmediate = useCallback(
    async (proj: Project): Promise<boolean> => {
      saveProject(proj);
      if (!authUser) return true;
      try {
        if (isFirebaseSessionActive() && auth.currentUser) {
          const updatedUser = await fsSaveProject(auth.currentUser.uid, proj);
          setAuthUser(updatedUser);
          setSaveBanner(null);
          return true;
        }
        const res = await apiSaveProject(proj);
        setAuthUser(res.user);
        setSaveBanner(null);
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 402) {
          setPendingSaveProject(proj);
          setSubscriptionReason(err.message);
          setShowSubscriptionModal(true);
          return false;
        }
        if (err instanceof ApiError) {
          setSaveBanner(err.message);
        } else if (err instanceof Error) {
          setSaveBanner(err.message);
        }
        return false;
      }
    },
    [authUser],
  );

  const scheduleCloudSave = useCallback(
    (proj: Project) => {
      saveProject(proj);
      if (!authUser) return;
      if (cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);
      cloudSaveTimerRef.current = setTimeout(() => {
        void syncProjectToCloudImmediate(proj);
      }, 650);
    },
    [authUser, syncProjectToCloudImmediate],
  );

  const handleAuthenticated = async (user: AuthUser) => {
    setAuthUser(user);
    setScreen('menu');
    if (user.role === 'admin' || user.role === 'support_staff') {
      return;
    }
    try {
      const useFb = isFirebaseSessionActive() && auth.currentUser;
      const [cloudProjects, cloudPalettes] = await Promise.all([
        useFb && auth.currentUser ? fsListProjects(auth.currentUser.uid) : apiListProjects(),
        useFb && auth.currentUser ? fsGetPalettes(auth.currentUser.uid) : apiGetPalettes(),
      ]);
      if (cloudPalettes && cloudPalettes.length > 0) {
        setColors(cloudPalettes);
        saveColorLibrary(cloudPalettes);
      }
      if (cloudProjects.length > 0) {
        const normalizedCloud = cloudProjects.map(normalizeProjectDoorSizing);
        const savedId = getActiveProjectId();
        const target = normalizedCloud.find((p) => p.id === savedId) ?? normalizedCloud[0];
        setProjects(normalizedCloud);
        setActiveProjectIdState(target.id);
        setSelectedCabinetId(target.runs[0]?.cabinets[0]?.id ?? null);
      } else {
        setProjects([]);
        setActiveProjectIdState('');
      }
    } catch {
      // Keep local state if transient error occurs
    }
  };

  const handleLogout = () => {
    if (cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);
    if (isFirebaseSessionActive()) {
      void firebaseLogout();
    } else {
      void apiLogout();
    }
    setAuthToken(null);
    setAuthUser(null);
    setScreen('auth');
    setPresentationMode(false);
  };

  const handleSaveCompany = async (patch: Partial<CompanyProfile>) => {
    if (!authUser) return;
    if (isFirebaseSessionActive() && auth.currentUser) {
      const updatedUser = await fsUpdateCompanyProfile(auth.currentUser.uid, patch);
      setAuthUser(updatedUser);
    } else {
      const res = await apiUpdateCompany(patch);
      setAuthUser(res.user);
    }
    // Sync active project costing business name if present
    if (patch.organisationName && projects.length > 0) {
      mutateActiveProject(
        (p) => ({
          ...p,
          costing: { ...p.costing, businessName: patch.organisationName! },
        }),
        false,
      );
    }
  };

  const handleCreateNewProject = async (rawProj: Project) => {
    const proj: Project = { ...rawProj, doorSizingStandard: 'edge1_side2' };
    const savedOk = await syncProjectToCloudImmediate(proj);
    if (!savedOk) {
      // Blocked by 1-free-project gate -> SubscriptionModal is now open with pendingSaveProject
      setShowNewProjectModal(false);
      return;
    }
    setProjects((l) => [proj, ...l.filter((x) => x.id !== proj.id)]);
    setActiveProjectIdState(proj.id);
    setActiveProjectId(proj.id);
    setUndoStack([]);
    setRedoStack([]);
    setCutFilterRunId('all');
    setExtraProjectIds([]);
    setSelectedCabinetId(proj.runs[0]?.cabinets[0]?.id ?? null);
    setShowNewProjectModal(false);
    setTab('design');
    setScreen('designer');
  };

  const mutateActiveProject = useCallback(
    (updater: (prev: Project) => Project, recordHistory = true) => {
      setProjects((prevList) => {
        if (prevList.length === 0) return prevList;
        const current =
          prevList.find((p) => p.id === activeProject.id) ?? prevList[0];
        if (!current) return prevList;
        if (recordHistory) {
          setUndoStack((u) => [...u.slice(-24), current]);
          setRedoStack([]);
        }
        const nextProj = {
          ...updater(current),
          updatedAt: new Date().toISOString(),
        };
        scheduleCloudSave(nextProj);
        return prevList.map((p) => (p.id === nextProj.id ? nextProj : p));
      });
    },
    [activeProject.id, scheduleCloudSave],
  );

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, activeProject]);
    setProjects((list) => list.map((p) => (p.id === prev.id ? prev : p)));
    scheduleCloudSave(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, activeProject]);
    setProjects((list) => list.map((p) => (p.id === next.id ? next : p)));
    scheduleCloudSave(next);
  };

  const updateActiveRun = (patch: Partial<RoomRun>) => {
    mutateActiveProject((p) => ({
      ...p,
      runs: p.runs.map((r) => (r.id === activeRun.id ? { ...r, ...patch } : r)),
    }));
  };

  const updateCabinet = (cabId: string, updater: (c: CabinetSpec) => CabinetSpec) => {
    mutateActiveProject((p) => ({
      ...p,
      runs: p.runs.map((r) =>
        r.id === activeRun.id
          ? { ...r, cabinets: r.cabinets.map((c) => (c.id === cabId ? updater(c) : c)) }
          : r,
      ),
    }));
  };

  const handleAddCabinet = (type: CabinetType) => {
    // Inherit project's preferred outside board colour + white carcass & interior
    const prefColor = activeProject.preferredBoardColorId || 'pgb-white';
    const donor = selectedCabinet ?? activeRun.cabinets[0];
    const inheritedMaterials = donor
      ? { ...donor.materials }
      : buildMaterialsForPreferredColor(prefColor);
    const templateCab = createDefaultCabinet(
      type,
      0,
      { materials: inheritedMaterials },
      prefColor,
    );
    const templateFp = getCabinetTotalFootprint(templateCab);
    const newY0 = templateCab.elevation;
    const newY1 = templateFp.topY;

    // Snap new floor/wall cabinet right after any Y-overlapping cabinet along the wall (islands center in room)
    const isIsland = type === 'island';
    let nextX = 0;
    if (isIsland) {
      nextX = Math.max(0, Math.round((activeRun.wallWidth - templateFp.totalWidth) / 2));
    } else {
      const peers = activeRun.cabinets.filter((c) => {
        if (c.type === 'island') return false;
        const fp = getCabinetTotalFootprint(c);
        return fp.topY > newY0 + 10 && c.elevation < newY1 - 10;
      });
      for (const c of peers) {
        const fp = getCabinetTotalFootprint(c);
        nextX = Math.max(nextX, c.x + fp.totalWidth);
      }
      if (nextX >= activeRun.wallWidth) nextX = 0;
    }

    const newCab: CabinetSpec = { ...templateCab, x: nextX };

    mutateActiveProject((p) => ({
      ...p,
      runs: p.runs.map((r) =>
        r.id === activeRun.id ? { ...r, cabinets: [...r.cabinets, newCab] } : r,
      ),
    }));
    setSelectedCabinetId(newCab.id);
    setShowAddUnitMenu(false);
    setMobileInspectorOpen(true);
  };

  const handleDuplicateCabinet = (cabId: string) => {
    const src = activeRun.cabinets.find((c) => c.id === cabId);
    if (!src) return;
    const fp = getCabinetTotalFootprint(src);
    const clone: CabinetSpec = {
      ...JSON.parse(JSON.stringify(src)),
      id: `cab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${src.name} Copy`,
      x: Math.min(Math.max(0, activeRun.wallWidth - fp.totalWidth), src.x + fp.totalWidth),
    };
    mutateActiveProject((p) => ({
      ...p,
      runs: p.runs.map((r) =>
        r.id === activeRun.id ? { ...r, cabinets: [...r.cabinets, clone] } : r,
      ),
    }));
    setSelectedCabinetId(clone.id);
  };

  const handleDeleteCabinet = (cabId: string) => {
    mutateActiveProject((p) => ({
      ...p,
      runs: p.runs.map((r) =>
        r.id === activeRun.id
          ? { ...r, cabinets: r.cabinets.filter((c) => c.id !== cabId) }
          : r,
      ),
    }));
    if (selectedCabinetId === cabId) setSelectedCabinetId(null);
  };

  const handleSnapToWall = (cabId: string, side: 'left' | 'right') => {
    const cab = activeRun.cabinets.find((c) => c.id === cabId);
    if (!cab) return;
    const fp = getCabinetTotalFootprint(cab);
    const targetX = side === 'left' ? 0 : Math.max(0, activeRun.wallWidth - fp.totalWidth);
    updateCabinet(cabId, (c) => ({ ...c, x: targetX }));
  };

  const handleSnapToNeighbour = (cabId: string) => {
    const cab = activeRun.cabinets.find((c) => c.id === cabId);
    if (!cab) return;
    const fpSelf = getCabinetTotalFootprint(cab);
    const others = activeRun.cabinets
      .filter((o) => {
        if (o.id === cabId) return false;
        if ((cab.type === 'island') !== (o.type === 'island')) return false;
        const fpO = getCabinetTotalFootprint(o);
        return fpO.topY > cab.elevation + 10 && o.elevation < fpSelf.topY - 10;
      })
      .sort((a, b) => a.x - b.x);
    if (others.length === 0) return;

    // Snap flush to nearest Y-overlapping neighbour's right edge or closest left edge
    let bestX = others[0].x + getCabinetTotalFootprint(others[0]).totalWidth;
    let bestDist = Math.abs(cab.x - bestX);

    for (const o of others) {
      const fpO = getCabinetTotalFootprint(o);
      const rightEdge = o.x + fpO.totalWidth;
      const dRight = Math.abs(cab.x - rightEdge);
      if (dRight < bestDist) {
        bestDist = dRight;
        bestX = rightEdge;
      }
      const leftSnap = Math.max(0, o.x - fpSelf.totalWidth);
      const dLeft = Math.abs(cab.x - leftSnap);
      if (dLeft < bestDist) {
        bestDist = dLeft;
        bestX = leftSnap;
      }
    }
    updateCabinet(cabId, (c) => ({ ...c, x: bestX }));
  };

  const handleUpdateColors = (next: MelamineColor[]) => {
    setColors(next);
    saveColorLibrary(next);
    if (authUser) {
      if (isFirebaseSessionActive() && auth.currentUser) {
        void fsSavePalettes(auth.currentUser.uid, next).catch(() => {});
      } else {
        void apiSavePalettes(next).catch(() => {});
      }
    }
  };

  const handlePickColor = (role: ColorTargetRole, colorId: string) => {
    const applyToCab = (c: CabinetSpec): CabinetSpec => {
      if (role === 'topFillerColorId') {
        return {
          ...c,
          topFiller: { ...c.topFiller, colorId, useDoorColor: false },
        };
      }
      const gablePatch = role === 'gableColorId' ? { exposedGableMatchDoor: false } : {};
      return {
        ...c,
        ...gablePatch,
        materials: { ...c.materials, [role]: colorId },
      };
    };

    if (selectedCabinet) {
      updateCabinet(selectedCabinet.id, applyToCab);
    } else {
      // Apply to all cabinets in active run if none selected
      mutateActiveProject((p) => ({
        ...p,
        runs: p.runs.map((r) =>
          r.id === activeRun.id
            ? { ...r, cabinets: r.cabinets.map(applyToCab) }
            : r,
        ),
      }));
    }
  };

  const handleUpdatePartOverride = (
    cabinetId: string,
    partKey: string,
    override: {
      grain?: GrainDirection;
      edging?: Partial<EdgeSpec>;
      orientationOverride?: ComponentOrientation;
      swapWL?: boolean;
      doubleBoard?: boolean;
    },
  ) => {
    setProjects((prevList) =>
      prevList.map((proj) => {
        const ownsCab = proj.runs.some((r) => r.cabinets.some((c) => c.id === cabinetId));
        if (!ownsCab) return proj;
        const updatedProj: Project = {
          ...proj,
          updatedAt: new Date().toISOString(),
          runs: proj.runs.map((r) => ({
            ...r,
            cabinets: r.cabinets.map((c) => {
              if (c.id !== cabinetId) return c;
              const prevOv = c.partOverrides[partKey] ?? {};
              return {
                ...c,
                partOverrides: {
                  ...c.partOverrides,
                  [partKey]: {
                    grain: 'grain' in override ? override.grain : prevOv.grain,
                    edging: override.edging
                      ? { ...(prevOv.edging ?? {}), ...override.edging }
                      : prevOv.edging,
                    orientationOverride:
                      'orientationOverride' in override
                        ? override.orientationOverride
                        : prevOv.orientationOverride,
                    swapWL: 'swapWL' in override ? override.swapWL : prevOv.swapWL,
                    doubleBoard:
                      'doubleBoard' in override ? override.doubleBoard : prevOv.doubleBoard,
                  },
                },
              };
            }),
          })),
        };
        scheduleCloudSave(updatedProj);
        return updatedProj;
      }),
    );
  };

  const applyBackSpecToProject = useCallback(
    (
      backSpec: Pick<
        CabinetSpec['materials'],
        | 'backMount'
        | 'backThickness'
        | 'grooveWidth'
        | 'grooveDepth'
        | 'grooveSetback'
        | 'nailedBackClearance'
        | 'grooveAssemblyClearance'
      >,
    ) => {
      mutateActiveProject((p) => ({
        ...p,
        runs: p.runs.map((r) => ({
          ...r,
          cabinets: r.cabinets.map((c) => ({
            ...c,
            materials: {
              ...c.materials,
              ...backSpec,
            },
          })),
        })),
      }));
    },
    [mutateActiveProject],
  );

  const handleUpdateHardwareOverride = useCallback(
    (key: string, entry: HardwareOverrideEntry | null) => {
      mutateActiveProject((p) => {
        const nextOverrides = { ...(p.hardwareOverrides ?? {}) };
        if (entry === null) {
          delete nextOverrides[key];
        } else {
          nextOverrides[key] = entry;
        }
        return {
          ...p,
          hardwareOverrides: nextOverrides,
        };
      });
    },
    [mutateActiveProject],
  );

  const effectiveFilterRunId = useMemo(() => {
    if (cutFilterRunId === 'all') return 'all';
    return activeProject.runs.some((r) => r.id === cutFilterRunId) ? cutFilterRunId : 'all';
  }, [activeProject.runs, cutFilterRunId]);

  const extraIncludedProjects = useMemo(
    () => projects.filter((p) => p.id !== activeProject.id && extraProjectIds.includes(p.id)),
    [activeProject.id, extraProjectIds, projects],
  );

  const handleToggleExtraProject = useCallback((projectId: string) => {
    setExtraProjectIds((prev) =>
      prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId],
    );
  }, []);

  const cuttingReport = useMemo(
    () =>
      buildCuttingReportForProjects(
        activeProject,
        extraIncludedProjects,
        colors,
        effectiveFilterRunId === 'all' ? undefined : effectiveFilterRunId,
      ),
    [activeProject, colors, effectiveFilterRunId, extraIncludedProjects],
  );

  const rawCabForSummary = selectedCabinet ?? activeRun.cabinets[0];
  const rawMatSummary = rawCabForSummary?.materials;
  const rawMatchDoorGable = rawCabForSummary?.exposedGableMatchDoor !== false;
  const rawEffectiveGableColorId = rawMatchDoorGable
    ? rawMatSummary?.doorColorId ?? DEFAULT_PG_BISON_COLORS[2].id
    : rawMatSummary?.gableColorId ??
      rawMatSummary?.doorColorId ??
      DEFAULT_PG_BISON_COLORS[2].id;
  const selectedColorsSummary = {
    carcassColorId: rawMatSummary?.carcassColorId ?? DEFAULT_PG_BISON_COLORS[0].id,
    doorColorId: rawMatSummary?.doorColorId ?? DEFAULT_PG_BISON_COLORS[2].id,
    interiorColorId: rawMatSummary?.interiorColorId ?? DEFAULT_PG_BISON_COLORS[0].id,
    edgingColorId: rawMatSummary?.edgingColorId ?? DEFAULT_PG_BISON_COLORS[2].id,
    gableColorId: rawEffectiveGableColorId,
    gableEdgingColorId:
      rawMatSummary?.gableEdgingColorId ??
      (rawMatchDoorGable
        ? rawMatSummary?.edgingColorId ?? rawMatSummary?.doorColorId
        : rawEffectiveGableColorId) ??
      DEFAULT_PG_BISON_COLORS[2].id,
    topFillerColorId:
      rawCabForSummary?.topFiller.colorId ??
      (rawCabForSummary?.topFiller.useDoorColor !== false
        ? rawMatSummary?.doorColorId
        : rawMatSummary?.carcassColorId) ??
      DEFAULT_PG_BISON_COLORS[2].id,
  };

  const handleDeleteProjectAction = (id: string) => {
    deleteProjectById(id);
    setExtraProjectIds((prev) => prev.filter((eid) => eid !== id));
    if (authUser) {
      if (isFirebaseSessionActive() && auth.currentUser) {
        void fsDeleteProject(auth.currentUser.uid, id)
          .then((user) => setAuthUser(user))
          .catch(() => {});
      } else {
        void apiDeleteProject(id)
          .then((res) => setAuthUser(res.user))
          .catch(() => {});
      }
    }
    setProjects((list) => {
      const next = list.filter((p) => p.id !== id);
      if (activeProjectIdState === id) {
        if (next[0]) {
          setActiveProjectIdState(next[0].id);
          setActiveProjectId(next[0].id);
          setCutFilterRunId('all');
          setExtraProjectIds([]);
          setSelectedCabinetId(next[0].runs[0]?.cabinets[0]?.id ?? null);
        } else {
          setActiveProjectIdState('');
          setSelectedCabinetId(null);
        }
      }
      return next;
    });
  };

  if (!authReady) {
    return (
      <div className="min-h-dvh safe-top safe-bottom bg-[#F5F7FA] dark:bg-[#0B1320] flex flex-col items-center justify-center p-6">
        <BrandLogo variant="full" showTagline={false} />
        <p className="mt-4 text-xs font-medium text-[#64748B] dark:text-slate-400">
          Connecting to Firebase workspace...
        </p>
      </div>
    );
  }

  if (!authUser || screen === 'auth') {
    return <AuthScreen lockedPortal="client" onAuthenticated={handleAuthenticated} />;
  }

  if (authUser.role === 'admin' || authUser.role === 'support_staff') {
    const portalHref = authUser.role === 'admin' ? '/admin' : '/support';
    const portalLabel = authUser.role === 'admin' ? 'Admin Web Console' : 'Support Web Desk';
    const isNative = Capacitor.isNativePlatform();
    return (
      <div className="min-h-dvh safe-top safe-bottom bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-6 text-center space-y-4">
          <div className="flex justify-center">
            <BrandLogo variant="compact" />
          </div>
          <h2 className="text-sm font-bold text-[#082D5B] dark:text-white">
            Web Portal Required for Staff Accounts
          </h2>
          <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
            This mobile/client application is for CABINETORA clients only. Please access the {portalLabel} in your web browser, or sign out to log in with a Client account.
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            {!isNative && (
              <a
                href={portalHref}
                className="px-4 py-2 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold"
              >
                Open {portalLabel}
              </a>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'menu') {
    return (
      <>
        <MainMenu
          user={authUser}
          projects={projects}
          colors={colors}
          onOpenProject={(proj) => {
            setActiveProjectIdState(proj.id);
            setActiveProjectId(proj.id);
            setSelectedCabinetId(proj.runs[0]?.cabinets[0]?.id ?? null);
            setTab('design');
            setScreen('designer');
          }}
          onDeleteProject={handleDeleteProjectAction}
          onStartNewProject={(tpl) => {
            setNewProjectTemplate(tpl ?? 'kitchen_base_wall');
            setShowNewProjectModal(true);
          }}
          onOpenSettings={() => {
            setTab('settings');
            setScreen('designer');
          }}
          onOpenSubscription={(targetTab) => {
            setSubscriptionReason(null);
            setSubscriptionTab(targetTab ?? 'plans');
            setShowSubscriptionModal(true);
          }}
          onLogout={handleLogout}
        />

        <SupportChatWidget open={supportOpen} onOpenChange={setSupportOpen} />

        {showNewProjectModal && (
          <NewProjectModal
            colors={colors}
            company={authUser.company}
            initialTemplate={newProjectTemplate}
            defaultProjectNumber={projects.length + 1}
            onCreate={handleCreateNewProject}
            onClose={() => setShowNewProjectModal(false)}
          />
        )}

        {showSubscriptionModal && (
          <SubscriptionModal
            user={authUser}
            initialTab={subscriptionTab}
            reasonMessage={subscriptionReason}
            onActivated={async (updatedUser) => {
              setAuthUser(updatedUser);
              setShowSubscriptionModal(false);
              setSubscriptionReason(null);
              if (pendingSaveProject) {
                const retry = pendingSaveProject;
                setPendingSaveProject(null);
                await handleCreateNewProject(retry);
              }
            }}
            onClose={() => {
              setShowSubscriptionModal(false);
              setPendingSaveProject(null);
            }}
          />
        )}
      </>
    );
  }

  if (presentationMode && tab === 'design') {
    return (
      <div className="fixed inset-0 z-50 bg-zinc-950">
        <Viewport3D
          run={activeRun}
          colors={colors}
          sheetSettings={activeProject.sheetSettings}
          selectedCabinetId={selectedCabinetId}
          onSelectCabinet={setSelectedCabinetId}
          presentationMode={true}
          onTogglePresentation={() => setPresentationMode(false)}
          theme={theme}
        />
      </div>
    );
  }

  return (
    <div className="h-dvh w-screen flex flex-col overflow-hidden bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-100 safe-x">
      <div className="shrink-0 bg-[#082D5B] safe-top no-print" />
      <OfflineBanner />
      {saveBanner && (
        <div className="px-4 py-1.5 bg-[#F36C0B]/10 border-b border-[#F36C0B]/30 text-xs text-[#082D5B] dark:text-orange-200 flex items-center justify-between gap-2 no-print">
          <span>{saveBanner}</span>
          <button
            type="button"
            onClick={() => setSaveBanner(null)}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="h-14 shrink-0 px-4 sm:px-6 border-b border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] flex items-center justify-between gap-4 sm:gap-6 no-print">
        {/* Zone 1: Menu back & CABINETORA Brand Logo */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowAddUnitMenu(false);
              setScreen('menu');
            }}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] text-xs font-medium text-[#172B45] dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            title="Back to Main Menu"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#F36C0B]" />
            <span className="hidden sm:inline">Menu</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddUnitMenu(false);
              setTab('design');
            }}
            className="flex items-center whitespace-nowrap shrink-0 cursor-pointer"
            title="CABINETORA — Design Workspace"
          >
            <BrandLogo variant="compact" />
          </button>
        </div>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {(
            [
              ['design', 'Design'],
              ['cutlist', 'Cut List'],
              ['optimiser', 'Nesting'],
              ['quote', 'Quote (R)'],
              ['settings', 'Settings'],
            ] as [AppTab, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setShowAddUnitMenu(false);
                if (k !== 'design') setMobileInspectorOpen(false);
                setTab(k);
              }}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                tab === k
                  ? 'border-[#F36C0B] text-[#082D5B] dark:text-white font-semibold'
                  : 'border-transparent text-[#64748B] dark:text-slate-400 hover:text-[#082D5B] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Subscription status / Project selector */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSubscriptionReason(null);
              setSubscriptionTab(authUser.subscription.plan === 'free' ? 'plans' : 'device');
              setShowSubscriptionModal(true);
            }}
            className="hidden sm:inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[#F36C0B]/40 bg-[#F36C0B]/10 text-[#082D5B] dark:text-orange-200 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Crown className="w-3 h-3 text-[#F36C0B]" />
            <span>{authUser.subscription.plan === 'free' ? 'Upgrade' : 'Account'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddUnitMenu(false);
              setShowProjectModal(true);
            }}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#F36C0B]" />
            <span className="max-w-[130px] truncate">{activeProject.name}</span>
          </button>
        </div>
      </header>

      {/* Secondary Workspace Toolbar (Design controls, runs, 3D/2D switch, Undo/Redo, Swatches, Theme, PWA) */}
      <div className="shrink-0 px-3 sm:px-6 py-2 border-b border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0F1828] flex items-center justify-between gap-2 overflow-x-auto no-print">
        <div className="flex items-center gap-2 shrink-0">
          {/* Active Run Selector */}
          <select
            value={activeRun.id}
            onChange={(e) => {
              const nextRunId = e.target.value;
              mutateActiveProject((p) => ({ ...p, activeRunId: nextRunId }), false);
              setSelectedCabinetId(null);
            }}
            className="h-9 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] text-xs font-medium text-[#172B45] dark:text-slate-100 max-w-[190px]"
          >
            {activeProject.runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({formatDim(r.wallWidth, unit)})
              </option>
            ))}
          </select>

          {tab === 'design' && (
            <div className="flex items-center p-0.5 rounded-lg bg-[#E2E8F0]/70 dark:bg-[#1A2942]">
              {(['3d', '2d', 'split'] as DesignViewportMode[]).map((vm) => (
                <button
                  key={vm}
                  type="button"
                  onClick={() => setViewportMode(vm)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold uppercase whitespace-nowrap cursor-pointer ${
                    viewportMode === vm
                      ? 'bg-[#082D5B] text-white shadow-xs'
                      : 'text-[#64748B] dark:text-slate-400 hover:text-[#172B45] dark:hover:text-white'
                  } ${vm === 'split' ? 'hidden lg:inline-flex' : ''}`}
                >
                  {vm}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="h-9 w-9 flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] disabled:opacity-35 cursor-pointer"
            title="Undo"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="h-9 w-9 flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] disabled:opacity-35 cursor-pointer"
            title="Redo"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowAddUnitMenu(false);
              setTab('design');
              setSelectedCabinetId(null);
              if (window.innerWidth < 1024) setMobileInspectorOpen(true);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] text-xs font-medium whitespace-nowrap cursor-pointer"
            title="Ceiling height, wall paint colour, windows & doors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#0756A5]" />
            <span className="hidden md:inline">Room &amp; Walls</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowAddUnitMenu(false);
              setShowColorModal(true);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <Palette className="w-3.5 h-3.5 text-[#F36C0B]" />
            <span className="hidden sm:inline">Board Swatches</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            className="h-9 w-9 flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] cursor-pointer"
            title="Toggle dark/light theme"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>

          <PWAInstallButton />
        </div>
      </div>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 relative flex overflow-hidden">
        {tab === 'design' && (
          <>
            {/* 2D / 3D Canvas Column + Non-overlapping Bottom Action Bar */}
            <div className="flex-1 min-w-0 h-full flex flex-col relative">
              <div className="flex-1 min-h-0 flex flex-col lg:flex-row relative overflow-hidden">
                {(viewportMode === '2d' || viewportMode === 'split') && (
                  <div
                    className={`min-h-0 min-w-0 ${
                      viewportMode === 'split'
                        ? 'w-full lg:w-1/2 h-1/2 lg:h-full border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-zinc-800'
                        : 'w-full h-full'
                    }`}
                  >
                    <Canvas2D
                      project={activeProject}
                      run={activeRun}
                      colors={colors}
                      unit={unit}
                      selectedCabinetId={selectedCabinetId}
                      onSelectCabinet={(id) => {
                        setShowAddUnitMenu(false);
                        setSelectedCabinetId(id);
                        if (id && window.innerWidth < 1024) setMobileInspectorOpen(true);
                      }}
                      theme={theme}
                      company={authUser.company}
                    />
                  </div>
                )}

                {(viewportMode === '3d' || viewportMode === 'split') && (
                  <div
                    className={`min-h-0 min-w-0 ${
                      viewportMode === 'split' ? 'w-full lg:w-1/2 h-1/2 lg:h-full' : 'w-full h-full'
                    }`}
                  >
                    <Viewport3D
                      run={activeRun}
                      colors={colors}
                      sheetSettings={activeProject.sheetSettings}
                      selectedCabinetId={selectedCabinetId}
                      onSelectCabinet={(id) => {
                        setShowAddUnitMenu(false);
                        setSelectedCabinetId(id);
                        if (id && window.innerWidth < 1024) setMobileInspectorOpen(true);
                      }}
                      presentationMode={false}
                      onTogglePresentation={() => {
                        setShowAddUnitMenu(false);
                        setPresentationMode(true);
                      }}
                      theme={theme}
                    />
                  </div>
                )}
              </div>

              {/* Dedicated Non-Overlapping Design Action Bar */}
              <div className="shrink-0 px-3 py-2 border-t border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] flex items-center justify-between gap-2 z-20 no-print">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileInspectorOpen(false);
                      setShowAddUnitMenu((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold shadow-sm cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Cabinet</span>
                  </button>

                  {showAddUnitMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setShowAddUnitMenu(false)}
                      />
                      <div className="absolute bottom-full mb-2 left-0 z-30 w-72 max-w-[calc(100vw-24px)] max-h-[55vh] overflow-y-auto rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] shadow-2xl p-2 space-y-1">
                        <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[#64748B]">
                          Tap a unit to add to {activeRun.name}
                        </div>
                        {CABINET_CATALOG.map((item) => (
                          <button
                            key={item.type}
                            type="button"
                            onClick={() => handleAddCabinet(item.type)}
                            className="w-full px-3 py-2 rounded-xl hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] flex items-center justify-between text-left cursor-pointer"
                          >
                            <div>
                              <div className="text-xs font-semibold text-[#172B45] dark:text-slate-100">
                                {item.label}
                              </div>
                              <div className="text-[11px] text-[#64748B]">{item.desc}</div>
                            </div>
                            <Plus className="w-4 h-4 text-[#F36C0B] shrink-0" />
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <div className="hidden sm:flex items-center text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                  {selectedCabinet
                    ? `Selected: ${selectedCabinet.name} · ${formatDim(selectedCabinet.width, unit)} × ${formatDim(selectedCabinet.height, unit)}`
                    : `${activeRun.cabinets.length} units in ${activeRun.name} · Tap any unit to edit`}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowAddUnitMenu(false);
                    setMobileInspectorOpen(true);
                  }}
                  className="lg:hidden inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#082D5B] text-white text-xs font-medium border border-[#0756A5] max-w-[56vw] cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#F36C0B] shrink-0" />
                  <span className="truncate">
                    {selectedCabinet ? selectedCabinet.name : 'Room & Edit'}
                  </span>
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            </div>

            {/* Desktop Docked Right Inspector */}
            <aside className="hidden lg:flex w-88 xl:w-96 shrink-0 flex-col border-l border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] overflow-hidden">
              <InspectorSheet
                run={activeRun}
                cabinet={selectedCabinet}
                colors={colors}
                unit={unit}
                onUpdateRun={updateActiveRun}
                onUpdateCabinet={updateCabinet}
                onDuplicateCabinet={handleDuplicateCabinet}
                onDeleteCabinet={handleDeleteCabinet}
                onSnapToWall={handleSnapToWall}
                onSnapToNeighbour={handleSnapToNeighbour}
                onApplyBackSpecToProject={applyBackSpecToProject}
                onOpenColorPicker={(role) => {
                  setShowAddUnitMenu(false);
                  setColorRole(role);
                  setShowColorModal(true);
                }}
              />
            </aside>

            {/* Mobile / Tablet Slide-Up Bottom Sheet Inspector */}
            {mobileInspectorOpen && (
              <>
                <div
                  className="lg:hidden fixed inset-0 bg-black/25 z-20"
                  onClick={() => setMobileInspectorOpen(false)}
                />
                <div className="lg:hidden fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] md:bottom-0 z-30 h-[68dvh] max-h-[68dvh] flex flex-col rounded-t-3xl bg-white dark:bg-[#111C2E] border-t border-[#E2E8F0] dark:border-[#1E2E47] shadow-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setMobileInspectorOpen(false)}
                    className="shrink-0 w-full py-2.5 flex items-center justify-center gap-1 text-xs font-medium text-[#64748B] border-b border-[#E2E8F0] dark:border-[#1E2E47] cursor-pointer"
                  >
                    <ChevronDown className="w-4 h-4" />
                    <span>Hide Properties</span>
                  </button>
                  <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                    <InspectorSheet
                      run={activeRun}
                      cabinet={selectedCabinet}
                      colors={colors}
                      unit={unit}
                      onUpdateRun={updateActiveRun}
                      onUpdateCabinet={updateCabinet}
                      onDuplicateCabinet={handleDuplicateCabinet}
                      onDeleteCabinet={handleDeleteCabinet}
                      onSnapToWall={handleSnapToWall}
                      onSnapToNeighbour={handleSnapToNeighbour}
                      onApplyBackSpecToProject={applyBackSpecToProject}
                      onOpenColorPicker={(role) => {
                        setShowAddUnitMenu(false);
                        setColorRole(role);
                        setShowColorModal(true);
                      }}
                    />
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {tab === 'cutlist' && (
          <div className="flex-1 min-w-0 h-full overflow-hidden">
            <CuttingListView
              project={activeProject}
              allProjects={projects}
              extraProjectIds={extraProjectIds}
              onToggleExtraProject={handleToggleExtraProject}
              onClearExtraProjects={() => setExtraProjectIds([])}
              onOpenProjectsModal={() => setShowProjectModal(true)}
              colors={colors}
              unit={unit}
              report={cuttingReport}
              filterRunId={effectiveFilterRunId}
              onChangeFilterRunId={setCutFilterRunId}
              company={authUser.company}
              onUpdatePartOverride={handleUpdatePartOverride}
              onUpdateHardwareOverride={handleUpdateHardwareOverride}
            />
          </div>
        )}

        {tab === 'optimiser' && (
          <div className="flex-1 min-w-0 h-full overflow-hidden">
            <OptimiserView
              project={activeProject}
              allProjects={projects}
              extraProjectIds={extraProjectIds}
              onToggleExtraProject={handleToggleExtraProject}
              onClearExtraProjects={() => setExtraProjectIds([])}
              filterRunId={effectiveFilterRunId}
              onChangeFilterRunId={setCutFilterRunId}
              onOpenProjectsModal={() => setShowProjectModal(true)}
              report={cuttingReport}
              unit={unit}
              company={authUser.company}
              onUpdateSheetSettings={(patch) =>
                mutateActiveProject((p) => ({
                  ...p,
                  sheetSettings: { ...p.sheetSettings, ...patch },
                }))
              }
            />
          </div>
        )}

        {tab === 'quote' && (
          <div className="flex-1 min-w-0 h-full overflow-hidden">
            <QuoteView
              project={activeProject}
              allProjects={projects}
              extraProjectIds={extraProjectIds}
              onToggleExtraProject={handleToggleExtraProject}
              onClearExtraProjects={() => setExtraProjectIds([])}
              filterRunId={effectiveFilterRunId}
              onChangeFilterRunId={setCutFilterRunId}
              onOpenProjectsModal={() => setShowProjectModal(true)}
              report={cuttingReport}
              unit={unit}
              company={authUser.company}
              onUpdateCosting={(patch) =>
                mutateActiveProject((p) => ({
                  ...p,
                  costing: { ...p.costing, ...patch },
                }))
              }
            />
          </div>
        )}

        {tab === 'settings' && (
          <div className="flex-1 min-w-0 h-full overflow-hidden">
            <SettingsView
              unit={unit}
              onChangeUnit={setUnit}
              theme={theme}
              onChangeTheme={setTheme}
              project={activeProject}
              colors={colors}
              company={authUser.company}
              onSaveCompany={handleSaveCompany}
              onUpdatePalettes={handleUpdateColors}
              onUpdateSheetSettings={(patch) =>
                mutateActiveProject((p) => ({
                  ...p,
                  sheetSettings: { ...p.sheetSettings, ...patch },
                }))
              }
              onUpdateCosting={(patch) =>
                mutateActiveProject((p) => ({
                  ...p,
                  costing: { ...p.costing, ...patch },
                }))
              }
              onOpenColorModal={() => setShowColorModal(true)}
              onOpenSupport={() => setSupportOpen(true)}
            />
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <footer className="md:hidden min-h-14 pb-[env(safe-area-inset-bottom)] shrink-0 border-t border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] grid grid-cols-5 items-center z-40 no-print">
        {(
          [
            ['design', 'Design', Box],
            ['cutlist', 'Cut List', SlidersHorizontal],
            ['optimiser', 'Nesting', Palette],
            ['quote', 'Quote', FolderOpen],
            ['settings', 'Settings', Settings],
          ] as [AppTab, string, React.FC<{ className?: string }>][]
        ).map(([k, label, Icon]) => {
          const active = tab === k;
          return (
            <button
              key={k}
              type="button"
              onClick={() => {
                setShowAddUnitMenu(false);
                if (k !== 'design') setMobileInspectorOpen(false);
                setTab(k);
              }}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap ${
                active
                  ? 'text-[#F36C0B]'
                  : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </footer>

      {/* Modals */}
      {showColorModal && (
        <ColorLibraryModal
          colors={colors}
          onUpdateColors={handleUpdateColors}
          activeRole={colorRole}
          onChangeRole={setColorRole}
          selectedColors={selectedColorsSummary}
          onPickColor={handlePickColor}
          onClose={() => setShowColorModal(false)}
        />
      )}

      {showProjectModal && (
        <ProjectModal
          projects={projects.length > 0 ? projects : [activeProject]}
          activeProject={activeProject}
          unit={unit}
          onSelectProject={(id) => {
            setActiveProjectIdState(id);
            setActiveProjectId(id);
            setUndoStack([]);
            setRedoStack([]);
            setCutFilterRunId('all');
            setExtraProjectIds([]);
            const found = projects.find((p) => p.id === id);
            setSelectedCabinetId(found?.runs[0]?.cabinets[0]?.id ?? null);
          }}
          onCreateProject={(proj) => {
            void handleCreateNewProject(proj);
          }}
          onUpdateProject={(patch) => mutateActiveProject((p) => ({ ...p, ...patch }))}
          onDeleteProject={handleDeleteProjectAction}
          onAddRunFromTemplate={(tpl) => {
            const newRun = createTemplateRun(tpl, activeProject.preferredBoardColorId ?? 'pgb-white');
            mutateActiveProject((p) => ({
              ...p,
              runs: [...p.runs, newRun],
              activeRunId: newRun.id,
            }));
            setSelectedCabinetId(newRun.cabinets[0]?.id ?? null);
            setShowProjectModal(false);
          }}
          onDeleteRun={(runId) => {
            if (cutFilterRunId === runId) setCutFilterRunId('all');
            mutateActiveProject((p) => {
              const nextRuns = p.runs.filter((r) => r.id !== runId);
              return {
                ...p,
                runs: nextRuns,
                activeRunId:
                  p.activeRunId === runId ? nextRuns[0]?.id ?? '' : p.activeRunId,
              };
            });
          }}
          onImportProjectJSON={(proj) => {
            setShowProjectModal(false);
            void handleCreateNewProject(proj);
          }}
          onOpenNewProjectModal={() => {
            setNewProjectTemplate('kitchen_base_wall');
            setShowNewProjectModal(true);
          }}
          onClose={() => setShowProjectModal(false)}
        />
      )}

      {showNewProjectModal && (
        <NewProjectModal
          colors={colors}
          company={authUser.company}
          initialTemplate={newProjectTemplate}
          defaultProjectNumber={projects.length + 1}
          onCreate={handleCreateNewProject}
          onClose={() => setShowNewProjectModal(false)}
        />
      )}

      {showSubscriptionModal && (
        <SubscriptionModal
          user={authUser}
          initialTab={subscriptionTab}
          reasonMessage={subscriptionReason}
          onActivated={async (updatedUser) => {
            setAuthUser(updatedUser);
            setShowSubscriptionModal(false);
            setSubscriptionReason(null);
            if (pendingSaveProject) {
              const retry = pendingSaveProject;
              setPendingSaveProject(null);
              await handleCreateNewProject(retry);
            }
          }}
          onClose={() => {
            setShowSubscriptionModal(false);
            setPendingSaveProject(null);
          }}
        />
      )}

      {tab === 'settings' && (
        <SupportChatWidget open={supportOpen} onOpenChange={setSupportOpen} />
      )}
    </div>
  );
}
