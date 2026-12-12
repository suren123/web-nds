"""Build an original PSP display/input test with Python 3.

Run python3 tests/psp-lab/generate.py /tmp/pad.elf with .elf, .pbp or .iso output.
The top band cycles colors. Hold Cross to turn the red center green. Press Circle
to turn the blue bottom band magenta until reset. No SDK, game or BIOS needed.
"""

from pathlib import Path
from struct import pack, pack_into
import sys


def build_elf():
    data = bytearray(0x2200)
    base = 0x08804000
    names = b'\0.text\0.rodata.sceModuleInfo\0.lib.stub\0.rodata\0.shstrtab\0'
    sections = [
        (b'.text', 6, 0, 0x200), (b'.rodata.sceModuleInfo', 2, 0x200, 52),
        (b'.lib.stub', 2, 0x250, 40), (b'.rodata\0', 2, 0x280, 0xC0),
        (b'.shstrtab', 0, 0x1000, len(names)),
    ]
    pack_into('<16sHHIIIIIHHHHHH', data, 0, b'\x7fELF\1\1\1', 2, 8, 1, base, 52,
              0x2100, 0x10A23001, 52, 32, 1, 40, 6, 5)
    pack_into('<8I', data, 52, 1, 0x1000, base, 0x1200, 0x1000, 0x1000, 7, 0x1000)
    data[0x2000:0x2000 + len(names)] = names
    for i, (name, flags, start, size) in enumerate(sections, 1):
        pack_into('<10I', data, 0x2100 + 40 * i, names.index(name), 1 if flags else 3,
                  flags, base + start if flags else 0, 0x1000 + start, size, 0, 0, 4, 0)

    # PSP module, exports (module_start and module_info), imports and return stubs.
    pack_into('<HH28sIIIII', data, 0x1200, 0, 0x100, b'PadTest', base + 0x780,
              base + 0x300, base + 0x310, base + 0x250, base + 0x278)
    pack_into('<IHHBBHI', data, 0x1300, 0, 0, 0x8000, 4, 1, 1, base + 0x320)
    pack_into('<4I', data, 0x1320, 0xD632ACDB, 0xF01D73A7, base, base + 0x200)
    pack_into('<IHHBBHII', data, 0x1250, base + 0x280, 0, 0x4001, 5, 0, 3,
              base + 0x2A0, base + 0x180)
    pack_into('<IHHBBHII', data, 0x1264, base + 0x290, 0, 0x4001, 5, 0, 1,
              base + 0x2AC, base + 0x198)
    pack_into('<16s16s4I', data, 0x1280, b'sceDisplay', b'sceCtrl',
              0x0E20F177, 0x289D82FE, 0x984C27E7, 0x3A622550)
    pack_into('<8I', data, 0x1180, *([0x03E00008, 0] * 4))

    def call(index):
        return 0x0C000000 | ((base + 0x180 + 8 * index) // 4)

    def fill(register, end):
        # sw reg,0(t0) / addiu t0,t0,4 / bne t0,t1,store / nop
        return [0x3C090000 | (end >> 16), 0x35290000 | (end & 65535),
                0xAD000000 | (register << 16), 0x25080004, 0x1509FFFD, 0]

    program = [
        0x24040000, 0x240501E0, 0x24060110, call(0), 0,  # SetMode(0,480,272)
        0x3C10FF82, 0x36106520, 0x3C12FFFF,             # s0 = cycle, s2 = blue
    ]
    loop = base // 4 + len(program)
    program.extend([
        0x3C040880, 0x34844400, 0x24050001, call(3), 0,  # PeekBufferPositive(&pad,1)
        0x3C090880, 0x8D294404,                          # lw t1,pad.Buttons
        0x312A4000, 0x3C11FF00, 0x11400003, 0x363100FF, # red when Cross is up
        0x3C11FF00, 0x3631FF00,                         # green when held
        0x312A2000, 0x11400002, 0, 0x365200FF,           # Circle latches magenta
        0x3C080400,                                      # t0 = VRAM
        *fill(16, 0x04022000), *fill(17, 0x04066000), *fill(18, 0x04088000),
        0x3C040400, 0x24050200, 0x24060003, 0x24070001, call(1), 0,  # SetFrameBuf
        call(2), 0, 0x08000000 | loop, 0x26100003,       # WaitVblankStart, repeat
    ])
    pack_into(f'<{len(program)}I', data, 0x1000, *program)
    return data


def param_sfo(category):
    """PARAM.SFO with CATEGORY and TITLE strings for a memory stick or disc."""
    return (pack('<4s4I', b'\0PSF', 0x101, 52, 68, 2)
            + pack('<HHIII', 0, 0x204, 3, 4, 0)
            + pack('<HHIII', 9, 0x204, 9, 12, 4)
            + b'CATEGORY\0TITLE\0\0' + category + b'\0\0Pad Test\0\0\0\0')


def build_pbp():
    elf = build_elf()
    sfo = param_sfo(b'MG')
    return pack('<4s9I', b'\0PBP', 0x10000, 40, *([40 + len(sfo)] * 6),
                40 + len(sfo) + len(elf)) + sfo + elf


def build_iso():
    """ISO 9660 containing PSP_GAME/PARAM.SFO and PSP_GAME/SYSDIR/EBOOT.BIN."""
    elf, sfo = build_elf(), param_sfo(b'UG')
    image = bytearray(2048 * (24 + (len(elf) + 2047) // 2048))

    def put(sector, content):
        start = sector * 2048
        image[start:start + len(content)] = content

    def both(value, size=4):
        return value.to_bytes(size, 'little') + value.to_bytes(size, 'big')

    def record(name, sector, data=None):
        size = 34 + len(name) // 2 * 2
        flags, length = (2, 2048) if data is None else (0, len(data))
        return (bytes([size, 0]) + both(sector) + both(length)
                + bytes([126, 1, 1, 0, 0, 0, 0, flags, 0, 0])
                + both(1, 2) + bytes([len(name)]) + name.ljust(size - 33, b'\0'))

    # Both endian orders of the ISO path table.
    directories = [(20, 1, b'\0'), (21, 1, b'PSP_GAME'), (22, 2, b'SYSDIR')]
    for order, index in [('<', 18), ('>', 19)]:
        table = b''.join(pack(order + 'BBIH', len(name), 0, sector, parent) + name
                         + bytes(len(name) % 2) for sector, parent, name in directories)
        put(index, table)
    volume = bytearray(2048)
    volume[:8] = b'\1CD001\1\0'
    volume[8:40] = b'PSP GAME'.ljust(32)
    volume[40:72] = b'PAD TEST'.ljust(32)
    volume[80:88] = both(len(image) // 2048)
    volume[120:140] = both(1, 2) * 2 + both(2048, 2) + both(len(table))
    pack_into('<I', volume, 140, 18)
    pack_into('>I', volume, 148, 19)
    volume[156:190] = record(b'\0', 20)
    volume[881] = 1
    put(16, volume)
    put(17, b'\xFFCD001\1')
    put(20, record(b'\0', 20) + record(b'\1', 20) + record(b'PSP_GAME', 21))
    put(21, record(b'\0', 21) + record(b'\1', 20) + record(b'PARAM.SFO;1', 23, sfo)
        + record(b'SYSDIR', 22))
    put(22, record(b'\0', 22) + record(b'\1', 21) + record(b'BOOT.BIN;1', 24, elf)
        + record(b'EBOOT.BIN;1', 24, elf))
    put(23, sfo)
    put(24, elf)
    return image


if __name__ == '__main__':
    generators = {'.elf': build_elf, '.pbp': build_pbp, '.iso': build_iso}
    if len(sys.argv) != 2 or Path(sys.argv[1]).suffix.lower() not in generators:
        sys.exit('Usage: python3 tests/psp-lab/generate.py OUTPUT (.elf, .pbp or .iso)')
    path = Path(sys.argv[1])
    path.write_bytes(generators[path.suffix.lower()]())
