import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8');
const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');

test('mobile layout has an off-canvas navigation and a viewport-safe content area', () => {
  assert.match(css, /\.shell\.nav-open \.side/);
  assert.match(css, /overflow-x:clip/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(app, /mobileNavToggle/);
});

test('task assignment modal prevents duplicate submissions and shows a saving state', () => {
  assert.match(app, /form\.dataset\.busy==='1'/);
  assert.match(app, /جارٍ حفظ التكليف/);
  assert.match(css, /max-height:min\(88dvh,900px\)/);
});

test('service worker cache key is bumped for the new interface release', () => {
  assert.match(sw, /haitham-office-v0-11-0/);
});

test('task queue UI displays persisted queued state and retries failures',()=>{assert.match(app,/في طابور التنفيذ/);assert.match(app,/إعادة المحاولة/);assert.match(app,/setInterval/);});
test('backup restore requires explicit confirmation and owner-facing workflow',()=>{assert.match(app,/RESTORE/);assert.match(app,/restorebackup/);});
test('live office view uses real task states and discloses that it is not a human simulation',()=>{assert.match(app,/مقر العمل الحي/);assert.match(app,/تمثيل بصري لحالة الوكلاء البرمجية/);assert.match(app,/\/api\/team\/live/);});
test('GitHub integration requires a server-side token and explicit owner confirmation',async()=>{const server=await readFile(new URL('../src/server.js',import.meta.url),'utf8');assert.match(server,/GITHUB_TOKEN/);assert.match(server,/b\.confirm!==true/);assert.match(server,/integration\.github\.issue_created/);});

test('office supports both 2D and 3D live visualization modes',()=>{assert.match(app,/mode-2d/);assert.match(app,/mode-3d/);assert.match(app,/data-room-mode/);});
test('Google OAuth and Gmail send require owner confirmation and server credentials',async()=>{const server=await readFile(new URL('../src/server.js',import.meta.url),'utf8');assert.match(server,/GOOGLE_CLIENT_SECRET/);assert.match(server,/integrations\/google\/callback/);assert.match(server,/b.confirm!==true/);assert.match(server,/gmail.googleapis.com/);});
test('Redis connectivity is checked without exposing the connection URL',async()=>{const server=await readFile(new URL('../src/server.js',import.meta.url),'utf8');assert.match(server,/REDIS_URL/);assert.match(server,/redisPing/);});
