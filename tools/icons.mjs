// Home-screen icons from icon.svg: a square one for iPhones and a padded one Android can crop to any shape.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
const svg = fs.readFileSync('../client/public/icon.svg', 'utf8'), art = svg.replace(/<rect[^>]*stroke[^>]*\/>/, '').replace('rx="22"', 'rx="0"'), b = await chromium.launch({ channel: 'msedge', headless: true }), p = await b.newPage();
const save = async (file, size, html) => { await p.setViewportSize({ width: size, height: size }); await p.setContent(`<style>*{margin:0}body{background:#10406e}svg{display:block;width:100vw;height:100vh}</style>${html}`); await p.screenshot({ path: '../client/public/' + file }); };
await save('icon-180.png', 180, svg.replace('rx="22"', 'rx="0"')); await save('icon-mask.png', 512, art.replace('viewBox="0 0 128 128"', 'viewBox="-9 -9 146 146"')); await b.close();
