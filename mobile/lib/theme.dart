import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// "Security print", the same look as the web app: ink on security paper, one ultramarine
/// thread for what you can act on, and a red seal kept for accounts that look like mules.
class AppTheme {
  static const Color primary = Color(0xFF16241F); // intaglio ink: text, headers, dark panels
  static const Color primaryDark = Color(0xFF0F1A16);
  static const Color background = Color(0xFFEEF1EC); // security paper
  static const Color surface = Color(0xFFFBFCFA); // panels
  static const Color rule = Color(0xFFD3DAD1); // hairlines
  static const Color thread = Color(0xFF3346D3); // the one interactive accent

  static const Color textPrimary = primary;
  static const Color textSecondary = Color(0xFF5B6560); // 5.9:1 on paper

  static const Color danger = Color(0xFFC4372B); // seal: high risk only
  static const Color dangerLight = Color(0xFFF6E2DF);
  static const Color success = Color(0xFF3E7559); // verdigris: low risk, verified
  static const Color warning = Color(0xFF93590C); // ochre: medium risk

  static const Color threadOnInk = Color(0xFF9AA6FF);
  static const Color sealOnInk = Color(0xFFEE7A6E);

  static ThemeData get lightTheme {
    return ThemeData(
      useMaterial3: true,
      scaffoldBackgroundColor: background,
      colorScheme: const ColorScheme.light(
        primary: thread,
        onPrimary: Colors.white,
        secondary: primary,
        surface: surface,
        error: danger,
        outline: rule,
      ),
      fontFamily: GoogleFonts.ibmPlexSans().fontFamily,
      textTheme: TextTheme(
        displayLarge: GoogleFonts.schibstedGrotesk(color: textPrimary, fontWeight: FontWeight.w700),
        headlineMedium: GoogleFonts.schibstedGrotesk(color: textPrimary, fontWeight: FontWeight.w700),
        titleLarge: GoogleFonts.schibstedGrotesk(color: textPrimary, fontWeight: FontWeight.w600),
        bodyLarge: GoogleFonts.ibmPlexSans(color: textPrimary),
        bodyMedium: GoogleFonts.ibmPlexSans(color: textSecondary),
        labelLarge: GoogleFonts.ibmPlexSans(color: textPrimary, fontWeight: FontWeight.w600),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: surface,
        elevation: 0,
        centerTitle: false,
        iconTheme: const IconThemeData(color: textPrimary),
        titleTextStyle: GoogleFonts.schibstedGrotesk(color: textPrimary, fontSize: 20, fontWeight: FontWeight.w700),
      ),
      cardTheme: CardThemeData(
        color: surface,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(6),
          side: const BorderSide(color: rule),
        ),
        margin: EdgeInsets.zero,
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6), side: const BorderSide(color: rule)),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: primary,
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
        contentTextStyle: GoogleFonts.ibmPlexSans(color: Colors.white, fontSize: 14),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: thread,
          textStyle: GoogleFonts.ibmPlexSans(fontWeight: FontWeight.w600, fontSize: 14),
        ),
      ),
      dividerTheme: const DividerThemeData(color: rule, thickness: 1, space: 1),
      progressIndicatorTheme: const ProgressIndicatorThemeData(color: thread),
    );
  }
}
