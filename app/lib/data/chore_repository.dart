import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_storage/firebase_storage.dart';

import 'models.dart';
import 'photo.dart';

/// Chore templates (Manager edits directly; rules allow only the Manager)
/// and chore tasks (created by functions; read here).
class ChoreRepository {
  ChoreRepository(this._db, this._functions, this._storage);
  final FirebaseFirestore _db;
  final FirebaseFunctions _functions;
  final FirebaseStorage _storage;

  CollectionReference<Map<String, dynamic>> _templates(String houseId) =>
      _db.collection('houses/$houseId/choreTemplates');

  Stream<List<ChoreTemplate>> watchTemplates(String houseId) => _templates(houseId).snapshots().map(
        (q) => q.docs.map(_template).toList()..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase())),
      );

  /// Recent and today's tasks, newest first.
  Stream<List<ChoreTask>> watchTasks(String houseId, {int limit = 40}) => _db
      .collection('houses/$houseId/choreTasks')
      .orderBy('date', descending: true)
      .limit(limit)
      .snapshots()
      .map((q) => q.docs.map(_task).toList());

  /// All tasks in a month (YYYY-MM), for the monthly record.
  Stream<List<ChoreTask>> watchMonth(String houseId, String month) => _db
      .collection('houses/$houseId/choreTasks')
      .where('date', isGreaterThanOrEqualTo: '$month-01')
      .where('date', isLessThanOrEqualTo: '$month-31')
      .snapshots()
      .map((q) => q.docs.map(_task).toList());

  /// Assignee marks their task done, with a proof photo.
  Future<void> completeTask(String houseId, String taskId, PickedPhoto photo) async {
    final url = await _uploadProof(houseId, taskId, 'done', photo);
    await _update(houseId, taskId, {'status': 'done', 'photoUrl': url, 'completedAt': FieldValue.serverTimestamp()});
  }

  /// Another housemate reports a done task as not done, with a photo.
  Future<void> reportTask(String houseId, String taskId, String reporterId, PickedPhoto photo) async {
    final url = await _uploadProof(houseId, taskId, 'report', photo);
    await _update(houseId, taskId, {
      'status': 'reported',
      'reportedBy': reporterId,
      'reportPhotoUrl': url,
      'reportedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<String> _uploadProof(String houseId, String taskId, String kind, PickedPhoto photo) async {
    try {
      final ref = _storage.ref('houses/$houseId/proofs/$taskId/$kind-${DateTime.now().millisecondsSinceEpoch}.${photo.extension}');
      await ref.putData(photo.bytes, SettableMetadata(contentType: photo.contentType));
      return await ref.getDownloadURL();
    } on FirebaseException catch (e) {
      throw AppException(e.code == 'unauthorized' ? 'That photo could not be uploaded. Use an image under 5 MB.' : 'Upload failed (${e.code}).');
    }
  }

  Future<void> _update(String houseId, String taskId, Map<String, Object?> data) async {
    try {
      await _db.doc('houses/$houseId/choreTasks/$taskId').update(data);
    } on FirebaseException catch (e) {
      throw AppException(e.code == 'permission-denied' ? 'This task can no longer be changed.' : 'Could not save (${e.code}).');
    }
  }

  Future<void> saveTemplate(String houseId, ChoreTemplate t) async {
    final data = <String, Object?>{
      'name': t.name.trim(),
      'schedule': t.schedule.type == ScheduleType.weekly
          ? {'type': 'weekly', 'days': (t.schedule.days.toList()..sort())}
          : {'type': 'monthly', 'day': t.schedule.day},
      'rotation': t.rotation,
      'active': true,
      'dueHour': 22,
    };
    if (t.id.isEmpty) {
      // New template: rotation starts at the first person.
      await _templates(houseId).add({...data, 'cursor': 0, 'owed': <String, int>{}});
    } else {
      // Keep cursor and owed turns so editing doesn't reset whose turn it is.
      await _templates(houseId).doc(t.id).update(data);
    }
  }

  Future<void> deleteTemplate(String houseId, String templateId) => _templates(houseId).doc(templateId).delete();

  /// Manager: assign today's due chores and flag overdue ones now.
  Future<({int created, int overdue})> runNow() async {
    try {
      final r = await _functions.httpsCallable('runChoresNow').call<Map<String, dynamic>>();
      return (created: (r.data['created'] as num?)?.toInt() ?? 0, overdue: (r.data['overdue'] as num?)?.toInt() ?? 0);
    } on FirebaseFunctionsException catch (e) {
      throw AppException(e.message ?? 'Could not run chores (${e.code}).');
    }
  }

  static ChoreTemplate _template(QueryDocumentSnapshot<Map<String, dynamic>> doc) {
    final d = doc.data();
    final s = (d['schedule'] as Map?) ?? const {};
    final schedule = s['type'] == 'monthly'
        ? ChoreSchedule.monthly((s['day'] as num?)?.toInt() ?? 1)
        : ChoreSchedule.weekly([for (final x in (s['days'] as List? ?? const [])) (x as num).toInt()]);
    return ChoreTemplate(
      id: doc.id,
      name: d['name'] as String? ?? '',
      schedule: schedule,
      rotation: List<String>.from(d['rotation'] as List? ?? const []),
      owed: {for (final e in ((d['owed'] as Map?) ?? const {}).entries) e.key as String: (e.value as num).toInt()},
    );
  }

  static ChoreTask _task(QueryDocumentSnapshot<Map<String, dynamic>> doc) {
    final d = doc.data();
    return ChoreTask(
      id: doc.id,
      name: d['name'] as String? ?? '',
      date: d['date'] as String? ?? '',
      assigneeId: d['assigneeId'] as String? ?? '',
      due: (d['due'] as Timestamp?)?.toDate() ?? DateTime.now(),
      status: TaskStatus.values.asNameMap()[d['status']] ?? TaskStatus.todo,
      photoUrl: d['photoUrl'] as String?,
      reportedBy: d['reportedBy'] as String?,
      reportPhotoUrl: d['reportPhotoUrl'] as String?,
    );
  }
}
