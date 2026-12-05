import 'package:flutter_test/flutter_test.dart';
import 'package:price_lens/domain/recognition.dart';

import '../fakes.dart';

void main() {
  testWidgets('US3: menu rows show ranges and neutral comparison badges', (tester) async {
    final h = TestHarness(outcomes: [
      const MenuBoard([
        MenuLine(textKo: '김밥', nameEn: 'Gimbap', itemId: 'gimbap', priceKrw: 4500, unitMatches: true),
        MenuLine(textKo: '냉면', nameEn: 'Cold noodles', itemId: 'naengmyeon', priceKrw: 19000, unitMatches: true),
        MenuLine(textKo: '라면', nameEn: 'Ramyeon', itemId: null, priceKrw: 5000, unitMatches: true),
        MenuLine(textKo: '치킨 반마리', nameEn: 'Half chicken', itemId: 'fried_chicken', priceKrw: 11000, unitMatches: false),
      ]),
    ]);
    await h.settings.load();
    await tester.pumpWidget(h.app());

    await tester.tap(find.text('Choose from gallery'));
    await tester.pumpAndSettle();

    expect(find.text('Menu prices'), findsOneWidget);
    expect(find.text('Within typical range'), findsOneWidget);
    expect(find.text('Above typical range'), findsOneWidget);
    expect(find.text('No price data'), findsOneWidget);
    expect(find.text("Different unit, can't compare"), findsOneWidget);
    expect(find.text('Menu: ₩19,000'), findsOneWidget);
    expect(find.text('Typical price: ₩10,000 – ₩16,000'), findsOneWidget);
    expect(find.textContaining('Web search–based estimate'), findsOneWidget);
    // Never accuses the shop.
    expect(find.textContaining('rip'), findsNothing);
  });

  testWidgets('US3: mostly-unknown menu shows the mockup notice', (tester) async {
    final h = TestHarness(outcomes: [
      const MenuBoard([
        MenuLine(textKo: '라면', nameEn: 'Ramyeon', itemId: null, priceKrw: 5000, unitMatches: true),
        MenuLine(textKo: '돈까스', nameEn: 'Pork cutlet', itemId: null, priceKrw: 9000, unitMatches: true),
        MenuLine(textKo: '김밥', nameEn: 'Gimbap', itemId: 'gimbap', priceKrw: null, unitMatches: true),
      ]),
    ]);
    await h.settings.load();
    await tester.pumpWidget(h.app());

    await tester.tap(find.text('Choose from gallery'));
    await tester.pumpAndSettle();

    expect(find.textContaining('only knows about 10 popular dishes'), findsOneWidget);
    expect(find.text('Price not readable'), findsOneWidget);
  });
}
