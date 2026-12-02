import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'models.dart';

/// House membership. Creating and joining go through callables
/// (one house per member); reads are realtime Firestore listeners.
class HouseRepository {
  HouseRepository(this._db, this._functions);
  final FirebaseFirestore _db;
  final FirebaseFunctions _functions;

  /// The house this user belongs to, or null if none yet.
  Stream<String?> watchHouseId(String uid) => _db
      .doc('users/$uid')
      .snapshots()
      .map((s) => s.data()?['houseId'] as String?);

  Stream<House> watchHouse(String houseId) => _db.doc('houses/$houseId').snapshots().map((s) {
        final d = s.data() ?? const {};
        return House(
          id: s.id,
          name: d['name'] as String? ?? '',
          managerId: d['managerId'] as String? ?? '',
          inviteCode: d['inviteCode'] as String? ?? '',
          qrImagePath: d['qrImagePath'] as String?,
        );
      });

  Stream<List<Member>> watchMembers(String houseId) =>
      _db.collection('houses/$houseId/members').snapshots().map((q) {
        final members = q.docs.map((doc) {
          final d = doc.data();
          return Member(
            uid: doc.id,
            displayName: d['displayName'] as String? ?? '',
            role: d['role'] == 'manager' ? Role.manager : Role.member,
          );
        }).toList();
        // Manager first, then by name.
        members.sort((a, b) => a.isManager != b.isManager
            ? (a.isManager ? -1 : 1)
            : a.displayName.toLowerCase().compareTo(b.displayName.toLowerCase()));
        return members;
      });

  Future<void> createHouse({required String name, required String displayName}) =>
      _call('createHouse', {'name': name, 'displayName': displayName});

  Future<void> joinHouse({required String inviteCode, required String displayName}) =>
      _call('joinHouse', {'inviteCode': inviteCode, 'displayName': displayName});

  Future<void> _call(String name, Map<String, Object?> data) async {
    try {
      await _functions.httpsCallable(name).call<Object?>(data);
    } on FirebaseFunctionsException catch (e) {
      throw AppException(e.message ?? 'Something went wrong (${e.code}).');
    }
  }
}
