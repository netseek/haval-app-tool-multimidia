// Read-only views. The native player and navigation app retain control.
window.VectorContent = (function () {
    "use strict";
    var keys = ["title", "artist", "album", "state", "duration", "position"].map(function (k) { return "app.media." + k; });
    var track = {}, nav, media;
    function set(node, value) {
        if (node.textContent !== value) node.textContent = value;
    }
    function card(parent, id, path) {
        var el = document.createElement("section");
        el.className = "vector-content";
        el.setAttribute("data-page", id);
        el.hidden = true;
        el.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="currentColor" d="' + path + '"/></svg>' +
            '<small></small><strong></strong><p></p><div><i></i></div><em></em>';
        parent.appendChild(el);
        return { status: el.children[1], title: el.children[2], detail: el.children[3],
            bar: el.children[4], caption: el.children[5] };
    }
    function route(data) {
        var active = data.active === true || data.active === "true";
        var km = Number(data.remaining_m) / 1000;
        var remaining = km >= 1 ? km.toFixed(1).replace(".", ",") + " km" :
            km > 0 ? Math.round(km * 1000) + " m" : "";
        var min = Math.ceil(Number(data.remaining_s) / 60);
        var distance = data.distance || (data.distance_m != null && data.distance_m !== "" &&
            isFinite(data.distance_m) ? Math.round(data.distance_m) + " m" : "");
        var time = min > 0 ? (min >= 60 ? Math.floor(min / 60) + " h " : "") + min % 60 + " min" : "";
        set(nav.status, active ? (remaining ? "Restam" : "Em rota") : "Navegação");
        set(nav.title, active ? (remaining || distance || "Em curso") : "Sem rota");
        set(nav.detail, active ? [km > 0 ? distance : "", data.street].filter(Boolean).join(" · ") : "Inicie uma rota no navegador");
        set(nav.caption, active ? [time, data.eta && "Chegada " + data.eta].filter(Boolean).join(" · ") : "");
    }
    function clock(ms) {
        var s = Math.floor(ms / 1000);
        return Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2);
    }
    function update(key, value) {
        if (keys.indexOf(key) < 0) return false;
        track[key.slice(10)] = String(value == null ? "" : value).trim();
        var duration = Number(track.duration), timed = !!track.title && duration > 0 && isFinite(duration);
        var position = timed ? Math.min(duration, Math.max(0, Number(track.position) || 0)) : 0;
        set(media.status, !track.title ? "Mídia" : track.state === "playing" ? "Reproduzindo" : track.state === "paused" ? "Em pausa" : "Mídia");
        set(media.title, track.title || "Sem faixa");
        set(media.detail, track.title ? track.artist || track.album || "" : "");
        media.bar.hidden = !timed;
        if (timed) media.bar.firstChild.style.transform = "scaleX(" + position / duration + ")";
        set(media.caption, timed ? clock(position) + "  /  " + clock(duration) : "");
        return true;
    }
    function mount(parent) {
        nav = card(parent, "navigation", "M32 3L57 59L32 45L7 59ZM32 17V39L46 47Z");
        media = card(parent, "media", "M22 12L54 5V43A10 9 0 1 1 48 35V18L28 23V50A10 9 0 1 1 22 42Z");
        nav.bar.hidden = true;
        route({});
        update(keys[0], "");
    }
    return { mount: mount, keys: keys, route: route, update: update };
})();
