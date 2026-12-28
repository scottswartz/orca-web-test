// The small pictures of a display's pages, under the page editor. LVGL draws them (lvgl-page.js), as it does the page itself.

import { getFile } from '../DisplayFontsTab.razor.js';

// Twice as large as they show, for sharp screens
const WIDTH = 240;
// Fonts that no page uses now, kept because the next may: making one takes longer than drawing a page
const SPARE_FONTS = 24;

// By number (PageMemory.Entry.Id). They stay for as long as the app runs: opening a page makes a new strip, which shows them right away
const drawn = new Map();

export function create(root) {
    const pictures = new Map(), scenes = new Map();
    let lvgl = null, isGone = false;

    function show() {
        for (const canvas of root.querySelectorAll('canvas[data-preview]')) {
            const from = drawn.get(+canvas.dataset.preview);
            if (from) {
                canvas.width = from.width;
                canvas.height = from.height;
                canvas.getContext('2d').drawImage(from, 0, 0);
            }
        }
    }

    // False when a font isn't there yet
    function drawOne(id, scene) {
        const full = document.createElement('canvas'), small = document.createElement('canvas');
        full.width = scene.width;
        full.height = scene.height;
        lvgl.draw(full.getContext('2d'), scene, scene.items, pictures, SPARE_FONTS);
        small.width = Math.min(WIDTH, scene.width);
        small.height = Math.max(1, Math.round(small.width * scene.height / scene.width));
        const g = small.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(full, 0, 0, small.width, small.height);
        drawn.set(id, small);
        return scene.items.every(i => !i.font?.file || getFile(i.font.file));
    }

    async function draw(items) {
        items.forEach(i => scenes.set(i.id, i.scene));
        await Promise.allSettled([...pictures.values()].map(p => p.decode()));
        try {
            lvgl ??= await (await import('../../lvgl/lvgl-page.js')).openLvgl(getFile);
        } catch {
            // The page editor says why
            return [];
        }
        if (isGone) {
            lvgl.close();
            return [];
        }
        const finished = [];
        for (const { id, scene } of items) {
            try {
                if (drawOne(id, scene)) {
                    finished.push(id);
                }
            } catch (error) {
                console.error(error);
            }
        }
        show();
        return finished;
    }

    const redraw = () => draw([...scenes].map(([id, scene]) => ({ id, scene })));
    document.fonts.addEventListener('loadingdone', redraw);
    show();
    root.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

    return {
        show,
        draw,
        setAssets(assets) {
            for (const { id, url } of assets) {
                const picture = new Image();
                picture.src = url;
                pictures.set(id, picture);
            }
        },
        dispose() {
            isGone = true;
            lvgl?.close();
            document.fonts.removeEventListener('loadingdone', redraw);
        }
    };
}
