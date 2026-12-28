// Draws a display page with LVGL itself: orca-display.wasm is LVGL and Orca's widgets (Orca.DisplayUi, the code the device runs) compiled for the
// browser. PageCanvas.razor.js gives it the scene each time something changes; what's already there is only moved or updated, as on the device.

// The one copy: { exports } once it's loaded
let library = null;

function loadLibrary() {
    return library ??= (async () => {
        const response = await fetch(new URL('./orca-display.wasm', import.meta.url));
        if (!response.ok) {
            throw new Error(`orca-display.wasm: ${response.status}`);
        }
        // Not instantiateStreaming, which needs the server to send the right content type
        const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
        instance.exports._initialize();
        return instance.exports;
    })();
}

// A bitmap font for the device (orca_font.h): file is the TTF or OTF, letters the characters it needs. Null when the file can't be read
export async function makeFont(file, size, even, letters) {
    const lv = await loadLibrary();
    const copy = data => {
        const at = lv.web_alloc(data.length);
        new Uint8Array(lv.memory.buffer).set(data, at);
        return at;
    };
    const points = new Uint32Array([...letters].map(c => c.codePointAt(0)));
    const from = copy(file), list = copy(new Uint8Array(points.buffer));
    const made = lv.web_make_font(from, file.length, size, even ? 1 : 0, list, points.length);
    const font = made ? new Uint8Array(lv.memory.buffer, made, lv.web_font_size(made)).slice() : null;
    [from, list, made].forEach(at => at && lv.web_free(at));
    return font;
}

// There's one screen in it, so one page draws at a time: the last that opened it. Another one that needs it opens it again
let owner = null;

// Font files stay in memory for as long as the app runs, shared by every page: by name, { at, length }
const files = new Map();

// A shape LVGL can't draw, or a picture that's missing or not picked yet
function drawInstead(g, item) {
    const { w, h } = item;
    g.beginPath();
    if (item.kind === 'Ellipse') {
        const thick = item.border ? Math.min(item.thick, w, h) : 0;
        g.ellipse(w / 2, h / 2, Math.max(0, (w - thick) / 2), Math.max(0, (h - thick) / 2), 0, 0, 2 * Math.PI);
        if (item.fill) {
            g.fillStyle = item.fill;
            g.fill();
        }
        if (thick) {
            g.strokeStyle = item.border;
            g.lineWidth = thick;
            g.stroke();
        }
        return;
    }
    g.strokeStyle = '#808080';
    g.setLineDash([4, 3]);
    g.strokeRect(0.5, 0.5, w - 1, h - 1);
    g.moveTo(0, 0);
    g.lineTo(w, h);
    g.moveTo(w, 0);
    g.lineTo(0, h);
    g.stroke();
}

// Rejected when the browser can't run it. getFontFile gives a font's file by the name scenes have
export async function openLvgl(getFontFile) {
    const lv = await loadLibrary();
    const encoder = new TextEncoder();
    const page = {};
    const images = new Map(), fonts = new Map();
    let entries = [], pixels = 0, width = 0, height = 0, background = null, output = null;

    // The memory moves when it grows, so ask for it each time
    const bytes = () => new Uint8Array(lv.memory.buffer);

    function copy(data) {
        const at = lv.web_alloc(data.length);
        bytes().set(data, at);
        return at;
    }

    function withText(text, use) {
        const at = copy(encoder.encode(`${text}\0`));
        const result = use(at);
        lv.web_free(at);
        return result;
    }

    const toColor = hex => hex ? parseInt(hex.slice(1, 7), 16) : -1;

    // ---- Fonts and pictures

    // The bitmap font, made as it will be for the device: { data, open }, by all that decides how it looks and what's in it
    function getFont(font) {
        const key = JSON.stringify([font.file, font.size, font.even, font.letters]);
        let made = fonts.get(key);
        if (!made) {
            let file = files.get(font.file);
            if (!file) {
                const data = font.file && getFontFile(font.file);
                // None, or not there yet: not kept, so it's asked for again
                if (!data) {
                    return lv.web_default_font();
                }
                files.set(font.file, file = { at: copy(data), length: data.length });
            }
            const letters = new Uint32Array([...font.letters].map(c => c.codePointAt(0)));
            const at = copy(new Uint8Array(letters.buffer));
            const data = lv.web_make_font(file.at, file.length, font.size, font.even ? 1 : 0, at, letters.length);
            lv.web_free(at);
            fonts.set(key, made = { data, open: data && lv.web_open_font(data) });
        }
        made.isUsed = true;
        return made.open || lv.web_default_font();
    }

    // After every widget is up to date, so nothing uses the others
    function dropFonts() {
        for (const [key, font] of fonts) {
            if (!font.isUsed) {
                fonts.delete(key);
                if (font.open) {
                    lv.web_close_font(font.open);
                }
            }
            font.isUsed = false;
        }
    }

    // The pixels of a picture at the size it's used in, as Orca will put them in the device's files
    function getImage(key, w, h, isIcon, draw) {
        let image = images.get(key);
        if (!image) {
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const g = canvas.getContext('2d', { willReadFrequently: true });
            draw(g);
            const from = g.getImageData(0, 0, w, h).data;
            const to = new Uint8Array(isIcon ? w * h : from.length);
            for (let i = 0; i < w * h; i++) {
                if (isIcon) {
                    to[i] = from[i * 4 + 3];
                } else {
                    to[i * 4] = from[i * 4 + 2];
                    to[i * 4 + 1] = from[i * 4 + 1];
                    to[i * 4 + 2] = from[i * 4];
                    to[i * 4 + 3] = from[i * 4 + 3];
                }
            }
            images.set(key, image = lv.web_image(copy(to), w, h, isIcon ? 1 : 0));
        }
        return image;
    }

    // ---- One widget

    const ALIGN = { left: 0, center: 1, right: 2, top: 0, middle: 1, bottom: 2 };

    // Everything but its place and what update can change: another one means making it again
    function getShape(item, pictures, hub) {
        const { kind, asset, fill, border, thick, radius, track, tickColor, bands, ticks, labels, vertical, reversed, needle, start, sweep, minor, font } = item;
        // Text is as large as it is
        const [w, h] = item.longest ? [0, 0] : [item.w, item.h];
        const isReady = !asset || !!pictures.get(asset)?.naturalWidth;
        // A font that comes later makes it again too
        return JSON.stringify([kind, w, h, asset, isReady, fill, border, thick, radius, track, tickColor, bands, ticks, labels, vertical, reversed, needle, start, sweep, minor, font && [getFont(font), font.spacing, font.h, font.v, kind.endsWith('Gauge') && font.color], kind === 'Circular Gauge' && hub]);
    }

    // An image or icon, or what's drawn instead
    function createPicture(item, pictures, entry) {
        const isIcon = item.kind === 'Icon' && !!item.asset, size = Math.min(item.w, item.h);
        const [w, h] = isIcon ? [size, size] : [item.w, item.h];
        entry.dx = Math.floor((item.w - w) / 2);
        entry.dy = Math.floor((item.h - h) / 2);
        entry.image = isIcon || item.kind === 'Image' && item.asset ? `${item.kind} ${item.asset} ${w} ${h} ${!!pictures.get(item.asset)?.naturalWidth}` : `shape ${JSON.stringify([item.kind, w, h, item.fill, item.border, item.thick])}`;
        const image = getImage(entry.image, w, h, isIcon, g => {
            const picture = pictures.get(item.asset);
            g.imageSmoothingQuality = 'high';
            if (!item.asset) {
                drawInstead(g, item);
            } else if (picture?.naturalWidth) {
                g.drawImage(picture, 0, 0, w, h);
            }
        });
        return lv.web_picture(item.x + entry.dx, item.y + entry.dy, image, toColor(item.color));
    }

    function createScale(item) {
        lv.web_scale(item.part, toColor(item.color), toColor(item.track), toColor(item.tickColor), getFont(item.font), toColor(item.font.color), item.font.spacing, item.labels ? 1 : 0);
        item.ticks.forEach(text => withText(text, lv.web_tick));
        item.bands?.forEach(b => lv.web_band(b.from, b.to, toColor(b.color)));
    }

    function create(item, pictures, hub, entry) {
        const { x, y, w, h, font } = item;
        switch (item.kind) {
            case 'Label':
            case 'Value':
                return withText(item.text, text => lv.web_text(item.anchorX, item.anchorY, text, getFont(font), toColor(item.color ?? font.color), font.spacing, ALIGN[font.h], ALIGN[font.v]));
            case 'Line':
                return lv.web_rectangle(x, y, w, h, toColor(item.color), -1, 0, 0);
            case 'Rectangle':
                return lv.web_rectangle(x, y, w, h, toColor(item.fill), toColor(item.border), item.thick, item.radius);
            case 'Ellipse':
                // LVGL rounds a box's corners, which is only an ellipse when it's a circle
                return w === h ? lv.web_rectangle(x, y, w, h, toColor(item.fill), toColor(item.border), item.thick, -1) : createPicture(item, pictures, entry);
            case 'Linear Gauge':
                createScale(item);
                return lv.web_linear_gauge(x, y, w, h, item.vertical ? 1 : 0, item.reversed ? 1 : 0, item.radius);
            case 'Circular Gauge':
                createScale(item);
                return lv.web_circular_gauge(x, y, w, h, item.needle ? 1 : 0, item.start, item.sweep, item.thick, item.minor, toColor(hub));
            default:
                return createPicture(item, pictures, entry);
        }
    }

    // What changes while running
    const getState = item => `${item.text} ${item.color} ${item.part} ${item.font?.color}`;

    function update(entry, item) {
        switch (item.kind) {
            case 'Label':
            case 'Value':
                withText(item.text, text => lv.web_set_text(entry.object, text, toColor(item.color ?? item.font.color)));
                break;
            case 'Line':
                // Rare, so it has no function of its own
                return false;
            case 'Icon':
                lv.web_set_picture_color(entry.object, toColor(item.color));
                break;
            case 'Linear Gauge':
                lv.web_set_linear(entry.object, item.part, toColor(item.color));
                break;
            case 'Circular Gauge':
                lv.web_set_circular(entry.object, item.part, toColor(item.color));
                break;
        }
        return true;
    }

    // ---- The page

    function openScreen(scene) {
        if (owner === page && scene.width === width && scene.height === height) {
            return;
        }
        owner = page;
        // Its widgets went with the old screen
        entries = [];
        background = null;
        [width, height] = [scene.width, scene.height];
        pixels = lv.web_open(width, height);
        output = new ImageData(width, height);
        new Uint32Array(output.data.buffer).fill(0xFF000000);
    }

    // items: back to front. spareFonts: how many fonts it can have before those that aren't in use go
    function draw(g, scene, items, pictures, spareFonts = 0) {
        openScreen(scene);
        if (background !== scene.background) {
            background = scene.background;
            lv.web_background(Math.max(0, toColor(background)));
        }

        const old = new Map(entries.map(e => [e.key, e]));
        let isMoved = entries.length !== items.length;
        entries = items.map((item, index) => {
            // Two pages can be in it, an overlay over another, with the same names
            const key = `${item.fixed} ${item.name}`, shape = getShape(item, pictures, background), state = getState(item);
            const [x, y] = item.longest ? [item.anchorX, item.anchorY] : [item.x, item.y];
            let entry = old.get(key);
            if (entry && (entry.shape !== shape || entry.state !== state && !update(entry, item))) {
                lv.web_delete(entry.object);
                entry = null;
            }
            isMoved ||= !entry || entry.index !== index;
            if (!entry) {
                entry = { key, dx: 0, dy: 0 };
                entry.object = create(item, pictures, background, entry);
            } else if (entry.x !== x || entry.y !== y) {
                item.longest ? lv.web_move_text(entry.object, x, y) : lv.web_move(entry.object, x + entry.dx, y + entry.dy);
            }
            old.delete(key);
            return Object.assign(entry, { shape, state, index, x, y });
        });
        old.forEach(entry => lv.web_delete(entry.object));
        if (fonts.size > spareFonts) {
            dropFonts();
        }
        if (isMoved) {
            entries.forEach((entry, index) => lv.web_place(entry.object, index));
            const used = new Set(entries.map(e => e.image));
            for (const [key, image] of images) {
                if (!used.has(key)) {
                    images.delete(key);
                    lv.web_free_image(image);
                }
            }
        }

        lv.web_render();
        // RGB565 to the canvas' colors, as a panel shows them
        const from = new Uint16Array(lv.memory.buffer, pixels, width * height), to = new Uint32Array(output.data.buffer);
        for (let i = 0; i < from.length; i++) {
            const c = from[i], r = c >> 11, gr = c >> 5 & 63, b = c & 31;
            to[i] = 0xFF000000 | (b << 3 | b >> 2) << 16 | (gr << 2 | gr >> 4) << 8 | (r << 3 | r >> 2);
        }
        g.putImageData(output, 0, 0);
    }

    return Object.assign(page, {
        draw,
        getTextSize: (font, text) => ({ width: withText(text, at => lv.web_text_width(getFont(font), font.spacing, at)), height: lv.web_text_height(getFont(font)), middle: lv.web_text_middle(getFont(font)) }),
        // The characters of text the font file doesn't have, each once
        getMissing(font, text) {
            const open = getFont(font);
            return font.file && getFontFile(font.file) ? [...new Set(text)].filter(c => !lv.web_has_letter(open, c.codePointAt(0))).join('') : '';
        },
        close() {
            if (owner === page) {
                owner = null;
                lv.web_clear();
            }
            entries = [];
            images.forEach(image => lv.web_free_image(image));
            images.clear();
            dropFonts();
        }
    });
}
