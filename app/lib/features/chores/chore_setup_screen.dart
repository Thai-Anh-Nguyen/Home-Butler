import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../data/providers.dart';
import '../../ui/widgets.dart';
import 'chore_template_editor.dart';

/// Manager: list of chore templates.
class ChoreSetupScreen extends ConsumerWidget {
  const ChoreSetupScreen({super.key, required this.houseId});
  final String houseId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final templates = ref.watch(choreTemplatesProvider(houseId));
    final names = {for (final m in ref.watch(membersProvider(houseId)).value ?? <Member>[]) m.uid: m.displayName};

    void open([ChoreTemplate? t]) => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => ChoreTemplateEditor(houseId: houseId, template: t)),
        );

    return Scaffold(
      appBar: AppBar(title: const Text('Chore setup')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: open,
        icon: const Icon(Icons.add),
        label: const Text('Add chore'),
      ),
      body: templates.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Could not load chores: $e')),
        data: (list) => list.isEmpty
            ? const PhoneColumn(children: [
                Card(
                  child: EmptyState(
                    icon: Icons.cleaning_services_outlined,
                    title: 'No chores yet',
                    message: 'Tap "Add chore" for each shared chore, like taking out the trash.',
                  ),
                ),
              ])
            : PhoneColumn(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
                children: [
                  for (final t in list)
                    Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        title: Text(t.name),
                        subtitle: Text(
                          '${t.schedule.describe()}\n'
                          'Rotation: ${t.rotation.map((u) => names[u] ?? '?').join(' → ')}'
                          '${t.owed.isEmpty ? '' : '\nOwes make-up: ${t.owed.entries.map((e) => '${names[e.key] ?? '?'} ×${e.value}').join(', ')}'}',
                        ),
                        isThreeLine: true,
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => open(t),
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}
