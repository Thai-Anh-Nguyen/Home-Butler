// Riverpod wiring for the data layer. Screens depend on these providers and
// the types in models.dart, never on Firebase packages.
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'auth_repository.dart';
import 'bill_repository.dart';
import 'chore_repository.dart';
import 'firebase_setup.dart';
import 'house_repository.dart';
import 'models.dart';

final authRepositoryProvider = Provider(
  (ref) => AuthRepository(FirebaseAuth.instance),
);

final houseRepositoryProvider = Provider(
  (ref) => HouseRepository(
    FirebaseFirestore.instance,
    FirebaseFunctions.instanceFor(region: functionsRegion),
  ),
);

/// Signed-in uid, or null.
final uidProvider = StreamProvider<String?>(
  (ref) => ref.watch(authRepositoryProvider).watchUid(),
);

/// The signed-in user's house id, or null if they have none yet.
final houseIdProvider = StreamProvider<String?>((ref) {
  final uid = ref.watch(uidProvider).value;
  if (uid == null) return Stream.value(null);
  return ref.watch(houseRepositoryProvider).watchHouseId(uid);
});

final houseProvider = StreamProvider.family<House, String>(
  (ref, houseId) => ref.watch(houseRepositoryProvider).watchHouse(houseId),
);

final membersProvider = StreamProvider.family<List<Member>, String>(
  (ref, houseId) => ref.watch(houseRepositoryProvider).watchMembers(houseId),
);

final choreRepositoryProvider = Provider(
  (ref) => ChoreRepository(
    FirebaseFirestore.instance,
    FirebaseFunctions.instanceFor(region: functionsRegion),
    FirebaseStorage.instance,
  ),
);

final choreTemplatesProvider =
    StreamProvider.family<List<ChoreTemplate>, String>(
      (ref, houseId) =>
          ref.watch(choreRepositoryProvider).watchTemplates(houseId),
    );

final choreTasksProvider = StreamProvider.family<List<ChoreTask>, String>(
  (ref, houseId) => ref.watch(choreRepositoryProvider).watchTasks(houseId),
);

/// Tasks in one month: (houseId, 'YYYY-MM').
final monthTasksProvider =
    StreamProvider.family<List<ChoreTask>, (String, String)>(
      (ref, key) =>
          ref.watch(choreRepositoryProvider).watchMonth(key.$1, key.$2),
    );

final billRepositoryProvider = Provider(
  (ref) => BillRepository(
    FirebaseFirestore.instance,
    FirebaseFunctions.instanceFor(region: functionsRegion),
    FirebaseStorage.instance,
  ),
);

final billsProvider = StreamProvider.family<List<Bill>, String>(
  (ref, houseId) => ref.watch(billRepositoryProvider).watchBills(houseId),
);

final sharesProvider = StreamProvider.family<List<Share>, String>(
  (ref, houseId) => ref.watch(billRepositoryProvider).watchShares(houseId),
);
