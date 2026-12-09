# SPDX-License-Identifier: Apache-2.0
"""fw_emu.py: run single functions of the Fit3 main image (R390XXU0AZA3) in Unicorn on a PC.

    from fw_emu import FwEmu
    e = FwEmu("main-aza3.bin")               # the main image at 0x2c080000 (alias 0x0c080000)
    r0 = e.call(0x2c27cb84, 0)               # lv_obj_create(NULL); returns r0 (and r1 as e.r1)
    e.u32(addr), e.write(addr, b".."), e.cstr(addr), e.alloc(n)

Model: Cortex-M4 (Thumb-2), flash image mapped at 0x2c080000 and, as a copy, at 0x0c080000; 8 MB RAM at 0x20000000; any other
address (MMIO, unmapped) is mapped on first touch as a zero page, never fatal. Functions can be replaced
by Python (hook). The firmware heap (0x2c14a7e4 alloc, 0x2c14a7ec realloc, 0x2c14a7fe free)
is replaced by a bump allocator that fills memory with a poison byte, so fields a constructor does not write stay recognisable.
The bump heap runs from HEAP_BASE to HEAP_END, above the firmware's own statics (below 0x20140000) and below the heap
fit3emu.Watch bumps from 0x20600000. A call runs with lr = RET_ADDR, a trap in RAM the firmware never uses, and ends when
pc reaches it. Code fetched from an unmapped page runs as a function returning 0.
Not emulated: interrupts, RTOS scheduling, peripherals, timing. A call that runs too long raises EmuTimeout.
Python must be run with -I; the unicorn package lives in .venv (see README.md)."""
import struct
from unicorn import (Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_CODE, UC_HOOK_MEM_UNMAPPED, UcError,
                     UC_MEM_FETCH_UNMAPPED)
from unicorn.arm_const import (UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_SP, UC_ARM_REG_LR,
                               UC_ARM_REG_PC, UC_CPU_ARM_CORTEX_M4)

FLASH, ALIAS, RAM, RAM_SIZE = 0x2c080000, 0x0c080000, 0x20000000, 0x800000
STACK_TOP = RAM + RAM_SIZE - 0x1000
HEAP_BASE, HEAP_END = RAM + 0x400000, RAM + 0x600000
RET_ADDR = 0x20000100
THUMB_BX_LR = b"\x70\x47"
THUMB_RETURN_0 = b"\x00\x20" + THUMB_BX_LR
FW_ALLOC, FW_REALLOC, FW_FREE = 0x2c14a7e4, 0x2c14a7ec, 0x2c14a7fe
ARGS = (UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3)


def code_addresses(a):
    """where the code at a can run: flash code also runs through its copy at the 0x0c...... alias"""
    return (a, a - (FLASH - ALIAS)) if FLASH <= a < FLASH + 0x400000 else (a,)


class EmuTimeout(Exception): pass
class EmuFault(Exception): pass


class FwEmu:
    """One emulated image. `allocs` lists the firmware's own allocations as (ptr, size), in order."""
    def __init__(self, image, poison=0xA5, max_insns=3_000_000):
        self.img = open(image, "rb").read()
        self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS); self.uc.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_M4)
        sz = (len(self.img) + 0xfff) & ~0xfff
        for base in (FLASH, ALIAS):
            self.uc.mem_map(base, sz); self.uc.mem_write(base, self.img)
        self.uc.mem_map(RAM, RAM_SIZE)
        self.poison, self.max_insns = poison, max_insns
        self.hooks = {}
        self.heap = HEAP_BASE; self.allocs = []
        self.uc.hook_add(UC_HOOK_MEM_UNMAPPED, self._unmapped)
        self.uc.mem_write(RET_ADDR & ~1, THUMB_BX_LR)
        self.hook(FW_ALLOC, lambda e: e._malloc(e.arg(0)))
        self.hook(FW_REALLOC, lambda e: e._realloc(e.arg(0), e.arg(1)))
        self.hook(FW_FREE, lambda e: 0)

    def u32(self, a): return struct.unpack("<I", self.uc.mem_read(a, 4))[0]
    def u16(self, a): return struct.unpack("<H", self.uc.mem_read(a, 2))[0]
    def u8(self, a): return self.uc.mem_read(a, 1)[0]
    def i32(self, a): return struct.unpack("<i", self.uc.mem_read(a, 4))[0]
    def read(self, a, n): return bytes(self.uc.mem_read(a, n))
    def write(self, a, b): self.uc.mem_write(a, bytes(b))
    def w32(self, a, v): self.write(a, struct.pack("<I", v & 0xffffffff))
    def cstr(self, a, n=256):
        b = self.read(a, n); return b.split(b"\0")[0].decode("latin1")
    def alloc(self, n, fill=None):
        """raw scratch memory from the same bump heap (no record in .allocs)"""
        p = self.heap; self.heap = (self.heap + n + 7) & ~7; assert self.heap < HEAP_END, "emulator heap exhausted"
        self.write(p, bytes([self.poison if fill is None else fill]) * n); return p

    def reg(self, r): return self.uc.reg_read(r)
    def arg(self, i):
        """argument i of the current call: r0-r3, then the stack (valid inside a hook at function entry)"""
        if i < 4: return self.reg(ARGS[i])
        return self.u32(self.reg(UC_ARM_REG_SP) + 4 * (i - 4))
    def hook(self, addr, fn):
        """replace the function at addr by fn(emu) -> r0 (or None); the call returns to its caller"""
        for x in code_addresses(addr & ~1):
            if x not in self.hooks: self.uc.hook_add(UC_HOOK_CODE, self._code, begin=x, end=x)
            self.hooks[x] = fn
    def _malloc(self, n):
        p = self.alloc(max(n, 1)); self.allocs.append((p, n)); return p
    def _realloc(self, p, n):
        q = self._malloc(n)
        if p:
            old = [s for a, s in self.allocs if a == p]; k = min(n, old[-1] if old else n); self.write(q, self.read(p, k))
        return q
    def _code(self, uc, addr, size, _):
        h = self.hooks.get(addr)
        if h is None: return
        r = h(self)
        if r is not None: uc.reg_write(UC_ARM_REG_R0, r & 0xffffffff)
        uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
    def _unmapped(self, uc, access, addr, size, value, _):
        page = addr & ~0xfff; uc.mem_map(page, 0x1000)
        if access == UC_MEM_FETCH_UNMAPPED: uc.mem_write(page, THUMB_RETURN_0 * 0x400)
        return True

    def trace(self, n=64):
        """keep the last n executed instruction addresses in self.last_pcs (slow; for debugging a fault)"""
        from collections import deque
        self.last_pcs = deque(maxlen=n); self.uc.hook_add(UC_HOOK_CODE, lambda uc, a, s, _: self.last_pcs.append(a))

    def call(self, addr, *args, regs=None, max_insns=None):
        """run the function at addr (Thumb) with r0-r3 = args[:4] and the rest on the stack; returns r0. r1 is kept in self.r1"""
        uc = self.uc; sp = STACK_TOP
        stack = list(args[4:]); sp -= 4 * len(stack); sp &= ~7
        for i, v in enumerate(stack): self.w32(sp + 4 * i, v)
        for r, v in zip(ARGS, args[:4]): uc.reg_write(r, v & 0xffffffff)
        for r, v in (regs or {}).items(): uc.reg_write(r, v)
        uc.reg_write(UC_ARM_REG_SP, sp); uc.reg_write(UC_ARM_REG_LR, RET_ADDR | 1)
        try: uc.emu_start(addr | 1, RET_ADDR, count=max_insns or self.max_insns)
        except UcError as ex: raise EmuFault("%s at pc=%#x calling %#x" % (ex, self.reg(UC_ARM_REG_PC), addr))
        if self.reg(UC_ARM_REG_PC) & ~1 != RET_ADDR & ~1: raise EmuTimeout("%#x did not return in %d instructions (pc=%#x)" % (addr, max_insns or self.max_insns, self.reg(UC_ARM_REG_PC)))
        self.r1 = self.reg(UC_ARM_REG_R1); return self.reg(UC_ARM_REG_R0)
