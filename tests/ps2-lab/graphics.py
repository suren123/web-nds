"""Synthetic PS2 GS load for the Play! browser adapter. No external game data."""
from struct import pack, pack_into, unpack_from

from probe import build_elf


def build_graphics_elf(rows=8) -> bytearray:
    """Draw 16 shaded octagons per row per vertical blank over the probe's moving color.

    Each tile has a different scissor rectangle, alternating opaque and blended
    primitives. That should split Play!'s OpenGL draws into 128 triangle batches
    plus the background sprite. The image center remains in the gutter so the
    adapter can check that its blue channel stays 126 and its red channel moves.
    """
    data = build_elf()
    # Set DISPLAY2 magnification to 4×1. The 2560×448 readout now covers
    # the entire 640×448 buffer rather than a cropped section of this grid.
    display = data.index(pack('<III', 0x3C097261, 0x35297467, 0xAD0900A0), 4096)
    pack_into('<II', data, display, 0x3C090183, 0x35292280)
    # Extend the original packed A+D GIF tag, keeping its display setup and
    # animated background. Addresses and QWC below refer to probe.py.
    tag = 0x1200
    assert unpack_from('<QQ', data, tag) == (0x100000000000800A, 0xE)
    packet = data[tag:tag + 11 * 16]

    def register(index, value):
        packet.extend(pack('<QQ', value, index))

    def vertex(x, y, z, color):
        register(1, color)  # RGBAQ
        register(5, (x << 4) | (y << 20) | (z << 32))  # XYZ2

    # GS ALPHA_1: (source - destination) * source alpha + destination.
    register(0x42, 0x44)
    rim = [(0, -21), (11, -15), (15, 0), (11, 15),
           (0, 21), (-11, 15), (-15, 0), (-11, -15)]
    assert 1 <= rows <= 18
    for index in range(rows):
        row = index % 8
        for col in range(16):
            left, top = col * 40, row * 56
            cx, cy = left + 20, top + 28
            register(0x40, left | ((left + 39) << 16) | (top << 32) | ((top + 55) << 48))
            register(0, 0x0B | (((row + col) & 1) << 6))  # PRIM: Gouraud triangles, optional ABE
            edge = 0x60BD2010 + col * 10 + (row * 18 << 8)
            for i, (x, y) in enumerate(rim):
                nx, ny = rim[(i + 1) % len(rim)]
                vertex(cx, cy, 0xF00000, 0x60FFF5D0)
                vertex(cx + x, cy + y, 0xA00000, edge)
                vertex(cx + nx, cy + ny, 0xA00000, edge)

    qwc = len(packet) // 16
    assert qwc < 0x8000
    pack_into('<H', packet, 0, 0x8000 | (qwc - 1))  # EOP and NLOOP
    data[tag:] = packet
    # Update both sizes of the single ELF PT_LOAD segment and the GIF DMA QWC.
    size = len(data) - 4096
    pack_into('<II', data, 52 + 16, size, size)
    dma_count = data.index(pack('<II', 0x3529000B, 0xAD090020), 4096, tag)
    pack_into('<I', data, dma_count, 0x35290000 | qwc)

    # Replace the original fixed delay loop with a GS CSR.VSINT wait. The same
    # number of batches is requested per GS frame even when EE speed changes.
    delay = data.index(pack('<II', 0x3C0C0004, 0x358CFFFF), 4096, tag)
    jump, increment = unpack_from('<II', data, delay + 20)
    assert jump >> 26 == 2 and increment == 0x256B0005
    words = [
        0x3C0D1200,  # lui   $13,0x1200
        0x340E0008,  # ori   $14,$0,8
        0x8DAC1000,  # lw    $12,0x1000($13)
        0x000C6700,  # sll   $12,$12,28   (VSINT is bit 3)
        0x0180602A,  # slt   $12,$12,$0
        0x1180FFFC,  # beq   $12,$0,wait
        0,
        0xADAE1000,  # sw    $14,0x1000($13)   (acknowledge VSINT)
        increment,
        0x316B00FF,  # andi  $11,$11,255  (cycle the red channel only)
        # Round-trip that byte through FP conversion and both VUs' data RAM.
        # A broken JIT load/store or page map should stop the color changing.
        0x448B0000,  # mtc1  $11,$f0
        0x46800060,  # cvt.s.w $f1,$f0
        0x460008A4,  # cvt.w.s $f2,$f1
        0x440B1000,  # mfc1  $11,$f2
        0x3C0C1100,  # lui   $12,0x1100
        0x358C4000,  # ori   $12,$12,0x4000
        0x7D8B0000,  # sq    $11,0($12)
        0x798E0000,  # lq    $14,0($12)
        0x358C8000,  # ori   $12,$12,0x8000
        0x7D8E0000,  # sq    $14,0($12)
        0x798B0000,  # lq    $11,0($12)
        0x3C0F807E,  # lui   $15,0x807E
        0x35EF3200,  # ori   $15,$15,0x3200
        jump,
        0x016F5825,  # or    $11,$11,$15  (jump delay slot)
    ]
    assert delay + 4 * len(words) <= tag
    pack_into(f'<{len(words)}I', data, delay, *words)
    return data
