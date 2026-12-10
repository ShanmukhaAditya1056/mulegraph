import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;
import 'package:flutter/foundation.dart' show kIsWeb;

class DefaultFirebaseOptions {
  static FirebaseOptions get currentPlatform {
    return kIsWeb ? web : android;
  }

  static const FirebaseOptions web = FirebaseOptions(
    apiKey: 'AIzaSyAa4cCfYoPwBIq-oP_97WKXRFCDd4qwERg',
    appId: '1:756865306269:web:0b674724c5c42383a94e74',
    messagingSenderId: '756865306269',
    projectId: 'mulegraph',
    authDomain: 'mulegraph.firebaseapp.com',
    storageBucket: 'mulegraph.firebasestorage.app',
    measurementId: 'G-PV7RCR2YTR',
  );

  // Android app com.mulegraph.app, from android/app/google-services.json
  static const FirebaseOptions android = FirebaseOptions(
    apiKey: 'AIzaSyBCvBhfqZd29I72cY4yswoocDZ1yRhuLiE',
    appId: '1:756865306269:android:a49a2b5c6dfe015ca94e74',
    messagingSenderId: '756865306269',
    projectId: 'mulegraph',
    storageBucket: 'mulegraph.firebasestorage.app',
  );
}
