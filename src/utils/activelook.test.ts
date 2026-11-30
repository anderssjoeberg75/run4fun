import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { base64ToBytes } from './heartRate';
import {
  buildGlassesScreen,
  bytesToBase64,
  chunkFrame,
  clearFrame,
  encodeFrame,
  flushFrame,
  GlassesMetrics,
  holdFrame,
  textFrame,
} from './activelook';
import { formatDistance, formatPaceForUnit } from './units';

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

/** Reads the ASCII strings out of every txt (0x37) frame. */
function decodeTextFrames(frames: Uint8Array[]): string[] {
  return frames
    .filter((f) => f[1] === 0x37)
    .map((f) => {
      // 1-byte length frames: header is FF, cmd, format, len → data starts at 4; text after 7 bytes of params.
      const start = 4 + 7;
      const end = f.indexOf(0x00, start);
      return String.fromCharCode(...f.slice(start, end));
    });
}

const RUN: GlassesMetrics = {
  elapsedSeconds: 754,
  distanceMeters: 2450,
  currentPaceSecondsPerKm: 312,
  avgPaceSecondsPerKm: 305,
  units: 'km',
};

describe('encodeFrame', () => {
  it('encodes the documented clear command', () => {
    assert.equal(hex(encodeFrame(0x01)), 'FF010005AA');
    assert.equal(hex(clearFrame()), 'FF010005AA');
  });

  it('switches to a 2-byte big-endian length when the frame exceeds 255 bytes', () => {
    const frame = encodeFrame(0x37, new Array(300).fill(0));
    // FF + cmd + format + 2 length bytes + 300 data + AA
    assert.equal(frame.length, 306);
    assert.equal(frame[2], 0x10);
    assert.equal(frame[3], 0x01);
    assert.equal(frame[4], 0x32);
    assert.equal(frame[frame.length - 1], 0xaa);
  });
});

describe('textFrame', () => {
  it('matches the documented txt example', () => {
    assert.equal(
      hex(textFrame(152, 128, 4, 2, 15, 'hello 4')),
      'FF3700140098008004020F68656C6C6F203400AA'
    );
  });

  it('replaces non-ASCII characters with ?', () => {
    const frame = textFrame(0, 0, 4, 1, 15, 'Löp');
    const text = frame.slice(11, frame.length - 2);
    assert.deepEqual(Array.from(text), [0x4c, 0x3f, 0x70]);
    assert.ok(Array.from(text).every((b) => b < 0x80));
  });
});

describe('bytesToBase64', () => {
  it('encodes bytes the way react-native-ble-plx expects and round-trips', () => {
    assert.equal(bytesToBase64(Uint8Array.from([0xff, 0x01, 0x00, 0x05, 0xaa])), '/wEABao=');
    const bytes = textFrame(152, 128, 4, 2, 15, 'hello 4');
    assert.deepEqual(Array.from(base64ToBytes(bytesToBase64(bytes))), Array.from(bytes));
  });
});

describe('chunkFrame', () => {
  it('splits a frame into MTU-3 sized chunks in order', () => {
    const frame = Uint8Array.from({ length: 50 }, (_, i) => i);
    const chunks = chunkFrame(frame, 23);
    assert.deepEqual(chunks.map((c) => c.length), [20, 20, 10]);
    assert.deepEqual(Array.from(chunks.flatMap((c) => Array.from(c))), Array.from(frame));
  });

  it('keeps a frame whole when it fits', () => {
    assert.equal(chunkFrame(new Uint8Array(50), 247).length, 1);
  });
});

describe('buildGlassesScreen', () => {
  it('starts every screen by resetting any hold left over from an aborted screen', () => {
    assert.equal(hex(buildGlassesScreen(null)[0]), 'FF390006FFAA');
    assert.equal(hex(buildGlassesScreen(RUN)[0]), 'FF390006FFAA');
  });

  it('shows a ready screen when no workout is running', () => {
    const frames = buildGlassesScreen(null);
    assert.equal(hex(frames[1]), hex(holdFrame()));
    assert.equal(hex(frames[2]), hex(clearFrame()));
    assert.equal(hex(frames[frames.length - 1]), hex(flushFrame()));
    assert.ok(decodeTextFrames(frames).includes('Run4fun - redo'));
  });

  it('shows time, distance and pace without pulse rows when no strap is paired', () => {
    const texts = decodeTextFrames(buildGlassesScreen(RUN)).join('|');
    for (const v of ['12:34', '2.45', '5:12', '5:05']) assert.ok(texts.includes(v), `missing ${v}`);
    assert.ok(!texts.includes('PULS'));
  });

  it('shows -- for a missing live pulse and the average when the strap is paired', () => {
    const texts = decodeTextFrames(buildGlassesScreen({ ...RUN, heartRate: null, avgHeartRate: 138 }));
    assert.ok(texts.some((t) => t.includes('PULS') && t.includes('--')));
    assert.ok(texts.some((t) => t.includes('138')));
  });

  it('uses the selected unit for distance and pace', () => {
    const texts = decodeTextFrames(buildGlassesScreen({ ...RUN, units: 'mi' })).join('|');
    assert.ok(texts.includes(formatDistance(2450, 'mi')));
    assert.ok(texts.includes(formatPaceForUnit(312, 'mi')));
  });
});
