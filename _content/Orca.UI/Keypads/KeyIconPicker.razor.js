// The Icon Picker: makes a picture ready for a key. Imported as a module by KeyIconPicker (no script tag needed).

const SIZE = 192;

// Blink's pictures are of the whole button. Its face is this round, from the middle, in parts of the picture's width
const FACE = { x: 0.5025, y: 0.5, radius: 0.375 };

// The face is shaded up to 145 of 255; the icon on it is white
const DARKEST_ICON = 150;

// Colorful from this difference between red, green and blue
const COLORFUL = 48;

function makeCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

const isColorful = (d, i) => Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > COLORFUL;

// What to keep: { image: base64 PNG, or null for the file as it is, isShape: only its shape counts }. Null when it can't be read.
// From Blink (isInsert), the white icon is taken off its black button; one in color stays a picture, of the face only.
// Another picture is a shape when it can be seen through and has no colors
export async function prepareImage(bytes, type, isInsert) {
    let bitmap;
    try {
        bitmap = await createImageBitmap(new Blob([bytes], { type }));
    } catch {
        return null;
    }
    const result = isInsert && bitmap.width === bitmap.height ? takeInsert(bitmap) : takeShape(bitmap);
    bitmap.close();
    return result;
}

function takeInsert(bitmap) {
    const width = bitmap.width;
    const canvas = makeCanvas(SIZE, SIZE);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const side = 2 * FACE.radius * width;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, FACE.x * width - side / 2, FACE.y * width - side / 2, side, side, 0, 0, SIZE, SIZE);
    const image = context.getImageData(0, 0, SIZE, SIZE);
    const d = image.data;
    const shape = new Uint8ClampedArray(d.length).fill(255);
    let icon = 0, colorful = 0;
    for (let y = 0, i = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++, i += 4) {
            if (Math.hypot(x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2) > SIZE / 2) {
                d[i + 3] = shape[i + 3] = 0;
                continue;
            }
            const light = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
            shape[i + 3] = Math.max(0, light - DARKEST_ICON) * 255 / (255 - DARKEST_ICON);
            icon += shape[i + 3] > 128 ? 1 : 0;
            colorful += isColorful(d, i) ? 1 : 0;
        }
    }
    // In color, or a blank one: as it looks
    const isShape = icon > SIZE && colorful < SIZE;
    context.putImageData(isShape ? new ImageData(shape, SIZE, SIZE) : image, 0, 0);
    return { image: toBase64(canvas), isShape };
}

function takeShape(bitmap) {
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
    const source = makeCanvas(width, height);
    const context = source.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, width, height);
    const d = context.getImageData(0, 0, width, height).data;
    let clear = 0, colorful = 0, left = width, top = height, right = -1, bottom = -1;
    for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i += 4) {
            if (d[i + 3] < 32) {
                clear++;
                continue;
            }
            colorful += isColorful(d, i) ? 1 : 0;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    }
    // Rounded corners alone don't make it an icon
    if (right < 0 || clear < width * height * 0.25 || colorful > width * height * 0.01) {
        return { image: null, isShape: false };
    }

    // Without its empty edges, as big as fits in the round
    const w = right - left + 1, h = bottom - top + 1;
    const fit = 0.9 * SIZE / Math.hypot(w, h);
    const canvas = makeCanvas(SIZE, SIZE);
    const out = canvas.getContext('2d');
    out.imageSmoothingQuality = 'high';
    out.drawImage(source, left, top, w, h, (SIZE - w * fit) / 2, (SIZE - h * fit) / 2, w * fit, h * fit);
    return { image: toBase64(canvas), isShape: true };
}

const toBase64 = canvas => canvas.toDataURL('image/png').split(',')[1];
