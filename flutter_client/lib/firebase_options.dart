import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, kIsWeb, TargetPlatform;

/// CABINETORA Client Firebase configuration.
///
/// Matches project `loyal-lead-5hh41` and named Firestore database
/// `ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5`.
/// For native Android/iOS builds, run `flutterfire configure --project=loyal-lead-5hh41`
/// or replace the Android/iOS `appId` values with your registered mobile app IDs.
class DefaultFirebaseOptions {
  static const String firestoreDatabaseId =
      'ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5';

  static FirebaseOptions get currentPlatform {
    if (kIsWeb) {
      return web;
    }
    switch (defaultTargetPlatform) {
      case TargetPlatform.android:
        return android;
      case TargetPlatform.iOS:
        return ios;
      case TargetPlatform.macOS:
        return macos;
      default:
        return web;
    }
  }

  static const FirebaseOptions web = FirebaseOptions(
    apiKey: 'AIzaSyC_r-exTj9EA70zD6IyuAlWSGn-sXd86Z0',
    appId: '1:477241649750:web:f952d8c7628471964669f7',
    messagingSenderId: '477241649750',
    projectId: 'loyal-lead-5hh41',
    authDomain: 'loyal-lead-5hh41.firebaseapp.com',
    storageBucket: 'loyal-lead-5hh41.firebasestorage.app',
  );

  static const FirebaseOptions android = FirebaseOptions(
    apiKey: 'AIzaSyC_r-exTj9EA70zD6IyuAlWSGn-sXd86Z0',
    appId: '1:477241649750:android:REPLACE_WITH_ANDROID_APP_ID',
    messagingSenderId: '477241649750',
    projectId: 'loyal-lead-5hh41',
    storageBucket: 'loyal-lead-5hh41.firebasestorage.app',
  );

  static const FirebaseOptions ios = FirebaseOptions(
    apiKey: 'AIzaSyC_r-exTj9EA70zD6IyuAlWSGn-sXd86Z0',
    appId: '1:477241649750:ios:REPLACE_WITH_IOS_APP_ID',
    messagingSenderId: '477241649750',
    projectId: 'loyal-lead-5hh41',
    storageBucket: 'loyal-lead-5hh41.firebasestorage.app',
    iosBundleId: 'com.cabinetora.app',
  );

  static const FirebaseOptions macos = ios;
}
