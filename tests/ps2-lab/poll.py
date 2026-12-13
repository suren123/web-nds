"""Homebrew PS2 test of EE function calls polling a flag in ordinary RAM."""
from struct import pack, pack_into

from graphics import build_graphics_elf


def build_poll_elf():
    elf = build_graphics_elf(rows=1)
    wait = elf.index(pack('<II', 0x3C0D1200, 0x340E0008), 4096, 0x1200)
    end = elf.index(pack('<I', 0x016F5825), wait, 0x1200) + 4
    # Put one subroutine before the original VBlank wait. The flag and
    # scratch stack live on their own page, away from code and graphics.
    code = (len(elf) + 4095) & ~4095
    pc = 0x100000 + code - 4096
    ram = pc + 4096
    words = [
        0x08000000 | ((pc + 8 * 4) >> 2), 0,  # skip subroutine
        0x27BDFFF0,  # addiu sp,sp,-16
        0xFFBF0000,  # sd ra,(sp)
        0xDFBF0000,  # ld ra,(sp)
        0x27BD0010,  # addiu sp,sp,16
        0x03E00008, 0,  # jr ra
        0x3C100000 | (ram >> 16), 0x36100000 | (ram & 65535),
        0x261D0080,  # addiu sp,s0,128
        0x3C190000 | ((pc + 8) >> 16), 0x37390000 | ((pc + 8) & 65535),
        # Materialize a unique two-word marker only in live RAM.
        0x3C124BA7, 0x36522F31, 0xAE120000,
        0x3C125E3C, 0x36529D76, 0xAE120004,
        0x8E040008,     # poll: lw a0,8(s0)
        0x0320F809, 0,  # jalr ra,t9
        0x1080FFFC, 0,  # beq a0,zero,poll
    ]
    body = pack(f'<{len(words)}I', *words) + elf[wait:end]
    assert len(body) < 4096
    elf.extend(bytes(code + 4096 + 128 - len(elf)))
    elf[code:code + len(body)] = body
    pack_into('<II', elf, wait, 0x08000000 | (pc >> 2), 0)
    pack_into('<II', elf, 52 + 16, len(elf) - 4096, len(elf) - 4096)
    return elf
