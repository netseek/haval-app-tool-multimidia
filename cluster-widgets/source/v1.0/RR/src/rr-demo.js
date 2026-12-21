// Demo only: g20-demo.js speaks of G20's colour setting. Never packaged.
(function () {
    "use strict";
    var control = window.control;
    window.control = function (key, value) { control(key === "g20Color" ? "rrLight" : key, value); };
})();
