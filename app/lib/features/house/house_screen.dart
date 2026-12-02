import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/providers.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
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
        final list = members.value ?? const [];
        return PhoneColumn(
          children: [
            PageHeader(title: h.name, subtitle: '${list.length} ${list.length == 1 ? 'person' : 'people'}'),
            if (isManager) _InviteCard(code: h.inviteCode),
            const SectionLabel('Housemates'),
            Card(
              child: Column(
                children: [
                  for (final (i, m) in list.indexed) ...[
                    if (i > 0) const Divider(indent: 64),
                    ListTile(
                      leading: MemberAvatar(name: m.displayName),
                      title: Text(m.uid == uid ? '${m.displayName} (you)' : m.displayName),
                      trailing: m.isManager
                          ? const StatusPill(label: 'Manager', fg: Palette.ink, bg: Palette.inkSoft, icon: Icons.star_rounded)
                          : null,
                    ),
                  ],
                ],
              ),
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
    final text = Theme.of(context).textTheme;
    return Card(
      color: Palette.inkSoft,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Invite housemates', style: text.titleMedium),
            const SizedBox(height: 2),
            Text('Share the link in the house Zalo group.', style: text.bodyMedium?.copyWith(color: Palette.muted)),
            const SizedBox(height: 12),
            SelectableText(code, style: text.headlineSmall?.copyWith(letterSpacing: 4, color: Palette.ink)),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: inviteLink(code)));
                if (context.mounted) showMessage(context, 'Invite link copied');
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
