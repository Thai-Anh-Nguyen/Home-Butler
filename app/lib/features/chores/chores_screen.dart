import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../data/providers.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import 'chore_setup_screen.dart';
import 'task_tile.dart';

/// Chores tab: your turn first, then today, this month's record, and earlier.
class ChoresScreen extends ConsumerWidget {
  const ChoresScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final houseId = ref.watch(houseIdProvider).value;
    final uid = ref.watch(uidProvider).value;
    if (houseId == null || uid == null) return const Center(child: CircularProgressIndicator());

    final isManager = ref.watch(houseProvider(houseId)).value?.managerId == uid;
    final members = ref.watch(membersProvider(houseId)).value ?? const <Member>[];
    final names = {for (final m in members) m.uid: m.displayName};
    final templates = ref.watch(choreTemplatesProvider(houseId)).value;
    final tasks = ref.watch(choreTasksProvider(houseId));
    final now = DateTime.now();
    final today = isoDate(now);

    void openSetup() => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ChoreSetupScreen(houseId: houseId)));

    return tasks.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Center(child: Text('Could not load chores: $e')),
      data: (all) {
        final todays = all.where((t) => t.date == today).toList();
        final mineOpen = todays.where((t) => t.assigneeId == uid && t.isOpen).toList();
        final others = todays.where((t) => !mineOpen.contains(t)).toList();
        final earlier = all.where((t) => t.date != today).take(12).toList();
        TaskCard card(ChoreTask t, {bool highlight = false}) =>
            TaskCard(key: ValueKey(t.id), houseId: houseId, task: t, names: names, uid: uid, highlight: highlight);

        return PhoneColumn(
          children: [
            PageHeader(
              title: 'Chores',
              subtitle: _longDate(now),
              trailing: isManager ? IconButton.filledTonal(tooltip: 'Set up chores', icon: const Icon(Icons.tune), onPressed: openSetup) : null,
            ),
            if (templates != null && templates.isEmpty)
              Card(
                child: EmptyState(
                  icon: Icons.cleaning_services_outlined,
                  title: 'No chores yet',
                  message: isManager
                      ? 'Add the house chores and who takes turns. HomeButler assigns them every morning.'
                      : 'The Manager hasn’t set up any chores yet.',
                  action: isManager ? FilledButton(onPressed: openSetup, child: const Text('Set up chores')) : null,
                ),
              )
            else ...[
              for (final t in mineOpen) Padding(padding: const EdgeInsets.only(bottom: 10), child: card(t, highlight: true)),
              SectionLabel('Today', trailing: isManager ? const _RunNowButton() : null),
              if (others.isEmpty && mineOpen.isEmpty)
                const _Quiet(text: 'Nothing due today.')
              else if (others.isEmpty)
                const _Quiet(text: 'Only your turn today.')
              else
                for (final t in others) Padding(padding: const EdgeInsets.only(bottom: 10), child: card(t)),
              SectionLabel('This month'),
              _MonthRecord(houseId: houseId, members: members, uid: uid, month: today.substring(0, 7)),
              if (earlier.isNotEmpty) ...[
                const SectionLabel('Earlier'),
                for (final t in earlier) Padding(padding: const EdgeInsets.only(bottom: 10), child: card(t)),
              ],
            ],
          ],
        );
      },
    );
  }
}

String isoDate(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

String _longDate(DateTime d) {
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return '${days[d.weekday - 1]} ${d.day} ${months[d.month - 1]}';
}

class _Quiet extends StatelessWidget {
  const _Quiet({required this.text});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 4, 4, 8),
        child: Text(text, style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: Palette.muted)),
      );
}

/// Per-member count of done and missed chores this month.
class _MonthRecord extends ConsumerWidget {
  const _MonthRecord({required this.houseId, required this.members, required this.uid, required this.month});
  final String houseId;
  final List<Member> members;
  final String uid;
  final String month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tasks = ref.watch(monthTasksProvider((houseId, month))).value ?? const <ChoreTask>[];
    final text = Theme.of(context).textTheme;
    int count(String id, bool Function(TaskStatus) f) => tasks.where((t) => t.assigneeId == id && f(t.status)).length;

    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Column(
          children: [
            for (final m in members)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                child: Row(
                  children: [
                    MemberAvatar(name: m.displayName, size: 30),
                    const SizedBox(width: 12),
                    Expanded(child: Text(m.uid == uid ? '${m.displayName} (you)' : m.displayName, style: text.bodyLarge)),
                    _Count(value: count(m.uid, (s) => s == TaskStatus.done), label: 'done', color: Palette.done),
                    const SizedBox(width: 14),
                    _Count(
                      value: count(m.uid, (s) => s == TaskStatus.overdue || s == TaskStatus.reported),
                      label: 'missed',
                      color: Palette.late,
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count({required this.value, required this.label, required this.color});
  final int value;
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return SizedBox(
      width: 56,
      child: Column(
        children: [
          Text('$value',
              style: text.titleMedium?.copyWith(
                  color: value == 0 ? Palette.muted : color, fontFeatures: const [FontFeature.tabularFigures()])),
          Text(label, style: text.labelSmall?.copyWith(color: Palette.muted, letterSpacing: 0.2)),
        ],
      ),
    );
  }
}

/// Manager: assign today's chores and flag overdue ones now (the emulator never
/// fires schedules; also useful right after setting chores up).
class _RunNowButton extends ConsumerStatefulWidget {
  const _RunNowButton();
  @override
  ConsumerState<_RunNowButton> createState() => _RunNowButtonState();
}

class _RunNowButtonState extends ConsumerState<_RunNowButton> {
  bool _busy = false;

  Future<void> _run() async {
    setState(() => _busy = true);
    try {
      final r = await ref.read(choreRepositoryProvider).runNow();
      if (!mounted) return;
      final parts = [
        if (r.created > 0) 'assigned ${r.created}',
        if (r.overdue > 0) '${r.overdue} now overdue',
      ];
      showMessage(context, parts.isEmpty ? 'Everything is up to date.' : 'Chores: ${parts.join(', ')}.');
    } catch (e) {
      if (mounted) showMessage(context, e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => TextButton.icon(
        onPressed: _busy ? null : _run,
        icon: const Icon(Icons.refresh, size: 18),
        label: Text(_busy ? 'Running…' : 'Run now'),
        style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
      );
}
