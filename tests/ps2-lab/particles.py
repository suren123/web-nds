"""Synthetic EE workload for the Play! browser tests. No external game data."""
from struct import pack, pack_into, unpack_from
import graphics

N = 1024


def build_cpu_elf(passes=112, graphics_load=False, rows=8, verify=False, wide=False) -> bytearray:
    """Use 1024 particles and ~30 EE instructions per particle/pass/VBlank.

    56 passes is ~1.72M instructions, 112 is ~3.44M, 144 is ~4.42M.
    About 4.9M ticks fit in an NTSC VBlank period (3.68M at EE75).
    Higher settings can exceed that budget and skip simulated updates.
    The optional graphics_load flag also draws 16 shaded tiles per row.
    """
    assert 1 <= passes <= 0x7fff
    grid = graphics.build_graphics_elf(rows)
    elf = grid if graphics_load else graphics.build_elf()
    base = 0x00100000
    # Retain the existing DMA packet, VBlank sync and animated center pixel.
    wait = grid.index(pack('<II', 0x3C0D1200, 0x340E0008), 4096, 0x1200)
    assert unpack_from('<I', elf, wait - 4)[0] == 0xAD090000
    end = grid.index(pack('<I', 0x016F5825), wait, 0x1200) + 4
    tail = bytes(grid[wait:end])
    start_pc = base + wait - 4096
    offset = ((len(elf) + 4095) & ~4095) + 16
    particle_addr = base + offset - 4096
    # Place mutable state in a separate page from code and the GS packet.
    elf.extend(bytes(offset + N * 16 - len(elf)))
    pack_into('<fff', elf, offset - 16, 0.9999, 0.015625, 0.002)
    for i in range(N):
        # Reproducible, deliberately mixed signs and phases.
        vals = [(((i + 1) * k + 13) % 1021 - 510) / d
                for k, d in [(631, 512), (127, 4096), (499, 512), (349, 4096)]]
        pack_into('<4f', elf, offset + 16*i, *vals)
    size = len(elf) - 4096
    pack_into('<II', elf, 52 + 16, size, size)

    # The wide version visits eight different routines per inner iteration.
    # Its larger instruction stream lives after the data, not in the small
    # gap before the packet. Both versions do the same physics calculations.
    batch = 4 if wide else 1
    if wide:
        code_pos = (len(elf) + 4095) & ~4095
        start_pc = base + code_pos - 4096
        pack_into('<II', elf, wait, 0x08000000 | (start_pc >> 2), 0)
    words = []
    emit = words.append
    pc = lambda: start_pc + 4 * len(words)
    def fp(op, dst, a, b):
        return 0x46000000 | b << 16 | a << 11 | dst << 6 | op
    def load(r, value):
        emit(0x3C000000 | r << 16 | value >> 16)
        emit(0x34000000 | r << 21 | r << 16 | (value & 0xffff))
    def branch(op, target):
        emit(op | (((target - pc() - 4) // 4) & 0xffff))

    # Skip the callable routines on entry.
    routines = []
    copies = batch * 2 if wide else 1
    emit(0x08000000 | ((start_pc + (2 + 10 * copies) * 4) >> 2))
    emit(0)
    for _ in range(copies):
        advance = pc()
        routines.append(advance)
        # f0=position, f1=velocity. Semi-implicit integration of a damped spring
        # with a sign-dependent restoring force. BLTZ uses the position sign bit.
        emit(fp(2, 1, 1, 4))            # mul.s f1,f1,f4
        emit(0x05C00003)                # bltz $14,positive_impulse
        emit(fp(2, 2, 0, 5))            # mul.s f2,f0,f5 (delay slot)
        emit(0x08000000 | ((advance + 6*4) >> 2))
        emit(fp(1, 1, 1, 6))            # sub.s f1,f1,f6 (delay slot)
        emit(fp(0, 1, 1, 6))            # add.s f1,f1,f6
        emit(fp(1, 1, 1, 2))            # sub.s f1,f1,f2
        emit(0x03E00008)                # jr $31
        emit(fp(0, 0, 0, 1))            # add.s f0,f0,f1 (delay slot)
        emit(0)
    assert pc() == start_pc + (2 + 10 * copies) * 4

    load(18, particle_addr)
    load(13, particle_addr + 16*N)
    if verify:
        # Reset one particle to a known seed on every frame. Leave the other
        # particles evolving continuously to exercise both branch directions.
        for k in (0, 4):
            load(14, unpack_from('<I', elf, offset + k)[0])
            emit(0xAE4E0000 | k)    # sw $14,k($18)
    emit(0x34100000 | passes)       # ori $16,$0,passes
    for reg in [4, 5, 6]:
        emit(0xC6400000 | reg << 16 | ((-16 + (reg-4)*4) & 0xffff))
    restart = pc()
    emit(0x02406021)                # addu $12,$18,$0
    particle = pc()
    for index, pos in enumerate(range(0, 16 * batch, 8)):
        emit(0xC5800000 | pos)      # lwc1 f0,pos($12)
        emit(0xC5810000 | (pos+4))  # lwc1 f1,pos+4($12)
        emit(0x0C000000 | (routines[index % copies] >> 2))
        emit(0x440E0000)            # mfc1 $14,f0 (delay slot)
        emit(0xE5800000 | pos)      # swc1 f0,pos($12)
        emit(0xE5810000 | (pos+4))  # swc1 f1,pos+4($12)
    emit(0x258C0000 | (16 * batch))  # addiu $12,$12,stride
    branch(0x158D0000, particle)    # bne $12,$13,particle
    emit(0)
    emit(0x2610FFFF)                # addiu $16,$16,-1
    branch(0x16000000, restart)     # bne $16,$0,restart
    emit(0)
    if verify:
        # Match the sign, exponent and top seven mantissa bits. On a bad
        # calculation, stop updating the color so check_frames will fail.
        def single(n):
            return unpack_from('<f', pack('<f', n))[0]
        damping, strength, impulse = unpack_from('<fff', elf, offset - 16)
        x, v = unpack_from('<ff', elf, offset)
        for _ in range(passes):
            v = single(single(single(v * damping) + (impulse if x < 0 else -impulse))
                       - single(x * strength))
            x = single(x + v)
        expected = unpack_from('<I', pack('<f', x))[0] >> 16
        emit(0x8E4E0000)            # lw $14,0($18)
        emit(0x000E7402)            # srl $14,$14,16
        emit(0x340F0000 | expected) # ori $15,$0,expected
        emit(0x15CFFFFF)            # bne $14,$15,here
        emit(0)
    code = pack(f'<{len(words)}I', *words) + tail
    if wide:
        elf.extend(bytes(code_pos - len(elf)) + code)
        pack_into('<II', elf, 52 + 16, len(elf) - 4096, len(elf) - 4096)
    else:
        assert wait + len(code) <= 0x1200
        elf[wait:wait+len(code)] = code
    return elf
