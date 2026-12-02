import './style.css';
import './bot/faxbot.css';
import { createFaxBot } from './bot/faxbot.js';

export const bot = createFaxBot(document.getElementById('bot'), { art: import.meta.env.BASE_URL + 'art/' });
export const say = (t) => { document.getElementById('live').textContent = t; };   // screen-reader announcement

// Tab switching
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
});
