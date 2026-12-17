// The ring around a cavity being dragged in CavityDiagram follows the pointer. Imported as a module by CavityDiagram
// (no script tag needed). follow() is called once per drag with the drawing's <svg> and the ring's <g>; the ring is drawn
// around (0,0), so it's moved with a translate to the pointer, converted to the drawing's own coordinates. Moving it here
// rather than in .NET keeps it smooth (no round trip per mouse move). Stops when the drag ends and the ring is removed.
export function follow(svg, ring) {
    if (!svg || !ring) {
        return;
    }
    const move = (event) => {
        if (!ring.isConnected) {
            svg.removeEventListener('pointermove', move);
            return;
        }
        const matrix = svg.getScreenCTM();
        if (!matrix) {
            return;
        }
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        ring.setAttribute('transform', `translate(${point.x} ${point.y})`);
    };
    svg.addEventListener('pointermove', move);
}
