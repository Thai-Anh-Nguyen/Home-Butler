import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../data/providers.dart';
import '../../ui/photos.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';

/// One chore task: who, when, status, proof photos, and the action that fits
/// the viewer (mark done for the assignee, report for everyone else).
class TaskCard extends ConsumerStatefulWidget {
  const TaskCard({
    super.key,
    required this.houseId,
    required this.task,
    required this.names,
    required this.uid,
    this.highlight = false,
  });

  final String houseId;
  final ChoreTask task;
  final Map<String, String> names;
  final String uid;

  /// The viewer's own open task today: shown larger, in amber.
  final bool highlight;

  @override
  ConsumerState<TaskCard> createState() => _TaskCardState();
}

class _TaskCardState extends ConsumerState<TaskCard> {
  bool _busy = false;

  ChoreTask get t => widget.task;
  bool get _mine => t.assigneeId == widget.uid;
  String _name(String? uid) => widget.names[uid] ?? 'Someone';

  Future<void> _complete() async {
    final photo = await pickPhoto();
    if (photo == null || !mounted) return;
    await _run(() => ref.read(choreRepositoryProvider).completeTask(widget.houseId, t.id, photo), 'Done. Thanks!');
  }

  Future<void> _report() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Report as not done?'),
        content: Text('${_name(t.assigneeId)} marked "${t.name}" done. Add a photo that shows it still needs doing. The whole house will see the report.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Add photo')),
        ],
      ),
    );
    if (ok != true) return;
    final photo = await pickPhoto();
    if (photo == null || !mounted) return;
    await _run(() => ref.read(choreRepositoryProvider).reportTask(widget.houseId, t.id, widget.uid, photo), 'Reported to the house.');
  }

  Future<void> _run(Future<void> Function() action, String success) async {
    setState(() => _busy = true);
    try {
      await action();
      if (mounted) showMessage(context, success);
    } catch (e) {
      if (mounted) showMessage(context, e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final pill = switch (t.status) {
      TaskStatus.todo => const StatusPill(label: 'To do', fg: Palette.ink, bg: Palette.inkSoft),
      TaskStatus.done => const StatusPill(label: 'Done', fg: Palette.done, bg: Palette.doneSoft, icon: Icons.check),
      TaskStatus.overdue => const StatusPill(label: 'Overdue', fg: Palette.late, bg: Palette.lateSoft, icon: Icons.schedule),
      TaskStatus.reported => const StatusPill(label: 'Reported', fg: Palette.late, bg: Palette.lateSoft, icon: Icons.flag_outlined),
    };
    final due = '${t.due.hour.toString().padLeft(2, '0')}:${t.due.minute.toString().padLeft(2, '0')}';
    final who = _mine ? 'You' : _name(t.assigneeId);
    final when = widget.highlight ? 'Due tonight at $due' : '${_dayLabel(t.date)} · due $due';

    return Card(
      color: widget.highlight ? Palette.amberSoft : null,
      shape: widget.highlight
          ? RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: Palette.amber, width: 1.4))
          : null,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.highlight)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text('YOUR TURN', style: text.labelSmall?.copyWith(color: const Color(0xFF9A5A0A))),
              ),
            Row(
              children: [
                MemberAvatar(name: _mine ? (widget.names[widget.uid] ?? 'You') : _name(t.assigneeId)),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(t.name, style: (widget.highlight ? text.titleLarge : text.titleMedium)),
                      Text('$who · $when', style: text.bodySmall?.copyWith(color: Palette.muted)),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                pill,
              ],
            ),
            if (t.photoUrl != null || t.reportPhotoUrl != null) ...[
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (t.photoUrl != null) PhotoThumb(url: t.photoUrl!, label: 'Proof from $who'),
                  if (t.reportPhotoUrl != null) PhotoThumb(url: t.reportPhotoUrl!, label: 'Reported by ${_name(t.reportedBy)}'),
                  if (t.status == TaskStatus.reported)
                    Text('Reported by ${t.reportedBy == widget.uid ? 'you' : _name(t.reportedBy)}',
                        style: text.bodySmall?.copyWith(color: Palette.late)),
                ],
              ),
            ],
            if (_mine && t.isOpen) ...[
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _busy ? null : _complete,
                icon: _busy ? const _Spinner() : const Icon(Icons.photo_camera_outlined),
                label: Text(_busy ? 'Uploading…' : 'Mark done with a photo'),
              ),
            ],
            if (!_mine && t.status == TaskStatus.done) ...[
              const SizedBox(height: 6),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: _busy ? null : _report,
                  icon: const Icon(Icons.flag_outlined, size: 18),
                  label: Text(_busy ? 'Sending…' : 'Report not done'),
                  style: TextButton.styleFrom(foregroundColor: Palette.muted),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _Spinner extends StatelessWidget {
  const _Spinner();
  @override
  Widget build(BuildContext context) =>
      const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white));
}

/// "Today", "Yesterday", or "Mon 30 Nov".
String _dayLabel(String iso) {
  final d = DateTime.tryParse(iso);
  if (d == null) return iso;
  final today = DateTime.now();
  final diff = DateTime(today.year, today.month, today.day).difference(d).inDays;
  if (diff == 0) return 'Today';
  if (diff == 1) return 'Yesterday';
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${days[d.weekday - 1]} ${d.day} ${months[d.month - 1]}';
}
