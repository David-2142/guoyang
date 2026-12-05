import 'package:flutter_test/flutter_test.dart';
import 'package:price_lens/domain/recognition.dart';

import '../fakes.dart';

void main() {
  testWidgets('US1: photo → name, KRW range, converted range and source', (tester) async {
    final h = TestHarness(outcomes: [SingleItem(const [Candidate(itemId: 'gimbap', confidence: 0.95)])]);
    await h.settings.load();
    await tester.pumpWidget(h.app());

    await tester.tap(find.text('Take a photo'));
    await tester.pumpAndSettle();

    expect(find.text('Gimbap (seaweed rice roll)'), findsOneWidget);
    expect(find.text('김밥'), findsOneWidget);
    expect(find.text('₩3,000 – ₩5,500'), findsOneWidget);
    expect(find.text(r'≈ $2.10 – $3.85'), findsOneWidget);
    expect(find.textContaining('Web search–based estimate'), findsOneWidget);
    expect(find.textContaining('Nationwide'), findsOneWidget);
    expect(find.text('Wrong item?'), findsOneWidget);
  });

  testWidgets('US1: uncertain result asks the user to pick a candidate', (tester) async {
    final h = TestHarness(outcomes: [
      SingleItem(const [
        Candidate(itemId: 'naengmyeon', confidence: 0.5),
        Candidate(itemId: 'kalguksu', confidence: 0.3),
      ]),
    ]);
    await h.settings.load();
    await tester.pumpWidget(h.app());

    await tester.tap(find.text('Take a photo'));
    await tester.pumpAndSettle();

    expect(find.text('Not sure what this is'), findsOneWidget);
    expect(find.text('₩10,000 – ₩16,000'), findsNothing);

    await tapVisible(tester, find.text('Naengmyeon (cold noodles)'));
    expect(find.text('₩10,000 – ₩16,000'), findsOneWidget);
  });

  testWidgets('US1: failure shows a message and Retry works', (tester) async {
    final h = TestHarness(outcomes: [
      const RecognitionException(RecognitionFailure.network),
      SingleItem(const [Candidate(itemId: 'americano', confidence: 0.9)]),
    ]);
    await h.settings.load();
    await tester.pumpWidget(h.app());

    await tester.tap(find.text('Take a photo'));
    await tester.pumpAndSettle();
    expect(find.textContaining('No internet connection'), findsOneWidget);

    await tapVisible(tester, find.text('Retry'));
    expect(find.text('Americano (coffee)'), findsOneWidget);
  });

  testWidgets('no-data, not-food and missing API key messages', (tester) async {
    final h = TestHarness(
      outcomes: [const UnsupportedFood('Pizza'), const NotFood()],
      apiKey: null,
    );
    await h.settings.load();
    await tester.pumpWidget(h.app());

    expect(find.textContaining('Add your OpenAI API key'), findsOneWidget);

    await tester.tap(find.text('Take a photo'));
    await tester.pumpAndSettle();
    expect(find.text('No price data'), findsOneWidget);
    expect(find.textContaining('Pizza'), findsOneWidget);

    await tapVisible(tester, find.text('Try another photo').first);
    expect(find.text('Not supported yet'), findsOneWidget);
  });
}
