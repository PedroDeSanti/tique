"""fit3emu.py: run the Galaxy Fit3 firmware (R390XXU0AZA3) watch-face renderer in Unicorn and grab the 256x402 RGB565 framebuffer.

The real firmware code does everything that matters: the language-pack fonts, the compiled fonts, the face's style parser,
the per-widget constructors (17-slot dispatch at 0x2c2dfae4), image decoding and LVGL's software renderer. Python only
stands in for the OS: a file system that serves the unpacked face, the tick, the heaps, and the watch-face manager's
"which face/style is current" record."""
import calendar, io, os, struct, sys, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fw_emu import FwEmu, code_addresses

HERE = os.path.dirname(os.path.abspath(__file__))
FW_DIR = os.environ.get("FIT3_FW_DIR", os.path.join(HERE, "..", "..", "..", "firmware"))
W, H = 256, 402
DEFAULTS = dict(time="10:08", date="2023-12-28", hr=89, steps=3457, battery=75)
"""the vendor preview values: what emu-render, scene.py and goldens.py show unless told otherwise"""

DATA_LMA, DATA_VMA, DATA_END = 0x2c3a03a4, 0x200e7688, 0x200fe2dc
""".data: the reset handler at image+0x10 copies [DATA_LMA ..) to [DATA_VMA, DATA_END) (literals at image+0x58)"""
IMAGE_BASE = 0x2c080000
PSRAM, PSRAM_SIZE = 0x3c000000, 0x1000000
"""pointers into PSRAM live in .data, so it has to be mapped"""
WATCH_HEAP, WATCH_HEAP_END = 0x20600000, 0x207c0000
"""the app and watch-face heaps: a second bump area, above fw_emu's own"""
ROM_OS_MUTEX_NEW, ROM_MEMSET, ROM_MEMCPY = 0x2d404c, 0x2c2b6c, 0x2c2980
"""mask-ROM entry points; memset and memcpy are reached through thunks at 0x2c2bd8f8 and 0x2c2be678/0x2c2bd9e8"""
LV_FS_RES_NOT_EX = 2
DISP_DRV_FLAGS, DISP_DRV_FULL_REFRESH = 0x1c, 1
"""lv_disp_drv_t: the bit field byte holding full_refresh"""

A = dict(
    lv_init=0x2c27cb30, obj_create=0x2c27cb84, draw_buf_init=0x2c2892ec, drv_init=0x2c289298, drv_register=0x2c289308,
    scr_load=0x2c275b16, set_bg_color=0x2c27d53c, clear_flag=0x2c27cc5c, set_border_side=0x2c27d5b8, set_scrollbar_mode=0x2c27b5c8, invalidate=0x2c2782a8, timer_handler=0x2c28a46c, tick_get=0x2c288ef4,
    open=0x2c142cdc, close=0x2c142c24, read=0x2c142dcc, lseek=0x2c1430c4, fsize=0x2c143144, unlink=0x2c1430a4,
    lvfs_open=0x2c28c544, lvfs_read=0x2c28c274, lvfs_seek=0x2c28c424, lvfs_close=0x2c28c234,
    unzip=0x2c14b0a8, lang_load=0x2c213188, lang_byte=0x200fafe0,
    app_malloc=0x2c0eb00c, app_free=0x2c0eb018, wf_free=0x2c1020dc, wf_alloc=0x2c1020e4,
    heap_alloc=0x2c2bdc28, heap_free=0x2c2bd578, heap_realloc=0x2c2be288,
    kv_read=0x2c0ea3c8, kv_write=0x2c0ea438,
    fonts_init=0x2c1006b0, font_for_style=0x2c103d78, style_fonts=0x2010b358,
    rtc_local=0x2c0cb8f4, to_calendar=0x2c0cbbbc,
    face_data=0x2010b190, time_refresh=0x2c1028e8, broadcast=0x2c1084ec,
    wf_render=0x2c10864c, wf_table=0x2010a608,
    theme_default_init=0x2c222878, disp_set_theme=0x2c275b82, image_decoders_init=0x2c26a384,
)
"""firmware addresses. open..unlink are the POSIX-like file API of the watch-face code; lvfs_* the lv_fs P: drive that
lv_font_load and language.res go through. Signatures: heap_alloc(heap id, size), heap_free(heap id, ptr),
heap_realloc(heap id, ptr, size); kv_read/kv_write(offset, buf, len, flags) on the settings store; broadcast(event),
where event 26 makes every widget re-read its source."""


def unpack(container: bytes) -> dict:
    """oppo container -> {basename: bytes} (header 32 B, directory records of 74 B: path[64], offset, size, crc16)"""
    assert container[:4] == b"oppo", "not a Fit3 face container"
    n = struct.unpack_from("<I", container, 12)[0]; out = {}
    for i in range(n):
        d = 32 + 74 * i
        path = container[d:d + 64].split(b"\0")[0].decode(); off, size = struct.unpack_from("<II", container, d + 64)
        out[os.path.basename(path)] = container[off:off + size]
    return out


def _from_package(name):
    from fwpkg import component
    pkg = os.path.join(FW_DIR, "stock-aza3.bin")
    if not os.path.isfile(pkg): raise SystemExit("missing %s: run setup.sh (downloads the stock R390XXU0AZA3 package)" % pkg)
    return component(pkg, name)


def main_image():
    p = os.path.join(FW_DIR, "main-aza3.bin")
    if not os.path.isfile(p): open(p, "wb").write(_from_package("/user/ota/app/best1502x_b319_user.bin"))
    return p


def language_pack(lang="en"):
    """the language pack from the OTA package (a ZIP inside the package), as the watch unzips it to /user/language.res"""
    p = os.path.join(FW_DIR, "language_%s.res" % lang)
    if not os.path.isfile(p):
        z = zipfile.ZipFile(io.BytesIO(_from_package("/nand/system/font/language_%s.res" % lang))); open(p, "wb").write(z.read(z.namelist()[0]))
    return open(p, "rb").read()


class Watch:
    """The firmware image with Python standing in for the OS. The firmware's heaps (app, watch face, and fw_emu's FW_ALLOC
    hooks) all bump WATCH_HEAP; fw_emu's own bump heap stays for our scratch buffers only."""
    def __init__(self, image=None, trace=False):
        image = image or main_image()
        self.e = e = FwEmu(image, max_insns=50_000_000)
        e.uc.mem_map(PSRAM, PSRAM_SIZE)
        e.write(DATA_VMA, e.img[DATA_LMA - IMAGE_BASE:DATA_LMA - IMAGE_BASE + DATA_END - DATA_VMA])
        self.tick = 1000; self.files = {}; self.fds = {}; self.nextfd = 3; self.log = []
        self.fb = bytearray(W * H * 2); self.flushes = 0
        self.heap = WATCH_HEAP
        e.hook(A["tick_get"], lambda em: self.tick)
        self._hook_heaps()
        self._hook_settings_store()
        self._hook_files()
        self._hook_mask_rom()
        if trace: e.trace(trace if isinstance(trace, int) and trace > 1 else 200)

    def _hook_heaps(self):
        e = self.e
        for a in (A["app_malloc"], A["wf_alloc"]): e.hook(a, self._malloc)
        for a in (A["app_free"], A["wf_free"], A["heap_free"]): e.hook(a, lambda em: 0)
        e.hook(A["heap_alloc"], lambda em: self._alloc(em.arg(1)))
        from fw_emu import FW_ALLOC, FW_REALLOC, FW_FREE
        e.hook(FW_ALLOC, self._malloc); e.hook(FW_REALLOC, lambda em: self._realloc(em.arg(0), em.arg(1))); e.hook(FW_FREE, lambda em: 0)
        e.hook(A["heap_realloc"], lambda em: self._realloc(em.arg(1), em.arg(2)))
        self.sizes = {}

    def _hook_settings_store(self):
        """the settings store: a stand-in for /nand/user/kvdata.bin with every setting 0"""
        self.kv = bytearray(0x10000)
        def kv_read(em):
            off, buf, n = em.arg(0), em.arg(1), em.arg(2); self.e.write(buf, self.kv[off:off + n]); return 0
        def kv_write(em):
            off, buf, n = em.arg(0), em.arg(1), em.arg(2); self.kv[off:off + n] = self.e.read(buf, n); return 0
        self.e.hook(A["kv_read"], kv_read); self.e.hook(A["kv_write"], kv_write)

    def _hook_files(self):
        """both file APIs serve every file by basename from self.files and share one fd table"""
        e = self.e
        e.hook(A["open"], self._open); e.hook(A["close"], lambda em: self.fds.pop(em.arg(0), None) and 0)
        e.hook(A["read"], self._read); e.hook(A["lseek"], self._lseek); e.hook(A["fsize"], self._fsize)
        e.hook(A["unlink"], lambda em: 0); e.hook(A["unzip"], lambda em: 0)
        e.hook(A["lvfs_open"], self._lvopen); e.hook(A["lvfs_read"], self._lvread)
        e.hook(A["lvfs_seek"], self._lvseek); e.hook(A["lvfs_close"], lambda em: 0)

    def _hook_mask_rom(self):
        """mask-ROM and unmapped code (RTOS and SDK calls through .data function pointers and ROM thunks) returns 0, except
        osMutexNew, which returns a dummy handle because its callers assert on NULL, and the libc memset/memcpy"""
        from unicorn import UC_HOOK_CODE
        from unicorn.arm_const import UC_ARM_REG_PC, UC_ARM_REG_LR, UC_ARM_REG_R0
        e = self.e
        self.rom_calls = {}; self.bad = []
        handle = e.alloc(0x100, 0)
        ROM_RET = {ROM_OS_MUTEX_NEW: handle}
        def memset(em):
            d, v, n = em.arg(0), em.arg(1), em.arg(2); em.write(d, bytes([v & 0xff]) * n); return d
        def memcpy(em):
            d, s_, n = em.arg(0), em.arg(1), em.arg(2)
            try: em.write(d, em.read(s_, n)) if n else None
            except Exception: self.bad.append(("memcpy", hex(d), hex(s_), n, hex(em.reg(UC_ARM_REG_LR))))
            return d
        ROM_FN = {ROM_MEMSET: memset, ROM_MEMCPY: memcpy}
        def rom(uc, addr, size, _):
            lr = uc.reg_read(UC_ARM_REG_LR); self.rom_calls[addr] = self.rom_calls.get(addr, 0) + 1
            fn = ROM_FN.get(addr); r = fn(e) if fn else ROM_RET.get(addr, 0)
            uc.reg_write(UC_ARM_REG_R0, r & 0xffffffff); uc.reg_write(UC_ARM_REG_PC, lr)
        e.uc.hook_add(UC_HOOK_CODE, rom, begin=0, end=0x0bffffff)

    def _malloc(self, em): return self._alloc(em.arg(0))
    def _alloc(self, n):
        a = self.heap; self.heap += (max(n, 1) + 15) & ~15; assert self.heap < WATCH_HEAP_END, "emulated heap exhausted"
        self.e.write(a, bytes(self.heap - a)); self.sizes[a] = n; return a
    def _realloc(self, p, n):
        q = self._alloc(n)
        if p: self.e.write(q, self.e.read(p, min(n, self.sizes.get(p, n))))
        return q

    def _lookup(self, path):
        self.log.append(path); return self.files.get(os.path.basename(path))
    def _fd(self, data):
        fd = self.nextfd; self.nextfd += 1; self.fds[fd] = [data, 0]; return fd
    def _pull(self, h, buf, n):
        n = min(n, len(h[0]) - h[1]); self.e.write(buf, h[0][h[1]:h[1] + n]); h[1] += n; return n
    def _seek(self, h, off, whence):
        h[1] = off if whence == 0 else h[1] + off if whence == 1 else len(h[0]) + off; return h[1]
    def _open(self, em):
        data = self._lookup(self.e.cstr(em.arg(0)))
        return 0xffffffff if data is None else self._fd(data)
    def _read(self, em): return self._pull(self.fds[em.arg(0)], em.arg(1), em.arg(2))
    def _lseek(self, em):
        """lseek(fd, off64 in r2:r3, whence on the stack) -> off64 in r0:r1"""
        from unicorn.arm_const import UC_ARM_REG_R1
        pos = self._seek(self.fds[em.arg(0)], em.arg(2) | em.arg(3) << 32, em.arg(4))
        self.e.uc.reg_write(UC_ARM_REG_R1, 0); return pos
    def _fsize(self, em):
        from unicorn.arm_const import UC_ARM_REG_R1
        self.e.uc.reg_write(UC_ARM_REG_R1, 0); return len(self.fds[em.arg(0)][0])
    def _lvopen(self, em):
        """lv_fs_open(file_t*, path, mode)"""
        data = self._lookup(self.e.cstr(em.arg(1)))
        if data is None: return LV_FS_RES_NOT_EX
        self.e.w32(em.arg(0), self._fd(data)); self.e.w32(em.arg(0) + 4, 1); return 0
    def _lvread(self, em):
        """lv_fs_read(file_t*, buf, n, &read)"""
        n = self._pull(self.fds[self.e.u32(em.arg(0))], em.arg(1), em.arg(2))
        if em.arg(3): self.e.w32(em.arg(3), n)
        return 0
    def _lvseek(self, em):
        self._seek(self.fds[self.e.u32(em.arg(0))], em.arg(1), em.arg(2)); return 0

    def display(self):
        """a replay of disp_init with our buffers, whose flush copies into self.fb"""
        e = self.e; e.call(A["lv_init"])
        buf = e.alloc(W * H * 4, 0); dsc = e.alloc(64, 0); drv = e.alloc(0x80, 0); flush = 0x20000200
        e.hook(flush, self._flush)
        e.call(A["draw_buf_init"], dsc, buf, buf + W * H * 2, W * H); e.call(A["drv_init"], drv)
        e.w32(drv, W); e.w32(drv + 4, H); e.w32(drv + 0x18, dsc); e.w32(drv + 0x20, flush | 1)
        e.write(drv + DISP_DRV_FLAGS, bytes([e.u8(drv + DISP_DRV_FLAGS) | DISP_DRV_FULL_REFRESH]))
        self.disp = e.call(A["drv_register"], drv)
        self._finish_ui_init()

    def _finish_ui_init(self):
        """the rest of ui_init (0x2c269e98): the dark default theme (black screens) and the firmware's image decoders.
        theme_default_init takes (disp, primary, secondary, dark, font); disp_set_theme(NULL, theme)."""
        e = self.e
        if not e.call(0x2c223e14):
            col = e.call(0x2c28da60); lit = e.u32(0x2c26a02c)
            e.call(A["theme_default_init"], 0, 0xc3f, col, 1, lit)
        e.call(A["disp_set_theme"], 0, e.call(0x2c223dfc))
        e.call(A["image_decoders_init"])
    def _flush(self, em):
        x1, y1, x2, y2 = struct.unpack("<iiii", self.e.read(em.arg(1), 16)); w = x2 - x1 + 1
        px = self.e.read(em.arg(2), w * (y2 - y1 + 1) * 2)
        for r in range(y2 - y1 + 1): self.fb[((y1 + r) * W + x1) * 2:((y1 + r) * W + x1 + w) * 2] = px[r * w * 2:(r + 1) * w * 2]
        self.flushes += 1
        dsc = self.e.u32(em.arg(0) + 0x18); self.e.w32(dsc + 0x10, 0); self.e.w32(dsc + 0x14, 0)
        return 0

    def set_time(self, epoch_local):
        """the RTC: 0x2c0cb8f4(tm*) asks the RTC driver for local time; we tail-call the firmware's own
        seconds -> calendar converter 0x2c0cbbbc(seconds, tm*) instead, so weekday etc. are the firmware's"""
        from unicorn import UC_HOOK_CODE
        from unicorn.arm_const import UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_PC
        def tail_call_to_calendar(uc, addr, size, _):
            uc.reg_write(UC_ARM_REG_R1, uc.reg_read(UC_ARM_REG_R0)); uc.reg_write(UC_ARM_REG_R0, epoch_local)
            uc.reg_write(UC_ARM_REG_PC, A["to_calendar"] | 1)
        for a in code_addresses(A["rtc_local"]): self.e.uc.hook_add(UC_HOOK_CODE, tail_call_to_calendar, begin=a, end=a)

    def set_health(self, steps=None, hr=None, battery=None, kcal=None, distance_km=None, temp_c=None):
        """write the face data block (0x2c1030b8 -> 0x2010b190; wf_render clears it) the widgets read on event 26.
        Layout: steps +12, kcal +24, distance (float km) +32, heart rate +120 (valid flag at +121, value at +122),
        battery +199, weather valid flag +132, temperature (int16 °C) +136."""
        e = self.e; D = A["face_data"]
        if steps is not None: e.w32(D + 12, steps)
        if kcal is not None: e.w32(D + 24, kcal)
        if distance_km is not None: e.write(D + 32, struct.pack("<f", distance_km))
        if hr is not None: e.write(D + 120, bytes([0, 1 if hr else 0, hr & 0xff]))
        if battery is not None: e.write(D + 199, bytes([battery]))
        if temp_c is not None: e.write(D + 132, bytes([1])); e.write(D + 136, struct.pack("<h", temp_c))

    def install(self, files: dict, style=0, face_id=201, path="/nand/user/wf/face"):
        """put an unpacked face where the watch-face manager expects its current face. The wf_table record: u8 count at
        +0, current unique id at +4 (+8 previous), current style at +12 (+13 previous); entry i at +0x78*i with its unique
        id at +0x20, version string at +0x24 and directory path at +0x35 (read by 0x2c10096c / 0x2c100a9c)."""
        self.files.update(files); t = A["wf_table"]; e = self.e
        e.write(t, bytes([1])); e.w32(t + 4, face_id); e.w32(t + 8, face_id); e.write(t + 12, bytes([style, style]))
        e.w32(t + 0x20, face_id); e.write(t + 0x24, b"1.0\0"); e.write(t + 0x35, path.encode() + b"\0")

    def step(self, ms=1000):
        """one lv_timer_handler round: every due timer (Animation frames, the display refresh) runs once"""
        self.tick += ms; self.e.call(A["timer_handler"], max_insns=4_000_000_000)

    def draw(self, scr):
        """redraw the whole screen now: invalidate, then the display's refresh timer callback (disp+4 = refr_timer, cb at +8)"""
        e = self.e; e.call(A["invalidate"], scr); t = e.u32(self.disp + 4)
        e.call(e.u32(t + 8) & ~1, t, max_insns=4_000_000_000)

    def boot(self, lang="en", lang_index=1, nand_fonts=None):
        """load the language pack and, if `nand_fonts` (default FW_DIR/nand-fonts) holds the FONT_ROBOTO_*.bin files
        pulled from a watch, the NAND fonts"""
        self.files["language.res"] = language_pack(lang)
        self.display(); self.e.write(A["lang_byte"], bytes([lang_index]))
        assert self.e.call(A["lang_load"], lang_index, max_insns=500_000_000) == 1, "language pack did not load"
        nand_fonts = nand_fonts or os.path.join(FW_DIR, "nand-fonts")
        if os.path.isdir(nand_fonts):
            for f in os.listdir(nand_fonts): self.files[f] = open(os.path.join(nand_fonts, f), "rb").read()
            self.e.call(A["fonts_init"], max_insns=2_000_000_000)

    def missing_fonts(self):
        """font_N.bin bindings whose selector/size resolves to a NAND font that was not loaded (font_for_style -> NULL)"""
        n = self.e.u8(A["style_fonts"]); return [i for i in range(n) if not self.e.call(A["font_for_style"], i)]

    def rgb565(self):
        return struct.unpack("<%dH" % (W * H), bytes(self.fb))


EVENTS = (2, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 17, 18, 19, 23, 24, 25, 26)
"""the widget update events (handled from 0x2c108b02 on); 26 = all"""


def epoch(time=DEFAULTS["time"], date=DEFAULTS["date"]):
    """"HH:MM[:SS]" and "YYYY-MM-DD" -> seconds since 1970 (the RTC runs in local time, so no zone)"""
    hms = [int(x) for x in time.split(":")] + [0]; y, mo, d = (int(x) for x in date.split("-"))
    return calendar.timegm((y, mo, d, hms[0], hms[1], hms[2]))


def watch_face_screen(e):
    """a screen set up the way app_watchface_init (0x2c1dc250) and app_watchface_aod_init (0x2c1da188) do"""
    scr = e.call(A["obj_create"], 0)
    e.call(A["set_bg_color"], scr, 0, 0); e.call(A["clear_flag"], scr, 0x10)
    e.call(A["set_border_side"], scr, 0, 0); e.call(A["set_scrollbar_mode"], scr, 0)
    return scr


def prepare(face: bytes, style=0, aod=False, epoch=None, steps=None, hr=None, battery=None, kcal=None, distance_km=None,
            temp_c=None, anim_frame=0, lang="en"):
    """build the face on a screen the way the watch does, with live values set and animations advanced -> (Watch, screen).
    Watch.status is wf_render's result: 0 = ok; bit 0: a widget/style check failed, bit 1: style/heap error."""
    w = Watch(); e = w.e; w.boot(lang)
    w.install(unpack(face), style)
    if epoch is not None: w.set_time(epoch)
    scr = watch_face_screen(e)
    w.status = e.call(A["wf_render"], scr, 0 if aod else 1, max_insns=2_000_000_000)
    w.missing = w.missing_fonts()
    e.call(A["time_refresh"], max_insns=10**9)
    w.set_health(steps=steps, hr=hr, battery=battery, kcal=kcal, distance_km=distance_km, temp_c=temp_c)
    for ev in EVENTS: e.call(A["broadcast"], ev, max_insns=10**9)
    e.call(A["scr_load"], scr)
    for _ in range(anim_frame): w.step()
    return w, scr


def render(face: bytes, *args, **kw):
    """prepare(...), then draw the screen -> (Watch, list of 256*402 RGB565 values)"""
    w, scr = prepare(face, *args, **kw)
    w.draw(scr)
    return w, w.rgb565()


def to_png(px, path, w=W, h=H):
    from PIL import Image
    im = Image.new("RGB", (w, h)); im.putdata([(((v >> 11) & 31) * 255 // 31, ((v >> 5) & 63) * 255 // 63, (v & 31) * 255 // 31) for v in px])
    im.save(path); return im
