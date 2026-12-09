import fs from 'node:fs';

for (const file of ['public/index.html', 'public/assets/app.js']) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const sinks = ['insertAdjacentHTML', 'dangerouslySetInnerHTML', '.innerHTML', 'eval(', 'new Function('];
  lines.forEach((l, i) => {
    for (const s of sinks) {
      if (l.includes(s)) {
        console.log(`${file}:${i + 1}: [${s}] ${l.trim()}`);
      }
    }
  });
}
console.log('HTML/JS sink scan complete.');
