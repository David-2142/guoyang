import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:price_lens/domain/recognition.dart';
import 'package:price_lens/ui/lookup_controller.dart';

import '../fakes.dart';

void main() {
  LookupController controller(FakeRecognitionService recognition, {FakeExchangeRateService? rates}) =>
      LookupController(
        recognition: recognition,
        exchangeRates: rates ?? FakeExchangeRateService(testRates),
        prepareImage: passThrough,
      );

  test('success stores the result and rates', () async {
    final c = controller(FakeRecognitionService([SingleItem(const [Candidate(itemId: 'gimbap', confidence: 0.9)])]));
    final statuses = <LookupStatus>[];
    c.addListener(() => statuses.add(c.status));

    await c.lookup(photoBytes);

    expect(statuses, [LookupStatus.processing, LookupStatus.success]);
    expect(c.result, isA<SingleItem>());
    expect(c.rates, same(testRates));
  });

  test('failure, then retry with the same photo succeeds', () async {
    final fake = FakeRecognitionService([
      const RecognitionException(RecognitionFailure.timeout),
      const NotFood(),
    ]);
    final c = controller(fake);

    await c.lookup(photoBytes);
    expect(c.status, LookupStatus.failure);
    expect(c.failure, RecognitionFailure.timeout);
    expect(c.result, isNull);

    await c.retry();
    expect(c.status, LookupStatus.success);
    expect(c.result, isA<NotFood>());
    expect(fake.calls, 2);
  });

  test('unexpected errors become serviceError, not a fake result', () async {
    final c = controller(FakeRecognitionService([StateError('boom')]));
    await c.lookup(photoBytes);
    expect(c.failure, RecognitionFailure.serviceError);
    expect(c.result, isNull);
  });

  test('undecodable photo → Unreadable without calling the service', () async {
    final fake = FakeRecognitionService();
    final c = LookupController(
      recognition: fake,
      exchangeRates: FakeExchangeRateService(testRates),
      prepareImage: (Uint8List _) async => null,
    );
    await c.lookup(photoBytes);
    expect(c.result, isA<Unreadable>());
    expect(fake.calls, 0);
  });

  test('selectItem replaces the result with a confirmed item', () async {
    final c = controller(FakeRecognitionService([SingleItem(const [Candidate(itemId: 'gimbap', confidence: 0.4)])]));
    await c.lookup(photoBytes);
    c.selectItem('tteokbokki');

    final r = c.result as SingleItem;
    expect(r.candidates.single.itemId, 'tteokbokki');
    expect(r.isConfident, isTrue);
  });

  test('missing exchange rates leave rates null (KRW only)', () async {
    final c = controller(
      FakeRecognitionService([const NotFood()]),
      rates: FakeExchangeRateService(),
    );
    await c.lookup(photoBytes);
    expect(c.rates, isNull);
    expect(c.status, LookupStatus.success);
  });
}
