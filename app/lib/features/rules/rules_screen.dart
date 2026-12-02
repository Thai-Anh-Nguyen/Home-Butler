import 'package:material_ui/material_ui.dart';

import '../../ui/widgets.dart';

/// Rules tab. House rules are PLAN step 7, which is not in this build.
class RulesScreen extends StatelessWidget {
  const RulesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return const PhoneColumn(
      children: [
        PageHeader(title: 'House rules'),
        Card(
          child: EmptyState(
            icon: Icons.gavel_outlined,
            title: 'Coming next',
            message: 'The Manager will publish house rules here, and anyone can suggest one.',
          ),
        ),
      ],
    );
  }
}
