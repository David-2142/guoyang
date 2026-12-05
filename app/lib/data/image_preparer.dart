import 'dart:typed_data';

import 'package:image/image.dart' as img;

/// Shrinks a photo and strips all metadata (including GPS EXIF) before it
/// leaves the device (FR-021, research R6).
class ImagePreparer {
  const ImagePreparer({this.maxSide = 1280, this.quality = 85});

  final int maxSide;
  final int quality;

  /// Returns a metadata-free JPEG, or null when the bytes are not an image.
  Uint8List? prepare(Uint8List original) {
    final decoded = img.decodeImage(original);
    if (decoded == null) return null;

    // Apply EXIF orientation first so the photo is upright once EXIF is gone.
    var image = img.bakeOrientation(decoded);

    final longest = image.width > image.height ? image.width : image.height;
    if (longest > maxSide) {
      image = image.width >= image.height
          ? img.copyResize(image, width: maxSide)
          : img.copyResize(image, height: maxSide);
    }

    image.exif = img.ExifData();
    image.iccProfile = null;
    image.textData = null;
    return img.encodeJpg(image, quality: quality);
  }
}
