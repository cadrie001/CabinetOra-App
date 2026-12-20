import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../data/pg_bison_catalog.dart';
import '../engine/cutting_engine.dart';
import '../engine/hardware_engine.dart';
import '../engine/optimiser_engine.dart';
import '../models/cabinet_models.dart';
import '../services/firebase_client_service.dart';

class CabinetoraAppState extends ChangeNotifier {
  static const _themePrefKey = 'cabinetora_flutter_theme';
  static const _unitPrefKey = 'cabinetora_flutter_unit';

  final FirebaseClientService _firebase = FirebaseClientService();

  bool isBooting = true;
  bool isBusy = false;
  String? errorMessage;

  ClientUser? currentUser;
  AppScreen screen = AppScreen.auth;
  DesignerTab activeTab = DesignerTab.design;
  DesignViewportMode viewportMode = DesignViewportMode.split;
  View2DMode view2DMode = View2DMode.elevation;
  ThemeMode themeMode = ThemeMode.light;
  DisplayUnit displayUnit = DisplayUnit.mm;

  List<Project> projects = [];
  Project? activeProject;
  String? selectedCabinetId;
  final List<MelamineColor> colorLibrary = List.of(kDefaultPgBisonColors);

  final List<Project> _undoStack = [];
  final List<Project> _redoStack = [];

  Future<void> initialize() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final savedTheme = prefs.getString(_themePrefKey);
      if (savedTheme == 'dark') themeMode = ThemeMode.dark;
      final savedUnit = prefs.getString(_unitPrefKey);
      if (savedUnit == 'm') displayUnit = DisplayUnit.m;

      final fbUser = _firebase.currentFirebaseUser;
      if (fbUser != null) {
        currentUser = await _firebase.syncUserProfile(fbUser);
        await _loadProjectsForCurrentUser();
        screen = AppScreen.menu;
      } else {
        screen = AppScreen.auth;
      }
    } catch (err) {
      errorMessage = err.toString();
    } finally {
      isBooting = false;
      notifyListeners();
    }
  }

  Future<void> toggleTheme() async {
    themeMode = themeMode == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _themePrefKey,
      themeMode == ThemeMode.dark ? 'dark' : 'light',
    );
    notifyListeners();
  }

  Future<void> toggleDisplayUnit() async {
    displayUnit =
        displayUnit == DisplayUnit.mm ? DisplayUnit.m : DisplayUnit.mm;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_unitPrefKey, displayUnit.name);
    notifyListeners();
  }

  String formatDimension(double mm) {
    if (displayUnit == DisplayUnit.m) {
      return '${(mm / 1000.0).toStringAsFixed(2)} m';
    }
    return '${mm.round()} mm';
  }

  Future<void> loginWithEmail(String email, String password) async {
    _setBusy(true);
    try {
      currentUser = await _firebase.signInWithEmail(email, password);
      await _loadProjectsForCurrentUser();
      screen = AppScreen.menu;
    } finally {
      _setBusy(false);
    }
  }

  Future<void> registerClient({
    required String fullName,
    required String email,
    required String password,
    required String phone,
    required String accountType,
    required String organisationName,
  }) async {
    _setBusy(true);
    try {
      currentUser = await _firebase.registerWithEmail(
        fullName: fullName,
        email: email,
        password: password,
        phone: phone,
        accountType: accountType,
        organisationName: organisationName,
      );
      await _loadProjectsForCurrentUser();
      screen = AppScreen.menu;
    } finally {
      _setBusy(false);
    }
  }

  Future<void> loginWithGoogle() async {
    _setBusy(true);
    try {
      currentUser = await _firebase.signInWithGoogle();
      await _loadProjectsForCurrentUser();
      screen = AppScreen.menu;
    } finally {
      _setBusy(false);
    }
  }

  Future<void> sendPasswordReset(String email) =>
      _firebase.sendPasswordReset(email);

  Future<void> signOut() async {
    await _firebase.signOut();
    currentUser = null;
    projects = [];
    activeProject = null;
    selectedCabinetId = null;
    screen = AppScreen.auth;
    notifyListeners();
  }

  Future<void> _loadProjectsForCurrentUser() async {
    final user = currentUser;
    if (user == null) return;
    projects = await _firebase.loadProjects(user.uid);
    if (projects.isEmpty) {
      final starter = createInitialProject();
      await _firebase.saveProject(user.uid, starter);
      projects = [starter];
    }
    activeProject ??= projects.first;
    selectedCabinetId = activeProject?.activeRun.cabinets.isNotEmpty == true
        ? activeProject!.activeRun.cabinets.first.id
        : null;
  }

  void openProject(Project project) {
    activeProject = project;
    selectedCabinetId = project.activeRun.cabinets.isNotEmpty
        ? project.activeRun.cabinets.first.id
        : null;
    _undoStack.clear();
    _redoStack.clear();
    activeTab = DesignerTab.design;
    screen = AppScreen.designer;
    notifyListeners();
  }

  Future<void> createProject({
    required String name,
    required String clientName,
    required String template,
    required String preferredColorId,
  }) async {
    final user = currentUser;
    if (user == null) return;
    final proj = createInitialProject(
      name: name.trim().isEmpty ? 'New Cabinet Project' : name.trim(),
      clientName: clientName.trim(),
      template: template,
      preferredColorId: preferredColorId,
    );
    await _firebase.saveProject(user.uid, proj);
    projects = [proj, ...projects];
    openProject(proj);
  }

  Future<void> deleteProject(String projectId) async {
    final user = currentUser;
    if (user == null) return;
    await _firebase.deleteProject(user.uid, projectId);
    projects.removeWhere((p) => p.id == projectId);
    if (activeProject?.id == projectId) {
      activeProject = projects.isNotEmpty ? projects.first : null;
      selectedCabinetId = null;
    }
    notifyListeners();
  }

  void goToMenu() {
    screen = AppScreen.menu;
    notifyListeners();
  }

  void setTab(DesignerTab tab) {
    activeTab = tab;
    notifyListeners();
  }

  void setViewportMode(DesignViewportMode mode) {
    viewportMode = mode;
    notifyListeners();
  }

  void setView2DMode(View2DMode mode) {
    view2DMode = mode;
    notifyListeners();
  }

  void selectCabinet(String? cabinetId) {
    selectedCabinetId = cabinetId;
    notifyListeners();
  }

  CabinetSpec? get selectedCabinet {
    final proj = activeProject;
    if (proj == null || selectedCabinetId == null) return null;
    for (final c in proj.activeRun.cabinets) {
      if (c.id == selectedCabinetId) return c;
    }
    return null;
  }

  bool get canUndo => _undoStack.isNotEmpty;
  bool get canRedo => _redoStack.isNotEmpty;

  void _commitProjectMutation(Project updated, {bool recordUndo = true}) {
    final current = activeProject;
    if (current != null && recordUndo) {
      _undoStack.add(current);
      if (_undoStack.length > 30) _undoStack.removeAt(0);
      _redoStack.clear();
    }
    final stamped = updated.copyWith(updatedAt: DateTime.now().toIso8601String());
    activeProject = stamped;
    final idx = projects.indexWhere((p) => p.id == stamped.id);
    if (idx >= 0) {
      projects[idx] = stamped;
    }
    notifyListeners();
    final uid = currentUser?.uid;
    if (uid != null) {
      _firebase.saveProject(uid, stamped);
    }
  }

  void undo() {
    if (_undoStack.isEmpty || activeProject == null) return;
    _redoStack.add(activeProject!);
    activeProject = _undoStack.removeLast();
    notifyListeners();
  }

  void redo() {
    if (_redoStack.isEmpty || activeProject == null) return;
    _undoStack.add(activeProject!);
    activeProject = _redoStack.removeLast();
    notifyListeners();
  }

  void addCabinet(CabinetType type) {
    final proj = activeProject;
    if (proj == null) return;
    final run = proj.activeRun;

    double nextX = 0;
    for (final c in run.cabinets) {
      if ((c.elevation < 900 && type != CabinetType.wall && type != CabinetType.cornerWall) ||
          (c.elevation >= 900 && (type == CabinetType.wall || type == CabinetType.cornerWall))) {
        nextX = (c.x + c.width) > nextX ? (c.x + c.width) : nextX;
      }
    }

    final cab = createDefaultCabinet(
      type,
      preferredColorId: proj.preferredBoardColorId,
      x: nextX,
    );
    final nextRun = run.copyWith(cabinets: [...run.cabinets, cab]);
    final nextRuns = proj.runs
        .map((r) => r.id == run.id ? nextRun : r)
        .toList();
    selectedCabinetId = cab.id;
    _commitProjectMutation(proj.copyWith(runs: nextRuns));
  }

  void updateCabinet(CabinetSpec updatedCab) {
    final proj = activeProject;
    if (proj == null) return;
    final run = proj.activeRun;
    final nextRun = run.copyWith(
      cabinets: run.cabinets
          .map((c) => c.id == updatedCab.id ? updatedCab : c)
          .toList(),
    );
    final nextRuns = proj.runs
        .map((r) => r.id == run.id ? nextRun : r)
        .toList();
    _commitProjectMutation(proj.copyWith(runs: nextRuns));
  }

  void deleteSelectedCabinet() {
    final proj = activeProject;
    final selId = selectedCabinetId;
    if (proj == null || selId == null) return;
    final run = proj.activeRun;
    final nextCabs = run.cabinets.where((c) => c.id != selId).toList();
    final nextRun = run.copyWith(cabinets: nextCabs);
    final nextRuns = proj.runs
        .map((r) => r.id == run.id ? nextRun : r)
        .toList();
    selectedCabinetId = nextCabs.isNotEmpty ? nextCabs.first.id : null;
    _commitProjectMutation(proj.copyWith(runs: nextRuns));
  }

  void addWallRun(String name) {
    final proj = activeProject;
    if (proj == null) return;
    final runId = 'run_${DateTime.now().millisecondsSinceEpoch}';
    final newRun = RoomRun(id: runId, name: name.trim().isEmpty ? 'Wall ${proj.runs.length + 1}' : name.trim());
    _commitProjectMutation(
      proj.copyWith(runs: [...proj.runs, newRun], activeRunId: runId),
    );
  }

  void switchRun(String runId) {
    final proj = activeProject;
    if (proj == null) return;
    final target = proj.runs.firstWhere((r) => r.id == runId);
    selectedCabinetId =
        target.cabinets.isNotEmpty ? target.cabinets.first.id : null;
    activeProject = proj.copyWith(activeRunId: runId);
    notifyListeners();
  }

  void updateSheetSettings(SheetSettings settings) {
    final proj = activeProject;
    if (proj == null) return;
    _commitProjectMutation(proj.copyWith(sheetSettings: settings));
  }

  void updateCostingSettings(CostingSettings costing) {
    final proj = activeProject;
    if (proj == null) return;
    _commitProjectMutation(proj.copyWith(costing: costing));
  }

  CuttingReport get cuttingReport {
    final proj = activeProject;
    if (proj == null) {
      return const CuttingReport(parts: [], totalNetBoardAreaSqm: 0);
    }
    return buildCuttingReport(proj, colorLibrary);
  }

  List<MaterialSheetGroup> get sheetGroups {
    final proj = activeProject;
    if (proj == null) return [];
    return optimiseBoardCutting(cuttingReport.parts, proj.sheetSettings);
  }

  HardwareSummary get hardwareSummary {
    final proj = activeProject;
    if (proj == null) {
      return const HardwareSummary(
        hinges: 0,
        drawerRunnerPairs: 0,
        handles: 0,
        shelfPins: 0,
        assemblyFasteners: 0,
        hangingRailMetres: 0,
        edgingNetMetres: 0,
        edgingWithWasteMetres: 0,
      );
    }
    return calculateHardwareSummary(proj, cuttingReport);
  }

  QuoteBreakdown get quoteBreakdown {
    final proj = activeProject;
    if (proj == null) {
      return const QuoteBreakdown(
        melamineSheets: 0,
        masoniteSheets: 0,
        boardCost: 0,
        edgingCost: 0,
        hardwareCost: 0,
        labourAndDelivery: 0,
        subtotalCost: 0,
        markupAmount: 0,
        totalExclVat: 0,
        vatAmount: 0,
        totalInclVat: 0,
      );
    }
    return calculateQuoteBreakdown(proj, sheetGroups, hardwareSummary);
  }

  Future<void> updateWorkshopProfile(String orgName, String details) async {
    final user = currentUser;
    if (user == null) return;
    await _firebase.updateWorkshopProfile(
      uid: user.uid,
      organisationName: orgName,
      companyDetails: details,
    );
    currentUser = user.copyWith(
      organisationName: orgName,
      companyDetails: details,
    );
    notifyListeners();
  }

  void _setBusy(bool value) {
    isBusy = value;
    notifyListeners();
  }
}
