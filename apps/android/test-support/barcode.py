"""Writes a synthetic UPC-A picture for the emulator camera: python barcode.py OUTPUT.png"""
import struct
import sys
import zlib

DIGITS = '036000291452'
LEFT = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
bars = '101' + ''.join(LEFT[int(d)] for d in DIGITS[:6]) + '01010'
bars += ''.join(LEFT[int(d)].translate({48: '1', 49: '0'}) for d in DIGITS[6:]) + '101'
# The emulator shows a portrait cut from the top left corner of the picture.
WIDTH, HEIGHT, MODULE = 1280, 960, 4
left = 76
line = bytearray(b'\xff' * WIDTH)
for index, bar in enumerate(bars):
    if bar == '1':
        line[left + index * MODULE:left + (index + 1) * MODULE] = bytes(MODULE)
blank = b'\0' + b'\xff' * WIDTH
rows = b''.join(b'\0' + bytes(line) if 260 <= y < 700 else blank for y in range(HEIGHT))


def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))


with open(sys.argv[1], 'wb') as output:
    output.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', WIDTH, HEIGHT, 8, 0, 0, 0, 0)) +
                 chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
