// Invite links are the app URL with `?invite=CODE`.

/// The invite code in the URL this app was opened with, if any.
String? pendingInviteCode() {
  final code = Uri.base.queryParameters['invite']?.trim();
  return (code == null || code.isEmpty) ? null : code.toUpperCase();
}

String inviteLink(String code) => Uri.base.replace(path: '/', queryParameters: {'invite': code}).toString();
