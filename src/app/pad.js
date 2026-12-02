import { WIDTH } from '../core/page.js';

/**
 * Sets up a drawing pad with pointer event handling
 * @param {HTMLCanvasElement} canvas - The canvas element to draw on
 * @param {Function} onChange - Callback called when a stroke ends
 * @returns {{ clear: Function, stamp: Function, toBitmap: Function }}
 */
export function setupPad(canvas, onChange) {
  const g = canvas.getContext('2d');
  
  // Initialize with white background
  g.fillStyle = 'white';
  g.fillRect(0, 0, canvas.width, canvas.height);
  
  // Drawing settings
  g.strokeStyle = 'black';
  g.lineWidth = 3;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  
  let isDrawing = false;
  let lastX = 0;
  let lastY = 0;
  
  // Map CSS coordinates to canvas coordinates
  const getCanvasCoords = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  };
  
  const startDrawing = (e) => {
    isDrawing = true;
    const coords = getCanvasCoords(e.clientX, e.clientY);
    lastX = coords.x;
    lastY = coords.y;
    
    // Start a new path
    g.beginPath();
    g.moveTo(lastX, lastY);
  };
  
  const draw = (e) => {
    if (!isDrawing) return;
    
    const coords = getCanvasCoords(e.clientX, e.clientY);
    
    g.lineTo(coords.x, coords.y);
    g.stroke();
    
    lastX = coords.x;
    lastY = coords.y;
  };
  
  const stopDrawing = () => {
    if (isDrawing) {
      isDrawing = false;
      g.beginPath(); // Reset path
      onChange();
    }
  };
  
  // Mouse events
  canvas.addEventListener('mousedown', startDrawing);
  canvas.addEventListener('mousemove', draw);
  canvas.addEventListener('mouseup', stopDrawing);
  canvas.addEventListener('mouseleave', stopDrawing);
  
  // Touch events
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const touch = e.touches[0];
    startDrawing({ clientX: touch.clientX, clientY: touch.clientY });
  });
  
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const touch = e.touches[0];
    draw({ clientX: touch.clientX, clientY: touch.clientY });
  });
  
  canvas.addEventListener('touchend', (e) => {
    e.preventDefault();
    stopDrawing();
  });
  
  // Pointer events (pen)
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'pen') {
      startDrawing(e);
    }
  });
  
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'pen') {
      draw(e);
    }
  });
  
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'pen') {
      stopDrawing();
    }
  });
  
  // Clear function - fills with white
  const clear = () => {
    g.fillStyle = 'white';
    g.fillRect(0, 0, canvas.width, canvas.height);
    onChange();
  };
  
  // Stamp function - clears bottom band and writes text
  const stamp = (text) => {
    // Clear the bottom band (y >= 148)
    g.fillStyle = 'white';
    g.fillRect(0, 148, canvas.width, canvas.height - 148);
    
    // Set text style
    g.fillStyle = 'black';
    g.font = 'bold 20px monospace';
    g.textBaseline = 'top';
    
    // Word wrap the text to 368px width
    const maxWidth = 368;
    const lineHeight = 22;
    const startX = 8;
    let startY = 150;
    
    const words = text.split(' ');
    let line = '';
    
    for (let i = 0; i < words.length; i++) {
      const testLine = line + words[i] + ' ';
      const metrics = g.measureText(testLine);
      
      if (metrics.width > maxWidth && i > 0) {
        g.fillText(line.trim(), startX, startY);
        line = words[i] + ' ';
        startY += lineHeight;
      } else {
        line = testLine;
      }
    }
    
    // Draw the last line
    if (line.trim().length > 0) {
      g.fillText(line.trim(), startX, startY);
    }
    
    onChange();
  };
  
  // toBitmap function - exactly as specified
  // Standard resolution: each encoded line = OR of two canvas rows (thin strokes survive). 192 rows -> 96 lines.
  const toBitmap = () => {
    const d = g.getImageData(0, 0, canvas.width, canvas.height).data, H = canvas.height / 2, px = new Uint8Array(WIDTH * H);
    const ink = (i) => 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2] < 140;
    for (let y = 0; y < H; y++) for (let x = 0; x < WIDTH; x++) px[y * WIDTH + x] = ink(2 * y * WIDTH + x) || ink((2 * y + 1) * WIDTH + x) ? 1 : 0;
    return { width: WIDTH, height: H, pixels: px };
  };
  
  return { clear, stamp, toBitmap };
}
