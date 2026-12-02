import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../data/providers.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';

/// Manager: type in a month's bill items, then confirm. The split itself is
/// worked out by the confirmBill function (plain code, ADR 0004).
class NewBillScreen extends ConsumerStatefulWidget {
  const NewBillScreen({super.key, required this.houseId});
  final String houseId;

  @override
  ConsumerState<NewBillScreen> createState() => _NewBillScreenState();
}

/// Suggestions only: bill types are data, so any label is allowed.
const _suggestions = ['Rent', 'Electricity', 'Water', 'Building fee', 'Wifi', 'Furniture', 'Parking'];

class _ItemDraft {
  _ItemDraft(String label) : label = TextEditingController(text: label);
  final TextEditingController label;
  final TextEditingController amount = TextEditingController();
  String? perPerson; // null = shared equally

  int get value => int.tryParse(amount.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;

  void dispose() {
    label.dispose();
    amount.dispose();
  }
}

class _NewBillScreenState extends ConsumerState<NewBillScreen> {
  late final List<String> _months = _recentMonths();
  late String _month = _months[1]; // last month: bills arrive after the month ends
  final List<_ItemDraft> _items = [];
  bool _busy = false;
  String? _error;

  static List<String> _recentMonths() {
    final now = DateTime.now();
    return [
      for (var i = 0; i < 4; i++)
        () {
          final d = DateTime(now.year, now.month - i);
          return '${d.year}-${d.month.toString().padLeft(2, '0')}';
        }(),
    ];
  }

  @override
  void dispose() {
    for (final i in _items) {
      i.dispose();
    }
    super.dispose();
  }

  int get _total => _items.fold(0, (s, i) => s + i.value);

  void _add(String label) => setState(() => _items.add(_ItemDraft(label)));

  Future<void> _confirm(int people) async {
    final error = _items.isEmpty
        ? 'Add at least one item.'
        : _items.any((i) => i.label.text.trim().isEmpty)
            ? 'Give every item a name.'
            : _items.any((i) => i.value <= 0)
                ? 'Every item needs an amount.'
                : null;
    if (error != null) return setState(() => _error = error);

    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Split ${formatVnd(_total)}?'),
        content: Text('${monthLabel(_month)} bills, between $people people. Everyone sees their share straight away. Leftover đồng that don’t divide evenly go to you.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Check again')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Split bill')),
        ],
      ),
    );
    if (ok != true) return;

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(billRepositoryProvider).confirmBill(
            month: _month,
            items: [
              for (final i in _items)
                BillItem(
                  label: i.label.text.trim(),
                  amount: i.value,
                  split: i.perPerson == null ? const ItemSplit.equal() : ItemSplit.perPerson(i.perPerson!),
                ),
            ],
          );
      if (!mounted) return;
      showMessage(context, '${monthLabel(_month)} bills split.');
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final members = ref.watch(membersProvider(widget.houseId)).value ?? const <Member>[];
    final text = Theme.of(context).textTheme;
    final unused = _suggestions.where((s) => !_items.any((i) => i.label.text.trim() == s)).toList();

    return Scaffold(
      appBar: AppBar(title: const Text('New bill')),
      bottomNavigationBar: SafeArea(
        child: Center(
          heightFactor: 1,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: PhoneColumn.maxWidth),
            child: Container(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              decoration: const BoxDecoration(color: Palette.ground, border: Border(top: BorderSide(color: Palette.line))),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_error != null)
                    Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(_error!, style: const TextStyle(color: Palette.late))),
                  Row(
                    children: [
                      Text('Total', style: text.titleMedium),
                      const Spacer(),
                      Text(formatVnd(_total),
                          style: text.titleLarge?.copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
                    ],
                  ),
                  const SizedBox(height: 10),
                  FilledButton(
                    onPressed: _busy || members.isEmpty ? null : () => _confirm(members.length),
                    child: Text(_busy ? 'Splitting…' : 'Split between ${members.length} people'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
      body: PhoneColumn(
        children: [
          DropdownButtonFormField<String>(
            initialValue: _month,
            decoration: const InputDecoration(labelText: 'Bills for'),
            items: [for (final m in _months) DropdownMenuItem(value: m, child: Text(monthLabel(m)))],
            onChanged: (v) => setState(() => _month = v ?? _month),
          ),
          SectionLabel('Items'),
          for (final (i, item) in _items.indexed)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: _ItemEditor(
                key: ObjectKey(item),
                item: item,
                members: members,
                onChanged: () => setState(() {}),
                onRemove: () => setState(() => _items.removeAt(i).dispose()),
              ),
            ),
          if (_items.isEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text('Tap a bill below to add it, then type the amount from the screenshot.',
                  style: text.bodyMedium?.copyWith(color: Palette.muted)),
            ),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final s in unused) ActionChip(avatar: const Icon(Icons.add, size: 18), label: Text(s), onPressed: () => _add(s)),
              ActionChip(avatar: const Icon(Icons.add, size: 18), label: const Text('Other'), onPressed: () => _add('')),
            ],
          ),
        ],
      ),
    );
  }
}

class _ItemEditor extends StatelessWidget {
  const _ItemEditor({super.key, required this.item, required this.members, required this.onChanged, required this.onRemove});
  final _ItemDraft item;
  final List<Member> members;
  final VoidCallback onChanged;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 6, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  flex: 4,
                  child: TextField(
                    controller: item.label,
                    decoration: const InputDecoration(labelText: 'Bill', isDense: true),
                    onChanged: (_) => onChanged(),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  flex: 6,
                  child: TextField(
                    controller: item.amount,
                    keyboardType: TextInputType.number,
                    // Digits only, no live reformatting: rewriting the text while
                    // typing moves the caret on Flutter web and can corrupt amounts.
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)],
                    decoration: InputDecoration(
                      labelText: 'Amount (₫)',
                      isDense: true,
                      helperText: item.value > 0 ? formatVnd(item.value) : 'Digits only',
                    ),
                    style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]),
                    onChanged: (_) => onChanged(),
                  ),
                ),
                IconButton(tooltip: 'Remove', icon: const Icon(Icons.close), onPressed: onRemove),
              ],
            ),
            const SizedBox(height: 10),
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: DropdownButtonFormField<String?>(
                initialValue: item.perPerson,
                isDense: true,
                decoration: const InputDecoration(labelText: 'Who pays', isDense: true),
                items: [
                  const DropdownMenuItem<String?>(value: null, child: Text('Everyone, split equally')),
                  for (final m in members) DropdownMenuItem<String?>(value: m.uid, child: Text('Only ${m.displayName}')),
                ],
                onChanged: (v) {
                  item.perPerson = v;
                  onChanged();
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
