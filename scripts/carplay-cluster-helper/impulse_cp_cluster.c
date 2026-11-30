// Impulse CarPlay cluster helper, stage 2: announce the cluster as CarPlay's alternate screen and
// OBSERVE the stream the phone sends for it. Nothing is rendered yet (stage 3).
//
// Loaded by the patched TsCarPlayService (ImpulseClusterHelper.load, right after CarPlayNative loads
// carplay_jni, which pulls in libCarPlayAPI -> libcarplaystack -> libAirPlay_ts as NEEDED libs), so
// the OEM stack is in memory and no CarPlay native API has run yet.
// Inert unless FLAG exists; FLAG is also the config (key=value lines). stage=1 only reports.
// Design and evidence: docs/architecture/carplay-early-mount-cluster.md.
//
// Two hooks, both pointer swaps, no code patching:
//  1. libcarplaystack's GLOB_DAT slot of _AirPlayHandleServerCopyProperty (the receiver delegate). The
//     wrapper calls the OEM handler, then answers "enabledFeatures" with altScreen (the OEM stack never
//     enables it) and lists the alternate display in "displays" for that same session only. A phone that
//     gets the display without the feature drops the session and retries forever (car, 11-30 20:12), so a
//     refused variant is replaced by the next one and, after the last, nothing is advertised any more.
//  2. libcarplaystack's gVideoCallback table (writable .data). libcarplay_proxy_ts calls every screen
//     stream through it. Streams of type 111 (alternate) are handled here and never reach the OEM
//     decoder, whose finalize tears down global state; type 110 (main) is forwarded unchanged.
//     The OEM initialize is deferred from Create to Start (same thread, back to back), because the
//     stream type is only known at Start.
//
// It never aborts the host: any unexpected layout leaves CarPlay stock and is reported.

#define _GNU_SOURCE
#include <android/log.h>
#include <dlfcn.h>
#include <elf.h>
#include <fcntl.h>
#include <link.h>
#include <pthread.h>
#include <stdarg.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define TAG "ImpulseCpCluster"
#ifndef IMPULSE_DIR
#define IMPULSE_DIR "/data/local/tmp/impulse-carplay-cluster"
#endif
#define FLAG IMPULSE_DIR ".enable"
#define STATUS IMPULSE_DIR "/status.log"
#define CAPTURE IMPULSE_DIR "/alt.h264"

#define STREAM_TYPE_ALT 111u
#define CF_UTF8 0x08000100u

typedef const void* CFRef;

// ---------------------------------------------------------------------------------------------
// Status reporting

static int status_fd = -1;

static long long now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_BOOTTIME, &ts);
    return (long long)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

// One line per fact: "<boot ms> <pid> <text>", to the status file and to logcat (warn: this unit drops
// info-level app logs).
static void report(const char* fmt, ...) {
    char text[512];
    va_list args;
    va_start(args, fmt);
    vsnprintf(text, sizeof text, fmt, args);
    va_end(args);
    __android_log_print(ANDROID_LOG_WARN, TAG, "%s", text);
    if (status_fd >= 0) {
        char line[600];
        int n = snprintf(line, sizeof line, "%lld %d %s\n", now_ms(), (int)getpid(), text);
        if (n > 0) {
            ssize_t ignored = write(status_fd, line, (size_t)(n < (int)sizeof line ? n : (int)sizeof line - 1));
            (void)ignored;
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Config (FLAG file)

static struct {
    long stage, advertise, profile, width_mm, height_mm, fps, show_ui_ms, capture_bytes;
    int initial_url;
    char uuid[64];
    char url[128];
} cfg = { 0, 1, 0, 292, 110, 30, 0, 0, 0, "b0c5e7d2-6f1a-4c39-8e24-91d7a3f05c68", "" };

// What is offered to the phone, in the order tried. A refused variant is never tried again in this process.
static const struct profile { uint32_t width, height; int view_areas; } profiles[] = {
    { 1920, 720, 1 }, { 1920, 720, 0 }, { 1280, 720, 1 }, { 1280, 720, 0 },
};
#define PROFILE_COUNT ((int)(sizeof profiles / sizeof profiles[0]))

static void config_line(char* line) {
    char* eq = strchr(line, '=');
    if (!eq) return;
    *eq = 0;
    char* value = eq + 1;
    value[strcspn(value, "\r\n")] = 0;
    long number = strtol(value, NULL, 10);
    if (!strcmp(line, "stage")) cfg.stage = number;
    else if (!strcmp(line, "advertise")) cfg.advertise = number;
    else if (!strcmp(line, "profile")) cfg.profile = number;
    else if (!strcmp(line, "width_mm")) cfg.width_mm = number;
    else if (!strcmp(line, "height_mm")) cfg.height_mm = number;
    else if (!strcmp(line, "fps")) cfg.fps = number;
    else if (!strcmp(line, "show_ui_ms")) cfg.show_ui_ms = number;
    else if (!strcmp(line, "capture_bytes")) cfg.capture_bytes = number;
    else if (!strcmp(line, "initial_url")) cfg.initial_url = number != 0;
    else if (!strcmp(line, "url")) snprintf(cfg.url, sizeof cfg.url, "%s", value);
    else if (!strcmp(line, "uuid")) snprintf(cfg.uuid, sizeof cfg.uuid, "%s", value);
}

static int config_load(void) {
    FILE* f = fopen(FLAG, "re");
    if (!f) return 0;
    char line[256];
    while (fgets(line, sizeof line, f)) config_line(line);
    fclose(f);
    return cfg.profile >= 0 && cfg.profile < PROFILE_COUNT && cfg.width_mm > 0 && cfg.width_mm < 2000 && cfg.height_mm > 0 && cfg.height_mm < 2000 &&
        cfg.fps >= 1 && cfg.fps <= 60 && cfg.uuid[0];
}

// ---------------------------------------------------------------------------------------------
// OEM API (resolved by name; every one is required)

// One entry of the display's viewAreas/safeAreas (20 bytes, read by AirPlayInfoArrayAddScreenDisplayWithViewAreas).
struct view_area { uint32_t height, width, x, y; uint8_t transition; };

static struct {
    CFRef (*string_create)(CFRef, const char*, uint32_t);
    uint8_t (*string_get)(CFRef, char*, long, uint32_t);
    unsigned long (*type_id)(CFRef);
    unsigned long (*array_type)(void);
    unsigned long (*string_type)(void);
    void* (*array_create)(CFRef, long, const void*);
    void (*array_append)(void*, CFRef);
    long (*array_count)(CFRef);
    CFRef (*array_get)(CFRef, long);
    CFRef (*retain)(CFRef);
    void (*release)(CFRef);
    CFRef (*dict_get)(CFRef, CFRef);
    unsigned long (*dict_type)(void);
    const void* array_callbacks;
    int32_t (*add_alt_areas)(void**, CFRef, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t initial_area,
        uint32_t adjacent_count, const uint32_t* adjacent, uint32_t area_count, const struct view_area* areas,
        const struct view_area* safe_areas, const uint8_t*, const uint8_t*, uint32_t, CFRef);
    int32_t (*add_alt)(void**, CFRef, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, const uint8_t*,
        const uint8_t*, uint32_t, CFRef);
    uint8_t (*has_alt)(CFRef);
    uint8_t (*has_areas)(CFRef);
    uint8_t (*has_siri)(CFRef);
    uint8_t (*has_context)(CFRef);
    long (*copy_alt_urls)(CFRef, CFRef*);
    int32_t (*show_ui)(CFRef, CFRef, CFRef, void*, void*);
    const uint8_t* supports_alt;   // gSupportsAltScreen
    void* const* session;          // gAirPlaySession
} oem;

static CFRef cf_uuid, cf_url, cf_alt_screen, cf_view_areas, cf_features, cf_alt_urls;

static int oem_resolve(void* stack, void* airplay, void* core) {
    struct { void** out; void* lib; const char* name; } need[] = {
        { (void**)&oem.string_create, core, "CFStringCreateWithCString" },
        { (void**)&oem.string_get, core, "CFStringGetCString" },
        { (void**)&oem.type_id, core, "CFGetTypeID" },
        { (void**)&oem.array_type, core, "CFArrayGetTypeID" },
        { (void**)&oem.string_type, core, "CFStringGetTypeID" },
        { (void**)&oem.array_create, core, "CFArrayCreateMutable" },
        { (void**)&oem.array_append, core, "CFArrayAppendValue" },
        { (void**)&oem.array_count, core, "CFArrayGetCount" },
        { (void**)&oem.array_get, core, "CFArrayGetValueAtIndex" },
        { (void**)&oem.retain, core, "CFRetain" },
        { (void**)&oem.release, core, "CFRelease" },
        { (void**)&oem.dict_get, core, "CFDictionaryGetValue" },
        { (void**)&oem.dict_type, core, "CFDictionaryGetTypeID" },
        { (void**)&oem.array_callbacks, core, "kCFLArrayCallBacksCFLTypes" },
        { (void**)&oem.add_alt, airplay, "AirPlayInfoArrayAddAltScreenDisplay" },
        { (void**)&oem.add_alt_areas, airplay, "AirPlayInfoArrayAddAltScreenDisplayWithViewAreas" },
        { (void**)&oem.has_areas, airplay, "AirPlayReceiverSessionHasFeatureViewAreas" },
        { (void**)&oem.has_siri, airplay, "AirPlayReceiverSessionHasFeatureEnhancedSiri" },
        { (void**)&oem.has_context, airplay, "AirPlayReceiverSessionHasFeatureUIContext" },
        { (void**)&oem.has_alt, airplay, "AirPlayReceiverSessionHasFeatureAltScreen" },
        { (void**)&oem.copy_alt_urls, airplay, "AirPlayReceiverSessionCopyAltScreenURLs" },
        { (void**)&oem.show_ui, airplay, "AirPlayReceiverSessionShowUI" },
        { (void**)&oem.supports_alt, stack, "gSupportsAltScreen" },
        { (void**)&oem.session, stack, "gAirPlaySession" },
    };
    int ok = 1;
    for (size_t i = 0; i < sizeof need / sizeof need[0]; i++) {
        *need[i].out = need[i].lib ? dlsym(need[i].lib, need[i].name) : NULL;
        if (!*need[i].out) { report("api missing %s", need[i].name); ok = 0; }
    }
    return ok;
}

// ---------------------------------------------------------------------------------------------
// Hook 1: receiver properties

typedef CFRef (*copy_property_fn)(void*, CFRef, CFRef, int32_t*, void*);
static copy_property_fn oem_copy_property;

static pthread_mutex_t offer_lock = PTHREAD_MUTEX_INITIALIZER;
static struct {
    int profile;             // current variant; PROFILE_COUNT = every variant refused, advertise nothing
    int listed;              // the display was listed and no main screen has started since
    int short_sessions;      // consecutive sessions whose main screen stopped quickly
    long long enabled_ms;    // when this session's enabledFeatures got altScreen (0 = not in this session)
    long long main_start_ms;
} offer;

static void offer_refused_locked(const char* why) {
    report("variant %d refused (%s)%s", offer.profile, why,
        offer.profile + 1 < PROFILE_COUNT ? ", next one" : ", nothing left: CarPlay is stock from now on");
    offer.profile++;
    offer.listed = 0;
    offer.short_sessions = 0;
}

static void cf_describe(CFRef value, char* out, size_t size) {
    out[0] = 0;
    if (!value) { snprintf(out, size, "none"); return; }
    if (oem.type_id(value) == oem.string_type()) { oem.string_get(value, out, (long)size, CF_UTF8); return; }
    if (oem.type_id(value) == oem.array_type()) {
        long count = oem.array_count(value);
        size_t used = 0;
        for (long i = 0; i < count && i < 24 && used + 2 < size; i++) {
            CFRef item = oem.array_get(value, i);
            char text[120] = "?";
            if (item && oem.type_id(item) == oem.string_type()) oem.string_get(item, text, sizeof text, CF_UTF8);
            int n = snprintf(out + used, size - used, "%s%s", i ? "," : "", text);
            if (n < 0) break;
            used += (size_t)n;
        }
        if (!count) snprintf(out, size, "[]");
        return;
    }
    if (oem.type_id(value) == oem.dict_type()) {
        snprintf(out, size, "dict viewAreas=%d altScreen=%d", !!oem.dict_get(value, cf_view_areas),
            !!oem.dict_get(value, cf_alt_screen));
        return;
    }
    snprintf(out, size, "type %lu", oem.type_id(value));
}

static CFRef on_enabled_features(CFRef value, int32_t* err) {
    char text[200];
    cf_describe(value, text, sizeof text);
    CFRef session = *oem.session;
    pthread_mutex_lock(&offer_lock);
    if (offer.listed) offer_refused_locked("no main screen after the display was listed");
    int profile = offer.profile;
    int add = cfg.advertise && profile < PROFILE_COUNT;
    offer.enabled_ms = add ? now_ms() : 0;
    pthread_mutex_unlock(&offer_lock);
    report("enabledFeatures: oem=[%s] phone areas=%d siri=%d alt=%d context=%d, variant %d%s", text,
        session ? oem.has_areas(session) : -1, session ? oem.has_siri(session) : -1,
        session ? oem.has_alt(session) : -1, session ? oem.has_context(session) : -1, profile,
        add ? "" : " (nothing added)");
    if (!add) return value;
    if (!value) {
        value = oem.array_create(NULL, 0, oem.array_callbacks);
        if (!value) return NULL;
        if (err) *err = 0;
    } else if (oem.type_id(value) != oem.array_type()) {
        return value;
    }
    oem.array_append((void*)value, cf_alt_screen);
    if (profiles[profile].view_areas && !strstr(text, "viewAreas")) oem.array_append((void*)value, cf_view_areas);
    cf_describe(value, text, sizeof text);
    report("enabledFeatures: answered [%s]", text);
    return value;
}

static void on_displays(CFRef value) {
    if (!value || oem.type_id(value) != oem.array_type()) {
        report("displays: OEM returned %s, not touched", value ? "a non-array" : "nothing");
        return;
    }
    long long now = now_ms();
    pthread_mutex_lock(&offer_lock);
    int profile = offer.profile;
    int add = profile < PROFILE_COUNT && offer.enabled_ms && now - offer.enabled_ms < 10000;
    if (add) offer.listed = 1;
    pthread_mutex_unlock(&offer_lock);
    long before = oem.array_count(value);
    if (!add) { report("displays: count=%ld, not added (feature not enabled in this session)", before); return; }

    // The OEM handler builds this array on every call, so appending to it changes no shared state.
    const struct profile* p = &profiles[profile];
    void* array = (void*)value;
    CFRef url = cfg.initial_url ? cf_url : NULL;
    int32_t rc;
    if (p->view_areas) {
        const struct view_area area = { p->height, p->width, 0, 0, 0 };
        const uint32_t adjacent = 0;
        rc = oem.add_alt_areas(&array, cf_uuid, (uint32_t)cfg.fps, p->width, p->height, (uint32_t)cfg.width_mm,
            (uint32_t)cfg.height_mm, 0, 0, &adjacent, 1, &area, &area, NULL, NULL, 0, url);
    } else {
        rc = oem.add_alt(&array, cf_uuid, (uint32_t)cfg.fps, p->width, p->height, (uint32_t)cfg.width_mm,
            (uint32_t)cfg.height_mm, NULL, NULL, 0, url);
    }
    report("displays: variant %d rc=%d count=%ld->%ld %ux%u areas=%d", profile, rc, before, oem.array_count(value),
        p->width, p->height, p->view_areas);
}

static CFRef hooked_copy_property(void* server, CFRef property, CFRef qualifier, int32_t* err, void* ctx) {
    CFRef value = oem_copy_property(server, property, qualifier, err, ctx);
    char name[32];
    if (!property || !oem.string_get(property, name, sizeof name, CF_UTF8)) return value;
    if (!strcmp(name, "displays")) on_displays(value);
    else if (!strcmp(name, "enabledFeatures")) value = on_enabled_features(value, err);
    return value;
}

// Read-only: logs what the phone declares in its requests (SETUP features, /info URLs).
typedef CFRef (*plist_fn)(const void*, size_t, int32_t*, void*);
static plist_fn oem_plist;

static CFRef hooked_plist(const void* data, size_t size, int32_t* err, void* extra) {
    CFRef value = oem_plist(data, size, err, extra);
    if (value && oem.type_id(value) == oem.dict_type()) {
        const struct { CFRef key; const char* name; } wanted[] = { { cf_features, "features" }, { cf_alt_urls, "altScreenURLs" } };
        for (size_t i = 0; i < sizeof wanted / sizeof wanted[0]; i++) {
            CFRef item = oem.dict_get(value, wanted[i].key);
            char text[400];
            if (!item) continue;
            cf_describe(item, text, sizeof text);
            report("phone %s: [%s]", wanted[i].name, text);
        }
    }
    return value;
}

// ---------------------------------------------------------------------------------------------
// Hook 2: screen streams

struct video_callbacks {
    int32_t (*initialize)(void*);
    void (*finalize)(void*);
    void (*set_width_height)(const void*, uint32_t, uint32_t);
    int32_t (*start)(void*, uint32_t, CFRef);
    void (*stop)(void*);
    int32_t (*set_avcc)(const void*, const uint8_t*, size_t);
    int32_t (*process_data)(void*, const uint8_t*, size_t, uint64_t, CFRef, void (*)(void*), void*);
};
static struct video_callbacks oem_video;

enum { KIND_NONE, KIND_PENDING, KIND_MAIN, KIND_ALT };
struct stream { const void* ref; int kind; };
static struct stream streams[8];
static pthread_mutex_t streams_lock = PTHREAD_MUTEX_INITIALIZER;

static int stream_kind(const void* ref) {
    int kind = KIND_NONE;
    pthread_mutex_lock(&streams_lock);
    for (size_t i = 0; i < sizeof streams / sizeof streams[0]; i++)
        if (streams[i].ref == ref) kind = streams[i].kind;
    pthread_mutex_unlock(&streams_lock);
    return kind;
}

// Sets or adds the entry; KIND_NONE removes it. Returns 0 when the table is full.
static int stream_set(const void* ref, int kind) {
    int done = kind == KIND_NONE;
    struct stream* empty = NULL;
    pthread_mutex_lock(&streams_lock);
    for (size_t i = 0; i < sizeof streams / sizeof streams[0]; i++) {
        if (streams[i].ref == ref) {
            streams[i].kind = kind;
            if (kind == KIND_NONE) streams[i].ref = NULL;
            done = 1;
            empty = NULL;
            break;
        }
        if (!streams[i].ref && !empty) empty = &streams[i];
    }
    if (!done && empty) { empty->ref = ref; empty->kind = kind; done = 1; }
    pthread_mutex_unlock(&streams_lock);
    return done;
}

// The alternate stream: one at a time, its data callbacks run on its own screen thread.
static struct {
    atomic_int active;
    uint64_t frames, bytes;
    long long started_ms, window_ms;
    uint64_t window_frames, window_bytes;
    int nal_length;
    int capture_fd;
    long captured;
} alt = { .capture_fd = -1 };

static void capture_write(const uint8_t* data, size_t size) {
    if (alt.capture_fd < 0) return;
    if (alt.captured + (long)size > cfg.capture_bytes || write(alt.capture_fd, data, size) != (ssize_t)size) {
        close(alt.capture_fd);
        alt.capture_fd = -1;
        report("alt capture closed after %ld bytes", alt.captured);
        return;
    }
    alt.captured += (long)size;
}

static void capture_nal(const uint8_t* nal, size_t size) {
    static const uint8_t start_code[4] = { 0, 0, 0, 1 };
    capture_write(start_code, sizeof start_code);
    capture_write(nal, size);
}

static void report_hex(const char* what, const uint8_t* data, size_t size) {
    char hex[3 * 40 + 1];
    size_t n = size < 40 ? size : 40;
    for (size_t i = 0; i < n; i++) snprintf(hex + 3 * i, 4, "%02x ", data[i]);
    hex[n ? 3 * n - 1 : 0] = 0;
    report("%s size=%zu %s", what, size, hex);
}

// Writes the avcC's SPS and PPS to the capture and reads the NAL length size.
static void alt_avcc(const uint8_t* data, size_t size) {
    report_hex("alt avcc", data, size);
    if (size < 7) return;
    alt.nal_length = (data[4] & 3) + 1;
    size_t pos = 6;
    for (int set = 0; set < 2; set++) {
        int count = set == 0 ? data[5] & 0x1f : (pos < size ? data[pos++] : 0);
        for (int i = 0; i < count && pos + 2 <= size; i++) {
            size_t length = (size_t)data[pos] << 8 | data[pos + 1];
            pos += 2;
            if (pos + length > size) return;
            capture_nal(data + pos, length);
            pos += length;
        }
    }
}

static void alt_data(const uint8_t* data, size_t size, uint64_t ticks) {
    alt.frames++;
    alt.bytes += size;
    alt.window_frames++;
    alt.window_bytes += size;
    if (alt.frames <= 3) {
        report("alt frame %llu ticks=%llu", (unsigned long long)alt.frames, (unsigned long long)ticks);
        report_hex("alt data", data, size);
    }
    if (alt.capture_fd >= 0 && alt.nal_length >= 1 && alt.nal_length <= 4) {
        size_t pos = 0;
        while (pos + (size_t)alt.nal_length <= size) {
            size_t length = 0;
            for (int i = 0; i < alt.nal_length; i++) length = length << 8 | data[pos++];
            if (length == 0 || length > size - pos) break;
            capture_nal(data + pos, length);
            pos += length;
        }
    }
    long long now = now_ms();
    if (now - alt.window_ms >= 10000) {
        report("alt stats frames=%llu bytes=%llu fps=%.1f kbps=%llu", (unsigned long long)alt.frames,
            (unsigned long long)alt.bytes, alt.window_frames * 1000.0 / (double)(now - alt.window_ms),
            (unsigned long long)(alt.window_bytes * 8 / (uint64_t)(now - alt.window_ms)));
        alt.window_ms = now;
        alt.window_frames = alt.window_bytes = 0;
    }
}

static void report_phone_urls(CFRef session) {
    CFRef urls = NULL;
    long count = oem.copy_alt_urls(session, &urls);
    report("phone alt_feature=%d alt_urls=%ld", oem.has_alt(session), count);
    if (!urls) return;
    for (long i = 0; i < count && i < 12; i++) {
        CFRef item = oem.array_get(urls, i);
        char text[160];
        if (item && oem.type_id(item) == oem.string_type() && oem.string_get(item, text, sizeof text, CF_UTF8))
            report("phone alt_url %s", text);
    }
    oem.release(urls);
}

// After the main screen starts: report what the phone supports and, when configured, ask it to show
// the map on the alternate display if it has not started that stream by itself.
static atomic_int prompt_generation;

static void* prompt_thread(void* arg) {
    int generation = (int)(intptr_t)arg;
    for (int attempt = 1; attempt <= 3; attempt++) {
        usleep((useconds_t)cfg.show_ui_ms * 1000);
        CFRef session = *oem.session;
        if (atomic_load(&prompt_generation) != generation || !session) return NULL;
        oem.retain(session);
        if (attempt == 1) report_phone_urls(session);
        if (!atomic_load(&alt.active) && cf_url && offer.enabled_ms) {
            int32_t rc = oem.show_ui(session, cf_uuid, cf_url, NULL, NULL);
            report("showUI attempt=%d url=%s rc=%d", attempt, cfg.url, rc);
        }
        oem.release(session);
        if (atomic_load(&alt.active)) return NULL;
    }
    return NULL;
}

static int32_t hooked_initialize(void* stream) {
    if (stream_set(stream, KIND_PENDING)) return 0;  // OEM initialize runs at Start, when the type is known
    report("stream table full, OEM initialize now");
    return oem_video.initialize(stream);
}

static int32_t hooked_start(void* stream, uint32_t type, CFRef uuid) {
    char text[64] = "?";
    if (uuid && oem.type_id(uuid) == oem.string_type()) oem.string_get(uuid, text, sizeof text, CF_UTF8);
    report("stream start ref=%p type=%u uuid=%s", stream, type, text);
    if (type == STREAM_TYPE_ALT) {
        if (!stream_set(stream, KIND_ALT)) return -6705;
        alt.frames = alt.bytes = alt.window_frames = alt.window_bytes = 0;
        alt.started_ms = alt.window_ms = now_ms();
        alt.nal_length = 4;
        if (cfg.capture_bytes > 0 && alt.capture_fd < 0) {
            alt.capture_fd = open(CAPTURE, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
            alt.captured = 0;
        }
        atomic_store(&alt.active, 1);
        return 0;
    }
    if (stream_kind(stream) == KIND_PENDING) {
        int32_t rc = oem_video.initialize(stream);
        if (rc) {
            // Never initialized in the OEM layer: keep it pending so stop and finalize stay away from it.
            report("OEM initialize rc=%d", rc);
            return rc;
        }
        stream_set(stream, KIND_MAIN);
    }
    int32_t rc = oem_video.start(stream, type, uuid);
    pthread_mutex_lock(&offer_lock);
    if (offer.listed) report("variant %d: main screen started, session accepted", offer.profile);
    offer.listed = 0;
    offer.main_start_ms = offer.enabled_ms ? now_ms() : 0;
    pthread_mutex_unlock(&offer_lock);
    if (cfg.show_ui_ms > 0 && offer.enabled_ms) {
        int generation = atomic_fetch_add(&prompt_generation, 1) + 1;
        pthread_t thread;
        if (!pthread_create(&thread, NULL, prompt_thread, (void*)(intptr_t)generation)) pthread_detach(thread);
    }
    return rc;
}

static void hooked_set_width_height(const void* stream, uint32_t width, uint32_t height) {
    int kind = stream_kind(stream);
    if (kind == KIND_ALT) report("alt size %ux%u", width, height);
    else if (kind != KIND_PENDING) oem_video.set_width_height(stream, width, height);
}

static void hooked_stop(void* stream) {
    int kind = stream_kind(stream);
    if (kind == KIND_ALT) {
        atomic_store(&alt.active, 0);
        report("alt stop frames=%llu bytes=%llu after_ms=%lld", (unsigned long long)alt.frames,
            (unsigned long long)alt.bytes, now_ms() - alt.started_ms);
    } else if (kind != KIND_PENDING) {
        pthread_mutex_lock(&offer_lock);
        long long lived = offer.main_start_ms ? now_ms() - offer.main_start_ms : -1;
        offer.main_start_ms = 0;
        if (lived >= 0 && lived < 15000) {
            if (++offer.short_sessions >= 2) offer_refused_locked("two short sessions");
        } else if (lived >= 0) {
            offer.short_sessions = 0;
        }
        pthread_mutex_unlock(&offer_lock);
        report("main stop ref=%p after_ms=%lld", stream, lived);
        oem_video.stop(stream);
    }
}

static int32_t hooked_set_avcc(const void* stream, const uint8_t* data, size_t size) {
    int kind = stream_kind(stream);
    if (kind == KIND_ALT) { alt_avcc(data, size); return 0; }
    return kind == KIND_PENDING ? 0 : oem_video.set_avcc(stream, data, size);
}

static int32_t hooked_process_data(void* stream, const uint8_t* data, size_t size, uint64_t ticks, CFRef options,
        void (*completion)(void*), void* ctx) {
    int kind = stream_kind(stream);
    if (kind == KIND_ALT) {
        alt_data(data, size, ticks);
        if (completion) completion(ctx);  // libAirPlay_ts passes NULL today
        return 0;
    }
    return kind == KIND_PENDING ? 0 : oem_video.process_data(stream, data, size, ticks, options, completion, ctx);
}

static void hooked_finalize(void* stream) {
    int kind = stream_kind(stream);
    stream_set(stream, KIND_NONE);
    if (kind == KIND_ALT) {
        atomic_store(&alt.active, 0);
        report("alt finalize ref=%p", stream);
    } else if (kind != KIND_PENDING) {
        oem_video.finalize(stream);
    }
}

// ---------------------------------------------------------------------------------------------
// Installation

static const char* base_name(const char* path) {
    const char* slash = path ? strrchr(path, '/') : NULL;
    return slash ? slash + 1 : (path ? path : "");
}

static int in_module(const void* address, const char* module) {
    Dl_info where;
    memset(&where, 0, sizeof where);
    return address && dladdr(address, &where) && !strcmp(base_name(where.dli_fname), module);
}

struct slot_search { const char* module; const char* symbol; unsigned type; void** slot; };

// Finds a symbol's GLOB_DAT (DT_RELA) or JUMP_SLOT (DT_JMPREL) slot in one module. Dynamic-section pointers
// may be link-time addresses; add the load bias when they are below it.
static int find_slot(struct dl_phdr_info* info, size_t size, void* data) {
    (void)size;
    struct slot_search* want = data;
    if (!info || !info->dlpi_name || strcmp(base_name(info->dlpi_name), want->module)) return 0;
    const ElfW(Dyn)* dyn = NULL;
    for (int i = 0; i < info->dlpi_phnum; i++)
        if (info->dlpi_phdr[i].p_type == PT_DYNAMIC) dyn = (const void*)(info->dlpi_addr + info->dlpi_phdr[i].p_vaddr);
    ElfW(Addr) rela = 0, symtab = 0, strtab = 0;
    size_t relasz = 0, strsz = 0;
    for (const ElfW(Dyn)* d = dyn; d && d->d_tag != DT_NULL; d++) {
        ElfW(Addr) p = d->d_un.d_ptr < info->dlpi_addr ? info->dlpi_addr + d->d_un.d_ptr : d->d_un.d_ptr;
        switch (d->d_tag) {
            case DT_RELA: if (want->type == R_AARCH64_GLOB_DAT) rela = p; break;
            case DT_RELASZ: if (want->type == R_AARCH64_GLOB_DAT) relasz = d->d_un.d_val; break;
            case DT_JMPREL: if (want->type == R_AARCH64_JUMP_SLOT) rela = p; break;
            case DT_PLTRELSZ: if (want->type == R_AARCH64_JUMP_SLOT) relasz = d->d_un.d_val; break;
            case DT_SYMTAB: symtab = p; break;
            case DT_STRTAB: strtab = p; break;
            case DT_STRSZ: strsz = d->d_un.d_val; break;
        }
    }
    if (!rela || !relasz || !symtab || !strtab) return 1;
    const ElfW(Rela)* r = (const ElfW(Rela)*)rela;
    const ElfW(Sym)* syms = (const ElfW(Sym)*)symtab;
    for (size_t i = 0; i < relasz / sizeof *r; i++) {
        if (ELF64_R_TYPE(r[i].r_info) != want->type) continue;
        const ElfW(Sym)* sym = &syms[ELF64_R_SYM(r[i].r_info)];
        if (sym->st_name < strsz && !strcmp((const char*)strtab + sym->st_name, want->symbol))
            want->slot = (void**)(info->dlpi_addr + r[i].r_offset);
    }
    return 1;
}

// The slot lies in GNU_RELRO (read-only after relocation): open its page, store, close it again.
static int relro_store(void** slot, void* value) {
    uintptr_t page_size = (uintptr_t)sysconf(_SC_PAGESIZE);
    void* page = (void*)((uintptr_t)slot & ~(page_size - 1));
    if (mprotect(page, page_size, PROT_READ | PROT_WRITE)) return 0;
    __atomic_store_n(slot, value, __ATOMIC_RELEASE);
    mprotect(page, page_size, PROT_READ);
    return 1;
}

static void install(void) {
    void* stack = dlopen("libcarplaystack.so", RTLD_NOW | RTLD_NOLOAD);
    void* airplay = dlopen("libAirPlay_ts.so", RTLD_NOW | RTLD_NOLOAD);
    void* core = dlopen("libCoreUtils_ts.so", RTLD_NOW | RTLD_NOLOAD);
    if (!stack || !airplay || !core) {
        report("OEM libs not loaded stack=%d airplay=%d core=%d", !!stack, !!airplay, !!core);
        return;
    }
    if (!oem_resolve(stack, airplay, core)) return;

    // Verify everything before changing anything.
    struct slot_search search = { "libcarplaystack.so", "_AirPlayHandleServerCopyProperty", R_AARCH64_GLOB_DAT, NULL };
    dl_iterate_phdr(find_slot, &search);
    void* handler = dlsym(stack, "_AirPlayHandleServerCopyProperty");
    if (!search.slot || !handler || *search.slot != handler) {
        report("property handler slot=%p value=%p expected=%p", (void*)search.slot,
            search.slot ? *search.slot : NULL, handler);
        return;
    }
    struct video_callbacks* table = dlsym(stack, "gVideoCallback");
    if (!table) { report("gVideoCallback missing"); return; }
    void** entries = (void**)table;
    for (size_t i = 0; i < sizeof *table / sizeof(void*); i++) {
        if (!in_module(entries[i], "libcarplaystack.so")) {
            report("gVideoCallback[%zu]=%p is not an OEM function", i, entries[i]);
            return;
        }
    }
    report("verified handler_slot=%p handler=%p video_table=%p", (void*)search.slot, handler, (void*)table);
    if (cfg.stage < 2) { report("done stage=%ld (nothing was changed)", cfg.stage); return; }

    cf_uuid = oem.string_create(NULL, cfg.uuid, CF_UTF8);
    cf_alt_screen = oem.string_create(NULL, "altScreen", CF_UTF8);
    cf_url = cfg.url[0] ? oem.string_create(NULL, cfg.url, CF_UTF8) : NULL;
    cf_view_areas = oem.string_create(NULL, "viewAreas", CF_UTF8);
    cf_features = oem.string_create(NULL, "features", CF_UTF8);
    cf_alt_urls = oem.string_create(NULL, "altScreenURLs", CF_UTF8);
    offer.profile = (int)cfg.profile;
    if (!cf_uuid || !cf_alt_screen || !cf_view_areas || !cf_features || !cf_alt_urls || (cfg.url[0] && !cf_url)) { report("string creation failed"); return; }

    // Streams first: an advertised display must never reach the OEM decoder.
    oem_video = *table;
    const struct video_callbacks hooks = { hooked_initialize, hooked_finalize, hooked_set_width_height, hooked_start,
        hooked_stop, hooked_set_avcc, hooked_process_data };
    void* const* hook_entries = (void* const*)&hooks;
    for (size_t i = 0; i < sizeof hooks / sizeof(void*); i++)
        __atomic_store_n(&entries[i], hook_entries[i], __ATOMIC_RELEASE);
    oem_copy_property = (copy_property_fn)handler;
    if (!relro_store(search.slot, (void*)hooked_copy_property)) {
        void* const* stock = (void* const*)&oem_video;
        for (size_t i = 0; i < sizeof oem_video / sizeof(void*); i++)
            __atomic_store_n(&entries[i], stock[i], __ATOMIC_RELEASE);
        report("property slot not writable, streams restored: CarPlay is stock");
        return;
    }
    struct slot_search plist = { "libAirPlay_ts.so", "CFBinaryPlistV0CreateWithData", R_AARCH64_JUMP_SLOT, NULL };
    dl_iterate_phdr(find_slot, &plist);
    void* parser = dlsym(core, "CFBinaryPlistV0CreateWithData");
    int logs = 0;
    if (plist.slot && parser && *plist.slot == parser) {
        oem_plist = (plist_fn)parser;
        logs = relro_store(plist.slot, (void*)hooked_plist);
    }
    report("installed stage=%ld advertise=%ld variant=%ld %ldx%ldmm fps=%ld uuid=%s url=%s initial_url=%d "
        "show_ui_ms=%ld capture=%ld request_log=%d", cfg.stage, cfg.advertise, cfg.profile, cfg.width_mm,
        cfg.height_mm, cfg.fps, cfg.uuid, cfg.url, cfg.initial_url, cfg.show_ui_ms, cfg.capture_bytes, logs);
}

__attribute__((constructor)) static void impulse_cp_cluster_init(void) {
    if (access(FLAG, F_OK) != 0) return;  // inert: no flag, no report, no change
    mkdir(IMPULSE_DIR, 0777);
    status_fd = open(STATUS, O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC, 0666);
    int valid = config_load();
    report("loaded stage=%ld uid=%d config=%s", cfg.stage, (int)getuid(), valid ? "ok" : "invalid");
    if (valid) install();
}
