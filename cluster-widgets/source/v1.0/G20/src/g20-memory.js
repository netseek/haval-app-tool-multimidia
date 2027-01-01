// Shared by G20, R&R and VectorGT. What the driver last chose on the panel, kept across restarts (owner 2026-12-23).
// Only choices made with the keys are saved, not pages the theme opens itself (a call, a new route). Each save rewrites
// the app's settings file, so quick paging writes once, a moment after the last key.
window.G20Memory = (function () {
    "use strict";
    var saved = {}, waiting = {}, timer = null;
    function flush() {
        window.clearTimeout(timer);
        timer = null;
        var names = Object.keys(waiting);
        names.forEach(function (name) {
            try { window.Android.savePreference(name, waiting[name]); } catch (ignored) {}
        });
        waiting = {};
    }
    return {
        // The saved value when it is one of `allowed`, else the first of them.
        read: function (name, allowed) {
            var value = "";
            try { value = String(window.Android.getPreference(name, allowed[0])); } catch (ignored) {}
            return saved[name] = allowed.indexOf(value) >= 0 ? value : allowed[0];
        },
        write: function (name, value) {
            if (saved[name] === value) return;
            saved[name] = waiting[name] = value;
            window.clearTimeout(timer);
            timer = window.setTimeout(flush, 800);
        },
        flush: flush
    };
})();
