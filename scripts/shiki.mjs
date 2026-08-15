#!/usr/bin/env node
/*
 * Pre-renders every fenced code block under content/ with Shiki and writes the
 * markup to data/shiki.json, keyed by sha256("<lang>\n<code>").
 *
 * layouts/_default/_markup/render-codeblock.html looks each block up by the
 * same key, so highlighting is baked into the HTML and no highlighter is
 * shipped to the browser. Blocks with no entry fall back to a plain <pre>.
 *
 * Run after editing a code fence:  npm run highlight
 */

import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createHighlighter, bundledLanguages } from 'shiki';

const ROOT = path.resolve(import.meta.dirname, '..');
const CONTENT = path.join(ROOT, 'content');
const OUT = path.join(ROOT, 'data', 'shiki.json');
const THEME = 'vitesse-dark';
const FALLBACK_LANG = 'text';

/** Every .md file under content/. */
async function markdownFiles(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await markdownFiles(full)));
    else if (entry.name.endsWith('.md')) found.push(full);
  }
  return found.sort();
}

/*
 * Line-based fence scanner. A regex cannot be trusted here: fences may be
 * indented, may use ~~~, may contain shorter backtick runs, and the info
 * string may carry Hugo attributes ({linenos=true}).
 */
function fences(markdown) {
  const blocks = [];
  let open = null;

  for (const line of markdown.split('\n')) {
    const marker = /^([ \t]*)(`{3,}|~{3,})(.*)$/.exec(line);

    if (open) {
      const closes =
        marker &&
        marker[2][0] === open.char &&
        marker[2].length >= open.length &&
        marker[3].trim() === '';

      if (closes) {
        blocks.push({ lang: open.lang, code: open.body.join('\n') });
        open = null;
      } else {
        open.body.push(line.startsWith(open.indent) ? line.slice(open.indent.length) : line);
      }
      continue;
    }

    if (marker) {
      open = {
        char: marker[2][0],
        length: marker[2].length,
        indent: marker[1],
        lang: (marker[3].trim().split(/[\s{]/)[0] || '').toLowerCase(),
        body: [],
      };
    }
  }

  return blocks;
}

/** Must stay byte-identical to the key built in render-codeblock.html. */
function key(lang, code) {
  return createHash('sha256').update(`${lang}\n${code}`).digest('hex');
}

const normalize = (code) => code.replace(/^\n+|\n+$/g, '');

/*
 * Shiki paints its own background; the site paints code blocks itself, so keep
 * only the foreground colour and drop the background from the <pre>.
 */
const dropBackground = {
  name: 'drop-background',
  pre(node) {
    const color = /(?:^|;)\s*color\s*:\s*([^;]+)/.exec(String(node.properties.style ?? ''));
    if (color) node.properties.style = `color:${color[1].trim()}`;
    else delete node.properties.style;
  },
};

const files = await markdownFiles(CONTENT);
const blocks = [];
for (const file of files) {
  for (const block of fences(await readFile(file, 'utf8'))) {
    blocks.push({ ...block, code: normalize(block.code), file: path.relative(ROOT, file) });
  }
}

const requested = new Set(blocks.map((b) => b.lang || FALLBACK_LANG));
const unsupported = [...requested].filter((lang) => lang !== FALLBACK_LANG && !(lang in bundledLanguages));
const langs = [...requested].filter((lang) => lang in bundledLanguages);

const highlighter = await createHighlighter({ themes: [THEME], langs });
const rendered = {};
let reused = 0;

for (const block of blocks) {
  const lang = block.lang || FALLBACK_LANG;
  const id = key(lang, block.code);
  if (rendered[id]) {
    reused += 1;
    continue;
  }
  rendered[id] = highlighter.codeToHtml(block.code, {
    lang: langs.includes(lang) ? lang : FALLBACK_LANG,
    theme: THEME,
    transformers: [dropBackground],
  });
}

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, `${JSON.stringify(rendered, null, 0)}\n`);

const size = (Buffer.byteLength(JSON.stringify(rendered)) / 1024).toFixed(1);
console.log(
  `shiki: ${blocks.length} fences in ${files.length} files -> ${Object.keys(rendered).length} entries (${reused} duplicate), ${size} KB, theme ${THEME}`,
);
if (unsupported.length) console.warn(`shiki: no grammar for ${unsupported.join(', ')}; rendered as ${FALLBACK_LANG}`);
