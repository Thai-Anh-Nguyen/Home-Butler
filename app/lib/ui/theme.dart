import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';

/// HomeButler palette: ink blue for structure, amber for "your turn",
/// green/red only for status. Cool neutral ground.
abstract final class Palette {
  static const ink = Color(0xFF2B4C9B);
  static const inkSoft = Color(0xFFE3E9F7);
  static const amber = Color(0xFFE8962E);
  static const amberSoft = Color(0xFFFFF1DC);
  static const ground = Color(0xFFF4F5F9);
  static const surface = Color(0xFFFFFFFF);
  static const line = Color(0xFFE1E4EC);
  static const text = Color(0xFF1B2030);
  static const muted = Color(0xFF636B7E);
  static const done = Color(0xFF2E7D4F);
  static const doneSoft = Color(0xFFE2F2E8);
  static const late = Color(0xFFC2413B);
  static const lateSoft = Color(0xFFFBE4E2);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Palette.ink,
    primary: Palette.ink,
    primaryContainer: Palette.inkSoft,
    onPrimaryContainer: Palette.ink,
    secondary: Palette.amber,
    secondaryContainer: Palette.amberSoft,
    error: Palette.late,
    surface: Palette.surface,
    onSurface: Palette.text,
    onSurfaceVariant: Palette.muted,
    outlineVariant: Palette.line,
  );
  final base = ThemeData(colorScheme: scheme, useMaterial3: true, scaffoldBackgroundColor: Palette.ground);
  final text = GoogleFonts.beVietnamProTextTheme(base.textTheme).apply(bodyColor: Palette.text, displayColor: Palette.text);
  final rounded = RoundedRectangleBorder(borderRadius: BorderRadius.circular(12));

  return base.copyWith(
    textTheme: text.copyWith(
      headlineSmall: text.headlineSmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.3),
      titleLarge: text.titleLarge?.copyWith(fontWeight: FontWeight.w700),
      titleMedium: text.titleMedium?.copyWith(fontWeight: FontWeight.w600),
      labelSmall: text.labelSmall?.copyWith(letterSpacing: 0.6, fontWeight: FontWeight.w600),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: Palette.ground,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: text.titleLarge?.copyWith(fontWeight: FontWeight.w700, color: Palette.text),
    ),
    cardTheme: CardThemeData(
      color: Palette.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Palette.line),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Palette.surface,
      surfaceTintColor: Colors.transparent,
      indicatorColor: Palette.inkSoft,
      height: 68,
      labelTextStyle: WidgetStatePropertyAll(text.labelMedium?.copyWith(fontWeight: FontWeight.w600)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(minimumSize: const Size(0, 48), shape: rounded, textStyle: text.labelLarge?.copyWith(fontWeight: FontWeight.w600)),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(minimumSize: const Size(0, 48), shape: rounded, side: const BorderSide(color: Palette.line)),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(shape: rounded)),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Palette.surface,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Palette.line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Palette.line)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Palette.ink, width: 1.6)),
    ),
    chipTheme: base.chipTheme.copyWith(shape: const StadiumBorder(), side: const BorderSide(color: Palette.line)),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
    dividerTheme: const DividerThemeData(color: Palette.line, space: 1),
  );
}
