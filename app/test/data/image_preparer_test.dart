import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:price_lens/data/image_preparer.dart';

void main() {
  test('removes GPS EXIF and shrinks the longest side to 1280', () {
    final source = img.Image(width: 3000, height: 2000);
    source.exif.gpsIfd['GPSLatitude'] = img.IfdValueRational(37, 1);
    source.exif.imageIfd['Make'] = img.IfdValueAscii('TestCam');
    final original = img.encodeJpg(source);

    // Sanity check: the input really carries EXIF.
    expect(img.decodeJpgExif(original)?.isEmpty, isFalse);

    final prepared = const ImagePreparer().prepare(original)!;

    final exif = img.decodeJpgExif(prepared);
    expect(exif == null || exif.gpsIfd.isEmpty, isTrue);
    expect(exif == null || exif.imageIfd.isEmpty, isTrue);

    final out = img.decodeJpg(prepared)!;
    expect(out.width, 1280);
    expect(out.height, lessThanOrEqualTo(1280));
  });

  test('keeps small images at their size', () {
    final bytes = img.encodeJpg(img.Image(width: 400, height: 600));
    final out = img.decodeJpg(const ImagePreparer().prepare(bytes)!)!;
    expect(out.width, 400);
    expect(out.height, 600);
  });

  test('returns null for non-image bytes', () {
    expect(const ImagePreparer().prepare(Uint8List.fromList([1, 2, 3])), isNull);
  });
}
