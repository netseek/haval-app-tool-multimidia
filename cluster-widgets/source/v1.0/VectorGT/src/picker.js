// Local views only. Card 0 and climate remain owned by the vehicle.
window.VectorPicker = function (root, select) {
    "use strict";
    var panel = root.querySelector("#vector-picker"), entries = panel.querySelectorAll("strong");
    var stage = "", index = 0, lateral = false, timer, page;
    var speedMode = 0, hint = root.querySelector("#speed-hint"), hintTimer;
    function hideHint() {
        clearTimeout(hintTimer);
        hint.hidden = true;
    }
    function close() {
        clearTimeout(timer);
        stage = "";
        panel.hidden = true;
        root.classList.remove("choosing");
    }
    function render(current, warning) {
        page = current;
        if (stage && (warning || current === "ac")) close();
        var custom = !!current && current !== "ac" && !root.matches(".is-projecting,.card-native");
        var speed = custom && current === "speed";
        if (!speed || warning || stage) hideHint();
        else if (!root.classList.contains("speed-view")) {
            hint.hidden = false;
            hintTimer = setTimeout(hideHint, 4000);
        }
        root.classList.toggle("speed-view", speed);
        root.classList.toggle("speed-clear", speed && speedMode === 1);
        root.classList.toggle("speed-left", speed && speedMode === 2);
        root.classList.toggle("lateral", custom && lateral);
    }
    function show(next, active) {
        hideHint();
        stage = next;
        index = active;
        panel.setAttribute("data-stage", stage);
        panel.hidden = false;
        root.classList.add("choosing");
        var names = stage === "layout" ? ["Normal", "Lateral"] : ["Conteúdo", "Layout"];
        entries.forEach(function (node, i) {
            node.textContent = names[i];
            node.classList.toggle("active", i === index);
        });
        clearTimeout(timer);
        timer = setTimeout(commit, 3000);
    }
    function commit() {
        if (!stage || root.matches(".is-warning,.card-native") ||
                document.documentElement.classList.contains("cluster-disabled")) return close();
        if (stage === "main" && index) return show("layout", lateral ? 1 : 0);
        if (stage === "layout") {
            lateral = !!index;
            render(page, false);
        } else select("content");
        close();
    }
    function key(name, paging) {
        if (!stage && name === "ENTER" && page === "speed" && root.classList.contains("speed-view")) {
            hideHint();
            speedMode = (speedMode + 1) % 3;
            render(page, false);
            return true;
        }
        if (!stage) {
            if (name !== "HOME" && (name !== "BACK" || paging)) return false;
            show("main", 0);
        } else if (name === "BACK") close();
        else if (name === "HOME") { close(); select("oem"); }
        else if (name === "UP" || name === "DOWN") show(stage, 1 - index);
        else if (name === "ENTER") commit();
        return true;
    }
    function reset() {
        close();
        hideHint();
        root.classList.remove("speed-view", "speed-clear", "speed-left", "lateral");
    }
    return { render: render, key: key, close: reset };
};
