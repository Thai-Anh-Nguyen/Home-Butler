import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../data/providers.dart';
import 'invite_link.dart';

/// House tab: name, invite link (Manager), members, sign out.
class HouseScreen extends ConsumerWidget {
  const HouseScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final houseId = ref.watch(houseIdProvider).value;
    final uid = ref.watch(uidProvider).value;
    if (houseId == null || uid == null) return const Center(child: CircularProgressIndicator());

    final house = ref.watch(houseProvider(houseId));
    final members = ref.watch(membersProvider(houseId));

    return house.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Center(child: Text('Could not load the house: $e')),
      data: (h) {
        final isManager = h.managerId == uid;
        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(h.name, style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 16),
            if (isManager) _InviteCard(code: h.inviteCode),
            const SizedBox(height: 16),
            Text('Members', style: Theme.of(context).textTheme.titleMedium),
            members.when(
              loading: () => const Padding(padding: EdgeInsets.all(16), child: LinearProgressIndicator()),
              error: (e, _) => Text('Could not load members: $e'),
              data: (list) => Column(children: [for (final m in list) _MemberTile(member: m, isMe: m.uid == uid)]),
            ),
            const SizedBox(height: 24),
            OutlinedButton.icon(
              onPressed: () => ref.read(authRepositoryProvider).signOut(),
              icon: const Icon(Icons.logout),
              label: const Text('Sign out'),
            ),
          ],
        );
      },
    );
  }
}

class _InviteCard extends StatelessWidget {
  const _InviteCard({required this.code});
  final String code;

  @override
  Widget build(BuildContext context) {
    final link = inviteLink(code);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Invite housemates', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 4),
            const Text('Share this link in the house Zalo group.'),
            const SizedBox(height: 12),
            SelectableText('Code: $code', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            FilledButton.tonalIcon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: link));
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Invite link copied')));
                }
              },
              icon: const Icon(Icons.link),
              label: const Text('Copy invite link'),
            ),
          ],
        ),
      ),
    );
  }
}

class _MemberTile extends StatelessWidget {
  const _MemberTile({required this.member, required this.isMe});
  final Member member;
  final bool isMe;

  @override
  Widget build(BuildContext context) {
    final name = member.displayName.isEmpty ? '?' : member.displayName;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: CircleAvatar(child: Text(name.characters.first.toUpperCase())),
      title: Text(isMe ? '$name (you)' : name),
      trailing: member.isManager ? const Chip(label: Text('Manager')) : null,
    );
  }
}
