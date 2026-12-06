const fs = require('node:fs');
const path = require('node:path');

const read = (filename) => fs.readFileSync(path.join(__dirname, filename), 'utf8');
const output = process.argv[2];
if (!output) throw new Error('Provide an output HTML path.');
let markup = read('index.html');
const css = read('styles.css');
const favicon = fs.readFileSync(path.join(__dirname, 'assets', 'favicon.svg')).toString('base64');
markup = markup.replace('assets/favicon.svg', `data:image/svg+xml;base64,${favicon}`);
markup = markup.replace(/<link rel="stylesheet" href="styles\.css[^"\s]*">/, `<style>\n${css}\n</style>`);
const scripts = [];
markup = markup.replace(/\s*<script defer src="([^"?]+)(?:\?[^\"]+)?"><\/script>/g, (_, filename) => {
  const script = read(filename);
  if (/<\/script/i.test(script)) throw new Error(`Unsafe closing script sequence in ${filename}.`);
  scripts.push(`<script>\n${script}\n</script>`);
  return '';
});
if (scripts.length !== 5) throw new Error('Expected all five PayDing scripts.');
markup = markup.replace('</body>', () => `${scripts.join('\n')}\n</body>`);
fs.writeFileSync(output, markup, 'utf8');
