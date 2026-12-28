// The Fonts tab, and the display's fonts on every page that draws text in them (DisplayFontFaces). Imported as a module (no
// script tag needed).

export { watchDrops } from './DisplayImagesTab.razor.js';

// The fonts this window has, or is loading, by the name pages use: each a promise of whether it could be read
const fonts = new Map();

// Their files, for LVGL, which reads them itself
const files = new Map();

export const getFile = name => files.get(name);

export function getMissing(names) {
    return names.filter(name => !fonts.has(name));
}

// False when the browser can't read it
export function load(name, bytes) {
    if (!fonts.has(name)) {
        files.set(name, bytes);
        fonts.set(name, new FontFace(name, bytes).load().then(face => {
            document.fonts.add(face);
            return true;
        }, () => false));
    }
    return fonts.get(name);
}

// ---- Installed fonts, on the web (InstalledFontsBrowser). Chrome and Edge; the first call asks the user

export function canList() {
    return 'queryLocalFonts' in window;
}

// Family, style and PostScript name of each
export async function list() {
    try {
        return (await window.queryLocalFonts()).map(f => [f.family, f.style, f.postscriptName]);
    } catch {
        // The user, or the site it's shown in, said no
        return [];
    }
}

export async function read(postscriptName) {
    try {
        const [font] = await window.queryLocalFonts({ postscriptNames: [postscriptName] });
        return font ? new Uint8Array(await (await font.blob()).arrayBuffer()) : null;
    } catch {
        return null;
    }
}
