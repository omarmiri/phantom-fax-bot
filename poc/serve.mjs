// Tiny static server for the POC. Run: node poc/serve.mjs  (serves poc/ on port 8642, all interfaces)
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

// Serves the whole project folder so /poc/ and /design/ share one origin; / redirects to /poc/.
const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT) || 8642;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav' };

const handler = async (req, res) => {
  const who = req.socket.remoteAddress || '';
  if (!/127\.0\.0\.1|::1$/.test(who)) console.log(`${new Date().toLocaleTimeString()} ${who} ${req.method} ${req.url}`);
  if (req.url === '/' || req.url === '/poc') { res.writeHead(302, { Location: '/poc/' }).end(); return; }
  if (/^\/(bot|faxbot|design\/faxbot)$/i.test(req.url)) { res.writeHead(302, { Location: '/design/faxbot/' }).end(); return; }
  if (req.method === 'POST' && req.url.includes('/upload?name=')) { // POC: save recordings for offline analysis
    const name = decodeURIComponent(req.url.split('=')[1]).replace(/[^\w.-]/g, '_');
    const parts = []; req.on('data', (c) => parts.push(c));
    req.on('end', async () => {
      const { mkdir, writeFile } = await import('node:fs/promises');
      await mkdir(join(root, 'poc', 'recordings'), { recursive: true });
      const buf = Buffer.concat(parts); await writeFile(join(root, 'poc', 'recordings', name), buf);
      console.log(`  SAVED recordings/${name} (${buf.length} bytes) from ${who}`); res.writeHead(204).end();
    });
    return;
  }
  if (req.method === 'POST' && req.url.endsWith('/diag')) { // client error reports, for debugging phones
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => { console.log(`  DIAG ${who}: ${body.slice(0, 2000)}`); res.writeHead(204).end(); });
    return;
  }
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([\\/])+/, '') || 'index.html';
  const file = join(root, /[\\/]$/.test(path) ? path + 'index.html' : path);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
};
const lan = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
http.createServer(handler).listen(port, '0.0.0.0', () => {
  console.log(`Phantom Fax POC on http://localhost:${port}`);
  lan.forEach((ip) => console.log(`  other devices, send only: http://${ip}:${port}`));
});
// Self-signed HTTPS so phones get mic access (generate poc/.cert with openssl; accept the warning once).
try {
  const key = await readFile(join(root, 'poc/.cert/key.pem')), cert = await readFile(join(root, 'poc/.cert/cert.pem'));
  https.createServer({ key, cert }, handler).listen(port + 1, '0.0.0.0', () =>
    lan.forEach((ip) => console.log(`  other devices, send + LISTEN: https://${ip}:${port + 1}  (accept the certificate warning)`)));
} catch { console.log('  (no .cert/ found, HTTPS disabled)'); }
