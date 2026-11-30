// Impulse CarPlay cluster helper, stage 1: load inside com.ts.carplay and REPORT ONLY.
//
// Loaded by the patched TsCarPlayService (ImpulseClusterHelper.load, right after CarPlayNative loads
// carplay_jni, which pulls in libCarPlayAPI -> libcarplaystack -> libAirPlay_ts as NEEDED libs), so
// the OEM stack is in memory and no CarPlay native API has run yet. This stage changes nothing: it
// finds the import (GOT) slots the later stages will wrap, by symbol name, and writes what it saw.
// Inert unless FLAG exists. Never aborts the host: every failure is reported and ignored.
// Design: docs/architecture/carplay-early-mount-cluster.md.

#define _GNU_SOURCE
#include <android/log.h>
#include <dlfcn.h>
#include <elf.h>
#include <fcntl.h>
#include <link.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define TAG "ImpulseCpCluster"
#define FLAG "/data/local/tmp/impulse-carplay-cluster.enable"
#define STATUS "/data/local/tmp/impulse-carplay-cluster/status.log"
#define STAGE 1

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
        if (n > 0) write(status_fd, line, (size_t)(n < (int)sizeof line ? n : (int)sizeof line - 1));
    }
}

struct target {
    const char* module;   // basename of the library whose import slot this is
    const char* symbol;   // imported symbol
    int found;
};

static struct target targets[] = {
    // Advertisement (stage 2 wraps these: original + alternate screen).
    { "libcarplaystack.so", "AirPlayInfoArrayAddMainScreenDisplay", 0 },
    { "libcarplaystack.so", "AirPlayInfoArrayAddMainScreenDisplayWithViewAreas", 0 },
    { "libcarplaystack.so", "AirPlayReceiverSessionHasFeatureAltScreen", 0 },
    // Screen video (stage 2/3 captures the alternate display's stream, main passes through).
    { "libAirPlay_ts.so", "ScreenStreamCreate", 0 },
    { "libAirPlay_ts.so", "ScreenStreamStart", 0 },
    { "libAirPlay_ts.so", "ScreenStreamStop", 0 },
    { "libAirPlay_ts.so", "ScreenStreamSetAVCC", 0 },
    { "libAirPlay_ts.so", "ScreenStreamProcessData", 0 },
    { "libAirPlay_ts.so", "ScreenStreamSetWidthHeight", 0 },
    { "libAirPlay_ts.so", "ScreenStreamFinalize", 0 },
};
#define TARGET_COUNT (sizeof targets / sizeof targets[0])

static const char* base_name(const char* path) {
    const char* slash = path ? strrchr(path, '/') : NULL;
    return slash ? slash + 1 : (path ? path : "");
}

// Dynamic-section pointers are link-time addresses on bionic; add the load bias when they are below it.
static ElfW(Addr) dyn_ptr(ElfW(Addr) bias, ElfW(Addr) value) {
    return value < bias ? bias + value : value;
}

static void scan_module(struct dl_phdr_info* info) {
    const char* name = base_name(info->dlpi_name);
    int wanted = 0;
    for (size_t i = 0; i < TARGET_COUNT; i++) if (!strcmp(targets[i].module, name)) wanted = 1;
    if (!wanted) return;

    const ElfW(Dyn)* dyn = NULL;
    for (int i = 0; i < info->dlpi_phnum; i++) {
        if (info->dlpi_phdr[i].p_type == PT_DYNAMIC) {
            dyn = (const ElfW(Dyn)*)(info->dlpi_addr + info->dlpi_phdr[i].p_vaddr);
        }
    }
    if (!dyn) { report("module %s base=%p: no PT_DYNAMIC", name, (void*)info->dlpi_addr); return; }

    ElfW(Addr) jmprel = 0, symtab = 0, strtab = 0;
    size_t pltrelsz = 0, strsz = 0;
    for (const ElfW(Dyn)* d = dyn; d->d_tag != DT_NULL; d++) {
        switch (d->d_tag) {
            case DT_JMPREL: jmprel = dyn_ptr(info->dlpi_addr, d->d_un.d_ptr); break;
            case DT_PLTRELSZ: pltrelsz = d->d_un.d_val; break;
            case DT_SYMTAB: symtab = dyn_ptr(info->dlpi_addr, d->d_un.d_ptr); break;
            case DT_STRTAB: strtab = dyn_ptr(info->dlpi_addr, d->d_un.d_ptr); break;
            case DT_STRSZ: strsz = d->d_un.d_val; break;
        }
    }
    if (!jmprel || !pltrelsz || !symtab || !strtab) {
        report("module %s base=%p: incomplete dynamic section", name, (void*)info->dlpi_addr);
        return;
    }
    size_t count = pltrelsz / sizeof(ElfW(Rela));
    report("module %s base=%p jump_slots=%zu", name, (void*)info->dlpi_addr, count);

    const ElfW(Rela)* rela = (const ElfW(Rela)*)jmprel;
    const ElfW(Sym)* syms = (const ElfW(Sym)*)symtab;
    const char* strs = (const char*)strtab;
    for (size_t r = 0; r < count; r++) {
        if (ELF64_R_TYPE(rela[r].r_info) != R_AARCH64_JUMP_SLOT) continue;
        const ElfW(Sym)* sym = &syms[ELF64_R_SYM(rela[r].r_info)];
        if (sym->st_name >= strsz) continue;
        const char* sym_name = strs + sym->st_name;
        for (size_t t = 0; t < TARGET_COUNT; t++) {
            if (strcmp(targets[t].module, name) || strcmp(targets[t].symbol, sym_name)) continue;
            void** slot = (void**)(info->dlpi_addr + rela[r].r_offset);
            Dl_info where;
            memset(&where, 0, sizeof where);
            int resolved = dladdr(*slot, &where);
            report("slot %s!%s got_off=0x%lx value=%p -> %s!%s", name, sym_name,
                (unsigned long)rela[r].r_offset, *slot,
                resolved ? base_name(where.dli_fname) : "?",
                resolved && where.dli_sname ? where.dli_sname : "?");
            targets[t].found = 1;
        }
    }
}

static int on_module(struct dl_phdr_info* info, size_t size, void* data) {
    (void)size; (void)data;
    if (info && info->dlpi_name) scan_module(info);
    return 0;
}

__attribute__((constructor)) static void impulse_cp_cluster_init(void) {
    if (access(FLAG, F_OK) != 0) return;  // inert: no flag, no report, no change
    mkdir("/data/local/tmp/impulse-carplay-cluster", 0777);
    status_fd = open(STATUS, O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC, 0666);
    report("loaded stage=%d uid=%d", STAGE, (int)getuid());

    dl_iterate_phdr(on_module, NULL);
    for (size_t t = 0; t < TARGET_COUNT; t++) {
        if (!targets[t].found) report("missing slot %s!%s", targets[t].module, targets[t].symbol);
    }

    // The alternate-screen advertisement API stage 2 will call.
    void* airplay = dlopen("libAirPlay_ts.so", RTLD_NOW | RTLD_NOLOAD);
    const char* alt[] = { "AirPlayInfoArrayAddAltScreenDisplay",
        "AirPlayInfoArrayAddAltScreenDisplayWithViewAreas", "AirPlayReceiverSessionShowUI",
        "AirPlayReceiverSessionForceKeyFrame" };
    for (size_t i = 0; i < sizeof alt / sizeof alt[0]; i++) {
        void* fn = airplay ? dlsym(airplay, alt[i]) : NULL;
        report("api %s %s", alt[i], fn ? "found" : "missing");
    }
    report("done stage=%d (no slot was changed)", STAGE);
}
