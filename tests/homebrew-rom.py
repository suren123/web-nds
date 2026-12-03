import struct
from pathlib import Path
import sys
words=[];fixes=[];labels={}
def emit(w):words.append(w)
def ldr(r,v):fixes.append((len(words),r,v));emit(0)
def label(n):labels[n]=len(words)
def branch(n,cond=14):emit((cond<<28)|0x0a000000|((labels[n]-len(words)-2)&0xffffff))
def io(address, value, instruction=0xe5801000):
    ldr(0,address);ldr(1,value);emit(instruction)

io(0x04000304,0x820f,0xe1c010b0)
if '--3d' in sys.argv[2:]:
    # Draw a red GX triangle with an oblique edge on a blue background.
    for address,value in [(0x04000000,0x00010108),(0x04001000,0x00010000),
                          (0x04000350,0x001f7c00),(0x04000440,0),(0x04000454,0),
                          (0x04000440,2),(0x04000454,0),(0x04000580,0xbfff0000),
                          (0x040004a4,0x001f00c0),(0x04000500,0),(0x04000480,0x001f)]:
        io(address,value)
    io(0x04000354,0x7fff,0xe1c010b0)
    for xy in (0xf400f400,0xf4000c00,0x0c00fc00):
        io(0x0400048c,xy)
        io(0x0400048c,0)
    io(0x04000504,0)
    io(0x04000540,0)
else:
    io(0x04000240,0x80,0xe5c01000)
    io(0x04000000,0x00020000)
    io(0x04001000,0x00010000)
    io(0x05000400,0x83e0,0xe1c010b0)
    ldr(0,0x06800000);ldr(1,0x801f);ldr(2,49152)
    label('fill');emit(0xe0c010b2);emit(0xe2522001);branch('fill',1)
ldr(0,0x04000130);ldr(2,0x02001000)
label('read');emit(0xe1d010b0);emit(0xe5821000);branch('read')
for i,r,v in fixes:
 off=len(words)*4-(i*4+8);words[i]=0xe59f0000|(r<<12)|off;words.append(v)
a9=struct.pack('<'+'I'*len(words),*words);a7=struct.pack('<I',0xeafffffe)
rom=bytearray(0x10000);rom[:12]=b'COURT TEST  ';rom[12:16]=b'####';rom[16:18]=b'00'
for off,vals in [(0x20,[0x200,0x02000000,0x02000000,len(a9)]),(0x30,[0x400,0x03800000,0x03800000,len(a7)])]:struct.pack_into('<4I',rom,off,*vals)
struct.pack_into('<I',rom,0x80,len(rom));struct.pack_into('<I',rom,0x84,0x200)
rom[0x200:0x200+len(a9)]=a9;rom[0x400:0x404]=a7
Path(sys.argv[1]).write_bytes(rom)
