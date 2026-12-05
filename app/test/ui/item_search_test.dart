import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:price_lens/domain/recognition.dart';

import '../fakes.dart';

void main() {
  testWidgets('US2: Wrong item? → search "tteok" → price changes', (tester) async {
    final h = TestHarness(outcomes: [SingleItem(const [Candidate(itemId: 'gimbap', confidence: 0.9)])]);
    await h.settings.load();
    await tester.pumpWidget(h.app());

    await tester.tap(find.text('Take a photo'));
    await tester.pumpAndSettle();
    expect(find.text('₩3,000 – ₩5,500'), findsOneWidget);

    await tapVisible(tester, find.text('Wrong item?'));
    expect(find.text('Find the right dish'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'tteok');
    await tester.pumpAndSettle();
    expect(find.text('Gimbap (seaweed rice roll)'), findsNothing);

    await tester.tap(find.text('Tteokbokki (spicy rice cakes)'));
    await tester.pumpAndSettle();

    expect(find.text('₩4,000 – ₩7,000'), findsOneWidget);
    expect(find.text('₩3,000 – ₩5,500'), findsNothing);
  });

  testWidgets('US2: search by Korean name and empty results', (tester) async {
    final h = TestHarness(outcomes: [const UnsupportedFood(null)]);
    await h.settings.load();
    await tester.pumpWidget(h.app());

    await tester.tap(find.text('Take a photo'));
    await tester.pumpAndSettle();
    await tapVisible(tester, find.text('Search instead'));

    await tester.enterText(find.byType(TextField), 'zzz');
    await tester.pumpAndSettle();
    expect(find.text('No matching dishes.'), findsOneWidget);

    await tester.enterText(find.byType(TextField), '삼계');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Samgyetang (ginseng chicken soup)'));
    await tester.pumpAndSettle();
    expect(find.text('₩15,000 – ₩22,000'), findsOneWidget);
  });
}
