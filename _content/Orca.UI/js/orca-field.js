window.orcaField = {
    // Puts the cursor in the input next to a validation error, after jumping to it from the
    // validation grid. Works for form fields and grid cells (same container classes as the CSS).
    // selectsText: a new element's name, selected so typing replaces it.
    focus: function (errorElement, selectsText) {
        var container = errorElement && errorElement.closest('.orca-node-field, .e-rowcell, td');
        var input = container && container.querySelector('input:not([type=hidden]):not([disabled]), select, textarea');
        if (!input) { return; }

        input.scrollIntoView({ block: 'center', inline: 'nearest' });
        input.focus({ preventScroll: true });
        if (selectsText) {
            if (input.select) { input.select(); }
            return;
        }

        // Brief flash so the eye finds the field; removing first restarts it on a repeat jump
        input.classList.remove('orca-field-flash');
        void input.offsetWidth;
        input.classList.add('orca-field-flash');
        input.addEventListener('animationend', function () { input.classList.remove('orca-field-flash'); }, { once: true });
    },

    // Puts the cursor in an input and selects its text, so typing replaces it (e.g. a new item's default name)
    focusAndSelect: function (input) {
        if (!input) { return; }
        input.focus();
        input.select();
    },

    // Scrolls an element into the middle of its scroll box (e.g. a change in Template Compare)
    revealId: function (id) {
        var element = document.getElementById(id);
        if (element) { element.scrollIntoView({ block: 'center', inline: 'nearest' }); }
    }
};
