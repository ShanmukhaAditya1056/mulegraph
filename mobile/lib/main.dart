import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'firebase_options.dart';
import 'theme.dart';
import 'screens/lock_screen.dart';
import 'screens/splash_screen.dart';
import 'services/security.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(
    options: DefaultFirebaseOptions.currentPlatform,
  );
  await AppSecurity.instance.init();
  runApp(const MuleGraphApp());
}

class MuleGraphApp extends StatelessWidget {
  const MuleGraphApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'MuleGraph AI',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      navigatorKey: navigatorKey,
      // App lock and inactivity tracking cover every screen.
      builder: (context, child) => SecurityGate(child: child!),
      home: const SplashScreen(),
    );
  }
}
