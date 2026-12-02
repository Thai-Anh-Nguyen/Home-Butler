import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_storage/firebase_storage.dart';

import 'models.dart';
import 'photo.dart';

/// Bills and shares. Bills are created only by the confirmBill function;
/// shares move unpaid → pending (owner) → paid (Manager). No money moves here.
class BillRepository {
  BillRepository(this._db, this._functions, this._storage);
  final FirebaseFirestore _db;
  final FirebaseFunctions _functions;
  final FirebaseStorage _storage;

  Stream<List<Bill>> watchBills(String houseId) => _db
      .collection('houses/$houseId/bills')
      .orderBy('month', descending: true)
      .snapshots()
      .map((q) => q.docs.map(_bill).toList());

  Stream<List<Share>> watchShares(String houseId) =>
      _db.collection('houses/$houseId/shares').snapshots().map((q) => q.docs.map(_share).toList());

  /// Manager: split and save a bill. Throws AppException with the server's reason.
  Future<void> confirmBill({required String month, required List<BillItem> items}) async {
    try {
      await _functions.httpsCallable('confirmBill').call<Object?>({
        'month': month,
        'total': items.fold<int>(0, (s, i) => s + i.amount),
        'items': [
          for (final i in items)
            {
              'label': i.label,
              'amount': i.amount,
              'split': i.split.isEqual ? {'type': 'equal'} : {'type': 'perPerson', 'memberId': i.split.memberId},
            },
        ],
      });
    } on FirebaseFunctionsException catch (e) {
      throw AppException(e.message ?? 'Could not save the bill (${e.code}).');
    }
  }

  /// Housemate: "I've paid" (unpaid → pending).
  Future<void> markPaid(String houseId, String shareId) =>
      _update(houseId, shareId, {'status': 'pending', 'paidAt': FieldValue.serverTimestamp()});

  /// Manager: confirm the money arrived (pending → paid).
  Future<void> accept(String houseId, String shareId) =>
      _update(houseId, shareId, {'status': 'paid', 'acceptedAt': FieldValue.serverTimestamp()});

  /// Manager: upload the payment QR image and link it on the house.
  Future<void> setQr(String houseId, PickedPhoto photo) async {
    try {
      final ref = _storage.ref('houses/$houseId/qr/qr.${photo.extension}');
      await ref.putData(photo.bytes, SettableMetadata(contentType: photo.contentType));
      await _db.doc('houses/$houseId').update({'qrImageUrl': await ref.getDownloadURL()});
    } on FirebaseException catch (e) {
      throw AppException(e.code == 'unauthorized' ? 'Use an image under 2 MB.' : 'Could not save the QR (${e.code}).');
    }
  }

  Future<void> _update(String houseId, String shareId, Map<String, Object?> data) async {
    try {
      await _db.doc('houses/$houseId/shares/$shareId').update(data);
    } on FirebaseException catch (e) {
      throw AppException(e.code == 'permission-denied' ? 'This payment was already updated.' : 'Could not save (${e.code}).');
    }
  }

  static int _int(Object? v) => (v as num?)?.toInt() ?? 0;

  static Bill _bill(QueryDocumentSnapshot<Map<String, dynamic>> doc) {
    final d = doc.data();
    return Bill(
      id: doc.id,
      month: d['month'] as String? ?? '',
      total: _int(d['total']),
      status: d['status'] == 'settled' ? BillStatus.settled : BillStatus.open,
      items: [
        for (final raw in (d['items'] as List? ?? const []))
          BillItem(
            label: (raw as Map)['label'] as String? ?? '',
            amount: _int(raw['amount']),
            split: (raw['split'] as Map?)?['type'] == 'perPerson'
                ? ItemSplit.perPerson((raw['split'] as Map)['memberId'] as String)
                : const ItemSplit.equal(),
          ),
      ],
    );
  }

  static Share _share(QueryDocumentSnapshot<Map<String, dynamic>> doc) {
    final d = doc.data();
    return Share(
      id: doc.id,
      billId: d['billId'] as String? ?? '',
      month: d['month'] as String? ?? '',
      memberId: d['memberId'] as String? ?? '',
      amount: _int(d['amount']),
      lines: [for (final l in (d['lines'] as List? ?? const [])) ShareLine((l as Map)['label'] as String? ?? '', _int(l['amount']))],
      status: ShareStatus.values.asNameMap()[d['status']] ?? ShareStatus.unpaid,
    );
  }
}
