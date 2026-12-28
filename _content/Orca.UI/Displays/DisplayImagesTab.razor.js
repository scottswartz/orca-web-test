// The Images tab: files dropped on its grid (the Fonts tab's too), and what's in a picture file. Imported as a module by DisplayImagesTab (no script
// tag needed).

// Hands dropped files to Add's file input, so they arrive as if they were picked there
export function watchDrops(area) {
    let depth = 0;
    const hasFiles = e => e.dataTransfer?.types.includes('Files');
    const end = () => {
        depth = 0;
        area.classList.remove('orca-asset-over');
    };
    area.addEventListener('dragenter', e => {
        if (hasFiles(e)) {
            e.preventDefault();
            depth++;
            area.classList.add('orca-asset-over');
        }
    });
    area.addEventListener('dragover', e => {
        if (hasFiles(e)) {
            e.preventDefault();
        }
    });
    // Also raised on the way into a cell, so only the last one out counts
    area.addEventListener('dragleave', () => {
        if (depth > 0 && --depth === 0) {
            end();
        }
    });
    area.addEventListener('drop', e => {
        if (!hasFiles(e)) {
            return;
        }
        e.preventDefault();
        end();
        const input = area.querySelector('input[type=file]');
        if (input && !input.disabled) {
            input.files = e.dataTransfer.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });
}

// Its size, whether any of it is transparent, and its size without the fully transparent edges; null when it can't be read.
// Over maxPixels wide or high, only the size (the caller refuses it)
export async function readImage(bytes, type, maxPixels) {
    let bitmap;
    try {
        bitmap = await createImageBitmap(new Blob([bytes], { type }));
    } catch {
        return null;
    }
    const { width, height } = bitmap;
    const info = { width, height, hasTransparency: false, trimmedWidth: width, trimmedHeight: height };
    if (width > maxPixels || height > maxPixels || type === 'image/jpeg') {
        bitmap.close();
        return info;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = context.getImageData(0, 0, width, height);
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0, i = 3; y < height; y++) {
        for (let x = 0; x < width; x++, i += 4) {
            const alpha = data[i];
            if (alpha < 255) {
                info.hasTransparency = true;
            }
            if (alpha > 0) {
                if (x < left) { left = x; }
                if (x > right) { right = x; }
                if (y < top) { top = y; }
                bottom = y;
            }
        }
    }
    info.trimmedWidth = right < 0 ? 0 : right - left + 1;
    info.trimmedHeight = right < 0 ? 0 : bottom - top + 1;
    return info;
}
