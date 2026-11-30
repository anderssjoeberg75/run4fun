import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createLatestSender } from './latestSender';

const screen = (n: number) => [Uint8Array.from([n])];
const tick = () => new Promise((r) => setImmediate(r));

describe('createLatestSender', () => {
  it('sends only the newest screen queued while a send is in flight', async () => {
    const sent: number[] = [];
    let release!: () => void;
    const sender = createLatestSender(async (frames) => {
      sent.push(frames[0][0]);
      if (sent.length === 1) await new Promise<void>((r) => (release = r));
    });
    sender.push(screen(1));
    sender.push(screen(2));
    sender.push(screen(3));
    await tick();
    release();
    await tick();
    await tick();
    assert.deepEqual(sent, [1, 3]);
  });

  it('keeps working after a failed send', async () => {
    const sent: number[] = [];
    const sender = createLatestSender(async (frames) => {
      sent.push(frames[0][0]);
      if (frames[0][0] === 1) throw new Error('BLE write failed');
    });
    sender.push(screen(1));
    await tick();
    await tick();
    sender.push(screen(2));
    await tick();
    await tick();
    assert.deepEqual(sent, [1, 2]);
  });
});
