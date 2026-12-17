import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'firebase_options.dart';
import 'theme.dart';
import 'screens/lock_screen.dart';
import 'screens/splash_screen.dart';
import 'services/security.dart';

// QA only: host:port of a Firebase Auth emulator, e.g. --dart-define=QA_FIREBASE_EMULATOR=10.0.2.2:9099.
// Empty (the default, and every release build) means the real Firebase project.
const qaEmulator = String.fromEnvironment('QA_FIREBASE_EMULATOR');

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (qaEmulator.isEmpty) {
    await Firebase.initializeApp(
      options: DefaultFirebaseOptions.currentPlatform,
    );
  } else {
    // QA only: a demo- project never reaches real Firebase; sign-ins go to the emulator.
    await Firebase.initializeApp(
      options: FirebaseOptions(
        apiKey: 'demo-api-key',
        appId: DefaultFirebaseOptions.android.appId,
        messagingSenderId: DefaultFirebaseOptions.android.messagingSenderId,
        projectId: 'demo-mulegraph',
      ),
    );
    final i = qaEmulator.lastIndexOf(':');
    // Use the host exactly as given: FlutterFire would otherwise turn localhost/127.0.0.1 into
    // 10.0.2.2, which only exists on the Android emulator, not on a USB phone using adb reverse.
    await FirebaseAuth.instance.useAuthEmulator(qaEmulator.substring(0, i), int.parse(qaEmulator.substring(i + 1)),
        automaticHostMapping: false);
  }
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
      builder: (context, child) {
        final securedApp = SecurityGate(child: child!);
        if (qaEmulator.isEmpty) return securedApp;
        // Let UiAutomator read a stable accessibility tree on the QA emulator.
        final media = MediaQuery.of(context).copyWith(disableAnimations: true);
        return MediaQuery(data: media, child: securedApp);
      },
      home: const SplashScreen(),
    );
  }
}
