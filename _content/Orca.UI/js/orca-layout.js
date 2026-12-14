window.orcaLayout = {
    // Puts the sticky nav bar's height in --orca-nav-height on the page, kept up to date (window resized,
    // narrow menu opened), so a page's own sticky parts sit just below the nav instead of under it
    trackNavHeight: function (nav) {
        if (!nav || window.orcaLayout.navObserver) {
            return;
        }

        var update = function () {
            document.documentElement.style.setProperty('--orca-nav-height', nav.offsetHeight + 'px');
        };
        window.orcaLayout.navObserver = new ResizeObserver(update);
        window.orcaLayout.navObserver.observe(nav);
        update();
    },

    // Sets el's height so it reaches the bottom of the panel that scrolls it (less that panel's bottom padding),
    // and keeps it there as the panel or window changes size. For a grid that should use all the room left on the page.
    fillHeight: function (el, minHeight) {
        if (!el) {
            return;
        }
        window.orcaLayout.releaseFillHeight(el);

        // The nearest ancestor that scrolls - in the dock that is the page's own panel
        var parent = el.parentElement;
        while (parent && parent !== document.documentElement) {
            var overflowY = getComputedStyle(parent).overflowY;
            if (overflowY === 'auto' || overflowY === 'scroll') {
                break;
            }
            parent = parent.parentElement;
        }
        parent = parent || document.documentElement;

        var update = function () {
            var style = getComputedStyle(parent);
            var paddingBottom = parseFloat(style.paddingBottom) || 0;
            // el's distance from the top of the panel's content, so scrolling doesn't change the answer
            var top = el.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop;
            var height = parent.clientHeight - top - paddingBottom;
            el.style.height = Math.max(minHeight || 0, Math.floor(height)) + 'px';
        };

        var observer = new ResizeObserver(update);
        observer.observe(parent);
        window.addEventListener('resize', update);
        el._orcaFill = { observer: observer, update: update };
        update();
    },

    releaseFillHeight: function (el) {
        if (!el || !el._orcaFill) {
            return;
        }
        el._orcaFill.observer.disconnect();
        window.removeEventListener('resize', el._orcaFill.update);
        el._orcaFill = null;
    },

    // Web only: closing or reloading the tab with unsaved changes gets the browser's "Leave site?" prompt.
    // invokeMethod is synchronous, which only WebAssembly allows
    guardUnload: function (dotNetRef) {
        window.addEventListener('beforeunload', function (e) {
            if (dotNetRef.invokeMethod('HasUnsavedChanges')) {
                e.preventDefault();
                e.returnValue = '';
            }
        });
    }
};
