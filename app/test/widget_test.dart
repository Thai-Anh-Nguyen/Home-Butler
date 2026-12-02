import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:homebutler/app.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  testWidgets('shell shows the four feature tabs', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: MaterialApp(home: HomeShell())));
    for (final label in ['Chores', 'Bills', 'Rules', 'House']) {
      expect(find.text(label), findsWidgets);
    }
  });
}
