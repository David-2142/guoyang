import 'dart:typed_data';

import '../domain/recognition.dart';

/// Recognizes supported dishes in a photo.
///
/// Implementations throw [RecognitionException] on failure and never return
/// made-up results (FR-018).
abstract class RecognitionService {
  /// [jpeg] must already be metadata-free (see ImagePreparer).
  Future<RecognitionResult> recognize(Uint8List jpeg);
}
