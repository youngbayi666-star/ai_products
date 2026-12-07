const fs = require('node:fs');
const path = require('node:path');

const read = (filename) => fs.readFileSync(path.join(__dirname, filename), 'utf8');
const output = process.argv[2];
if (!output) throw new Error('Provide an output HTML path.');
let markup = read('index.html');
const favicon = fs.readFileSync(path.join(__dirname, 'assets', 'favicon.svg')).toString('base64');
markup = markup.replace('assets/favicon.svg', `data:image/svg+xml;base64,${favicon}`);
let styles = 0;
markup = markup.replace(/<link rel="stylesheet" href="([\w.-]+\.css)(?:\?[^"]*)?">/g, (_, filename) => {
  const css = read(filename);
  if (/<\/style/i.test(css)) throw new Error(`Unsafe closing style sequence in ${filename}.`);
  styles += 1;
  return `<style>\n${css}\n</style>`;
});
const scripts = [];
markup = markup.replace(/\s*<script defer src="([^"?]+)(?:\?[^\"]+)?"><\/script>/g, (_, filename) => {
  const script = read(filename);
  if (/<\/script/i.test(script)) throw new Error(`Unsafe closing script sequence in ${filename}.`);
  scripts.push(`<script>\n${script}\n</script>`);
  return '';
});
if (!styles || !scripts.length || /<script\b[^>]*\bsrc=/i.test(markup)) {
  throw new Error('Expected PayDing to have local styles and deferred scripts.');
}
markup = markup.replace('</body>', () => `${scripts.join('\n')}\n</body>`);
fs.writeFileSync(output, markup, 'utf8');
