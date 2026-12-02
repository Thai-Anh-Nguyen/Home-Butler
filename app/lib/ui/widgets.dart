// Shared UI pieces used across features. No Firebase, no providers.
import 'package:material_ui/material_ui.dart';

import 'theme.dart';

/// Phone-width column: content never wider than a large phone, centered on
/// wider screens. Every tab and page body goes through this.
class PhoneColumn extends StatelessWidget {
  const PhoneColumn({super.key, required this.children, this.padding = const EdgeInsets.fromLTRB(16, 12, 16, 32)});
  final List<Widget> children;
  final EdgeInsets padding;

  static const maxWidth = 480.0;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: maxWidth),
        child: ListView(padding: padding, children: children),
      ),
    );
  }
}

/// Tab heading with an optional trailing action.
class PageHeader extends StatelessWidget {
  const PageHeader({super.key, required this.title, this.subtitle, this.trailing});
  final String title;
  final String? subtitle;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: t.headlineSmall),
                if (subtitle != null) Text(subtitle!, style: t.bodyMedium?.copyWith(color: Palette.muted)),
              ],
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }
}

/// Small uppercase section label.
class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 20, 4, 8),
      child: Row(
        children: [
          Expanded(
            child: Text(text.toUpperCase(),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(color: Palette.muted)),
          ),
          ?trailing,
        ],
      ),
    );
  }
}

/// Friendly empty state: icon in a soft circle, a line of explanation, and an optional action.
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, required this.message, this.action});
  final IconData icon;
  final String title;
  final String message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 12),
      child: Column(
        children: [
          Container(
            width: 72,
            height: 72,
            decoration: const BoxDecoration(color: Palette.inkSoft, shape: BoxShape.circle),
            child: Icon(icon, size: 34, color: Palette.ink),
          ),
          const SizedBox(height: 14),
          Text(title, style: t.titleMedium, textAlign: TextAlign.center),
          const SizedBox(height: 4),
          Text(message, style: t.bodyMedium?.copyWith(color: Palette.muted), textAlign: TextAlign.center),
          if (action != null) ...[const SizedBox(height: 16), action!],
        ],
      ),
    );
  }
}

/// Circle with a member's initial; colour picked from the name so it is stable.
class MemberAvatar extends StatelessWidget {
  const MemberAvatar({super.key, required this.name, this.size = 36});
  final String name;
  final double size;

  static const _colors = [
    (Color(0xFFE3E9F7), Color(0xFF2B4C9B)),
    (Color(0xFFFFF1DC), Color(0xFF9A5A0A)),
    (Color(0xFFE2F2E8), Color(0xFF2E7D4F)),
    (Color(0xFFF1E5F7), Color(0xFF6E3B8F)),
    (Color(0xFFE0F2F4), Color(0xFF1F6F78)),
  ];

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = _colors[name.codeUnits.fold(0, (a, b) => a + b) % _colors.length];
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: bg, shape: BoxShape.circle),
      child: Text(
        name.isEmpty ? '?' : name.characters.first.toUpperCase(),
        style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: size * 0.42),
      ),
    );
  }
}

/// Coloured status pill.
class StatusPill extends StatelessWidget {
  const StatusPill({super.key, required this.label, required this.fg, required this.bg, this.icon});
  final String label;
  final Color fg;
  final Color bg;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[Icon(icon, size: 14, color: fg), const SizedBox(width: 4)],
          Text(label, style: TextStyle(color: fg, fontWeight: FontWeight.w600, fontSize: 12)),
        ],
      ),
    );
  }
}

/// Integer VND as "1.250.000 ₫" (Vietnamese grouping).
String formatVnd(int amount) {
  final digits = amount.abs().toString();
  final buf = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buf.write('.');
    buf.write(digits[i]);
  }
  return '${amount < 0 ? '-' : ''}$buf ₫';
}

/// "2026-11" → "November 2026".
String monthLabel(String ym) {
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  final parts = ym.split('-');
  if (parts.length != 2) return ym;
  final m = int.tryParse(parts[1]) ?? 1;
  return '${names[(m - 1).clamp(0, 11)]} ${parts[0]}';
}

void showMessage(BuildContext context, String text) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

/// App mark: a house with a check, in the ink square.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 64});
  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: Palette.ink, borderRadius: BorderRadius.circular(size * 0.28)),
      child: Icon(Icons.home_work_rounded, color: Colors.white, size: size * 0.55),
    );
  }
}
