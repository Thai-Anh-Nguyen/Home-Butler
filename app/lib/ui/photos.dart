import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../data/photo.dart';

/// Opens the camera (or the file picker on a laptop). Null if cancelled.
/// Photos are scaled down before upload so they stay well under the 5 MB limit.
Future<PickedPhoto?> pickPhoto() async {
  final file = await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1600, imageQuality: 80);
  if (file == null) return null;
  return PickedPhoto(await file.readAsBytes(), file.mimeType ?? 'image/jpeg');
}

/// Small rounded photo; tap to see it full screen.
class PhotoThumb extends StatelessWidget {
  const PhotoThumb({super.key, required this.url, this.label, this.size = 56});
  final String url;
  final String? label;
  final double size;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: () => showDialog<void>(
        context: context,
        builder: (c) => Dialog(
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (label != null) Padding(padding: const EdgeInsets.all(12), child: Text(label!, style: Theme.of(c).textTheme.titleMedium)),
              Flexible(child: InteractiveViewer(child: Image.network(url, fit: BoxFit.contain))),
              TextButton(onPressed: () => Navigator.pop(c), child: const Text('Close')),
            ],
          ),
        ),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Image.network(
          url,
          width: size,
          height: size,
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => SizedBox(width: size, height: size, child: const Icon(Icons.broken_image_outlined)),
        ),
      ),
    );
  }
}
