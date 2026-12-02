// Kiro "Pre Tool Use" hook: block any agent edit to the modem and codec, which are proven over the air.
// Kiro passes the hook event as JSON on stdin. We don't depend on its exact shape: if the payload
// mentions a protected file at all, the edit is refused.
// Match only a JSON string value that IS the protected path (e.g. "path": "C:\\...\\src\\modem\\modem.js"),
// not file contents that merely import it (tests import '../src/core/page.js').
const PROTECTED = [/"(?:[^"\n]*[\\/])?src[\\/]+modem[\\/]+modem\.js"/i, /"(?:[^"\n]*[\\/])?src[\\/]+core[\\/]+page\.js"/i];

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', () => {
  const hit = PROTECTED.find((re) => re.test(input));
  // Reading the files is fine; only writing tools (write/append/replace/delete/edit/create, or an in-place sed) are blocked.
  const writes = /write|append|replace|delete|edit|create|move|rename|sed -i|Set-Content|Out-File/i.test(input);
  if (!hit || !writes) process.exit(0);
  const msg = 'BLOCKED: src/modem/modem.js and src/core/page.js are proven over the air and must not be edited. ' +
    'If you think they have a bug, write a failing test in tests/ and stop to ask the user.';
  console.log(msg);
  console.error(msg);
  process.exit(2);
});
