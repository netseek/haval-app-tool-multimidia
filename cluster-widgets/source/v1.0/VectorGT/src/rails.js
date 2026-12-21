(function () {
    "use strict";

    // The main scale contours are horizontal offsets of one C. The scale runs bottom
    // to top. A quadratic join replaces the tip without changing either slope.
    var fold = 275 / 466, bend = 0.065;
    var lower = (42 - 170) / fold, upper = (282 - 42) / (1 - fold);
    function x(t) {
        var u = t - fold;
        if (u <= -bend) return 42 + lower * u;
        if (u >= bend) return 42 + upper * u;
        return 42 + lower * u + (upper - lower) * (u + bend) * (u + bend) / (4 * bend);
    }
    function y(t) { return 610 - 466 * t; }
    function point(t, offset) { return (x(t) + offset).toFixed(1) + "," + y(t).toFixed(1); }

    // Trace even a partial bend exactly, so a moving needle and fill never
    // separate. The control point is the intersection of the two tangents.
    function trace(a, b, offset) {
        var lo = Math.max(Math.min(a, b), fold - bend);
        var hi = Math.min(Math.max(a, b), fold + bend);
        if (lo >= hi) return " L" + point(b, offset);
        var start = a < b ? lo : hi, end = a < b ? hi : lo;
        var slope = lower + (upper - lower) * (start - fold + bend) / (2 * bend);
        var control = x(start) + offset + slope * (end - start) / 2;
        return (a === start ? "" : " L" + point(start, offset))
            + " Q" + control.toFixed(1) + "," + y((start + end) / 2).toFixed(1) + " " + point(end, offset)
            + (end === b ? "" : " L" + point(b, offset));
    }
    function rail(a, b, offset) {
        return "M" + point(a, offset) + trace(a, b, offset);
    }
    function ribbon(a, b, left, right) {
        if (a === b) return "";
        return rail(a, b, left) + " L" + point(b, right) + trace(b, a, right) + "Z";
    }

    // Continue the lower tangent beyond the last tick. Both metal lips
    // turn into the sill at y=706, leaving the scale calibration untouched.
    function rim() {
        return "M518 138 H302 Q290 138 " + point(.966, 0)
            + trace(.966, -.15, 0) + " Q214.7 706 234 706 H533 L536 703 H243"
            + " Q223.3 703 " + point(-.15, 10)
            + trace(-.15, .966, 10) + " Q296 144 306 144 H518Z";
    }

    // Leave the central lane window and the native warning strip open.
    function lateralTrim() {
        var half = '<path fill="url(#rail-gold)" d="M86 162L118 124H648V127H130L100 162Z'
            + ' M212 604L228 620H778V624H220L204 604Z"/>'
            + '<path fill="url(#glint)" d="M118 119H648V132H118Z M222 613H778V631H222Z"/>';
        return '<g class="rail-trim">' + half
            + '<g transform="translate(1920 0) scale(-1 1)">' + half + '</g></g>';
    }

    function sill() {
        // Stop the metal lips before the mode labels. With a warning, the right
        // extension stops at the existing lower OEM cover boundary.
        var half = '<path fill="url(#glass)" d="M181 610H234L270 687H217Z"/>'
            + '<path fill="none" stroke="#8baac0" stroke-width="1.5" d="M234 610L267 680Q272 690 288 690H531"/>'
            + '<path fill="url(#inlay)" d="M535 680L560 644H565L540 680Z M546 680L571 644H573L548 680Z"/>';
        return '<path class="odo-notch" fill="#000" d="M755 720C796 720 801 674 846 674H1074C1119 674 1124 720 1165 720Z"/><g class="sill">'
            + '<clipPath id="warning-sill"><path d="M0 653H518V0H960V720H0Z"/></clipPath>'
            + half + '<g class="right-sill" transform="translate(1920 0) scale(-1 1)">' + half + '</g></g>';
    }

    // Static glass and etching are shared across both instruments. A separate
    // pair of small CSS highlights responds to load without repainting the glass.
    function gradient(id, axis, stops) {
        return '<linearGradient id="' + id + '" ' + axis + '>' + stops.map(function (stop) {
            return '<stop offset="' + stop[0] + '" stop-color="' + stop[1] +
                '" stop-opacity="' + (stop.length > 2 ? stop[2] : 1) + '"/>';
        }).join("") + '</linearGradient>';
    }

    function paints() {
        var vertical = 'x2="0" y2="1"';
        return gradient("metal", vertical, [
            [0,"#c8dbe7"], [.18,"#f7fbff"], [.36,"#aac1d4"], [.41,"#fff"],
            [.54,"#c2d1e1"], [.77,"#8398b0"], [.94,"#f4fbff"], [1,"#fff4da"]
        ]) + gradient("blade", vertical, [
            [0,"#304564",.09],[.32,"#50617e",.20],[.52,"#7c627e",.35],
            [.72,"var(--glass-mid)",.59],[.88,"var(--glass-hot)",.79],
            [.97,"var(--glass-gold)",.9],[1,"#fff7eb",.94]
        ]) + gradient("blade-depth", 'gradientUnits="userSpaceOnUse" x1="280" y1="500" x2="442" y2="401"', [
            [0,"#040816",.78],[.12,"#15223e",.38],[.42,"#fff4de",.09],
            [.74,"#c4d9ff",.02],[.96,"#060916",.53],[1,"#badbff",.46]
        ]) + gradient("blade-sky", 'x1=".3" y1="0" x2=".7" y2="1"', [
            [0,"#daeaff",0],[.24,"#bdd8ff",.04],[.38,"#a1bfe2",.19],
            [.39,"#44506b",.08],[.68,"#020516",.02],[1,"#fff5d7",.24]
        ]) + gradient("rail-gold", 'x2="1" y2="0"', [
            [0,"#a66844"], [.19,"#ffbe83"], [.47,"#ffe2b7"], [.82,"#df9660"], [1,"#fff2d1",.72]
        ]) + gradient("champagne", vertical, [[0,"#fff5db"],[.55,"#ffcf94"],[1,"#b37750"]])
        + gradient("glass", vertical, [
            [0,"#102336"], [.15,"#244565"], [.38,"#030b17"], [.52,"#214868"],
            [.72,"#07192b"], [.87,"#193b54"], [.97,"#436177"], [1,"#0c2132"]
        ]) + gradient("level-lens", 'gradientUnits="userSpaceOnUse" x1="50" y1="610" x2="68.1" y2="601.6"', [
            [0,"#000",.5],[.12,"#000",.1],[.23,"#fff",.46],[.45,"#fff",.08],
            [.68,"#000",.04],[.92,"#000",.4],[1,"#fff",.35]
        ]) + gradient("prism", 'x1=".25" y1=".1" x2=".78" y2=".65"', [
            [0,"#17415b",.74], [.6,"#0c1f36",.42], [1,"#020813",0]
        ]) + gradient("backing", 'gradientUnits="userSpaceOnUse" x1="0" y1="100" x2="0" y2="610"', [
            [0,"#15354b",.8], [.36,"#08182d",.47], [.5,"#071223",.34],
            [.86,"#0d182e",.54], [1,"#233858",.68]
        ]) + gradient("sheen", 'gradientUnits="userSpaceOnUse" x1="405" y1="308" x2="562" y2="585"', [
            [0,"#020714",0], [.27,"#192043",.38], [.42,"var(--glass-shadow)",.75],
            [.55,"var(--glass-mid)",.88], [.66,"var(--glass-hot)"], [.77,"var(--glass-gold)"],
            [.84,"#ffe3b6"], [.92,"var(--glass-foot)"], [1,"var(--g20-light)",.88]
        ]) + gradient("bevel", 'gradientUnits="userSpaceOnUse" x1="455" y1="487" x2="579" y2="417"', [
            [0,"#06091d",.9], [.2,"#161539",.48], [.5,"#fce7d6",.14],
            [.68,"#ffe7cd",.18], [.9,"#160f33",.37], [1,"#050819",.9]
        ]) + gradient("shade", 'gradientUnits="userSpaceOnUse" x1="0" y1="294" x2="0" y2="477"', [
            [0,"#010307",.96], [.31,"#010307",.8], [.65,"#020712",.24], [1,"#000",0]
        ]) + gradient("recess", 'gradientUnits="userSpaceOnUse" x1="0" y1="334" x2="0" y2="624"', [
            [0,"#010614",0], [.28,"#11182e",.56], [.73,"#020719",.82], [1,"#496785",.64]
        ]) + gradient("returnFace", 'x1="0" y1="0" x2="0" y2="1"', [
            [0,"#0b1222",.9], [.19,"#2b364e",.8], [.85,"#9eb4ca",.5], [1,"#eef9ff",.8]
        ]) + gradient("lens", 'x1="0" y1="0" x2=".95" y2=".3"', [
            [0,"#070d1a",.52], [.19,"#eaf6ff",.24], [.32,"#41688d",.12],
            [.64,"#12233b",.04], [.85,"#010613",.48], [1,"#c1efff",.15]
        ]) + gradient("inlay", vertical, [
            [0,"var(--g20-light)",.55], [.29,"var(--g20-primary)",.12],
            [.48,"var(--g20-deep)",.06], [.8,"var(--g20-primary)",.48], [1,"var(--g20-light)",.94]
        ]) + gradient("signal", 'gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="610" y2="100"', [
            [0,"var(--g20-light)"], [.25,"var(--g20-primary)"], [1,"var(--g20-deep)"]
        ])
            + '<pattern id="facets" width="40" height="69.282" patternUnits="userSpaceOnUse">'
            + '<path fill="#edf8ff" opacity=".065" d="M0 0H40L20 34.641Z"/>'
            + '<path fill="#000817" opacity=".09" d="M0 69.282H40L20 34.641Z"/>'
            + '<path fill="none" stroke="#dcf3ff" stroke-opacity=".17" stroke-width="1.3" d="M0 0L40 69.282M40 0L0 69.282M0 0H40M0 34.641H40M0 69.282H40"/></pattern>'
            + '<pattern id="refraction" width="26" height="23.83" patternUnits="userSpaceOnUse" patternTransform="rotate(-6.84)">'
            + '<path fill="#101e54" opacity=".09" d="M0 0H26V5H0Z"/><path fill="#ffe6b9" opacity=".13" d="M0 12H26V16H0Z"/></pattern>'
            + '<radialGradient id="glint"><stop stop-color="#ffe7b6"/><stop offset="1" stop-color="#fdb976" stop-opacity="0"/></radialGradient>';
    }

    // Define the insets in left-dial coordinates. The right dial mirrors
    // the same geometry. Each edge converges independently toward the fold.
    function panel(top, bottom, leftTop, leftBottom, rightTop, rightBottom) {
        function edge(a, b) {
            return function (row) { return a + (b - a) * (row - top) / (bottom - top); };
        }
        var left = edge(leftTop, leftBottom), right = edge(rightTop, rightBottom);
        return { top: top, bottom: bottom, left: left, right: right,
            path: "M" + leftBottom + " " + bottom + "L" + leftTop + " " + top
                + "H" + rightTop + "L" + rightBottom + " " + bottom + "Z" };
    }
    // Offset the two straight tangents of the scale. Only the facing
    // edges stay parallel. The opposite edges converge toward the fold.
    function lowerEdge(row) { return x((610 - row) / 466) + 144; }
    function upperEdge(row) { return x((610 - row) / 466) + 182; }
    function lowerPane(tip, foot) {
        return panel(380,624,lowerEdge(380),lowerEdge(624),tip,foot);
    }
    function upperPane(top, bottom, tip, foot) {
        // Cut back the top corner under the scale units, preserving the
        // centre-facing end and the long parallel edge below the labels.
        var part = panel(top,bottom,upperEdge(top),upperEdge(bottom),tip,foot);
        part.path = line(upperEdge,bottom,196,0) + "L525 " + top + "H" + tip + "L" + foot + " " + bottom + "Z";
        part.shoulder = 196;
        return part;
    }
    var lowerGlass = [
        [lowerPane(513,694)],
        [lowerPane(468,635), panel(380,624,478,648,519,701)],
        [lowerPane(465,617), panel(475,624,534,634,584,692)]
    ];
    var caps = [
        [upperPane(155,253,681,509)],
        [upperPane(163,303,586,337), panel(149,254,603,439,664,482)],
        [upperPane(153,270,561,353)]
    ];
    var ecoSteps = [panel(442,466,512,528,558,577), panel(419,433,496,505,540,551)];
    function paths(parts) {
        return parts.map(function (part) { return part.path; }).join("");
    }
    // Shared by the SVG and HTML lighting layers. Absolute rows avoid
    // scaling the falloff to each mode's different bounding box.
    function insetFade() {
        // Both instruments share local coordinates before the right side
        // is mirrored. Taper the outside and centre-facing edges equally.
        var lateral = gradient("inset-sides", 'x1="0" y1="0" x2="1" y2="0"', [
            [0,"#fff",0],[.32,"#fff",0],[.46,"#fff",.32],[.62,"#fff",1],
            [.76,"#fff",1],[.87,"#fff",.52],[.98,"#fff",0]
        ]) + '<mask id="inset-sides-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="630">'
            + '<rect width="720" height="630" fill="url(#inset-sides)"/></mask>';
        return lateral + caps.map(function (parts, mode) {
            var end = parts[0].bottom;
            var stops = [[144,0],[170,.18],[200,.85],[end - 42,.94],[end - 19,.39],[end,0],
                [380,0],[412,.07],[459,.60],[500,.96],[533,1],
                [562,.79],[596,.19],[622,0]];
            var id = "inset-alpha-" + mode;
            return gradient(id, 'gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="630"',
                stops.map(function (s) { return [s[0] / 630, "#fff", s[1]]; }))
                + '<mask id="inset-fade-' + mode + '" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="630">'
                + '<rect width="720" height="630" mask="url(#inset-sides-mask)" fill="url(#' + id + ')"/></mask>';
        }).join("");
    }

    function insetClips() {
        return lowerGlass.map(function (panels, i) {
            var extra = paths(caps[i]) + (i === 2 ? paths(ecoSteps) : "");
            return '<clipPath id="inset-' + i + '"><path d="' + paths(panels)
                + '"/><path d="' + extra + '"/></clipPath>';
        }).join("");
    }
    function line(edge, start, end, offset) {
        return "M" + (edge(start) + offset) + " " + start + "L" + (edge(end) + offset) + " " + end;
    }
    function lip(part, top) {
        var row = top ? part.top : part.bottom, back = row + (top ? 9 : -9);
        var inset = Math.min(15, (part.right(back) - part.left(back)) / 4);
        var edge = "M" + (top && part.shoulder ? 525 : part.left(row)) + " " + row + "H" + part.right(row);
        return '<path fill="url(#returnFace)" opacity=".68" d="' + edge
            + ' L' + (part.right(back)-inset) + ' ' + back + 'H' + ((top && part.shoulder ? 525 : part.left(back))+inset) + 'Z"/>'
            + '<path stroke="#daefff" stroke-opacity=".48" d="' + edge + '"/>';
    }
    function upperGlass(part) {
        var top = part.top, base = part.bottom;
        return '<path fill="url(#inlay)" d="' + part.path + '"/>'
            + '<path fill="#020814" fill-opacity=".52" d="' + line(part.right,base,top,0)
            + ' h-16 L' + (part.right(base)-5) + ' ' + base + 'Z"/>'
            + '<path fill="none" stroke="#bddbee" stroke-opacity=".44" d="' + line(part.left,base,part.shoulder || top,0) + '"/>'
            + lip(part,true) + lip(part,false);
    }

    function innerPanel() {
        function glass(name, mode, trim) {
            var panes = lowerGlass[mode], shape = paths(panes);
            var wall = line(lowerEdge,624,380,0);
            return '<g class="' + name + '">'
                + '<path class="pane" fill-opacity=".53" fill="url(#sheen)" d="' + shape + '"/>'
                + '<path class="glass-grain" fill="url(#refraction)" d="' + shape + '"/>'
                + '<path fill="url(#bevel)" d="' + shape + '"/>'
                + '<path fill="url(#shade)" d="' + shape + '"/>'
                + '<path fill="url(#recess)" d="' + wall + ' l7 3 L' + (lowerEdge(624)+22) + ' 624Z"/>'
                + '<path fill="none" stroke="url(#inlay)" stroke-width="1.5" d="' + wall + '"/>'
                + caps[mode].map(upperGlass).join("")
                + panes.map(function (part) { return lip(part,false); }).join("")
                + trim + '</g>';
        }
        var sportEdge = lowerGlass[1][1].right, roof = caps[1][0].left;
        return '<g class="detail sheen">'
            + glass("normal-cut", 0,
                '<path fill="none" stroke="#dce9fc" stroke-opacity=".32" d="' + line(lowerGlass[0][0].right,624,428,0) + '"/>')
            + glass("sport-cut", 1,
                '<path fill="none" stroke="var(--g20-light)" stroke-width="3" d="' + line(sportEdge,624,419,10) + line(roof,303,196,-10) + '"/>'
                + '<path fill="none" stroke="var(--g20-primary)" stroke-width="10" stroke-dasharray="3 9" d="' + line(sportEdge,619,424,19) + line(roof,296,201,-21) + '"/>')
            + glass("eco-cut", 2,
                '<path fill="none" stroke="var(--g20-light)" stroke-width="2" d="' + line(lowerGlass[2][0].right,624,428,8) + line(caps[2][0].right,270,153,8) + '"/>'
                + '<path fill="url(#inlay)" d="' + paths(ecoSteps) + '"/>')
            + '<path fill="#fff4da" d="M321 625H688L699 620H669L662 623Z"/>'
            + '<ellipse cx="672" cy="624" rx="49" ry="10" fill="url(#glint)" opacity=".75"/>'
            + '<ellipse cx="215" cy="593" rx="35" ry="8" fill="url(#glint)" opacity=".52"/></g>';
    }

    // Fuel and state of charge use the very same lower tangent as the main
    // gauge. Percent grows from the foot up toward the outside corner.
    var levelTop = 86 / 466, levelBase = -64 / 466;
    function levelBand(percent) {
        return ribbon(levelBase, levelBase + (levelTop - levelBase) * percent / 100, -120, -98);
    }

    // Two translucent strokes reuse the live geometry, with no frame-sized blur.
    function halo(id) {
        return '<use class="detail outer-light" xlink:href="#' + id + '" stroke-width="32" opacity=".09"/>'
            + '<use class="detail outer-light" xlink:href="#' + id + '" stroke-width="14" opacity=".21"/>';
    }

    function sideGauge(right) {
        var id = right ? "charge-fill" : "fuel-fill";
        var icon = right
            ? '<path d="M7 2H21V6H25V32H3V6H7Z"/><path fill="currentColor" stroke="none" d="M16 8L7 21H13L11 30 21 16H15Z"/>'
            : '<path d="M1 31H22M4 31V4H19V31M4 16H19M19 19H22Q25 19 25 22V26Q25 30 28 30T31 26V12L25 5M27 8V14H31"/>';
        var html = '<g class="side-gauge"><path class="meter" d="' + levelBand(100) + '"/>'
            + halo(id) + '<path class="level" id="' + id + '"/>'
            + '<path class="detail" fill="url(#level-lens)" d="' + levelBand(100) + '"/>'
            + '<path fill="none" stroke="url(#metal)" stroke-width="3" d="M72 519 H21 Q7.6 519 '
            + point(levelTop-.02,-121) + trace(levelTop-.02,levelBase,-121) + ' Q88 694 108 694H195"/>'
            + '<path fill="none" stroke="currentColor" stroke-opacity=".65" d="' + rail(levelBase,levelTop,-97) + '"/>';
        for (var i = 1; i < 4; i++) {
            var t = levelBase + (levelTop - levelBase) * i / 4;
            html += '<path stroke="#06101d" stroke-width="3" d="M' + point(t,-119) + 'h' + (i === 2 ? 22 : 12) + '"/>';
        }
        return html + '<g transform="translate(34 480)" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round">'
            + icon + '</g></g>';
    }

    // G20 electrical scale references. Keep the existing 30% regen sector.
    function percent(kw) {
        return kw === null ? null : Math.max(-100, Math.min(100, 100 * kw / (kw < 0 ? 50 : 140)));
    }
    function powerPosition(value) {
        return .3 + value * (value < 0 ? .003 : .007);
    }

    // Fixed apertures let the two glass sheets slide out from behind the scale.
    // The same edges constrain the live HTML reflections in the speed view.
    var nearGlass = "M217 369L326 246L553 602H343Z";
    var farGlass = "M331 245L429 152L729 602H560Z";
    function blade(shape, rear) {
        return '<g class="' + (rear ? 'second-glass' : 'first-glass') + '" clip-path="url(#' + (rear ? 'far' : 'near') + '-window)">'
            + '<g class="sliding-pane"><path fill="url(#blade)" d="' + shape + '"/>'
            + '<path fill="url(#' + (rear ? 'rear-depth' : 'blade-depth') + ')" d="' + shape + '"/>'
            + '<path fill="url(#blade-sky)" stroke="#d6eaff" stroke-width="2" stroke-opacity=".38" d="' + shape + '"/>'
            + '</g></g>';
    }

    function face(right) {
        var id = right ? "power-fill" : "speed-fill";
        var html = '<g class="' + (right ? 'power' : 'velocity') + '"' + (right ? ' transform="translate(1920 0) scale(-1 1)"' : '') + '>';
        html += '<g class="wing">'
            + '<path class="detail" fill="url(#backing)" d="' + ribbon(.012,.99,60,350) + '"/>'
            + innerPanel()
            + '<path class="scale-bed" fill="#050b13" fill-opacity=".86" d="' + ribbon(.002,.988,75,151) + '"/>'
            + '<g class="blade-stack detail">'
            + blade(nearGlass, false) + blade(farGlass, true)
            + '</g>'
            + '<path class="detail gold-trim" fill="url(#champagne)" d="M381 231L429 182H545V186H435L392 231Z M304 614H543L550 624H307Z"/>'
            + '<path class="detail gold-trim" fill="none" stroke="#ffcf95" stroke-width="3" d="M546 620L575 662H756L776 682H812"/>'

            + '<path class="track" fill="url(#glass)" d="' + ribbon(0,1,4,74) + '"/>'
            + halo(id) + '<path class="live" id="' + id + '" fill="url(#signal)"/>'
            + '<path class="detail" fill="url(#lens)" d="' + ribbon(0,1,6,73) + '"/>'
            + '<path class="detail" fill="url(#facets)" d="' + ribbon(0,1,6,73) + '"/>'
            + '<path class="detail" fill="url(#prism)" d="' + ribbon(.61, .99, 75, 230) + '"/>'
            + '<path class="detail" fill="none" stroke="#000" stroke-opacity=".32" stroke-width="9" d="' + rail(0,.969,69) + '"/>'
            + '<path class="rim" fill="url(#metal)" d="' + rim() + '"/>'
            + '<path class="edge" d="' + rail(-.15,.966,10) + " Q296 144 306 144 H518" + '"/>'
            + '<path class="detail" fill="none" stroke="#e4f9ff" stroke-width="1.2" stroke-opacity=".36" d="' + rail(.025,.98,18) + '"/>'
            + '<path fill="none" stroke="#030a15" stroke-width="6" d="' + rail(.006,.993,75) + '"/>'
            + '<path fill="none" stroke="#87aac6" stroke-width="1.5" d="' + rail(.006,.993,75) + '"/>';
        if (right) html += '<path fill="#12384a" fill-opacity=".18" d="' + ribbon(0, 0.3, 6, 73) + '"/>'
            + '<g class="detail regen-setting" transform="translate(229 559) rotate(65) scale(-1 1)">'
            + '<text class="regen-label" text-anchor="middle">REGEN</text>'
            + '<path d="M-39 7h23l1.5 3h-23Z"/><path d="M-12 7h23l1.5 3h-23Z"/><path d="M15 7h23l1.5 3h-23Z"/></g>';
        var marks = right ? [0, 25, 50, 75, 100] : [0, 40, 80, 120, 160, 200];
        marks.forEach(function (value) {
            var t = right ? powerPosition(value) : value / 200;
            var baseline = t === 1 ? 175 : t === 0 ? 600 : y(t) + 10;
            // The end labels sit inside the two horizontal caps.
            var labelX = x(t) + 86;
            if (value === 40) labelX -= 20; // Leave room for the fixed speed sign.
            if (value === 200) labelX += 6;
            var size = value === 40 ? 27 : 33;
            // The top cap is the last mark. A second horizontal tick cuts through the bend.
            if (t < .999) html += '<path class="detail tick" d="M' + point(t, 5) + 'h' + (right && !value ? 73 : 30) + '"/>';
            html += '<text class="detail number" style="font-size:' + size + 'px" transform="translate(' + labelX + ' ' + baseline + ')' +
                (right ? ' scale(-.88 1)' : ' scale(.88 1)') + '" text-anchor="' + (right ? 'end' : 'start') + '">' + value + (right && value === 100 ? '%' : '') + '</text>';
        });
        html += '<path class="cursor" stroke="#011023" stroke-width="1" fill="#fff"/></g>';
        html += sideGauge(right);
        return html + '</g>';
    }

    // Sample the ambient pulse once per mirrored pair. Clone only the
    // finished geometry and timing, keeping telemetry state separate.
    function facets(leftHost, rightHost) {
        var cells = [];
        function add(kind, left, top, width, height, station) {
            var el = document.createElement("span");
            el.className = "facet " + kind;
            // Traverse the long blade, then the upper caps. Side facets trail
            // their row slightly. Both wings clone the same timing.
            var offset = station * 45 + (kind === "side-cell" ? -22 : 0);
            el.style.cssText = "--left:" + left + "px;--top:" + top + "px;--width:" + width
                + "px;--height:" + height + "px;--offset:" + offset + "ms;--period:" + (3.8 + Math.random() * 4.6).toFixed(2)
                + "s;--phase:-" + (Math.random() * 9).toFixed(2)
                + "s;--peak:" + (.40 + Math.random() * .28).toFixed(2);
            leftHost.appendChild(el);
            cells.push({ el: el, station: station, level: 0 });
            return el;
        }
        // Fit each row to the taper at its own height. The parent SVG
        // clip provides exact edges for the light and its expanding halo.
        function row(kind, part, top, station) {
            var left = part.left(top);
            return add(kind, left, top, part.right(top) - left, 20, station);
        }
        for (var i = 0; i < 10; i++) {
            var top = 604 - i * 24;
            var main = row("main-cell", lowerGlass[0][0], top, i);
            // Reuse the ten stations and six trailing glints on the taller pair.
            main.style.setProperty("--pane-y", (580 - i * 30) + "px");
            main.style.setProperty("--pane-x", (320 - i * 16) + "px");
            main.style.setProperty("--sport-width", (lowerGlass[1][0].right(top) - lowerGlass[1][0].left(top)) + "px");
            main.style.setProperty("--eco-width", (lowerGlass[2][0].right(top) - lowerGlass[2][0].left(top)) + "px");
            if (i < 6) {
                var side = row("side-cell", lowerGlass[1][1], top, i + 1);
                side.style.setProperty("--pane-y", (564 - i * 56) + "px");
                side.style.setProperty("--pane-x", (528 - i * 36) + "px");
                var eco = lowerGlass[2][1];
                side.style.setProperty("--eco-left", eco.left(top) + "px");
                side.style.setProperty("--eco-width", (eco.right(top) - eco.left(top)) + "px");
            }
        }
        function fullCell(kind, part, station) {
            var height = part.bottom - part.top;
            var width = Math.max(part.right(part.top) - part.left(part.top),
                part.right(part.bottom) - part.left(part.bottom));
            var el = add(kind, part.left(part.top), part.top, width, height, station);
            var slope = (part.left(part.bottom) - part.left(part.top)) / height;
            el.style.transform = "matrix(1,0," + slope + ",1,0,0)";
        }
        ecoSteps.forEach(function (part, index) { fullCell("step-cell eco-cut", part, 7 + index); });
        caps.forEach(function (parts, mode) {
            parts.forEach(function (part, index) {
                fullCell("cap-cell " + ["normal-cut","sport-cut","eco-cut"][mode], part, 11 + index);
            });
        });
        var mirror = cells.map(function (cell) {
            var el = cell.el.cloneNode(false);
            rightHost.appendChild(el);
            return { el: el, station: cell.station, level: 0 };
        });
        return [cells, mirror];
    }

    function illuminate(cells, step) {
        // Drive the light through the individual facets. Negative current
        // reverses the sequence, while magnitude controls the halo size.
        var peak = step < 0 ? 12 + step : step;
        var strength = Math.abs(step);
        cells.forEach(function (cell) {
            // The upper caps take the last two steps. Keep the tip of
            // the lower blade lit as the signal reaches the caps.
            var distance = Math.abs(cell.station - (cell.station < 10 ? Math.min(9, peak) : peak));
            var level = step ? Math.max(0, Math.round((strength + 2) * .44 - distance * .84)) : 0;
            if (cell.level === level) return;
            cell.level = level;
            cell.el.setAttribute("data-light", level);
        });
    }

    function highlight(host, cells) {
        var previous = 0;
        return function (value) {
            var target = value * 12;
            if (target && Math.abs(target - previous) < .7) return;
            var step = Math.round(target);
            if (step === previous) return;
            if ((step < 0) !== (previous < 0)) host.classList.toggle("returning", step < 0);
            previous = step;
            illuminate(cells, step);
        };
    }

    function reflection(root) {
        var left = root.querySelector(".glass-flare.left");
        var right = root.querySelector(".glass-flare.right");
        var paired = facets(left, right);
        var acceleration = highlight(left, paired[0]), power = highlight(right, paired[1]);
        var observed = null, lastSpeed = null, lastTime = 0, release = null;
        var pulse = 0, sportLoad = 0, efficient = false;

        function settle() {
            release = null;
            pulse = 0;
            acceleration(sportLoad * .55);
        }

        function sampleSpeed(kmh, moving) {
            if (kmh === observed) return;
            observed = kmh;
            var now = performance.now(), elapsed = now - lastTime;
            // Accumulate rapid samples over at least 100 ms. Discard stale
            // baselines and never infer acceleration from a first reading.
            if (moving && lastSpeed !== null && elapsed < 100 && kmh > lastSpeed) return;
            var rate = moving && lastSpeed !== null && elapsed >= 100 && elapsed < 1500
                ? (kmh - lastSpeed) * 1000 / elapsed : 0;
            lastSpeed = kmh;
            lastTime = now;
            if (release !== null) window.clearTimeout(release);
            if (rate > .7) {
                pulse = Math.min(1, rate / 12);
                release = window.setTimeout(settle, 480);
            } else {
                release = null;
                pulse = 0;
            }
        }

        return {
            update: function (kmh, kw, rpm, mode, consumption) {
                var moving = kmh !== null && kmh > 2;
                var draw = !moving || kw === null ? 0 : Math.max(0, Math.min(1, (kw - 4) / 120));
                var regen = moving && kw !== null && kw < -3;
                // Blend normalized electrical load and engine speed for colour
                // only. RPM does not measure combustion engine power.
                sportLoad = moving && mode === "SPORT" && !regen
                    ? Math.min(1, draw * .8 + Math.min(1, (rpm || 0) / 5000) * .45) : 0;
                sampleSpeed(kmh, moving);
                acceleration(Math.min(1, pulse + sportLoad * .55));
                var green = consumption !== null && kw >= 0 && consumption < 20;
                if (green !== efficient) {
                    efficient = green;
                    root.classList.toggle("efficient", green);
                }
                if (regen) power(-Math.min(1, (-kw - 3) / 42));
                else if (green) power(.48 + .42 * (1 - consumption / 20));
                else power(mode === "SPORT" ? sportLoad : draw);
            },
            cleanup: function () {
                if (release !== null) window.clearTimeout(release);
                release = null;
                left.style.display = right.style.display = "none";
            }
        };
    }

    function create(options) {
        var mount = options.mount;
        mount.innerHTML = '<svg viewBox="0 0 1920 720" width="1920" height="720" aria-hidden="true"><defs>'
            + '<clipPath id="lane-window"><path d="M0 0H780V720H0Z M1140 0H1920V720H1140Z"/></clipPath>'
            + '<clipPath id="near-window"><path d="' + nearGlass + '"/></clipPath>'
            + '<clipPath id="far-window"><path d="' + farGlass + '"/></clipPath>'
            + '<clipPath id="blade-window"><path d="' + nearGlass + farGlass + '"/></clipPath>'
            + '<linearGradient id="rear-depth" href="#blade-depth" gradientTransform="translate(198 0)"/>'
            + paints() + insetFade() + insetClips() + '</defs>' + sill() + lateralTrim()
            + '<g class="single-rail">'
            + '<g class="rail-pane"><path fill="url(#glass)" d="M132 144H252L660 611H540Z"/>'
            + '<path id="single-speed" fill="url(#signal)"/>'
            + '<path fill="url(#facets)" d="M132 144H252L660 611H540Z"/></g>'
            + '<g class="rail-light"><path fill="url(#blade)" d="M207 144H301L710 611H615Z"/>'
            + '<path d="M207 144L615 611H710" fill="none" stroke="#bcd7eb" stroke-opacity=".55" stroke-width="2"/></g>'
            + '<path class="rail-rim" fill="none" stroke="#ecf5ff" stroke-width="7" d="M590 611H540L132 144H220"/>'
            + '<path class="rail-glint" fill="none" stroke="#ffd6a0" stroke-width="9" d="M590 611H540L132 144H220"/></g>'
            + face(false) + face(true) + '</svg>';
        function gauge(selector, position) {
            var group = mount.querySelector(selector);
            var live = group.querySelector(".live"), cursor = group.querySelector(".cursor"), level = group.querySelector(".level");
            var previous, percent, zero = position(0);
            return {
                draw: function (value) {
                    if (previous === value) return;
                    previous = value;
                    var t = Math.max(0, Math.min(1, position(value)));
                    live.setAttribute("d", value === null ? "" : ribbon(Math.min(t, zero), Math.max(t, zero), 5, 72));
                    live.classList.toggle("charging", t < zero);
                    if (zero > 0) group.classList.toggle("recovering", t < zero);
                    cursor.setAttribute("d", value === null ? "" : "M" + point(t, -8) + "l82 -4v8Z");
                },
                level: function (value) {
                    if (percent === value) return;
                    percent = value;
                    level.setAttribute("d", levelBand(Math.min(100, Math.max(0, value || 0))));
                }
            };
        }
        var glint = reflection(mount.parentNode);
        // The status hook runs after the controller has applied the mode.
        window.G20Gauges.renderLoad = glint.update;
        var reading = document.getElementById("vector-power");
        var primary = reading.querySelector("b"), secondary = reading.querySelector("small");
        var single = mount.querySelector("#single-speed"), previousSpeed;
        var speed = gauge(".velocity", function (value) { return value / 200; });
        var power = gauge(".power", powerPosition);
        // The host already coalesces telemetry into one render per frame.
        return {
            set: function (kmh, kw) {
                speed.draw(kmh);
                if (previousSpeed !== kmh) {
                    // Horizontal ends stay flush with the rail at 0 and 200 km/h.
                    var fraction = Math.max(0, Math.min(1, (kmh || 0) / 200));
                    single.setAttribute("d", fraction ? "M547 611l" + (-408 * fraction) + " " +
                        (-467 * fraction) + "h60L607 611Z" : "");
                    previousSpeed = kmh;
                }
                var value = percent(kw);
                power.draw(value);
                var percentLabel = (value === null ? "--" : Math.round(value)) + "%";
                if (primary.textContent !== percentLabel) primary.textContent = percentLabel;
                var label = (kw === null ? "--" : Math.round(kw)) + " kW";
                if (secondary.textContent !== label) {
                    secondary.textContent = label;
                    reading.classList.toggle("regen", kw < 0);
                }
            },
            setLevels: function (fuel, battery) { speed.level(fuel); power.level(battery); },
            cleanup: function () {
                delete window.G20Gauges.renderLoad;
                glint.cleanup();
            }
        };
    }
    // Offset the same curve used for the right dial, including its rounded tip.
    function selectorSegment(index, compact) {
        var row = compact ? 214 + index * 43 : 258 + index * 41;
        var t = (610 - row) / 466, half = 15 / 466;
        return { x: 1920 - x(t) - 151, y: row, path: rail(t + half, t - half, 151) };
    }
    window.G20Gauges = { selectorSegment: selectorSegment, create: create, percent: percent, appBounds: [240, 90, 1440, 540] };
})();

