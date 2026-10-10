// CDP screencast instead of page.screenshot in a loop: screenshots stall the
// compositor (and so the animation we are trying to time), the screencast
// hands over the frames the page actually painted, each with its timestamp.
import fs from 'node:fs';
import path from 'node:path';

export async function startRecording(page, dir, { quality = 80, maxWidth = 1440 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let t0 = null;
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const ts = metadata.timestamp * 1000;
    if (t0 === null) t0 = ts;
    const ms = Math.round(ts - t0);
    const file = path.join(dir, `${String(ms).padStart(6, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ ms, file });
    try { await cdp.send('Page.screencastFrameAck', { sessionId }); } catch {}
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality, maxWidth, everyNthFrame: 1 });
  return {
    frames,
    now: () => (t0 === null ? 0 : Date.now() - 0),
    async stop() {
      await cdp.send('Page.stopScreencast').catch(() => {});
      await cdp.detach().catch(() => {});
      return frames;
    },
  };
}

// Keep one frame per `step` ms (the nearest painted frame at or before it),
// so a transition reads as an even 100 ms strip.
export function resample(frames, step = 100) {
  if (!frames.length) return [];
  const end = frames[frames.length - 1].ms;
  const out = [];
  let i = 0;
  for (let t = 0; t <= end; t += step) {
    while (i + 1 < frames.length && frames[i + 1].ms <= t) i++;
    out.push({ t, file: frames[i].file });
  }
  return out;
}
