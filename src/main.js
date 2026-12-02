import './style.css';
import './bot/faxbot.css';
import { createFaxBot } from './bot/faxbot.js';
import { setupPad } from './app/pad.js';
import { encodePage } from './core/page.js';
import { estimateAirtimeSeconds } from './modem/modem.js';

export const bot = createFaxBot(document.getElementById('bot'), { art: import.meta.env.BASE_URL + 'art/' });
export const say = (t) => { document.getElementById('live').textContent = t; };   // screen-reader announcement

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
  
  // Stamp default text on load
  pad.stamp(textInput.value);
});
