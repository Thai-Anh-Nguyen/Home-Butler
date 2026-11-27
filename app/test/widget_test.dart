import 'package:flutter_test/flutter_test.dart';
import 'package:homebutler/app.dart';

void main() {
  testWidgets('shell shows the four feature tabs', (tester) async {
    await tester.pumpWidget(const HomeButlerApp());
    for (final label in ['Chores', 'Bills', 'Rules', 'House']) {
      expect(find.text(label), findsWidgets);
    }
  });
}
