// Keeps the Pinning Sequence grid's picked row in view as Next, Animate or a click on the drawing moves it. Scrolls the
// grid's own content rather than using scrollIntoView, which would also scroll the page (away from the drawing when the
// two are stacked in a narrow window). Imported as a module by ConnectorPinningAssistant (no script tag needed).
export function revealRow(host, index) {
    const content = host?.querySelector('.e-gridcontent .e-content');
    const row = content?.querySelectorAll('tr.e-row')[index];
    if (!row) {
        return;
    }
    const view = content.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (box.top < view.top) {
        content.scrollTop -= view.top - box.top;
    } else if (box.bottom > view.top + content.clientHeight) {
        content.scrollTop += box.bottom - (view.top + content.clientHeight);
    }
}
