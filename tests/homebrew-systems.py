"""Generate original test ROMs, e.g. python3 tests/homebrew-systems.py /tmp/demo.gba.

No BIOS, boot logos or other copyrighted game data are embedded. These ROMs
are meant to boot with the emulators' default high-level firmware.
"""
import struct
import sys
import zlib
from pathlib import Path


def gba():
    """Top = persisted SRAM, center = live A key, bottom = volatile B latch."""
    rom = bytearray(65536)
    struct.pack_into('<I', rom, 0, 0xEA00002E)  # ARM branch over cartridge header.
    rom[0xA0:0xB2] = b'PWA TEST GBA' + b'ZZZP00'
    rom[0xB2] = 0x96
    rom[0xBD] = (-sum(rom[0xA0:0xBD]) - 0x19) & 255
    rom[0x400:0x409] = b'SRAM_V113'
    code, literals = [], []

    def load(register, value):
        literals.append((len(code), register, value))
        code.append(0)

    # ARM7TDMI, mode 4. Draw three indexed bands once.
    load(0, 0x04000000)
    load(1, 0x0404)
    code.append(0xE1C010B0)  # strh r1, [r0] (DISPCNT)
    load(0, 0x06000000)
    for index, rows in [(1, 40), (2, 80), (3, 40)]:
        load(1, 0x01010101 * index)
        load(2, 240 * rows // 4)
        code.extend([0xE4801004, 0xE2522001, 0x1AFFFFFC])  # str +4 / subs / bne
    load(0, 0x05000000)  # palette
    load(1, 0x04000130)  # KEYINPUT, active low
    load(2, 0x0E000000)  # battery-backed SRAM
    load(3, 0x5A)
    load(4, 0x7C00)  # blue
    load(5, 0x03FF)  # yellow
    load(6, 0x001F)  # red
    load(7, 0x03E0)  # green
    load(8, 0x7C1F)  # magenta
    code.append(0xE1C040B6)  # bottom starts blue
    loop = len(code)
    code.extend([
        0xE1D190B0,  # ldrh r9, [r1]
        0xE3190001,  # tst r9, #1 (A)
        0x01C070B4,  # strheq r7, [r0, #4] (green while held)
        0x11C060B4,  # strhne r6, [r0, #4] (red while released)
        0x05C23000,  # strbeq r3, [r2] (save marker)
        0xE3190002,  # tst r9, #2 (B)
        0x01C080B6,  # strheq r8, [r0, #6] (magenta until reset)
        0xE5D2A000,  # ldrb r10, [r2]
        0xE15A0003,  # cmp r10, r3
        0x01C050B2,  # strheq r5, [r0, #2] (yellow after save)
        0x11C040B2,  # strhne r4, [r0, #2] (blue before save)
    ])
    code.append(0xEA000000 | ((loop - len(code) - 2) & 0xFFFFFF))
    for position, register, value in literals:
        code[position] = 0xE59F0000 | register << 12 | (len(code) - position - 2) * 4
        code.append(value)
    struct.pack_into(f'<{len(code)}I', rom, 0xC0, *code)
    return rom


def gb(color=False):
    """Monochrome light gray -> dark gray or Color red -> green while A is held."""
    rom = bytearray(32 * 1024)
    rom[0x100:0x104] = bytes.fromhex('00 C3 50 01')  # nop / jp 0150
    rom[0x104:0x108] = bytes.fromhex('CE ED 66 66')  # mGBA ROM identification
    rom[0x134:0x143] = b'PWA INPUT TEST '
    rom[0x143] = 0xC0 if color else 0
    rom[0x147] = 3  # MBC1 + RAM + battery
    rom[0x149] = 2
    rom[0x14D] = (-sum(rom[0x134:0x14D]) - 25) & 255
    code = bytearray.fromhex('''
        F3 AF E0 40
        21 00 80 01 00 20
        AF 22 0B 78 B1 20 F9
        3E 91 E0 40
        3E 10 E0 00
    ''')  # DI, turn display off, clear VRAM, turn it on, select buttons.
    loop = 0x150 + len(code)
    code.extend(bytes.fromhex('F0 44 FE 90 20 FA F0 00 E6 01'))  # VBlank, read A.
    if color:
        code.extend(bytes.fromhex('''
            01 E0 03 28 03 01 1F 00
            3E 80 E0 68 79 E0 69 78 E0 69
        '''))  # Select BGR555 and write to palette slot 0.
    else:
        code.extend(bytes.fromhex('3E AA 28 02 3E 55 E0 47'))  # DMG palette
    code.extend(struct.pack('<BH', 0xC3, loop))
    rom[0x150:0x150 + len(code)] = code
    struct.pack_into('>H', rom, 0x14E, sum(rom) & 65535)
    return rom


def nes():
    """iNES NROM with a red backdrop turning green while A is held."""
    header = b'NES\x1a' + bytes([1, 1, 2]) + bytes(9)
    prg = bytearray(16384)
    code = bytearray.fromhex('''
        78 D8 A2 FF 9A E8 8E 00 20 8E 01 20
        2C 02 20 10 FB 2C 02 20 10 FB
    ''')  # Disable interrupts/rendering, then wait two VBlanks for PPU ready.
    loop = 0xC000 + len(code)
    code.extend(bytes.fromhex('''
        2C 02 20 10 FB
        A9 01 8D 16 40 8E 16 40 AD 16 40 29 01
        F0 04 A9 1A D0 02 A9 16
        A0 3F 8C 06 20 8E 06 20 8D 07 20
        8E 06 20 8E 06 20
    '''))  # During VBlank, strobe $4016, read A, update universal color $3F00.
    code.extend(struct.pack('<BH', 0x4C, loop))
    prg[:len(code)] = code
    struct.pack_into('<3H', prg, 0x3FFA, 0xC000, 0xC000, 0xC000)
    return header + prg + bytes(8192)


def snes():
    """SNES LoROM backdrop red -> green using automatic controller polling."""
    rom = bytearray(32768)
    code = bytearray.fromhex('''
        78 D8 A9 80 8D 00 21 A9 01 8D 00 42
        9C 2C 21 9C 2D 21 A9 0F 8D 00 21
    ''')  # Forced blank, enable joypad reads, hide layers, full brightness.
    loop = 0x8000 + len(code)
    code.extend(bytes.fromhex('''
        AD 12 42 30 FB AD 12 42 10 FB AD 12 42 29 01 D0 F9
        9C 21 21 AD 18 42
        10 06 A9 E0 A2 03 D0 04 A9 1F A2 00
        8D 22 21 8E 22 21
    '''))  # VBlank, wait for controller data, read A, write CGRAM color 0.
    code.extend(struct.pack('<BH', 0x4C, loop))
    rom[:len(code)] = code
    rom[0x7FC0:0x7FD5] = b'PWA INPUT TEST'.ljust(21)
    rom[0x7FD5:0x7FDC] = bytes([0x20, 2, 5, 3, 1, 0, 0])
    struct.pack_into('<H', rom, 0x7FFC, 0x8000)
    checksum = (sum(rom) + 510) & 65535
    struct.pack_into('<HH', rom, 0x7FDC, checksum ^ 65535, checksum)
    return rom


def genesis():
    """Mega Drive VDP backdrop red -> green on the first controller's A."""
    rom = bytearray(65536)
    struct.pack_into('>II', rom, 0, 0x00FFFF00, 0x200)
    rom[0x100:0x200] = bytes([32]) * 256
    rom[0x100:0x110] = b'SEGA MEGA DRIVE '
    rom[0x120:0x180] = b'PWA INPUT TEST'.ljust(48) * 2
    rom[0x180:0x18E] = b'GM 00000000-00'
    rom[0x190] = ord('J')
    struct.pack_into('>IIII', rom, 0x1A0, 0, len(rom) - 1, 0xFF0000, 0xFFFFFF)
    rom[0x1F0] = ord('U')
    code = bytearray.fromhex('''
        46FC 2700
        1039 00A1 0001 0200 000F 670A
        23FC 5345 4741 00A1 4000
        13FC 0040 00A1 0009 13FC 0000 00A1 0003
    ''')  # Disable interrupts, initialize TMSS if present, set controller TH low.
    registers = [0x04, 0x44, 0x30, 0x3C, 0x07, 0x6C, 0, 0,
                 0, 0, 0, 0, 0x81, 0x37, 0, 2, 1, 0, 0]
    for index, value in enumerate(registers):
        code.extend(struct.pack('>HHI', 0x33FC, 0x8000 | index << 8 | value, 0xC00004))
    code.extend(bytes.fromhex('7200'))  # d1 stores the last displayed color.
    loop = 0x200 + len(code)
    code.extend(bytes.fromhex('''
        303C 000E 0839 0004 00A1 0003 6604 303C 00E0
        B041 67EA 3200
        23FC C000 0000 00C0 0004 33C0 00C0 0000
    '''))  # Read A bit 4 and update VDP color 0 only if it changed.
    code.extend(struct.pack('>HI', 0x4EF9, loop))
    rom[0x200:0x200 + len(code)] = code
    checksum = sum(n for n, in struct.iter_unpack('>H', rom[0x200:]))
    struct.pack_into('>H', rom, 0x18E, checksum & 65535)
    return rom


def smd():
    """Super Magic Drive dump with odd and even bytes in separate 8 KiB chunks."""
    rom = genesis()
    data = bytearray(512)
    data[:2] = bytes([len(rom) // 16384, 3])
    data[8:11] = bytes.fromhex('AA BB 06')
    for offset in range(0, len(rom), 16384):
        block = rom[offset:offset + 16384]
        data.extend(block[1::2] + block[::2])
    return data


def psx():
    """A 320x240 magenta screen generated with PS1 GPU commands."""
    exe = bytearray(4096)
    exe[:8] = b'PS-X EXE'
    struct.pack_into('<4I', exe, 0x10, 0x80010000, 0, 0x80010000, 2048)
    struct.pack_into('<I', exe, 0x30, 0x801FFF00)  # stack
    code = [0x3C081F80]  # lui t0, 0x1F80

    def write(port, word):
        code.extend([0x3C090000 | word >> 16,  # lui t1, high
                     0x35290000 | (word & 0xFFFF),  # ori t1, t1, low
                     0xAD090000 | port])  # sw t1, port(t0)

    for command in (0, 0x08000001, 0x05000000, 0x06C60260, 0x07042018):
        write(0x1814, command)  # Reset GPU, 320x240 NTSC, VRAM and timing.
    for command in (0x02FF00FF, 0, 0x00F00140):
        write(0x1810, command)  # Fill VRAM rectangle.
    write(0x1814, 0x03000000)  # Enable display.
    code.extend([0x1000FFFF, 0])  # b . / nop
    struct.pack_into(f'<{len(code)}I', exe, 2048, *code)
    return exe


def psx_iso():
    """Minimal single-directory ISO-9660 with SYSTEM.CNF and the same PS-X EXE."""
    boot = b'BOOT = cdrom:\\TEST.EXE;1\r\nTCB = 4\r\nEVENT = 10\r\nSTACK = 801FFF00\r\n'
    exe = psx()
    image = bytearray(184 * 2048)

    def dual(value, size=4):
        return value.to_bytes(size, 'little') + value.to_bytes(size, 'big')

    def entry(name, sector, length=2048, flags=0):
        timestamp = bytes([124, 1, 1, 0, 0, 0, 0])
        fields = dual(sector) + dual(length) + timestamp + bytes([flags, 0, 0]) + dual(1, 2)
        fields += bytes([len(name)]) + name + bytes((len(name) + 1) % 2)
        return bytes([len(fields) + 2, 0]) + fields

    def put(sector, data):
        start = sector * 2048
        image[start:start + len(data)] = data

    root = entry(b'\0', 20, flags=2)
    volume = bytearray(2048)
    volume[:8] = b'\1CD001\1\0'
    volume[8:40] = b'PLAYSTATION'.ljust(32)
    volume[40:72] = b'PWA TEST'.ljust(32)
    volume[80:88] = dual(len(image) // 2048)
    volume[120:140] = dual(1, 2) * 2 + dual(2048, 2) + dual(10)
    struct.pack_into('<I', volume, 140, 18)
    struct.pack_into('>I', volume, 148, 19)
    volume[156:190] = root
    volume[881] = 1
    put(16, volume)
    put(17, b'\xffCD001\1')
    put(18, struct.pack('<BBIHH', 1, 0, 20, 1, 0))
    put(19, struct.pack('>BBIHH', 1, 0, 20, 1, 0))
    put(20, root + entry(b'\1', 20, flags=2) + entry(b'SYSTEM.CNF;1', 21, len(boot))
        + entry(b'TEST.EXE;1', 22, len(exe)))
    put(21, boot)
    put(22, exe)
    return image


def raw_sector(image, frame):
    """CD-XA Mode 2 Form 1. Unused parity bytes are zero."""
    def bcd(value):
        return value // 10 * 16 + value % 10

    minute, rest = divmod(frame + 150, 4500)
    second, sub = divmod(rest, 75)
    header = bytes([0] + [255] * 10 + [0, bcd(minute), bcd(second), bcd(sub), 2])
    header += bytes([0, 0, 8, 0]) * 2
    return header + image[frame * 2048:(frame + 1) * 2048] + bytes(280)


def psx_pbp():
    """Single-disc PSISOIMG00 package with raw DEFLATE blocks."""
    image = psx_iso()
    frames = len(image) // 2048
    psar = 0x100
    data = bytearray(psar + 0x100000)
    struct.pack_into('<4sI8I', data, 0, b'\0PBP', 0x10000, *([psar] * 8))
    data[psar:psar + 10] = b'PSISOIMG00'
    data[psar + 0x800:psar + 0x828] = bytes.fromhex('''
        41 00 A0 00 00 00 00 01 20 00
        41 00 A1 00 00 00 00 01 00 00
        41 00 A2 00 00 00 00 00 04 34
        41 00 01 00 00 00 00 00 02 00
    ''')  # Single data track, 184 frames plus 150-frame lead-in.
    for first in range(0, frames, 16):
        raw = b''.join(raw_sector(image, i) for i in range(first, min(first + 16, frames)))
        compressor = zlib.compressobj(wbits=-15)
        block = compressor.compress(raw.ljust(2352 * 16, b'\0')) + compressor.flush()
        struct.pack_into('<II', data, psar + 0x4000 + (first // 16) * 32,
                         len(data) - psar - 0x100000, len(block))
        data.extend(block)
    return data


def psx_chd():
    """Uncompressed CHD v5 containing one MODE2_RAW CD track (no external tools)."""
    image = psx_iso()
    frames = len(image) // 2048
    hunks = frames // 8
    unit = 2448
    data = bytearray(unit * 8 * (1 + hunks))
    # CHD v5 header, hunk map and CD track metadata fit in the first hunk.
    meta = 124 + 4 * hunks
    struct.pack_into('>8sII16xQQQII', data, 0, b'MComprHD', 124, 5, frames * unit,
                     124, meta, 8 * unit, unit)
    struct.pack_into(f'>{hunks}I', data, 124, *range(1, hunks + 1))
    track = (f'TRACK:1 TYPE:MODE2_RAW SUBTYPE:NONE FRAMES:{frames} PREGAP:0 '
             'PGTYPE:MODE1 PGSUB:NONE POSTGAP:0\0').encode()
    struct.pack_into('>4sIQ', data, meta, b'CHT2', (1 << 24) | len(track), 0)
    data[meta + 16:meta + 16 + len(track)] = track

    for frame in range(frames):
        offset = (8 + frame) * unit
        data[offset:offset + 2352] = raw_sector(image, frame)
    return data


if __name__ == '__main__':
    output = Path(sys.argv[1])
    generators = {'.gba': gba, '.gb': gb, '.gbc': lambda: gb(True),
                  '.nes': nes, '.sfc': snes, '.smc': snes, '.md': genesis, '.gen': genesis, '.smd': smd,
                  '.exe': psx, '.iso': psx_iso, '.chd': psx_chd, '.pbp': psx_pbp}
    output.write_bytes(generators[output.suffix.lower()]())
