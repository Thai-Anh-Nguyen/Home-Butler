import 'package:firebase_auth/firebase_auth.dart';

import 'models.dart';

/// Email/password sign-in. The UI sees only the uid and AppException.
class AuthRepository {
  AuthRepository(this._auth);
  final FirebaseAuth _auth;

  /// Emits the signed-in uid, or null when signed out.
  Stream<String?> watchUid() => _auth.authStateChanges().map((u) => u?.uid);

  Future<void> signIn(String email, String password) =>
      _guard(() => _auth.signInWithEmailAndPassword(email: email.trim(), password: password));

  Future<void> signUp(String email, String password) =>
      _guard(() => _auth.createUserWithEmailAndPassword(email: email.trim(), password: password));

  Future<void> signOut() => _auth.signOut();

  Future<void> _guard(Future<Object?> Function() action) async {
    try {
      await action();
    } on FirebaseAuthException catch (e) {
      throw AppException(_message(e.code));
    }
  }

  static String _message(String code) => switch (code) {
        'invalid-email' => 'That email address looks wrong.',
        'user-not-found' || 'wrong-password' || 'invalid-credential' => 'Wrong email or password.',
        'email-already-in-use' => 'An account with that email already exists. Sign in instead.',
        'weak-password' => 'Use a password of at least 6 characters.',
        'network-request-failed' => 'No connection. Try again.',
        _ => 'Sign-in failed ($code).',
      };
}
