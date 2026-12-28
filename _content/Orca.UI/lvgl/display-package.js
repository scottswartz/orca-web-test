// Makes the parts of a display's package that need the browser (DisplayPackageBuilder): bitmap fonts, and the pixels of images and icons
export { makeFont } from './lvgl-page.js';

// The picture's pixels at a size, as LVGL reads them: 'ImageRgb565', 'ImageArgb8888' or 'Icon' (DisplayPackagePartType). Null when it can't be read
export async function makePicture(url, width, height, format) {
    const picture = new Image();
    picture.src = url;
    try {
        await picture.decode();
    } catch {
        return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    // As the page editor draws it
    g.imageSmoothingQuality = 'high';
    g.drawImage(picture, 0, 0, width, height);
    const from = g.getImageData(0, 0, width, height).data;
    return toPixels(from, format);
}

// from: four bytes a pixel, red, green, blue and how much shows
export function toPixels(from, format) {
    const count = from.length / 4;
    const to = new Uint8Array(count * { ImageRgb565: 2, ImageArgb8888: 4, Icon: 1 }[format]);
    for (let i = 0; i < count; i++) {
        const [r, g, b, a] = [from[i * 4], from[i * 4 + 1], from[i * 4 + 2], from[i * 4 + 3]];
        if (format === 'Icon') {
            to[i] = a;
        } else if (format === 'ImageRgb565') {
            const color = r >> 3 << 11 | g >> 2 << 5 | b >> 3;
            to[i * 2] = color & 255;
            to[i * 2 + 1] = color >> 8;
        } else {
            to[i * 4] = b;
            to[i * 4 + 1] = g;
            to[i * 4 + 2] = r;
            to[i * 4 + 3] = a;
        }
    }
    return to;
}
