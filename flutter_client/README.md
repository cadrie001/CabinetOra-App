# CABINETORA Client (Flutter)

Native Flutter Client application (`com.cabinetora.app`) converted from the CABINETORA Client web/Capacitor app.
Administrator (`/admin`) and Support Desk (`/support`) remain web-only portals.

## Features Included
- **Firebase Auth & Firestore Sync**: Email/Password + Google Sign-In (`lib/services/firebase_client_service.dart`), targeting project `loyal-lead-5hh41` and named Firestore database `ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5` with local `SharedPreferences` offline fallback.
- **2D Elevation/Plan CAD & 3D Orbit Viewport**: Native Flutter `CustomPainter` renderers (`canvas_2d_painter.dart`, `viewport_3d_preview.dart`) with tap-to-select, orbit rotation, and zoom.
- **Cabinet Inspector & PG Bison Swatches**: Dimensions, doors, drawers, shelves, dividers, kickplates, worktops, top scribe fillers (`inspector_sheet.dart`).
- **Cutting List, Guillotine Sheet Optimiser & PDF Quotes**: Exact `W/L` edge-banding notation, grain-aware board nesting canvas, hardware schedule, and native PDF export (`cutting_engine.dart`, `optimiser_engine.dart`, `hardware_engine.dart`, `quote_view.dart`).

## Run Locally
```bash
cd flutter_client
flutter create . --org com.cabinetora --project-name cabinetora_client
flutter pub get
# Optional for native Android/iOS Firebase app IDs:
flutterfire configure --project=loyal-lead-5hh41
flutter run
```
