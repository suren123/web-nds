"""Construct an original tiny ARM11 3DSX. Draw red and green via the LCD fill registers."""
import struct


def make_homebrew():
    text = bytearray(4096)
    offset = 0

    def emit(*words):
        nonlocal offset
        for word in words:
            struct.pack_into('<I', text, offset, word)
            offset += 4

    def load(reg, value):
        literal = offset + 8 + 0x400
        struct.pack_into('<I', text, literal, value)
        emit(0xe59f0400 | reg << 12)  # ldr reg, [pc, #0x400]

    def ipc(*words):
        for i, word in enumerate(words):
            load(3, word)
            emit(0xe5863000 | i * 4)  # str r3,[r6, offset]
        emit(0xe1a00007, 0xef000032)  # mov r0,r7; svcSendSyncRequest

    # The test owns a fixed image mapped at virtual address 0x100000.
    text[0x800:0x805] = b'srv:\0'
    struct.pack_into('<II', text, 0x810, 0x010000ff, 0x0100ff00)
    emit(0xee1d6f70, 0xe2866080)  # read TLS into r6, then add command buffer offset
    load(1, 0x100800)
    emit(0xef00002d, 0xe1a07001)  # connect to srv:, save handle in r7
    ipc(0x10002, 0x20, 0)  # register client
    ipc(0x50100, *struct.unpack('<II', b'gsp::Gpu'), 8, 0)
    emit(0xe596700c)  # load GSP handle into r7
    ipc(0x160042, 0, 0, 0xffff8001)  # acquire GPU right for current process
    ipc(0x10082, 0x202204, 4, 0x10002, 0x100810)
    ipc(0x10082, 0x202a04, 4, 0x10002, 0x100814)
    load(0, 16_000_000)
    emit(0xe3a01000, 0xef00000a, 0xeafffffb)  # sleep in a loop
    header = struct.pack('<4sHH6I', b'3DSX', 32, 8, 0, 0, 4096, 4096, 4096, 0)
    return header + bytes(24) + text + bytes(8192)
