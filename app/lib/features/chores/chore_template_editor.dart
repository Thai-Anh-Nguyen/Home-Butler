import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../data/providers.dart';
import '../../ui/widgets.dart';

/// Manager: create or edit one chore (name, schedule, rotation order).
class ChoreTemplateEditor extends ConsumerStatefulWidget {
  const ChoreTemplateEditor({super.key, required this.houseId, this.template});
  final String houseId;
  final ChoreTemplate? template;

  @override
  ConsumerState<ChoreTemplateEditor> createState() => _ChoreTemplateEditorState();
}

class _ChoreTemplateEditorState extends ConsumerState<ChoreTemplateEditor> {
  late final _name = TextEditingController(text: widget.template?.name ?? '');
  late ScheduleType _type = widget.template?.schedule.type ?? ScheduleType.weekly;
  late final Set<int> _days = {...?widget.template?.schedule.days};
  late int _monthDay = widget.template?.schedule.type == ScheduleType.monthly ? widget.template!.schedule.day : 1;

  /// Rotation order; null until members load (new chore: everyone, in member order).
  List<String>? _rotation;
  late final Set<String> _included = {...?widget.template?.rotation};
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  List<String> _initialRotation(List<Member> members) {
    final ids = members.map((m) => m.uid).toList();
    if (widget.template == null) {
      _included.addAll(ids);
      return ids;
    }
    // Existing order first, then members who joined later (not included).
    final existing = widget.template!.rotation.where(ids.contains).toList();
    return [...existing, ...ids.where((id) => !existing.contains(id))];
  }

  Future<void> _save() async {
    final rotation = _rotation!.where(_included.contains).toList();
    final error = _name.text.trim().isEmpty
        ? 'Give the chore a name.'
        : (_type == ScheduleType.weekly && _days.isEmpty)
            ? 'Pick at least one day.'
            : rotation.isEmpty
                ? 'Include at least one person in the rotation.'
                : null;
    if (error != null) return setState(() => _error = error);

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(choreRepositoryProvider).saveTemplate(
            widget.houseId,
            ChoreTemplate(
              id: widget.template?.id ?? '',
              name: _name.text,
              schedule: _type == ScheduleType.weekly
                  ? ChoreSchedule.weekly(_days.toList())
                  : ChoreSchedule.monthly(_monthDay),
              rotation: rotation,
            ),
          );
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      if (mounted) setState(() => _error = 'Could not save: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Delete "${widget.template!.name}"?'),
        content: const Text('Tasks already assigned stay. No new ones will be created.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Delete')),
        ],
      ),
    );
    if (ok != true) return;
    await ref.read(choreRepositoryProvider).deleteTemplate(widget.houseId, widget.template!.id);
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final members = ref.watch(membersProvider(widget.houseId)).value;
    if (members != null) _rotation ??= _initialRotation(members);
    final names = {for (final m in members ?? <Member>[]) m.uid: m.displayName};

    return Scaffold(
      appBar: AppBar(
        title: Text(widget.template == null ? 'New chore' : 'Edit chore'),
        actions: [
          if (widget.template != null) IconButton(tooltip: 'Delete', icon: const Icon(Icons.delete_outline), onPressed: _delete),
        ],
      ),
      body: _rotation == null
          ? const Center(child: CircularProgressIndicator())
          : PhoneColumn(
              children: [
                TextField(
                  controller: _name,
                  decoration: const InputDecoration(labelText: 'Chore', hintText: 'e.g. Take out the trash'),
                ),
                const SizedBox(height: 20),
                Text('How often', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                SegmentedButton<ScheduleType>(
                  segments: const [
                    ButtonSegment(value: ScheduleType.weekly, label: Text('Weekly')),
                    ButtonSegment(value: ScheduleType.monthly, label: Text('Monthly')),
                  ],
                  selected: {_type},
                  onSelectionChanged: (s) => setState(() => _type = s.first),
                ),
                const SizedBox(height: 12),
                if (_type == ScheduleType.weekly)
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (var d = 1; d <= 7; d++)
                        FilterChip(
                          label: Text(ChoreSchedule.weekdayNames[d - 1]),
                          selected: _days.contains(d),
                          onSelected: (on) => setState(() => on ? _days.add(d) : _days.remove(d)),
                        ),
                    ],
                  )
                else
                  DropdownButtonFormField<int>(
                    initialValue: _monthDay,
                    decoration: const InputDecoration(labelText: 'Day of the month'),
                    items: [for (var d = 1; d <= 28; d++) DropdownMenuItem(value: d, child: Text('$d'))],
                    onChanged: (v) => setState(() => _monthDay = v ?? 1),
                  ),
                const SizedBox(height: 20),
                Text('Rotation', style: Theme.of(context).textTheme.titleMedium),
                const Text('Drag to set the order. Untick anyone who skips this chore.'),
                ReorderableListView(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  buildDefaultDragHandles: false,
                  onReorderItem: (from, to) => setState(() => _rotation!.insert(to, _rotation!.removeAt(from))),
                  children: [
                    for (final (i, id) in _rotation!.indexed)
                      CheckboxListTile(
                        key: ValueKey(id),
                        value: _included.contains(id),
                        onChanged: (on) => setState(() => on == true ? _included.add(id) : _included.remove(id)),
                        title: Text(names[id] ?? '?'),
                        controlAffinity: ListTileControlAffinity.leading,
                        secondary: ReorderableDragStartListener(index: i, child: const Icon(Icons.drag_handle)),
                      ),
                  ],
                ),
                if (_error != null) ...[
                  const SizedBox(height: 8),
                  Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ],
                const SizedBox(height: 16),
                FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'Saving…' : 'Save')),
              ],
            ),
    );
  }
}
