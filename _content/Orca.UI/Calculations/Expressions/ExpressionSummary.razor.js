// Scrolls the Script tab to a line and highlights it for a moment. The tab may still be opening when this is called, so it
// waits for the line to be drawn (a second at most). Scrolls only the script, not the page. Imported as a module by
// ExpressionSummary (no script tag needed).
export function revealLine(host, number) {
    let tries = 60;
    const attempt = () => {
        const line = host?.querySelector(`.orca-script-line[data-line="${number}"]`);
        if (!line || line.offsetHeight === 0) {
            if (tries-- > 0) {
                requestAnimationFrame(attempt);
            }
            return;
        }
        const view = line.closest('.orca-script');
        const offset = line.getBoundingClientRect().top - view.getBoundingClientRect().top;
        view.scrollTop += offset - (view.clientHeight - line.offsetHeight) / 2;

        // Off and on again, so a second click on the same link shows it again
        line.classList.remove('orca-script-line-shown');
        void line.offsetWidth;
        line.classList.add('orca-script-line-shown');
        line.addEventListener('animationend', () => line.classList.remove('orca-script-line-shown'), { once: true });
    };
    attempt();
}
