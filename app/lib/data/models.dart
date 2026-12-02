// Plain domain types. No Firebase imports; repositories map documents to these.

enum Role { manager, member }

class House {
  const House({
    required this.id,
    required this.name,
    required this.managerId,
    required this.inviteCode,
    this.qrImagePath,
  });

  final String id;
  final String name;
  final String managerId;
  final String inviteCode;
  final String? qrImagePath;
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
