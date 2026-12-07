#!/usr/bin/env node
// Static checks that catch the exact class of bug this app shipped with
// before: a missing Content-Security-Policy, an inline script/handler/style
// that would violate a strict CSP, or a JS file that references a global
// (like window.slfaDb) that nothing actually defines.
// Run with: node scripts/security-release-checks.mjs
import { readFileSync, existsSync } from 'node:fs';

let failed = false;
function fail(msg) { console.error('FAIL: ' + msg); failed = true; }
function ok(msg) { console.log('OK: ' + msg); }

const html = readFileSync('index.html', 'utf8');

// 1. Content-Security-Policy must be present and reasonably strict.
const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
if (!cspMatch) {
  fail('index.html has no Content-Security-Policy meta tag');
} else {
  const csp = cspMatch[1];
  ok('Content-Security-Policy meta tag present');
  if (/unsafe-inline/i.test(csp)) fail("CSP contains 'unsafe-inline'");
  else ok("CSP has no 'unsafe-inline'");
  if (!/object-src\s+'none'/i.test(csp)) fail("CSP does not set object-src 'none'");
  else ok("CSP sets object-src 'none'");
}

// 2. No inline <script> bodies (external files only).
const inlineScripts = html.match(/<script(?![^>]*\bsrc=)[^>]*>\s*[^<]/gi);
if (inlineScripts && inlineScripts.length) fail('index.html has ' + inlineScripts.length + ' inline <script> body(ies)');
else ok('No inline <script> bodies in index.html');

// 3. No inline event-handler attributes.
const inlineHandlers = html.match(/\son(click|submit|change|load|input|keyup|keydown)\s*=/gi);
if (inlineHandlers && inlineHandlers.length) fail('index.html has ' + inlineHandlers.length + ' inline event-handler attribute(s)');
else ok('No inline event-handler attributes in index.html');

// 4. No inline style="" attributes in HTML.
const inlineStyleAttrs = html.match(/\sstyle\s*=\s*"/gi);
if (inlineStyleAttrs && inlineStyleAttrs.length) fail('index.html has ' + inlineStyleAttrs.length + ' inline style="" attribute(s)');
else ok('No inline style="" attributes in index.html');

// 5. CSS lives in an external stylesheet, not an inline <style> block
//    (a <style> element is also blocked by a strict style-src).
if (/<style>/i.test(html)) fail('index.html has an inline <style> block (CSS must live in styles.css)');
else ok('No inline <style> block in index.html');

// 6. No .style.* mutations or inline style="" attributes inside the app's
//    own JS files (CSP blocks these the same way it blocks HTML attributes).
const jsFiles = ['app-boot.js', 'install.js', 'sky-theme.js', 'public.js', 'admin.js', 'auth-ui.js'];
for (const f of jsFiles) {
  if (!existsSync(f)) { fail(f + ' is missing'); continue; }
  const src = readFileSync(f, 'utf8');
  if (/\.style\s*\.\s*[a-zA-Z]/.test(src)) fail(f + ' sets an element .style.* property');
  else ok(f + ': no .style.* mutations');
  if (/style\s*=\s*"/.test(src)) fail(f + ' builds an inline style="" attribute');
  else ok(f + ': no inline style="" strings');
}

// 7. window.slfaDb must actually be assigned somewhere (the bug that broke
//    the whole admin panel was admin.js reading a global nothing set).
const bootSrc = readFileSync('app-boot.js', 'utf8');
if (!/window\.slfaDb\s*=/.test(bootSrc)) fail('app-boot.js no longer assigns window.slfaDb');
else ok('app-boot.js assigns window.slfaDb');
for (const f of ['public.js', 'admin.js', 'auth-ui.js']) {
  const src = readFileSync(f, 'utf8');
  if (!/window\.slfaDb/.test(src)) fail(f + ' does not read window.slfaDb (creating its own client again?)');
  else ok(f + ' reads the shared window.slfaDb client');
}

// 8. app-boot.js must load before any script that uses window.slfaDb.
const order = ['app-boot.js', 'public.js', 'admin.js', 'auth-ui.js'];
const positions = order.map((f) => html.indexOf('src="' + f + '"'));
if (positions.some((p) => p === -1)) fail('index.html is missing a <script> tag for one of: ' + order.join(', '));
else if (!positions.every((p, i) => i === 0 || p > positions[0])) fail('app-boot.js must be the first of these scripts to load: ' + order.join(', '));
else ok('Script load order is correct (app-boot.js first)');

// 9. refreshAll/subscribeLive must be defined, not just called (the other
//    bug that broke the whole public viewer).
const publicSrc = readFileSync('public.js', 'utf8');
for (const fn of ['function refreshAll', 'function subscribeLive', 'function loadLive']) {
  if (!publicSrc.includes(fn)) fail('public.js no longer defines ' + fn + '(...)');
  else ok('public.js defines ' + fn + '(...)');
}

// 10. The service worker's cached shell should list every script index.html
//     actually loads, so an offline visit isn't missing a file.
const swSrc = readFileSync('sw.js', 'utf8');
for (const f of [...order, 'styles.css', 'index.html']) {
  if (!swSrc.includes("'./" + f + "'") && !swSrc.includes('"./' + f + '"')) fail('sw.js SHELL list is missing ./' + f);
  else ok('sw.js caches ./' + f);
}

if (failed) { console.error('\nSecurity/release checks FAILED.'); process.exit(1); }
console.log('\nAll security/release checks passed.');
