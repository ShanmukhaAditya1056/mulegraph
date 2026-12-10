import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

class AppTheme {
  // Brand Colors (Stitch Design System)
  static const Color primary = Color(0xFF0F1E36); // Oceanic Indigo
  static const Color primaryDark = Color(0xFF0B172A);
  static const Color primaryLight = Color(0xFFD7E3FF); 
  static const Color background = Color(0xFFF8FAFC);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color surfaceVariant = Color(0xFFF1F5F9);
  
  // Text Colors
  static const Color textPrimary = Color(0xFF0B1C30);
  static const Color textSecondary = Color(0xFF44474D);
  
  // Status Colors
  static const Color danger = Color(0xFFE11D48); // Crimson Threat
  static const Color dangerLight = Color(0xFFFFE4E6);
  static const Color success = Color(0xFF059669); // Surgical Emerald
  static const Color successLight = Color(0xFFD1FAE5);
  static const Color warning = Color(0xFFD97706); // Radiant Amber
  static const Color warningLight = Color(0xFFFEF3C7);
  
  // Borders
  static const Color border = Color(0xFFE2E8F0);

  static ThemeData get lightTheme {
    return ThemeData(
      useMaterial3: true,
      scaffoldBackgroundColor: background,
      colorScheme: const ColorScheme.light(
        primary: primary,
        secondary: success,
        surface: surface,
        background: background,
        error: danger,
      ),
      fontFamily: GoogleFonts.hankenGrotesk().fontFamily,
      textTheme: TextTheme(
        displayLarge: GoogleFonts.spaceGrotesk(color: textPrimary, fontWeight: FontWeight.bold),
        displayMedium: GoogleFonts.spaceGrotesk(color: textPrimary, fontWeight: FontWeight.bold),
        headlineLarge: GoogleFonts.spaceGrotesk(color: textPrimary, fontWeight: FontWeight.bold),
        headlineMedium: GoogleFonts.spaceGrotesk(color: textPrimary, fontWeight: FontWeight.w600),
        titleLarge: GoogleFonts.spaceGrotesk(color: textPrimary, fontWeight: FontWeight.w600),
        bodyLarge: GoogleFonts.hankenGrotesk(color: textPrimary),
        bodyMedium: GoogleFonts.hankenGrotesk(color: textSecondary),
        labelLarge: GoogleFonts.hankenGrotesk(color: textPrimary, fontWeight: FontWeight.w600), // button labels
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: surface,
        elevation: 0,
        centerTitle: false,
        iconTheme: const IconThemeData(color: textPrimary),
        titleTextStyle: GoogleFonts.spaceGrotesk(
          color: textPrimary,
          fontSize: 20,
          fontWeight: FontWeight.w700,
        ),
      ),
      cardTheme: CardThemeData(
        color: surface,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: border, width: 1),
        ),
        margin: const EdgeInsets.symmetric(vertical: 8, horizontal: 16),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: primary,
          foregroundColor: Colors.white,
          elevation: 0,
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(8),
          ),
          textStyle: GoogleFonts.inter(
            fontWeight: FontWeight.w600,
            fontSize: 14,
          ),
        ),
      ),
    );
  }
}
