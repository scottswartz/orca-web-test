(function () {
    // Plain tables marked orca-tab-adds-row (e.g. dialog value tables) work like the grids.
    // Syncfusion combo boxes in a cell (CssClass="orca-cell-combo") take part through their inner input.
    var CELL_SELECTOR = '.orca-cell-input:not([disabled]), .orca-cell-select:not([disabled]), .orca-cell-combo input.e-input:not([disabled]), table.orca-tab-adds-row input:not([disabled])';

    document.addEventListener('keydown', function (e) {
        var isEnter = e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey;
        if (e.key !== 'Tab' && !isEnter) {
            return;
        }

        var target = e.target;
        if (!target || !target.matches || !target.matches(CELL_SELECTOR)) {
            return;
        }

        var grid = target.closest('.e-grid, table.orca-tab-adds-row');
        if (!grid) {
            return;
        }

        var cells = getCells(grid);
        var index = cells.indexOf(target);
        if (index === -1) {
            return;
        }

        // Whether Tab/Enter past the last cell adds a row. A grid's CssClass may land on its root or a wrapper around it,
        // so look both on the grid and above it
        var addsRow = grid.classList.contains('orca-tab-adds-row') || !!grid.closest('.orca-tab-adds-row');

        // Enter only adds a row, from the last cell of an orca-tab-adds-row table or grid; elsewhere it's left alone
        if (isEnter && (!addsRow || index !== cells.length - 1)) {
            return;
        }

        var nextIndex = e.shiftKey ? index - 1 : index + 1;
        if (nextIndex === cells.length && addsRow) {
            var addButton = findAddButton(grid);
            if (addButton && !addButton.disabled) {
                e.preventDefault();
                e.stopPropagation();
                addRowAndFocus(grid, target, addButton, cells.length);
                return;
            }
        }
        if (nextIndex < 0 || nextIndex >= cells.length) {
            // Let Tab leave the grid normally at the first/last cell.
            return;
        }

        e.preventDefault();
        e.stopPropagation();

        focusCell(cells[nextIndex]);
    }, true);

    // The grid's editable cells that are showing. A hidden column (e.g. the value table's Name, until it's an enumeration)
    // still renders its inputs, but with display: none, and focusing one does nothing, so Tab would stop dead there
    function getCells(grid) {
        return Array.prototype.slice.call(grid.querySelectorAll(CELL_SELECTOR)).filter(function (cell) {
            return cell.getClientRects().length > 0;
        });
    }

    function focusCell(cell) {
        cell.focus();
        if (typeof cell.select === 'function') {
            cell.select();
        }
    }

    // The nearest [data-orca-add-row] button around the grid (the grid's own toolbar Add)
    function findAddButton(grid) {
        for (var el = grid.parentElement; el; el = el.parentElement) {
            var button = el.querySelector('[data-orca-add-row]');
            if (button) {
                return button;
            }
        }
        return null;
    }

    // Commit the cell first (Tab no longer blurs it), add the row, then focus its first cell once rendered. A Syncfusion
    // grid can redraw its rows more than once after Add (Refresh, then the selection sync), throwing away the input just
    // focused, so keep the new row's first cell focused until the grid has been settled for a few frames
    function addRowAndFocus(grid, target, addButton, oldCount) {
        target.dispatchEvent(new Event('change', { bubbles: true }));
        addButton.click();

        var deadline = Date.now() + 2000;
        var settledFrames = 0;
        (function keepFocus() {
            // The grid element itself may be replaced too: find it again from the button's container
            var liveGrid = document.body.contains(grid) ? grid : findGridNear(addButton) || grid;
            var cells = getCells(liveGrid);
            if (cells.length > oldCount) {
                var cell = cells[oldCount];
                if (document.activeElement !== cell) {
                    focusCell(cell);
                    settledFrames = 0;
                } else {
                    settledFrames++;
                }
            }
            if (settledFrames < 10 && Date.now() < deadline) {
                requestAnimationFrame(keepFocus);
            }
        })();
    }

    // The grid next to an Add button: the first .e-grid / orca-tab-adds-row table in the button's surroundings
    function findGridNear(addButton) {
        for (var el = addButton.parentElement; el; el = el.parentElement) {
            var grid = el.querySelector('.e-grid, table.orca-tab-adds-row');
            if (grid) {
                return grid;
            }
        }
        return null;
    }
})();

window.orcaGrid = {
    // Scrolls a grid's row into view once the grid has redrawn with rowCount rows (e.g. after adding signals)
    revealRow: function (gridSelector, rowIndex, rowCount) {
        var deadline = Date.now() + 2000;
        (function waitForRow() {
            var grid = document.querySelector(gridSelector);
            var rows = grid ? grid.querySelectorAll('tr.e-row') : [];
            if (rows.length >= rowCount && rows[rowIndex]) {
                rows[rowIndex].scrollIntoView({ block: 'nearest', inline: 'nearest' });
            } else if (Date.now() < deadline) {
                requestAnimationFrame(waitForRow);
            }
        })();
    }
};
