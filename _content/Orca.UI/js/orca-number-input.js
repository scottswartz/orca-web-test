// Number boxes that only take what fits: an input with data-orca-number refuses any text that doesn't match its kind,
// whether typed or pasted. It runs before Blazor sees the input (window, capture phase), puts the last good text back and
// keeps the caret where it was, so the component only ever gets text it can use.
//   data-orca-number="int"       whole numbers, may be negative
//   data-orca-number="uint"      whole numbers, not negative
//   data-orca-number="hex"       hex digits (the 0x is shown beside the box)
//   data-orca-number="decimal"   numbers with a fraction, may be negative
//   data-orca-number="udecimal"  numbers with a fraction, not negative
(function () {
    'use strict';

    var patterns = {
        int: /^-?\d*$/,
        uint: /^\d*$/,
        hex: /^[0-9A-Fa-f]*$/,
        decimal: /^-?\d*\.?\d*$/,
        udecimal: /^\d*\.?\d*$/
    };

    function patternOf(el) {
        return el instanceof HTMLInputElement ? patterns[el.getAttribute('data-orca-number')] : null;
    }

    // The text to go back to: what the box held just before this change (Blazor may have rewritten it since the last one)
    window.addEventListener('beforeinput', function (e) {
        if (patternOf(e.target))
            e.target.dataset.orcaNumberLast = e.target.value;
    }, true);

    window.addEventListener('input', function (e) {
        var el = e.target;
        var pattern = patternOf(el);
        if (!pattern)
            return;
        if (pattern.test(el.value))
            return;
        var last = el.dataset.orcaNumberLast || '';
        var caret = Math.max(0, (el.selectionStart || 0) - (el.value.length - last.length));
        el.value = last;
        el.setSelectionRange(caret, caret);
        // Blazor never sees the refused text
        e.stopImmediatePropagation();
    }, true);
})();
