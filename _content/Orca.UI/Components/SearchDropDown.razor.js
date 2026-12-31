// SearchDropDown: places its list, and keeps the browser from also handling its clicks and keys. Imported as a module by the component (no script tag
// needed).

const GAP = 4;
const MAX_HEIGHT = 300;
const EDGE = 8;

const getInput = box => box.querySelector('input');
const isOpenButton = target => target.closest('.orca-search-dropdown-open') !== null;
const getList = box => box.querySelector('[popover]');

export function start(box) {
    const input = getInput(box);
    let hadFocus = false;

    // The list and the buttons don't take the focus from the box, which would close the list before the click
    box.addEventListener('mousedown', e => {
        hadFocus = document.activeElement === input;
        if (e.target !== input) {
            e.preventDefault();
            if (!input.disabled && !hadFocus && !isOpenButton(e.target) && !getList(box).contains(e.target))
                input.focus({ preventScroll: true });
        }
    });
    // The first click selects the name, as Tab does, so typing replaces it. The next one puts the caret where it's clicked
    box.addEventListener('click', e => {
        if (!hadFocus && !getList(box).contains(e.target) && !isOpenButton(e.target))
            input.select();
    });
    input.addEventListener('keydown', e => {
        const isOpen = getList(box).matches(':popover-open');
        if (e.key === 'F12' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || (isOpen && ['PageDown', 'PageUp', 'Enter'].includes(e.key)))
            e.preventDefault();
    });

    // The list isn't inside what scrolls, so it follows the box
    box.orcaPlace = e => {
        if (getList(box).matches(':popover-open') && e?.target !== getList(box))
            place(box);
    };
    window.addEventListener('scroll', box.orcaPlace, true);
    window.addEventListener('resize', box.orcaPlace);
}

export function stop(box) {
    if (!box?.orcaPlace)
        return;
    window.removeEventListener('scroll', box.orcaPlace, true);
    window.removeEventListener('resize', box.orcaPlace);
}

export function update(box, isOpen) {
    const list = getList(box);
    if (!list)
        return;
    if (list.matches(':popover-open') !== isOpen)
        list.togglePopover(isOpen);
    if (!isOpen)
        return;
    place(box);
    const active = list.querySelector('.orca-search-dropdown-active');
    if (active)
        active.scrollIntoView({ block: 'nearest' });
    else
        list.scrollTop = 0;
}

export function setText(box, text) {
    getInput(box).value = text;
}

export function select(box) {
    const input = getInput(box);
    if (document.activeElement === input)
        input.select();
}

// Under the box, or over it when there's more room
function place(box) {
    const list = getList(box);
    const at = box.getBoundingClientRect();
    const below = window.innerHeight - at.bottom - GAP - EDGE;
    const above = at.top - GAP - EDGE;
    list.style.maxHeight = `${MAX_HEIGHT}px`;
    list.style.minWidth = `${at.width}px`;
    const isBelow = below >= Math.min(list.scrollHeight, MAX_HEIGHT) || below >= above;
    list.style.maxHeight = `${Math.min(MAX_HEIGHT, isBelow ? below : above)}px`;
    list.style.left = `${Math.max(EDGE, Math.min(at.left, window.innerWidth - list.offsetWidth - EDGE))}px`;
    list.style.top = isBelow ? `${at.bottom + GAP}px` : `${at.top - GAP - list.offsetHeight}px`;
}
