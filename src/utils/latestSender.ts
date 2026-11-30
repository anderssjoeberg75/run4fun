/**
 * Sends one screen at a time. Screens pushed while a send is in flight replace each
 * other, so a slow link shows the newest numbers instead of building up a backlog.
 */
export function createLatestSender(send: (frames: Uint8Array[]) => Promise<void>): {
  push(frames: Uint8Array[]): void;
} {
  let busy = false;
  let pending: Uint8Array[] | null = null;

  const run = async (frames: Uint8Array[]) => {
    busy = true;
    try {
      await send(frames);
    } catch {
      // A dropped screen is fine; the next one follows within a second.
    }
    busy = false;
    const next = pending;
    pending = null;
    if (next) void run(next);
  };

  return {
    push(frames) {
      if (busy) pending = frames;
      else void run(frames);
    },
  };
}
