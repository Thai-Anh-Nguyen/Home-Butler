// The only place outside lib/data/ repositories allowed to know about Firebase
// setup. Screens never import Firebase packages (see CLAUDE.md).
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_storage/firebase_storage.dart';

/// Use the local emulators unless built with `--dart-define=USE_EMULATORS=false`.
const bool useEmulators = bool.fromEnvironment('USE_EMULATORS', defaultValue: true);
const String emulatorHost = String.fromEnvironment('EMULATOR_HOST', defaultValue: '127.0.0.1');

/// Must match setGlobalOptions in functions/src/index.ts.
const String functionsRegion = 'asia-southeast1';

/// Emulator-only project. Real options replace this at deploy (PLAN step 11).
const FirebaseOptions _demoOptions = FirebaseOptions(
  apiKey: 'demo-api-key',
  appId: '1:000000000000:web:0000000000000000000000',
  messagingSenderId: '000000000000',
  projectId: 'demo-homebutler',
  storageBucket: 'demo-homebutler.appspot.com',
);

Future<void> initFirebase() async {
  await Firebase.initializeApp(options: _demoOptions);
  if (useEmulators) {
    await FirebaseAuth.instance.useAuthEmulator(emulatorHost, 9099);
    FirebaseFirestore.instance.useFirestoreEmulator(emulatorHost, 8080);
    await FirebaseStorage.instance.useStorageEmulator(emulatorHost, 9199);
    FirebaseFunctions.instanceFor(region: functionsRegion).useFunctionsEmulator(emulatorHost, 5001);
  }
}
