import './style.css';
import './bot/faxbot.css';
import { createFaxBot, readLevels } from './bot/faxbot.js';
import { setupPad } from './app/pad.js';
import { encodePage, planTransmission, WIDTH } from './core/page.js';
import { estimateAirtimeSeconds, modulate, simulateChannel } from './modem/modem.js';
import { audio, wav, openMic } from './audio/audio.js';
import { send } from './app/send.js';
import { makeReceiver } from './app/receive.js';
import { addPage, listPages, deletePage } from './storage/inbox.js';

export const bot = createFaxBot(document.getElementById('bot'), { art: import.meta.env.BASE_URL + 'art/' });
export const say = (t) => { document.getElementById('live').textContent = t; };   // screen-reader announcement

// Render a page canvas (384 wide, each encoded line drawn twice, ink #1a1a1a on paper #f4f1e8)
function renderPage(page) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = page.height * 2; // Each encoded line drawn twice (standard resolution)
  
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(WIDTH, page.height * 2);
  
  // Draw each encoded line twice with ink and paper colors
  for (let y = 0; y < page.height * 2; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const on = page.pixels[Math.floor(y / 2) * WIDTH + x];
      const o = 4 * (y * WIDTH + x);
      // Ink color: #1a1a1a, Paper color: #f4f1e8
      img.data[o] = on ? 26 : 244;
      img.data[o + 1] = on ? 26 : 241;
      img.data[o + 2] = on ? 26 : 232;
      img.data[o + 3] = 255;
    }
  }
  
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Open full-screen page viewer
function openViewer(page) {
  // Create overlay
  const overlay = document.createElement('div');
  overlay.className = 'page-viewer';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Full size page viewer');
  
  // Create content container
  const content = document.createElement('div');
  content.className = 'page-viewer-content';
  
  // Render the page
  const canvas = renderPage(page);
  canvas.className = 'page-viewer-canvas';
  
  // Create button container
  const buttons = document.createElement('div');
  buttons.className = 'page-viewer-actions';
  
  // Save PNG button
  const saveBtn = document.createElement('button');
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = 'Save PNG';
  saveBtn.addEventListener('click', () => {
    canvas.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `phantom-fax-${page.id || Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
  });
  
  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.className = 'btn btn-secondary';
  closeBtn.textContent = 'Close';
  // One close path for button, backdrop and Escape, so the Escape listener never outlives the overlay.
  const close = () => {
    document.removeEventListener('keydown', handleEscape);
    if (overlay.isConnected) overlay.remove();
  };
  closeBtn.addEventListener('click', close);
  
  buttons.appendChild(saveBtn);
  buttons.appendChild(closeBtn);
  
  content.appendChild(canvas);
  content.appendChild(buttons);
  overlay.appendChild(content);
  
  // Close on backdrop click
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  
  // Close on Escape key
  function handleEscape(e) { if (e.key === 'Escape') close(); }
  document.addEventListener('keydown', handleEscape);
  
  // Add to DOM
  document.body.appendChild(overlay);
  
  // Move focus to Close button
  closeBtn.focus();
}

// Tab switching and pad setup
document.addEventListener('DOMContentLoaded', () => {
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');
  
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabName = btn.getAttribute('data-tab');
      
      // Remove active class from all buttons and panels
      tabBtns.forEach(b => b.classList.remove('active'));
      tabPanels.forEach(p => p.classList.remove('active'));
      
      // Add active class to clicked button and corresponding panel
      btn.classList.add('active');
      document.getElementById(`tab-${tabName}`).classList.add('active');
    });
  });
  
  // SNR slider value display update
  const snrSlider = document.getElementById('snr');
  const snrValue = document.getElementById('snr-value');
  
  if (snrSlider && snrValue) {
    snrSlider.addEventListener('input', () => {
      snrValue.textContent = `${snrSlider.value} dB`;
    });
  }
  
  // Setup drawing pad
  const canvas = document.getElementById('pad');
  const modeSel = document.getElementById('mode');
  const estimateEl = document.getElementById('estimate');
  const textInput = document.getElementById('text');
  
  const updateEstimate = () => {
    const bitmap = pad.toBitmap();
    const frames = encodePage(bitmap, 1);
    const airtime = estimateAirtimeSeconds(
      frames.map((f) => f.length),
      { sampleRate: 48000, mode: modeSel.value, handshake: false }
    );
    estimateEl.textContent = `${frames.length} frames · ≈ ${Math.round(airtime)} s of screaming per pass`;
  };
  
  const pad = setupPad(canvas, updateEstimate);
  
  // Wire up buttons
  document.getElementById('clear').addEventListener('click', () => {
    pad.clear();
  });
  
  document.getElementById('stamp').addEventListener('click', () => {
    pad.stamp(textInput.value);
  });
  
  // Update estimate when mode changes
  modeSel.addEventListener('change', updateEstimate);
  
  // Send, Stop, and WAV download functionality
  const sendBtn = document.getElementById('send');
  const stopBtn = document.getElementById('stop');
  const wavBtn = document.getElementById('wav');
  const passesSel = document.getElementById('passes');
  let tx = null;
  
  sendBtn.addEventListener('click', () => {
    const onDone = () => {
      sendBtn.hidden = false;
      stopBtn.hidden = true;
      tx = null;
    };
    
    tx = send({
      bitmap: pad.toBitmap(),
      mode: modeSel.value,
      passes: +passesSel.value,
      bot,
      say,
      onDone
    });
    
    sendBtn.hidden = true;
    stopBtn.hidden = false;
  });
  
  stopBtn.addEventListener('click', () => {
    if (tx) tx.stop();
  });
  
  wavBtn.addEventListener('click', () => {
    const frames = encodePage(pad.toBitmap());
    const plan = planTransmission(frames, 2);
    const { samples } = modulate(plan, { sampleRate: 48000, mode: modeSel.value, handshake: true });
    const blob = wav(samples, 48000);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'phantom-fax.wav';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000); // revoking at once can cancel the download in Safari/Firefox
  });
  
  // Stamp default text on load
  pad.stamp(textInput.value);
  
  // Listen button (toggles the mic)
  const listenBtn = document.getElementById('listen');
  const btnSavePartial = document.getElementById('btnSavePartial');
  let mic = null, raf = 0;
  let currentPage = null; // Track the page currently being received
  let liveRx = null; // Keep receiver to allow partial page save after stopping
  
  // Save page to inbox, open viewer, and re-render
  const saveToInbox = async (page) => {
    currentPage = page; // Store current page
    await addPage(page);
    openViewer(page); // Open viewer with the new page
    renderInbox();
  };
  
  // Render inbox list
  const renderInbox = async () => {
    const inboxEl = document.getElementById('inbox');
    const pages = await listPages();
    
    if (pages.length === 0) {
      inboxEl.innerHTML = '<p class="empty-state">No ghosts yet. Go to RECEIVE and press LISTEN.</p>';
      return;
    }
    
    // Sort newest first
    pages.sort((a, b) => b.receivedAt - a.receivedAt);
    
    inboxEl.innerHTML = '';
    
    pages.forEach(page => {
      const card = document.createElement('div');
      card.className = 'inbox-card';
      
      // Use renderPage function
      const canvas = renderPage(page);
      canvas.className = 'inbox-canvas';
      
      // Make canvas tappable to open viewer
      canvas.style.cursor = 'pointer';
      canvas.setAttribute('role', 'button');
      canvas.setAttribute('tabindex', '0');
      canvas.setAttribute('aria-label', 'View full size page');
      canvas.addEventListener('click', () => openViewer(page));
      canvas.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openViewer(page);
        }
      });
      
      // Format time
      const time = new Date(page.receivedAt).toLocaleString();
      
      // Create card content
      const info = document.createElement('div');
      info.className = 'inbox-info';
      
      // Show partial status if applicable
      let partialLabel = '';
      if (page.partial && page.linesReceived !== undefined && page.linesTotal !== undefined) {
        const percent = Math.round(100 * page.linesReceived / page.linesTotal);
        partialLabel = `<p class="inbox-partial" style="color: #ff5a36;">PARTIAL · ${percent}%</p>`;
      }
      
      info.innerHTML = `
        ${partialLabel}
        <p class="inbox-time">Received: ${time}</p>
        <div class="inbox-actions">
          <button class="btn btn-secondary btn-download" data-id="${page.id}">Download PNG</button>
          <button class="btn btn-secondary btn-delete" data-id="${page.id}">Delete</button>
        </div>
      `;
      
      card.appendChild(canvas);
      card.appendChild(info);
      inboxEl.appendChild(card);
      
      // Wire up download button
      card.querySelector('.btn-download').addEventListener('click', () => {
        canvas.toBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `phantom-fax-${page.id}.png`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
        });
      });
      
      // Wire up delete button
      card.querySelector('.btn-delete').addEventListener('click', async () => {
        await deletePage(page.id);
        renderInbox();
      });
    });
  };
  
  // Render inbox on load
  renderInbox();
  
  // Wire up bot paper tap to open viewer
  setTimeout(() => {
    const paper = document.querySelector('#bot .fb-paper');
    if (paper) {
      paper.style.cursor = 'pointer';
      paper.setAttribute('role', 'button');
      paper.setAttribute('tabindex', '0');
      paper.setAttribute('aria-label', 'View current page');
      paper.addEventListener('click', () => {
        if (currentPage) {
          openViewer(currentPage);
        }
      });
      paper.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && currentPage) {
          e.preventDefault();
          openViewer(currentPage);
        }
      });
    }
  }, 100);
  
  // Update partial save button every 500ms
  const partialUpdateInterval = setInterval(() => {
    if (liveRx) {
      const p = liveRx.partial();
      if (p) {
        const percent = Math.round(100 * p.linesReceived / p.linesTotal);
        btnSavePartial.textContent = `SAVE PARTIAL PAGE (${percent}%)`;
        btnSavePartial.hidden = false;
      } else {
        btnSavePartial.hidden = true;
      }
    } else {
      btnSavePartial.hidden = true;
    }
  }, 500);
  
  // Save partial page button click
  btnSavePartial.addEventListener('click', async () => {
    if (liveRx) {
      const p = liveRx.partial();
      if (p) {
        await saveToInbox(p);
        btnSavePartial.hidden = true;
      }
    }
  });
  
  listenBtn.onclick = async () => {
    if (mic) {
      mic.stop();
      mic = null;
      cancelAnimationFrame(raf);
      bot.setState('idle');
      listenBtn.textContent = 'LISTEN';
      return;
    }
    try {
      mic = await openMic((chunk) => liveRx.push(chunk));
      liveRx = makeReceiver(mic.sampleRate, { bot, say, onPage: saveToInbox });
      bot.setState('listening');
      say('Listening');
      listenBtn.textContent = 'STOP LISTENING';
      const fb = new Uint8Array(1024), tb = new Float32Array(2048);
      const loop = () => {
        bot.setLevel(readLevels(mic.analyser, mic.sampleRate, fb, tb).rms);
        raf = requestAnimationFrame(loop);
      };
      loop();
    } catch (e) {
      mic = null;
      liveRx = null;
      bot.setState('error', 'NO MIC');
      say(`Microphone unavailable: ${e.message}`);
    }
  };
  
  // Line test button (single device simulation)
  const linetestBtn = document.getElementById('linetest');
  const snr = document.getElementById('snr');
  
  linetestBtn.addEventListener('click', () => {
    const fs = 48000, plan = planTransmission(encodePage(pad.toBitmap()), 2);
    const { samples } = modulate(plan, { sampleRate: fs, mode: modeSel.value, handshake: true });
    const room = simulateChannel(samples, fs, { snrDb: +snr.value, gain: 0.3, echoDelayMs: 6, echoGain: 0.3, clockPpm: 120, leadingSilenceMs: 300 }, Date.now() | 0);
    liveRx = makeReceiver(fs, { bot, say, onPage: saveToInbox });
    bot.setState('listening');
    let i = 0; const step = 2400 * 8;                // 8x real time
    const tick = () => { liveRx.push(room.subarray(i, i + step)); bot.setLevel(0.5); i += step; if (i < room.length) setTimeout(tick, 50); else liveRx.push(new Float32Array(fs)); };
    tick();
  });
  
  // File input (decode audio file)
  const fileInput = document.getElementById('file');
  fileInput.addEventListener('change', async () => {
    if (!fileInput.files || fileInput.files.length === 0) return;
    const file = fileInput.files[0];
    
    try {
      const buf = await audio().decodeAudioData(await file.arrayBuffer());
      const samples = buf.getChannelData(0);
      liveRx = makeReceiver(buf.sampleRate, { bot, say, onPage: saveToInbox });
      
      bot.setState('listening');
      say('Decoding file');
      
      // Feed in chunks of 2400 samples, with setTimeout between batches
      const chunkSize = 2400;
      let i = 0;
      
      const processBatch = () => {
        // Process 20 chunks at a time
        for (let batch = 0; batch < 20 && i < samples.length; batch++) {
          const end = Math.min(i + chunkSize, samples.length);
          liveRx.push(samples.subarray(i, end));
          i = end;
        }
        
        if (i < samples.length) {
          setTimeout(processBatch, 0);
        } else {
          // Push 1 second of silence to flush
          liveRx.push(new Float32Array(buf.sampleRate));
        }
      };
      
      processBatch();
    } catch (e) {
      bot.setState('error', 'BAD FILE');
      say(`Failed to decode audio: ${e.message}`);
    }
    
    // Clear the input so the same file can be selected again
    fileInput.value = '';
  });
});
