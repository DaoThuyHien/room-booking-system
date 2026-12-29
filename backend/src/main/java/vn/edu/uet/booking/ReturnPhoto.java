package vn.edu.uet.booking;

import java.io.*;
import java.util.Base64;
import java.util.List;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

record ReturnPhoto(String mediaType, byte[] bytes) {
    static final int MAX_ENCODED_LENGTH = 7_000_000;

    static List<ReturnPhoto> parseAll(List<String> encoded) {
        if (encoded == null || encoded.isEmpty()) throw invalid();
        if (encoded.stream().mapToLong(String::length).sum() > 28_000_000L)
            throw ApiException.bad("RETURN_PHOTO_SIZE", "Tổng dung lượng ảnh không được vượt 20 MB.");
        var photos = encoded.stream().map(ReturnPhoto::parse).toList();
        if (photos.stream().mapToLong(photo -> photo.bytes().length).sum() > 20L * 1024 * 1024)
            throw ApiException.bad("RETURN_PHOTO_SIZE", "Tổng dung lượng ảnh không được vượt 20 MB.");
        return photos;
    }

    private static ReturnPhoto parse(String encoded) {
        if (encoded == null || encoded.length() > MAX_ENCODED_LENGTH) throw invalid();
        try {
            byte[] bytes = Base64.getDecoder().decode(encoded);
            if (bytes.length > 5 * 1024 * 1024) throw invalid();
            try (var stream = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
                var readers = ImageIO.getImageReaders(stream);
                if (!readers.hasNext()) throw invalid();
                var reader = readers.next();
                try {
                    String media = switch (reader.getFormatName().toLowerCase(java.util.Locale.ROOT)) {
                        case "jpeg" -> "image/jpeg";
                        case "png" -> "image/png";
                        default -> throw invalid();
                    };
                    reader.setInput(stream, true, true);
                    if ((long) reader.getWidth(0) * reader.getHeight(0) > 20_000_000 ||
                            reader.read(0) == null) throw invalid();
                    return new ReturnPhoto(media, bytes);
                } finally {
                    reader.dispose();
                }
            }
        } catch (IllegalArgumentException | IOException e) {
            throw invalid();
        }
    }

    private static ApiException invalid() {
        return ApiException.bad("RETURN_PHOTO", "Cần ảnh PNG hoặc JPEG hợp lệ, tối đa 5 MB và 20 megapixel.");
    }
}
