import 'dart:typed_data';

/// A photo picked by the user, ready to upload. Keeps image_picker out of the
/// data layer and Firebase out of the UI.
class PickedPhoto {
  const PickedPhoto(this.bytes, this.contentType);
  final Uint8List bytes;
  final String contentType;

  String get extension => switch (contentType) {
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/heic' => 'heic',
        _ => 'jpg',
      };
}
