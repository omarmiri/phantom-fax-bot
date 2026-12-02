import { modulate } from '../modem/modem.js';
import { encodePage, planTransmission } from '../core/page.js';
import { readLevels } from '../bot/faxbot.js';
import { audio } from '../audio/audio.js';

// passes: 1, 2 … or 0 = repeat until stopped (loops the data, handshake plays once)
export function send({ bitmap, mode, passes, bot, say, onDone }) {
  const a = audio(), frames = encodePage(bitmap), repeat = passes === 0;
  const plan = planTransmission(frames, repeat ? 1 : passes);
  const { samples, timeline } = modulate(plan, { sampleRate: a.sampleRate, mode, handshake: true });
  const buf = a.createBuffer(1, samples.length, a.sampleRate); buf.copyToChannel(samples, 0);
  const src = a.createBufferSource(); src.buffer = buf;
  const an = a.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.3;
  src.connect(an).connect(a.destination);
  if (repeat) { src.loop = true; src.loopStart = timeline[0] / a.sampleRate; }
  const t0 = a.currentTime + 0.05; src.start(t0);
  const fb = new Uint8Array(an.frequencyBinCount), tb = new Float32Array(an.fftSize), passLen = samples.length - timeline[0];
  bot.setState('handshake'); say('Handshaking');
  let raf;
  const tick = () => {
    let s = (a.currentTime - t0) * a.sampleRate;
    const { rms, bands } = readLevels(an, a.sampleRate, fb, tb);
    bot.setLevel(rms, bands);
    if (s >= timeline[0]) {
      if (bot.state !== 'transmitting') { bot.setState('transmitting'); say('Transmitting'); }
      if (repeat) s = timeline[0] + ((s - timeline[0]) % passLen);
      const i = timeline.filter((t) => t <= s).length;
      bot.setLcd(`TX ${((i - 1) % frames.length) + 1}/${frames.length}`);
      bot.setFeed((s - timeline[0]) / passLen);
    }
    raf = requestAnimationFrame(tick);
  };
  tick();
  src.onended = () => {
    cancelAnimationFrame(raf); bot.setLevel(0); bot.setState('complete', 'SENT ✓'); say('Page sent');
    setTimeout(() => bot.state === 'complete' && bot.setState('idle'), 2500);
    onDone?.();
  };
  return { stop: () => src.stop() };
}
