import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { parse } from 'acorn';
import { buildZipArchive } from '../src/utils/zipBuilder';

const dir = 'artifacts/minitool/';
const output = 'artifacts/GeckoCursor-XHS.zip';
copyFileSync('minitool/index.html', dir + 'index.html');
const files = ['app.css', 'app.js', 'index.html'];
assert.deepEqual(readdirSync(dir).sort(), files);
const [css, js, html] = files.map(file => readFileSync(dir + file, 'utf8'));
parse(js, { ecmaVersion: 2017, sourceType: 'script' });
assert.match(js, /Kubai087 and the Kubai Icons contributors/);
assert.doesNotMatch(js, /\beval\s*\(|new\s+Function\s*\(|\bfetch\s*\(|XMLHttpRequest|navigator\.clipboard|window\.open\(|github\.com|localStorage|WebAssembly/);
assert.doesNotMatch(css, /@import|@layer|url\(["']?https?:/);
assert.doesNotMatch(html, /type="module"|<base\b|\son\w+=|https?:\/\//i);
assert.deepEqual([...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]), ['./app.css','./app.js']);
assert.equal((html.match(/<script\b/g) || []).length, 1);
const entries = files.map(path => ({path, content:readFileSync(dir + path)}));
// Smaller deflate blocks adapt to the mixture of JS, GLSL and inline images.
const zip = buildZipArchive(entries, data => deflateRawSync(data, {level:9, memLevel:6}));
assert(zip.length <= 10 * 1024 * 1024);
assert(entries.reduce((n, entry) => n + entry.content.length, 0) <= 30 * 1024 * 1024);
writeFileSync(output, zip);
console.log(output, zip.length, 'bytes, ES2017 classic script, offline checks passed');
