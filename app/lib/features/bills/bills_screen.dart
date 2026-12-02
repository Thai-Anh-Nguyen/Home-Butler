import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../data/providers.dart';
import '../../ui/photos.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import 'new_bill_screen.dart';

/// Bills tab: what I owe (with the Manager's QR), then every house bill and
/// who has paid. The Manager adds bills, sets the QR, and accepts payments.
class BillsScreen extends ConsumerWidget {
  const BillsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final houseId = ref.watch(houseIdProvider).value;
    final uid = ref.watch(uidProvider).value;
    final house = houseId == null ? null : ref.watch(houseProvider(houseId)).value;
    if (houseId == null || uid == null || house == null) return const Center(child: CircularProgressIndicator());

    final isManager = house.managerId == uid;
    final members = ref.watch(membersProvider(houseId)).value ?? const <Member>[];
    final names = {for (final m in members) m.uid: m.displayName};
    final bills = ref.watch(billsProvider(houseId));
    final shares = ref.watch(sharesProvider(houseId)).value ?? const <Share>[];
    final myOpen = shares.where((s) => s.memberId == uid && s.status != ShareStatus.paid).toList()
      ..sort((a, b) => b.month.compareTo(a.month));

    void newBill() => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => NewBillScreen(houseId: houseId)));

    return bills.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Center(child: Text('Could not load bills: $e')),
      data: (list) => PhoneColumn(
        children: [
          PageHeader(
            title: 'Bills',
            subtitle: isManager ? 'You collect the house bills' : 'Pay ${names[house.managerId] ?? 'the Manager'} by QR',
            trailing: isManager && list.isNotEmpty
                ? FilledButton.icon(onPressed: newBill, icon: const Icon(Icons.add), label: const Text('New bill'))
                : null,
          ),
          if (isManager) _QrSetup(houseId: houseId, qrUrl: house.qrImageUrl),
          if (!isManager) ...[
            if (myOpen.isEmpty && list.isNotEmpty) const _AllPaid(),
            for (final s in myOpen)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _OweCard(houseId: houseId, share: s, qrUrl: house.qrImageUrl, managerName: names[house.managerId] ?? 'the Manager'),
              ),
          ],
          if (list.isEmpty)
            Card(
              child: EmptyState(
                icon: Icons.receipt_long_outlined,
                title: 'No bills yet',
                message: isManager
                    ? 'Type in this month’s bills. HomeButler splits them and shows everyone what they owe.'
                    : 'When ${names[house.managerId] ?? 'the Manager'} adds this month’s bills, your share shows up here.',
                action: isManager ? FilledButton.icon(onPressed: newBill, icon: const Icon(Icons.add), label: const Text('New bill')) : null,
              ),
            )
          else ...[
            const SectionLabel('House bills'),
            for (final b in list)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _BillCard(
                  houseId: houseId,
                  bill: b,
                  shares: shares.where((s) => s.billId == b.id).toList(),
                  names: names,
                  uid: uid,
                  isManager: isManager,
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _AllPaid extends StatelessWidget {
  const _AllPaid();
  @override
  Widget build(BuildContext context) => Card(
        color: Palette.doneSoft,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        child: const ListTile(
          leading: Icon(Icons.check_circle, color: Palette.done),
          title: Text('You’re all paid up'),
        ),
      );
}

/// A housemate's open share: amount, what it covers, the QR, and "I've paid".
class _OweCard extends ConsumerStatefulWidget {
  const _OweCard({required this.houseId, required this.share, required this.qrUrl, required this.managerName});
  final String houseId;
  final Share share;
  final String? qrUrl;
  final String managerName;

  @override
  ConsumerState<_OweCard> createState() => _OweCardState();
}

class _OweCardState extends ConsumerState<_OweCard> {
  bool _busy = false;

  Future<void> _paid() async {
    setState(() => _busy = true);
    try {
      await ref.read(billRepositoryProvider).markPaid(widget.houseId, widget.share.id);
      if (mounted) showMessage(context, '${widget.managerName} will confirm when the money arrives.');
    } catch (e) {
      if (mounted) showMessage(context, e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.share;
    final text = Theme.of(context).textTheme;
    final pending = s.status == ShareStatus.pending;
    return Card(
      color: pending ? null : Palette.amberSoft,
      shape: pending
          ? null
          : RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: Palette.amber, width: 1.4)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('YOU OWE · ${monthLabel(s.month).toUpperCase()}', style: text.labelSmall?.copyWith(color: const Color(0xFF9A5A0A))),
            const SizedBox(height: 4),
            Text(formatVnd(s.amount),
                style: text.headlineMedium?.copyWith(fontWeight: FontWeight.w700, fontFeatures: const [FontFeature.tabularFigures()])),
            const SizedBox(height: 8),
            for (final l in s.lines) _Line(label: l.label, amount: l.amount),
            const SizedBox(height: 14),
            if (pending)
              const StatusPill(label: 'Waiting for the Manager to confirm', fg: Palette.ink, bg: Palette.inkSoft, icon: Icons.hourglass_top)
            else ...[
              if (widget.qrUrl != null) ...[
                Center(
                  child: Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: Palette.line)),
                    child: Image.network(widget.qrUrl!, width: 180, height: 180, fit: BoxFit.contain),
                  ),
                ),
                const SizedBox(height: 8),
                Text('Scan with your bank app to pay ${widget.managerName}, then tap below.',
                    textAlign: TextAlign.center, style: text.bodySmall?.copyWith(color: Palette.muted)),
              ] else
                Text('${widget.managerName} hasn’t added a payment QR yet. Pay them the usual way, then tap below.',
                    style: text.bodySmall?.copyWith(color: Palette.muted)),
              const SizedBox(height: 12),
              FilledButton(onPressed: _busy ? null : _paid, child: Text(_busy ? 'Saving…' : 'I’ve paid')),
            ],
          ],
        ),
      ),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line({required this.label, required this.amount});
  final String label;
  final int amount;
  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodyMedium;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        children: [
          Expanded(child: Text(label, style: style?.copyWith(color: Palette.muted))),
          Text(formatVnd(amount), style: style?.copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
        ],
      ),
    );
  }
}

/// One month's bill: total, status, and each person's share.
class _BillCard extends ConsumerWidget {
  const _BillCard({
    required this.houseId,
    required this.bill,
    required this.shares,
    required this.names,
    required this.uid,
    required this.isManager,
  });
  final String houseId;
  final Bill bill;
  final List<Share> shares;
  final Map<String, String> names;
  final String uid;
  final bool isManager;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme;
    final paid = shares.where((s) => s.status == ShareStatus.paid).length;
    final settled = bill.status == BillStatus.settled;
    final sorted = [...shares]..sort((a, b) => (names[a.memberId] ?? '').compareTo(names[b.memberId] ?? ''));

    return Card(
      child: Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          initiallyExpanded: !settled,
          shape: const Border(),
          tilePadding: const EdgeInsets.fromLTRB(16, 6, 12, 6),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
          title: Text(monthLabel(bill.month), style: text.titleMedium),
          subtitle: Text('${formatVnd(bill.total)} · ${bill.items.map((i) => i.label).join(', ')}',
              maxLines: 1, overflow: TextOverflow.ellipsis, style: text.bodySmall?.copyWith(color: Palette.muted)),
          trailing: settled
              ? const StatusPill(label: 'Settled', fg: Palette.done, bg: Palette.doneSoft, icon: Icons.check)
              : StatusPill(label: '$paid of ${shares.length} paid', fg: Palette.ink, bg: Palette.inkSoft),
          children: [
            for (final s in sorted)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  children: [
                    MemberAvatar(name: names[s.memberId] ?? '?', size: 30),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(s.memberId == uid ? '${names[s.memberId]} (you)' : names[s.memberId] ?? '?'),
                          Text(formatVnd(s.amount),
                              style: text.bodySmall?.copyWith(color: Palette.muted, fontFeatures: const [FontFeature.tabularFigures()])),
                        ],
                      ),
                    ),
                    if (isManager && s.status == ShareStatus.pending)
                      FilledButton.tonal(
                        onPressed: () async {
                          try {
                            await ref.read(billRepositoryProvider).accept(houseId, s.id);
                          } catch (e) {
                            if (context.mounted) showMessage(context, e.toString());
                          }
                        },
                        style: FilledButton.styleFrom(minimumSize: const Size(0, 36)),
                        child: const Text('Accept'),
                      )
                    else
                      _ShareStatus(status: s.status),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _ShareStatus extends StatelessWidget {
  const _ShareStatus({required this.status});
  final ShareStatus status;
  @override
  Widget build(BuildContext context) => switch (status) {
        ShareStatus.paid => const StatusPill(label: 'Paid', fg: Palette.done, bg: Palette.doneSoft, icon: Icons.check),
        ShareStatus.pending => const StatusPill(label: 'Says paid', fg: Palette.ink, bg: Palette.inkSoft),
        ShareStatus.unpaid => const StatusPill(label: 'Unpaid', fg: Color(0xFF9A5A0A), bg: Palette.amberSoft),
      };
}

/// Manager: the payment QR housemates scan.
class _QrSetup extends ConsumerStatefulWidget {
  const _QrSetup({required this.houseId, required this.qrUrl});
  final String houseId;
  final String? qrUrl;
  @override
  ConsumerState<_QrSetup> createState() => _QrSetupState();
}

class _QrSetupState extends ConsumerState<_QrSetup> {
  bool _busy = false;

  Future<void> _pick() async {
    final photo = await pickPhoto();
    if (photo == null || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref.read(billRepositoryProvider).setQr(widget.houseId, photo);
      if (mounted) showMessage(context, 'Payment QR saved.');
    } catch (e) {
      if (mounted) showMessage(context, e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final has = widget.qrUrl != null;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Card(
        child: ListTile(
          contentPadding: const EdgeInsets.fromLTRB(14, 6, 10, 6),
          leading: has
              ? PhotoThumb(url: widget.qrUrl!, label: 'Your payment QR', size: 44)
              : const CircleAvatar(backgroundColor: Palette.inkSoft, child: Icon(Icons.qr_code_2, color: Palette.ink)),
          title: Text(has ? 'Your payment QR' : 'Add your payment QR'),
          subtitle: Text(has ? 'Housemates see it next to what they owe' : 'Housemates scan it with their bank app'),
          trailing: TextButton(onPressed: _busy ? null : _pick, child: Text(_busy ? 'Saving…' : (has ? 'Change' : 'Add'))),
        ),
      ),
    );
  }
}
