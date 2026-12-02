import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'data/providers.dart';
import 'features/bills/bills_screen.dart';
import 'features/chores/chores_screen.dart';
import 'features/house/house_screen.dart';
import 'features/house/onboarding_screen.dart';
import 'features/house/sign_in_screen.dart';
import 'features/rules/rules_screen.dart';
import 'ui/theme.dart';

class HomeButlerApp extends StatelessWidget {
  const HomeButlerApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'HomeButler',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: const AuthGate(),
    );
  }
}

/// Signed out → sign in; no house → onboarding; otherwise the app.
class AuthGate extends ConsumerWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    const loading = Scaffold(body: Center(child: CircularProgressIndicator()));
    final uid = ref.watch(uidProvider);
    if (uid.isLoading) return loading;
    if (uid.value == null) return const SignInScreen();

    final houseId = ref.watch(houseIdProvider);
    return houseId.when(
      loading: () => loading,
      error: (e, _) => Scaffold(body: Center(child: Text('Could not load your house: $e'))),
      data: (id) => id == null ? const OnboardingScreen() : const HomeShell(),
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
          NavigationDestination(
              icon: Icon(Icons.cleaning_services_outlined), selectedIcon: Icon(Icons.cleaning_services), label: 'Chores'),
          NavigationDestination(icon: Icon(Icons.receipt_long_outlined), selectedIcon: Icon(Icons.receipt_long), label: 'Bills'),
          NavigationDestination(icon: Icon(Icons.gavel_outlined), selectedIcon: Icon(Icons.gavel), label: 'Rules'),
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'House'),
        ],
      ),
    );
  }
}
