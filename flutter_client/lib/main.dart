import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';

import 'firebase_options.dart';
import 'screens/auth_screen.dart';
import 'screens/designer_workspace_screen.dart';
import 'screens/main_menu_screen.dart';
import 'state/app_state.dart';
import 'theme/cabinetora_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(
    options: DefaultFirebaseOptions.currentPlatform,
  );
  final appState = CabinetoraAppState();
  await appState.initialize();
  runApp(CabinetoraClientApp(appState: appState));
}

class CabinetoraClientApp extends StatelessWidget {
  final CabinetoraAppState appState;

  const CabinetoraClientApp({super.key, required this.appState});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: appState,
      builder: (context, _) {
        return MaterialApp(
          title: 'CABINETORA — Cabinet Design & Manufacturing',
          debugShowCheckedModeBanner: false,
          themeMode: appState.themeMode,
          theme: buildCabinetoraLightTheme(),
          darkTheme: buildCabinetoraDarkTheme(),
          home: _buildRootScreen(),
        );
      },
    );
  }

  Widget _buildRootScreen() {
    if (appState.isBooting) {
      return const Scaffold(
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircularProgressIndicator(),
              SizedBox(height: 16),
              Text('Loading CABINETORA Client Workspace...'),
            ],
          ),
        ),
      );
    }
    if (appState.currentUser == null) {
      return AuthScreen(appState: appState);
    }
    if (appState.screen == AppScreen.menu) {
      return MainMenuScreen(appState: appState);
    }
    return DesignerWorkspaceScreen(appState: appState);
  }
}
