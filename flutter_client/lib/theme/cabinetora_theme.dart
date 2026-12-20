import 'package:flutter/material.dart';

class CabinetoraColors {
  static const Color navy = Color(0xFF082D5B);
  static const Color orange = Color(0xFFF36C0B);
  static const Color cobalt = Color(0xFF0756A5);
  static const Color canvasLight = Color(0xFFF5F7FA);
  static const Color surfaceLight = Color(0xFFFFFFFF);
  static const Color borderLight = Color(0xFFE2E8F0);
  static const Color textPrimaryLight = Color(0xFF172B45);
  static const Color textMutedLight = Color(0xFF64748B);

  static const Color canvasDark = Color(0xFF0B1320);
  static const Color surfaceDark = Color(0xFF111C2E);
  static const Color surfaceAltDark = Color(0xFF17253B);
  static const Color borderDark = Color(0xFF1E2E47);
  static const Color textPrimaryDark = Color(0xFFF1F5F9);
  static const Color textMutedDark = Color(0xFF94A3B8);
}

ThemeData buildCabinetoraLightTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.light,
    colorScheme: ColorScheme.fromSeed(
      seedColor: CabinetoraColors.navy,
      primary: CabinetoraColors.navy,
      secondary: CabinetoraColors.orange,
      surface: CabinetoraColors.surfaceLight,
    ),
    scaffoldBackgroundColor: CabinetoraColors.canvasLight,
    appBarTheme: const AppBarTheme(
      backgroundColor: CabinetoraColors.navy,
      foregroundColor: Colors.white,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: CabinetoraColors.surfaceLight,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: CabinetoraColors.borderLight),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: CabinetoraColors.surfaceLight,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: CabinetoraColors.borderLight),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: CabinetoraColors.borderLight),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: CabinetoraColors.cobalt, width: 1.5),
      ),
    ),
  );
}

ThemeData buildCabinetoraDarkTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    colorScheme: ColorScheme.fromSeed(
      seedColor: CabinetoraColors.cobalt,
      brightness: Brightness.dark,
      primary: CabinetoraColors.cobalt,
      secondary: CabinetoraColors.orange,
      surface: CabinetoraColors.surfaceDark,
    ),
    scaffoldBackgroundColor: CabinetoraColors.canvasDark,
    appBarTheme: const AppBarTheme(
      backgroundColor: CabinetoraColors.navy,
      foregroundColor: Colors.white,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: CabinetoraColors.surfaceDark,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: CabinetoraColors.borderDark),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: CabinetoraColors.canvasDark,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: CabinetoraColors.borderDark),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: CabinetoraColors.borderDark),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: CabinetoraColors.orange, width: 1.5),
      ),
    ),
  );
}
