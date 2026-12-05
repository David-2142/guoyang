import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:price_lens/domain/recognition.dart';

import '../fakes.dart';

/// Small phone (360dp wide) with system text at 200% (constitution III).
void useSmallScreenLargeText(WidgetTester tester) {
  tester.view.physicalSize = const Size(360 * 3, 740 * 3);
  tester.view.devicePixelRatio = 3;
  tester.platformDispatcher.textScaleFactorTestValue = 2.0;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
}

void main() {
  final cases = <String, RecognitionResult>{
    'single item': SingleItem(const [Candidate(itemId: 'samgyetang', confidence: 0.9)]),
    'uncertain': SingleItem(const [
      Candidate(itemId: 'kimchi_jjigae', confidence: 0.4),
      Candidate(itemId: 'fried_chicken', confidence: 0.3),
    ]),
    'menu board': const MenuBoard([
      MenuLine(textKo: '김치찌개', nameEn: 'Kimchi stew', itemId: 'kimchi_jjigae', priceKrw: 12000, unitMatches: true),
      MenuLine(textKo: '치킨 반마리', nameEn: 'Half chicken', itemId: 'fried_chicken', priceKrw: 11000, unitMatches: false),
    ]),
    'no data': const UnsupportedFood('Bulgogi pizza with extra cheese'),
  };

  for (final entry in cases.entries) {
    testWidgets('360dp + 200% text: no overflow (${entry.key})', (tester) async {
      useSmallScreenLargeText(tester);
      final h = TestHarness(outcomes: [entry.value]);
      await h.settings.load();
      await tester.pumpWidget(h.app());

      await tapVisible(tester, find.text('Take a photo'));
      // Scroll through the whole result so every part is laid out.
      for (var i = 0; i < 8; i++) {
        await tester.drag(find.byType(ListView), const Offset(0, -400));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      }
      expect(find.byType(Card), findsWidgets);
    });
  }

  testWidgets('tap targets meet Android guidelines and icon buttons are labelled', (tester) async {
    final h = TestHarness();
    await h.settings.load();
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(h.app());

    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    expect(find.byTooltip('Settings'), findsOneWidget);
    handle.dispose();
  });
}
