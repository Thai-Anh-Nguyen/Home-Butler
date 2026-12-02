// Plain domain types. No Firebase imports; repositories map documents to these.

enum Role { manager, member }

class House {
  const House({
    required this.id,
    required this.name,
    required this.managerId,
    required this.inviteCode,
    this.qrImageUrl,
  });

  final String id;
  final String name;
  final String managerId;
  final String inviteCode;
  /// Download URL of the Manager's payment QR image, if set.
  final String? qrImageUrl;
}

class Member {
  const Member({required this.uid, required this.displayName, required this.role});

  final String uid;
  final String displayName;
  final Role role;

  bool get isManager => role == Role.manager;
}

/// A failure the UI can show as-is.
class AppException implements Exception {
  const AppException(this.message);
  final String message;

  @override
  String toString() => message;
}

// ---- Chores ----

enum ScheduleType { weekly, monthly }

class ChoreSchedule {
  const ChoreSchedule.weekly(this.days)
      : type = ScheduleType.weekly,
        day = 1;
  const ChoreSchedule.monthly(this.day)
      : type = ScheduleType.monthly,
        days = const [];

  final ScheduleType type;

  /// ISO weekdays, 1 = Monday … 7 = Sunday (weekly).
  final List<int> days;

  /// Day of month, 1–28 (monthly).
  final int day;

  static const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  String describe() => switch (type) {
        ScheduleType.weekly when days.length == 7 => 'Every day',
        ScheduleType.weekly => 'Every ${(days.toList()..sort()).map((d) => weekdayNames[d - 1]).join(', ')}',
        ScheduleType.monthly => 'Monthly on day $day',
      };
}

class ChoreTemplate {
  const ChoreTemplate({
    required this.id,
    required this.name,
    required this.schedule,
    required this.rotation,
    this.owed = const {},
  });

  /// Empty for a template not saved yet.
  final String id;
  final String name;
  final ChoreSchedule schedule;

  /// Member uids in rotation order.
  final List<String> rotation;

  /// Make-up turns owed (busy-week skips), by uid.
  final Map<String, int> owed;
}

enum TaskStatus { todo, done, overdue, reported }

class ChoreTask {
  const ChoreTask({
    required this.id,
    required this.name,
    required this.date,
    required this.assigneeId,
    required this.due,
    required this.status,
    this.photoUrl,
    this.reportedBy,
    this.reportPhotoUrl,
  });

  final String id;
  final String name;

  /// House-local date, YYYY-MM-DD.
  final String date;
  final String assigneeId;
  final DateTime due;
  final TaskStatus status;
  final String? photoUrl;
  final String? reportedBy;
  final String? reportPhotoUrl;

  bool get isOpen => status == TaskStatus.todo || status == TaskStatus.overdue;
}

// ---- Bills ----

/// How one bill item is shared: equally by everyone, or by one person.
class ItemSplit {
  const ItemSplit.equal() : memberId = null;
  const ItemSplit.perPerson(String this.memberId);

  /// Null = shared equally.
  final String? memberId;
  bool get isEqual => memberId == null;
}

class BillItem {
  const BillItem({required this.label, required this.amount, required this.split});
  final String label;

  /// Integer VND.
  final int amount;
  final ItemSplit split;
}

enum BillStatus { open, settled }

class Bill {
  const Bill({required this.id, required this.month, required this.items, required this.total, required this.status});
  final String id;

  /// YYYY-MM.
  final String month;
  final List<BillItem> items;
  final int total;
  final BillStatus status;
}

enum ShareStatus { unpaid, pending, paid }

class ShareLine {
  const ShareLine(this.label, this.amount);
  final String label;
  final int amount;
}

class Share {
  const Share({
    required this.id,
    required this.billId,
    required this.month,
    required this.memberId,
    required this.amount,
    required this.lines,
    required this.status,
  });
  final String id;
  final String billId;
  final String month;
  final String memberId;
  final int amount;
  final List<ShareLine> lines;
  final ShareStatus status;
}
