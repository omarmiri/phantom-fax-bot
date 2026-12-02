let ctx = null;
export function audio() {                       // call only inside a click handler (iOS needs a user gesture)
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}

export function wav(samples, fs) {               // mono 16-bit PCM
  const b = new ArrayBuffer(44 + samples.length * 2), v = new DataView(b);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, fs, true);
  v.setUint32(28, fs * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([b], { type: 'audio/wav' });
}

// Opens the mic with ALL voice processing off (it destroys modem tones) and streams Float32 chunks to onChunk.
export async function openMic(onChunk) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('Open the https:// address: the mic needs HTTPS');
  const a = audio();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  await a.resume().catch(() => {});
  const src = a.createMediaStreamSource(stream), mute = a.createGain();
  mute.gain.value = 0; mute.connect(a.destination);
  let node;
  try {
    await a.audioWorklet.addModule(import.meta.env.BASE_URL + 'capture-worklet.js');
    node = new AudioWorkletNode(a, 'capture');
    node.port.onmessage = (e) => onChunk(e.data);
  } catch {                                      // fallback for browsers where the worklet won't load
    node = a.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)));
  }
  src.connect(node).connect(mute);
  const analyser = a.createAnalyser(); analyser.fftSize = 2048; src.connect(analyser);
  return { analyser, sampleRate: a.sampleRate, stop() { stream.getTracks().forEach((t) => t.stop()); src.disconnect(); node.disconnect(); } };
}
