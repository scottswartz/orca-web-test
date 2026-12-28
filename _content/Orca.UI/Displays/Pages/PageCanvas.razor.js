// The page editor's canvas: draws a page at the display's real pixels, and picks, moves and sizes widgets with the mouse. Imported as a
// module by PageCanvas (no script tag needed). What to draw comes worked out from .NET (PageScene), and every change goes back there
// (PageEditor); a drag shows here first and is sent when it ends.
//
// LVGL draws the page (lvgl-page.js), as on the device. Here are only the mouse, the zoom, and what's drawn over the page.

import { getFile } from '../DisplayFontsTab.razor.js';

const ZOOM_STEPS = [25, 50, 75, 100, 150, 200, 300, 400, 600, 800, 1600];
const MIN_ZOOM = 0.1, MAX_ZOOM = 16;
// From here each of the display's pixels gets a grid line
const GRID_ZOOM = 8;
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

const make = (className, style) => {
    const element = document.createElement('div');
    element.className = className;
    Object.assign(element.style, style);
    return element;
};

// ---- Geometry

const around = boxes => {
    if (!boxes.length) {
        return null;
    }
    const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
    return { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y };
};

// A corner or side dragged by dx, dy. The box in whole pixels, never less than one. ratio: width to height, to keep; 0 for any shape. With one, a side
// takes the other direction along, around its middle
export function getResized(from, handle, dx, dy, ratio) {
    const has = side => handle.includes(side);
    let w = Math.max(1, Math.round(from.w + (has('e') ? dx : has('w') ? -dx : 0)));
    let h = Math.max(1, Math.round(from.h + (has('s') ? dy : has('n') ? -dy : 0)));
    const isAcross = handle === 'e' || handle === 'w', isDown = handle === 'n' || handle === 's';
    if (ratio) {
        if (!isAcross) {
            w = isDown ? Math.max(1, Math.round(h * ratio)) : Math.max(w, Math.round(h * ratio), 1);
        }
        if (!isDown) {
            h = Math.max(1, Math.round(w / ratio));
        }
    }
    return {
        x: has('w') ? from.x + from.w - w : isDown ? from.x + Math.round((from.w - w) / 2) : from.x,
        y: has('n') ? from.y + from.h - h : isAcross ? from.y + Math.round((from.h - h) / 2) : from.y, w, h
    };
}

// What a key does (PageEditor.Run), or undefined
const COMMAND_KEYS = { delete: 'delete', backspace: 'delete', escape: 'parent' };
const CTRL_COMMAND_KEYS = { z: 'undo', y: 'redo', x: 'cut', c: 'copy', v: 'paste', d: 'duplicate', g: 'group', a: 'all' };
const CTRL_SHIFT_COMMAND_KEYS = { z: 'redo', g: 'ungroup' };
const getCommand = event => (!event.ctrlKey && !event.metaKey ? COMMAND_KEYS : event.shiftKey ? CTRL_SHIFT_COMMAND_KEYS : CTRL_COMMAND_KEYS)[event.key.toLowerCase()];

// Follows the mouse until the button is up
function track(event, move, done) {
    event.preventDefault();
    const stop = e => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', stop);
        removeEventListener('pointercancel', stop);
        done(e);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
}

// ---- The canvas

export function create(root, dotNet) {
    const find = name => root.querySelector(`[data-part='${name}']`);
    const scroll = find('scroll'), screen = find('screen'), canvas = find('canvas'), pixels = find('pixels'), over = find('over'), position = find('position'), palette = find('palette');
    const pictures = new Map();
    let scene = null, under = [], zoom = 1, isFitting = true, guides = [], marquee = null, isBusy = false, lastZoom = '';
    // What draws the page: null while it loads, and when it can't run
    let lvgl = null, isGone = false;

    const send = (method, ...args) => dotNet.invokeMethodAsync(method, ...args).catch(() => { });
    // CSS pixels per display pixel: at 100%, one display pixel is one of the monitor's, whatever Windows' own scaling is
    const scale = () => zoom / devicePixelRatio;
    const boxOf = name => around(scene.items.filter(i => i.up.includes(name)));
    const getSelected = () => scene.selected.map(name => ({ name, box: boxOf(name) })).filter(s => s.box);

    // ---- Drawing

    function paint() {
        if (!scene || !lvgl) {
            return;
        }
        if (canvas.width !== scene.width || canvas.height !== scene.height) {
            canvas.width = scene.width;
            canvas.height = scene.height;
        }
        const g = canvas.getContext('2d');
        try {
            lvgl.draw(g, scene, under.concat(scene.items), pictures);
        } catch (error) {
            fail(error);
            return;
        }
        if (scene.round) {
            g.save();
            g.globalCompositeOperation = 'destination-in';
            g.beginPath();
            g.arc(scene.width / 2, scene.height / 2, scene.width / 2, 0, 2 * Math.PI);
            g.fill();
            g.restore();
        }
    }

    // The page can't be shown: .NET says so
    function fail(error) {
        console.error(error);
        lvgl = null;
        send('OnFailed', error.message);
    }

    async function start() {
        try {
            const opened = await (await import('../../lvgl/lvgl-page.js')).openLvgl(getFile);
            if (!isGone) {
                lvgl = opened;
                repaint();
            }
        } catch (error) {
            fail(error);
        }
    }

    // LVGL or a font came after the scene, so how large the text is is only known now
    function repaint() {
        if (isBusy) {
            paint();
            return;
        }
        const measured = measure();
        paint();
        paintOver();
        if (measured) {
            send('OnTextMeasured', measured);
        }
    }

    function paintOver() {
        if (!scene) {
            return;
        }
        const k = scale(), at = b => ({ left: `${b.x * k}px`, top: `${b.y * k}px`, width: `${b.w * k}px`, height: `${b.h * k}px` });
        over.replaceChildren(...guides.map(([axis, value]) => make(`orca-page-guide orca-page-guide-${axis}`, { [axis === 'x' ? 'left' : 'top']: `${value * k}px` })));
        const selected = getSelected();
        for (const { name, box } of selected) {
            const item = scene.items.find(i => i.name === name);
            if (!item) {
                scene.items.filter(i => i.up.includes(name)).forEach(i => over.append(make('orca-page-part', at(i))));
            }
            const outline = make(`orca-page-selected${item ? '' : ' orca-page-selected-group'}`, at(box));
            over.append(outline);
            if (item && selected.length === 1 && !item.locked && !item.longest) {
                // Room for all eight only when it's drawn large enough; at both ends of a thin one
                const small = Math.min(item.w, item.h) * k < 24;
                // A square's sides would do what its corners do
                for (const handle of HANDLES.filter(h => !item.square || h.length === 2)) {
                    const isEnd = item.w >= item.h ? handle === 'e' || handle === 'w' : handle === 'n' || handle === 's';
                    if (!small || isEnd || item.square && handle === 'se' || Math.min(item.w, item.h) * k > 10 && handle.length === 2) {
                        const grip = make(`orca-page-handle orca-page-handle-${handle}`);
                        grip.dataset.handle = handle;
                        outline.append(grip);
                    }
                }
            }
        }
        if (marquee) {
            over.append(make('orca-page-marquee', at(marquee)));
        }
        const all = around(selected.map(s => s.box));
        // Text's X and Y are where its style places it by, as in the properties
        const text = selected.length === 1 && scene.items.find(i => i.name === selected[0].name && i.longest);
        position.textContent = all ? `${selected.length === 1 ? scene.titles?.[selected[0].name] ?? selected[0].name : `${selected.length} selected`}   X ${text ? text.anchorX : all.x}   Y ${text ? text.anchorY : all.y}   ${all.w} × ${all.h}`
            : scene.round ? `${scene.width} px round` : `${scene.width} × ${scene.height}`;
    }

    // Text is as large as LVGL says: each text item gets its longest text's box, around the point its style places it by. Null before LVGL is there;
    // else [{ name, key, width, height, middle, missing }] for .NET, missing being the characters the font doesn't have
    function measure() {
        if (!scene || !lvgl) {
            return null;
        }
        const place = item => {
            const sizes = item.longest.map(text => lvgl.getTextSize(item.font, text)), { height, middle } = sizes[0], width = Math.max(...sizes.map(s => s.width));
            const { h: across, v: down } = item.font;
            item.x = item.anchorX - (across === 'right' ? width : across === 'center' ? Math.floor(width / 2) : 0);
            item.y = item.anchorY - (down === 'bottom' ? height : down === 'middle' ? middle : 0);
            [item.w, item.h] = [width, height];
            return { name: item.name, key: item.textKey, width, height, middle, missing: lvgl.getMissing(item.font, item.longest.join('')) };
        };
        return scene.items.filter(i => i.longest).map(place);
    }

    // ---- Zoom

    function applyZoom() {
        if (!scene) {
            return;
        }
        if (isFitting) {
            zoom = clamp(Math.min((scroll.clientWidth - 48) / scene.width, (scroll.clientHeight - 48) / scene.height) * devicePixelRatio, MIN_ZOOM, MAX_ZOOM);
        }
        const k = scale();
        for (const element of [canvas, screen]) {
            element.style.width = `${scene.width * k}px`;
            element.style.height = `${scene.height * k}px`;
        }
        canvas.style.imageRendering = zoom >= 2 ? 'pixelated' : 'auto';
        screen.style.borderRadius = pixels.style.borderRadius = scene.round ? '50%' : '';
        pixels.hidden = zoom < GRID_ZOOM;
        pixels.style.backgroundSize = `${k}px ${k}px`;
        paintOver();
        const now = `${Math.round(zoom * 100)} ${isFitting}`;
        if (now !== lastZoom) {
            lastZoom = now;
            send('OnZoomed', Math.round(zoom * 100), isFitting);
        }
    }

    // Keeps the point under the mouse where it is, or the middle of what's selected
    function zoomTo(next, event) {
        const before = screen.getBoundingClientRect(), view = scroll.getBoundingClientRect(), k = scale(), box = around(getSelected().map(s => s.box));
        const px = event ? event.clientX : box ? clamp(before.left + (box.x + box.w / 2) * k, view.left, view.right) : view.left + view.width / 2;
        const py = event ? event.clientY : box ? clamp(before.top + (box.y + box.h / 2) * k, view.top, view.bottom) : view.top + view.height / 2;
        const at = [(px - before.left) / k, (py - before.top) / k];
        isFitting = false;
        zoom = clamp(next, MIN_ZOOM, MAX_ZOOM);
        applyZoom();
        const after = screen.getBoundingClientRect();
        scroll.scrollLeft += after.left + at[0] * scale() - px;
        scroll.scrollTop += after.top + at[1] * scale() - py;
    }

    // ---- Picking, moving and sizing

    const toPage = event => {
        const box = canvas.getBoundingClientRect();
        return [(event.clientX - box.left) / scale(), (event.clientY - box.top) / scale()];
    };

    // The front widget there that isn't locked. Thin ones get some room around them
    const findAt = ([x, y]) => scene.items.findLast(i => {
        const room = Math.max(0, 5 / scale() - Math.min(i.w, i.h) / 2);
        return !i.locked && x >= i.x - room && x < i.x + i.w + room && y >= i.y - room && y < i.y + i.h + room;
    });

    // What a click on a widget selects: the outermost group it's in; or, when something in that group is selected already, what's right in there
    function getPick(item) {
        const already = item.up.find(name => scene.selected.includes(name));
        if (already) {
            return already;
        }
        const open = item.up.findIndex(name => scene.open.includes(name));
        return open > 0 ? item.up[open - 1] : item.up.at(-1);
    }

    // The nearest edge or middle of the page or another widget to line up with, within a few pixels on screen; [x, y] to move by
    function snap(edges, moving, isOff) {
        guides = [];
        if (isOff) {
            return [0, 0];
        }
        const others = scene.items.filter(i => !moving.includes(i)), near = 6 / scale();
        return ['x', 'y'].map(axis => {
            const size = axis === 'x' ? 'w' : 'h', full = axis === 'x' ? scene.width : scene.height;
            const targets = [0, full / 2, full, ...others.flatMap(o => [o[axis], o[axis] + o[size] / 2, o[axis] + o[size]])];
            let best = null;
            for (const edge of edges[axis]) {
                for (const target of targets) {
                    const distance = target - edge;
                    if (Math.abs(distance) <= near && (!best || Math.abs(distance) < Math.abs(best[0]))) {
                        best = [distance, target];
                    }
                }
            }
            if (best) {
                guides.push([axis, best[1]]);
            }
            return best ? best[0] : 0;
        });
    }

    const edgesOf = (x, y, w, h) => ({ x: [x, x + w / 2, x + w], y: [y, y + h / 2, y + h] });
    const hasMoved = (event, start) => Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) >= 3;

    function select(names) {
        scene.selected = names;
        scene.open = [];
        paintOver();
        send('OnPicked', names);
    }

    // Everything the box touches
    function startMarquee(event, isMore) {
        const [x0, y0] = toPage(event), before = isMore ? scene.selected : [];
        if (!isMore && scene.selected.length) {
            select([]);
        }
        let names = before;
        isBusy = true;
        track(event, e => {
            const [x, y] = toPage(e);
            const m = marquee = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) };
            const found = scene.items.filter(i => !i.locked && i.x < m.x + m.w && i.x + i.w > m.x && i.y < m.y + m.h && i.y + i.h > m.y);
            names = scene.selected = [...new Set([...before, ...found.map(i => i.boxPick)])];
            paintOver();
        }, () => {
            isBusy = false;
            marquee = null;
            names === before ? paintOver() : select(names);
        });
    }

    function startResize(event, item, handle) {
        const from = { x: item.x, y: item.y, w: item.w, h: item.h }, start = toPage(event);
        let changed = false;
        isBusy = true;
        track(event, e => {
            if (!changed && !hasMoved(e, event)) {
                return;
            }
            changed = true;
            const [x, y] = toPage(e);
            let dx = x - start[0], dy = y - start[1];
            const [sx, sy] = snap({ x: handle.includes('w') ? [from.x + dx] : handle.includes('e') ? [from.x + from.w + dx] : [], y: handle.includes('n') ? [from.y + dy] : handle.includes('s') ? [from.y + from.h + dy] : [] }, [item], e.altKey);
            Object.assign(item, getResized(from, handle, dx + sx, dy + sy, item.square ? 1 : item.keepsShape !== e.shiftKey ? from.w / from.h : 0));
            paint();
            paintOver();
        }, () => {
            isBusy = false;
            guides = [];
            paintOver();
            if (changed) {
                send('OnResized', item.name, item.x, item.y, item.w, item.h);
            }
        });
    }

    function startMove(event) {
        const names = scene.selected, moving = scene.items.filter(i => !i.locked && i.up.some(n => names.includes(n))), box = around(moving), start = toPage(event);
        const from = moving.map(i => [i, i.x, i.y, i.anchorX, i.anchorY]);
        let dx = 0, dy = 0, moved = false;
        if (!box) {
            return;
        }
        isBusy = true;
        track(event, e => {
            if (!moved && !hasMoved(e, event)) {
                return;
            }
            moved = true;
            const [x, y] = toPage(e), left = box.x + x - start[0], top = box.y + y - start[1];
            const [sx, sy] = snap(edgesOf(left, top, box.w, box.h), moving, e.altKey);
            dx = Math.round(left + sx) - box.x;
            dy = Math.round(top + sy) - box.y;
            from.forEach(([item, x0, y0, ax, ay]) => Object.assign(item, { x: x0 + dx, y: y0 + dy, anchorX: ax + dx, anchorY: ay + dy }));
            paint();
            paintOver();
        }, () => {
            isBusy = false;
            guides = [];
            paintOver();
            if (dx || dy) {
                send('OnMoved', dx, dy);
            }
        });
    }

    scroll.addEventListener('pointerdown', event => {
        if (event.button || !scene) {
            return;
        }
        // Not on the scroll bars
        const view = scroll.getBoundingClientRect();
        if (event.clientX > view.left + scroll.clientWidth || event.clientY > view.top + scroll.clientHeight) {
            return;
        }
        scroll.focus({ preventScroll: true });
        const isMore = event.shiftKey || event.ctrlKey || event.metaKey, handle = event.target.dataset?.handle;
        if (handle) {
            startResize(event, scene.items.find(i => i.name === scene.selected[0]), handle);
            return;
        }
        const item = findAt(toPage(event));
        if (!item) {
            startMarquee(event, isMore);
            return;
        }
        const name = getPick(item), isIn = scene.selected.includes(name);
        if (isMore) {
            select(isIn ? scene.selected.filter(n => n !== name) : [...scene.selected, name]);
        } else if (!isIn) {
            select([name]);
        }
        if (scene.selected.includes(name)) {
            startMove(event);
        }
    });

    // The tree's menu, for the widget there. One that isn't selected is selected first; several that are stay so. Where there's none it's only for
    // Insert and Paste (names is null), and what's selected stays: what's new goes in front of it, or in its case
    scroll.addEventListener('contextmenu', event => {
        event.preventDefault();
        if (!scene || isBusy) {
            return;
        }
        const at = toPage(event), item = findAt(at), isHandle = !!event.target.dataset?.handle;
        if (item && !isHandle) {
            const name = getPick(item);
            if (!scene.selected.includes(name)) {
                scene.selected = [name];
                scene.open = [];
                paintOver();
            }
        }
        scroll.focus({ preventScroll: true });
        send('OnMenu', item || isHandle ? scene.selected : null, event.clientX, event.clientY, Math.round(at[0]), Math.round(at[1]));
    });

    // Into a group: the widget itself
    scroll.addEventListener('dblclick', event => {
        const item = scene && findAt(toPage(event));
        if (item) {
            select([item.name]);
        }
    });

    // PageEditor's commands. Only while the canvas or the tree has the focus, so Ctrl+Z still works in the boxes beside it
    scroll.addEventListener('keydown', event => {
        const key = event.key.toLowerCase(), isCtrl = event.ctrlKey || event.metaKey;
        const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
        if (arrow && !isCtrl && scene?.selected.length) {
            const by = event.shiftKey ? 10 : 1;
            event.preventDefault();
            send('OnNudged', arrow[0] * by, arrow[1] * by);
            return;
        }
        const command = getCommand(event);
        if (command) {
            event.preventDefault();
            event.stopPropagation();
            send('OnCommand', command);
        } else if (isCtrl && key === '0') {
            event.preventDefault();
            fit();
        }
    });

    scroll.addEventListener('wheel', event => {
        if (event.ctrlKey && scene) {
            event.preventDefault();
            zoomTo(zoom * Math.exp(-clamp(event.deltaY, -100, 100) / 400), event);
        }
    }, { passive: false });

    // ---- The palette: a widget dragged from it shows as an outline of its size, where it would go. A click is .NET's

    palette.addEventListener('pointerdown', event => {
        const tool = event.target.closest('[data-kind]');
        if (event.button || !tool || !scene) {
            return;
        }
        const w = +tool.dataset.width, h = +tool.dataset.height;
        let ghost = null, at = null;
        track(event, e => {
            if (!ghost && !hasMoved(e, event)) {
                return;
            }
            if (!ghost) {
                ghost = make('orca-page-ghost');
                ghost.textContent = tool.dataset.kind;
                document.body.append(ghost);
            }
            const [x, y] = toPage(e), page = canvas.getBoundingClientRect(), view = scroll.getBoundingClientRect(), k = scale();
            const isOver = e.clientX >= Math.max(page.left, view.left) && e.clientX < Math.min(page.right, view.right) && e.clientY >= Math.max(page.top, view.top) && e.clientY < Math.min(page.bottom, view.bottom);
            const [sx, sy] = snap(edgesOf(x - w / 2, y - h / 2, w, h), [], e.altKey || !isOver);
            at = isOver ? [Math.round(x - w / 2 + sx), Math.round(y - h / 2 + sy)] : null;
            Object.assign(ghost.style, {
                width: `${w * k}px`, height: `${h * k}px`,
                left: `${at ? page.left + at[0] * k : e.clientX - w * k / 2}px`, top: `${at ? page.top + at[1] * k : e.clientY - h * k / 2}px`
            });
            ghost.classList.toggle('orca-page-ghost-out', !at);
            paintOver();
            if (at) {
                position.textContent = `X ${at[0]}   Y ${at[1]}   ${w} × ${h}`;
            }
        }, e => {
            guides = [];
            paintOver();
            if (!ghost) {
                return;
            }
            ghost.remove();
            // The click that comes after a drag that ends on the button isn't one
            addEventListener('click', c => c.stopPropagation(), { capture: true, once: true });
            setTimeout(() => dispatchEvent(new MouseEvent('click')), 0);
            if (at && e.type === 'pointerup') {
                scroll.focus({ preventScroll: true });
                send('OnDropped', tool.dataset.kind, at[0], at[1]);
            }
        });
    });

    // ---- For .NET

    function fit() {
        isFitting = true;
        applyZoom();
    }

    const observer = new ResizeObserver(() => isFitting && applyZoom());
    observer.observe(scroll);
    // Text drawn before its font was there
    document.fonts.addEventListener('loadingdone', repaint);
    start();

    return {
        // [{ id, url }]: the images and icons scenes have by number
        setAssets(assets) {
            for (const { id, url } of assets) {
                const picture = new Image();
                picture.onload = paint;
                picture.src = url;
                pictures.set(id, picture);
            }
        },
        // underItems: another page's, drawn first and not picked. Returns how large the text is; null when it wasn't measured
        draw(next, underItems) {
            const isNewSize = !scene || scene.width !== next.width || scene.height !== next.height || scene.round !== next.round;
            // In the middle of a drag (Simulate is on), what's dragged stays with the mouse
            if (isBusy && scene) {
                const places = new Map(scene.items.map(i => [i.name, i]));
                next.items.forEach(i => {
                    const old = places.get(i.name);
                    // The same object, which the drag is holding
                    if (old) {
                        const { x, y, w, h, anchorX, anchorY } = old;
                        Object.assign(old, i, { x, y, w, h, anchorX, anchorY });
                    }
                });
                Object.assign(scene, { items: next.items.map(i => places.get(i.name) ?? i), open: next.open, background: next.background });
                under = underItems ?? [];
                paint();
                return null;
            }
            scene = next;
            under = underItems ?? [];
            const measured = measure();
            paint();
            isNewSize ? applyZoom() : paintOver();
            return measured;
        },
        fit,
        zoomTo: percent => zoomTo(percent / 100),
        step(direction) {
            const now = zoom * 100;
            zoomTo((direction > 0 ? ZOOM_STEPS.find(s => s > now * 1.01) ?? 1600 : ZOOM_STEPS.findLast(s => s < now * 0.99) ?? 25) / 100);
        },
        focus: () => scroll.focus({ preventScroll: true }),
        dispose() {
            isGone = true;
            lvgl?.close();
            observer.disconnect();
            document.fonts.removeEventListener('loadingdone', repaint);
        }
    };
}

// ---- The bars between the page, the tree and the properties: each sets a column's width, data-column, on the editor

export function watchSplits(editor) {
    editor.addEventListener('pointerdown', event => {
        const column = event.target.dataset?.column;
        if (event.button || !column) {
            return;
        }
        const width = parseFloat(getComputedStyle(editor).getPropertyValue(column));
        track(event, e => editor.style.setProperty(column, `${clamp(width + event.clientX - e.clientX, 180, 560)}px`), () => { });
    });
}

// ---- The tree beside it: rows dragged to change the order, or into a group. data-drop on a row says where the selected ones can go: "beside",
// "into" or both

export function watchTree(tree, dotNet) {
    // The canvas's keys, for what's selected here
    tree.addEventListener('keydown', event => {
        const command = getCommand(event);
        if (command) {
            event.preventDefault();
            event.stopPropagation();
            dotNet.invokeMethodAsync('OnCommand', command).catch(() => { });
        }
    });
    tree.addEventListener('pointerdown', event => {
        const row = event.target.closest('[data-widget]');
        if (event.button || !row || event.target.closest('button, input')) {
            return;
        }
        // For its keys; track stops the browser from doing it
        tree.focus({ preventScroll: true });
        const line = make('orca-page-dropline');
        let isDragging = false, drop = null;
        const clear = () => tree.querySelectorAll('.orca-page-row-into').forEach(r => r.classList.remove('orca-page-row-into'));
        track(event, e => {
            if (!isDragging) {
                if (Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5) {
                    return;
                }
                isDragging = true;
                document.body.append(line);
                // Rows are marked for what's selected, so what's dragged has to be
                if (row.getAttribute('aria-selected') !== 'true') {
                    dotNet.invokeMethodAsync('OnDragStarted', row.dataset.widget).catch(() => { });
                }
            }
            drop = null;
            clear();
            line.hidden = true;
            const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-widget]');
            if (!target || !tree.contains(target)) {
                return;
            }
            const box = target.getBoundingClientRect(), part = (e.clientY - box.top) / box.height, can = target.dataset.drop ?? '';
            if (can.includes('into') && (!can.includes('beside') || part > 0.28 && part < 0.72)) {
                drop = { into: true, above: false };
                target.classList.add('orca-page-row-into');
            } else if (can.includes('beside')) {
                drop = { into: false, above: part < 0.5 };
                const indent = parseFloat(getComputedStyle(target).paddingLeft);
                line.hidden = false;
                Object.assign(line.style, { left: `${box.left + indent}px`, width: `${box.width - indent - 6}px`, top: `${(part < 0.5 ? box.top : box.bottom) - 1}px` });
            }
            if (drop) {
                drop.name = target.dataset.widget;
            }
        }, e => {
            line.remove();
            clear();
            if (drop && e.type === 'pointerup') {
                dotNet.invokeMethodAsync('OnDropped', drop.name, drop.into, drop.above).catch(() => { });
            }
        });
    });
}
