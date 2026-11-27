import 'package:material_ui/material_ui.dart';

import 'features/bills/bills_screen.dart';
import 'features/chores/chores_screen.dart';
import 'features/house/house_screen.dart';
import 'features/rules/rules_screen.dart';

class HomeButlerApp extends StatelessWidget {
  const HomeButlerApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'HomeButler',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(colorSchemeSeed: const Color(0xFF2E5AAC), useMaterial3: true),
      home: const HomeShell(),
    );
  }
}

/// Bottom-tab shell: one tab per feature.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  static const _tabs = [ChoresScreen(), BillsScreen(), RulesScreen(), HouseScreen()];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(child: _tabs[_index]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.cleaning_services_outlined), label: 'Chores'),
          NavigationDestination(icon: Icon(Icons.receipt_long_outlined), label: 'Bills'),
          NavigationDestination(icon: Icon(Icons.rule_outlined), label: 'Rules'),
          NavigationDestination(icon: Icon(Icons.home_outlined), label: 'House'),
        ],
      ),
    );
  }
}
