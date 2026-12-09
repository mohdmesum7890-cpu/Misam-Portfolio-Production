import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HTTP_PORT = 8773;
const DEBUG_PORT = 9229;

const BREAKPOINTS = [
  { name: 'iPhone SE (320px)', width: 320, height: 568, isMobile: true },
  { name: 'iPhone X/13 Mini (375px)', width: 375, height: 812, isMobile: true },
  { name: 'iPhone 12/13/14 (390px)', width: 390, height: 844, isMobile: true },
  { name: 'iPhone XR/11 (414px)', width: 414, height: 896, isMobile: true },
  { name: 'iPhone 15/16 Pro Max (430px)', width: 430, height: 932, isMobile: true },
  { name: 'iPad Portrait (768px)', width: 768, height: 1024, isMobile: true },
  { name: 'iPad Landscape (1024px)', width: 1024, height: 768, isMobile: false },
  { name: 'Laptop HD (1280px)', width: 1280, height: 800, isMobile: false },
  { name: 'MacBook Pro (1440px)', width: 1440, height: 900, isMobile: false },
  { name: 'Desktop Full HD (1920px)', width: 1920, height: 1080, isMobile: false },
  { name: 'Desktop QHD 2K (2560px)', width: 2560, height: 1440, isMobile: false },
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let reqPath = req.url.split('?')[0];
      if (reqPath === '/' || reqPath === '') reqPath = '/index.html';
      const filePath = path.join(publicDir, reqPath);
      
      fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('404 Not Found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': contentType });
        fs.createReadStream(filePath).pipe(res);
      });
    });

    server.listen(HTTP_PORT, '127.0.0.1', () => {
      resolve(server);
    });
    server.on('error', reject);
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForChromeDebugger(port, maxRetries = 30) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Chrome starting up
    }
    await sleep(200);
  }
  throw new Error(`Chrome debugger failed to respond on port ${port} within timeout`);
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 1;
    this.pending = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (err) => reject(err);
      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve, reject } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) {
              reject(new Error(msg.error.message));
            } else {
              resolve(msg.result);
            }
          }
        } catch (e) {
          console.error('CDP parse error:', e);
        }
      };
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const msgId = this.id++;
      this.pending.set(msgId, { resolve, reject });
      this.ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  }

  close() {
    if (this.ws) {
      this.ws.close();
    }
  }
}

async function runBreakpointAudit() {
  console.log('=== FORGE V28.0 FRESH-SESSION BREAKPOINT & OVERFLOW AUDIT ===\n');

  console.log('[1/4] Starting local static test server on http://127.0.0.1:' + HTTP_PORT);
  const server = await startStaticServer();

  const tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome_audit_'));
  console.log('[2/4] Spawning Headless Chrome from:', CHROME_PATH);

  const chromeProc = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${tempUserDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate,BackForwardCache,AcceptCHFrame',
    '--disable-extensions',
    'about:blank'
  ], { stdio: 'ignore' });

  const cleanup = () => {
    try { chromeProc.kill('SIGTERM'); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(tempUserDataDir, { recursive: true, force: true }); } catch {}
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  try {
    const versionInfo = await waitForChromeDebugger(DEBUG_PORT);
    console.log('[3/4] Chrome CDP Connected. Protocol Version:', versionInfo['Protocol-Version']);

    // Create a new tab target
    const newTabRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?http://127.0.0.1:${HTTP_PORT}/index.html`, { method: 'PUT' });
    const target = await newTabRes.json();
    const wsUrl = target.webSocketDebuggerUrl;

    const cdp = new CDPClient(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('DOM.enable');

    console.log('[4/4] Executing Breakpoint Geometry & Responsive Validation Across 11 Viewports...\n');

    const results = [];
    let hasFailure = false;

    for (const bp of BREAKPOINTS) {
      process.stdout.write(`  Evaluating ${bp.name} (${bp.width}x${bp.height})... `);

      // Set Device Metrics
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: bp.width,
        height: bp.height,
        deviceScaleFactor: 1,
        mobile: bp.isMobile,
        fitWindow: false
      });

      // Reload/navigate to re-render layout
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${HTTP_PORT}/index.html` });
      await sleep(350); // Allow fonts, layout, and script execution to settle

      // Run deep DOM inspection
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: `
          (() => {
            const innerWidth = window.innerWidth;
            const scrollWidth = document.documentElement.scrollWidth;
            const bodyScrollWidth = document.body.scrollWidth;
            const maxScroll = Math.max(scrollWidth, bodyScrollWidth);
            const overflowPx = Math.max(0, maxScroll - innerWidth);

            function isClippedOrHidden(el) {
              let curr = el;
              while (curr && curr !== document.body && curr !== document.documentElement) {
                const style = window.getComputedStyle(curr);
                if (style.overflowX === 'hidden' || style.overflowX === 'clip' ||
                    style.overflow === 'hidden' || style.overflow === 'clip') {
                  return true;
                }
                curr = curr.parentElement;
              }
              return false;
            }

            // Find any unclipped overflowing elements
            const allElements = Array.from(document.querySelectorAll('*'));
            const unclippedOverflowing = [];
            for (const el of allElements) {
              if (el.id === 'mobile-drawer' || el.id === 'mobile-backdrop' || el.id === 'nav-progress') continue;
              if (isClippedOrHidden(el)) continue;
              
              const style = window.getComputedStyle(el);
              if (style.display === 'none' || style.visibility === 'hidden') continue;

              const rect = el.getBoundingClientRect();
              if (rect.right > innerWidth + 1) {
                unclippedOverflowing.push({
                  tag: el.tagName.toLowerCase(),
                  id: el.id || null,
                  className: (el.className || '').toString().slice(0, 50),
                  right: Math.round(rect.right),
                  excess: Math.round(rect.right - innerWidth)
                });
              }
            }

            // Inspect Header elements
            const header = document.querySelector('#site-header');
            const headerRect = header ? header.getBoundingClientRect() : null;
            const sfxToggle = document.querySelector('#sfx-toggle');
            const themeToggle = document.querySelector('#theme-toggle');
            const mobileToggle = document.querySelector('#mobile-menu-toggle');
            const desktopNav = document.querySelector('#desktop-nav');

            const sfxRect = sfxToggle ? sfxToggle.getBoundingClientRect() : null;
            const themeRect = themeToggle ? themeToggle.getBoundingClientRect() : null;
            const mobileToggleRect = mobileToggle ? mobileToggle.getBoundingClientRect() : null;
            const desktopNavRect = desktopNav ? desktopNav.getBoundingClientRect() : null;

            const mobileToggleVisible = mobileToggle ? (window.getComputedStyle(mobileToggle).display !== 'none') : false;
            const desktopNavVisible = desktopNav ? (window.getComputedStyle(desktopNav).display !== 'none') : false;

            return {
              innerWidth,
              scrollWidth,
              bodyScrollWidth,
              maxScroll,
              overflowPx,
              unclippedOverflowCount: unclippedOverflowing.length,
              topOverflows: unclippedOverflowing.slice(0, 5),
              header: {
                exists: !!header,
                right: headerRect ? Math.round(headerRect.right) : 0,
                sfxRight: sfxRect ? Math.round(sfxRect.right) : 0,
                themeRight: themeRect ? Math.round(themeRect.right) : 0,
                mobileToggleRight: mobileToggleRect ? Math.round(mobileToggleRect.right) : null,
                desktopNavRight: desktopNavRect ? Math.round(desktopNavRect.right) : null,
                mobileToggleVisible,
                desktopNavVisible
              }
            };
          })()
        `,
        returnByValue: true
      });

      const data = evalRes.result.value;

      // Now test Mobile Drawer Interaction if on mobile breakpoint (< 1024px)
      let drawerVerified = 'N/A (Desktop)';
      let drawerPass = true;

      if (bp.width < 1024) {
        // Step 1: Open Drawer
        await cdp.send('Runtime.evaluate', {
          expression: `document.querySelector('#mobile-menu-toggle').click();`
        });
        await sleep(350); // wait for 0.32s transition to finish

        const openRes = await cdp.send('Runtime.evaluate', {
          expression: `
            (() => {
              const toggle = document.querySelector('#mobile-menu-toggle');
              const drawer = document.querySelector('#mobile-drawer');
              const clock = document.querySelector('#ist-clock-mobile');
              const style = window.getComputedStyle(drawer);
              const rect = drawer.getBoundingClientRect();
              return {
                ariaExpanded: toggle.getAttribute('aria-expanded'),
                isOpenClass: drawer.classList.contains('is-open'),
                opacity: style.opacity,
                pointerEvents: style.pointerEvents,
                top: rect.top,
                bottom: rect.bottom,
                clockText: clock ? clock.textContent : ''
              };
            })()
          `,
          returnByValue: true
        });

        const openData = openRes.result.value;
        const openOk = (openData.ariaExpanded === 'true') &&
          openData.isOpenClass &&
          (parseFloat(openData.opacity) >= 0.9) &&
          (openData.pointerEvents === 'auto') &&
          openData.clockText.includes('IST');

        // Step 2: Close Drawer
        await cdp.send('Runtime.evaluate', {
          expression: `document.querySelector('#mobile-menu-toggle').click();`
        });
        await sleep(350); // wait for 0.32s transition to finish

        const closeRes = await cdp.send('Runtime.evaluate', {
          expression: `
            (() => {
              const toggle = document.querySelector('#mobile-menu-toggle');
              const drawer = document.querySelector('#mobile-drawer');
              const style = window.getComputedStyle(drawer);
              return {
                ariaExpanded: toggle.getAttribute('aria-expanded'),
                isOpenClass: drawer.classList.contains('is-open'),
                opacity: style.opacity,
                pointerEvents: style.pointerEvents
              };
            })()
          `,
          returnByValue: true
        });

        const closeData = closeRes.result.value;
        const closeOk = (closeData.ariaExpanded === 'false') &&
          !closeData.isOpenClass &&
          (parseFloat(closeData.opacity) <= 0.1) &&
          (closeData.pointerEvents === 'none');

        drawerPass = openOk && closeOk;
        drawerVerified = drawerPass ? 'Open+Close Verified' : 'Failed';
      }

      const passedOverflow = data.overflowPx <= 0 && data.unclippedOverflowCount === 0;
      const passedHeaderBounds = data.header.right <= bp.width + 1 &&
        data.header.sfxRight <= bp.width + 1 &&
        data.header.themeRight <= bp.width + 1 &&
        (bp.width >= 1024 || (data.header.mobileToggleRight && data.header.mobileToggleRight <= bp.width + 1)) &&
        (bp.width < 1024 || (data.header.desktopNavRight && data.header.desktopNavRight <= bp.width + 1));
      
      const passedDesktopNav = bp.width < 1024 ? (!data.header.desktopNavVisible && data.header.mobileToggleVisible) : (data.header.desktopNavVisible && !data.header.mobileToggleVisible);

      const pass = passedOverflow && passedHeaderBounds && drawerPass && passedDesktopNav;

      if (pass) {
        console.log('✅ PASS (0px overflow, header within bounds, nav/drawer verified)');
      } else {
        console.log('❌ FAIL');
        console.log('    Diagnostics:', JSON.stringify(data, null, 2));
        console.log('    Drawer Pass:', drawerPass);
        hasFailure = true;
      }

      results.push({
        breakpoint: bp.name,
        width: bp.width,
        height: bp.height,
        overflowPx: data.overflowPx,
        headerRight: data.header.right,
        drawerVerified,
        desktopNavVisible: data.header.desktopNavVisible,
        mobileToggleVisible: data.header.mobileToggleVisible,
        pass,
        topOverflows: data.topOverflows
      });
    }

    cdp.close();

    console.log('\n=== BREAKPOINT VERIFICATION MATRIX ===');
    console.log('| Breakpoint | Viewport | Overflow | Header Fit | Drawer Tested | Desktop Nav | Mobile Toggle | Status | Evidence Tag |');
    console.log('| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |');
    for (const r of results) {
      console.log(`| ${r.breakpoint} | ${r.width}x${r.height} | ${r.overflowPx}px | Right: ${r.headerRight}px <= ${r.width}px | ${r.drawerVerified} | ${r.desktopNavVisible ? 'Visible' : 'Hidden'} | ${r.mobileToggleVisible ? 'Visible' : 'Hidden'} | ${r.pass ? '✅ PASS' : '❌ FAIL'} | VERIFIED_RUNTIME |`);
    }

    cleanup();

    if (hasFailure) {
      console.error('\n❌ Audit finished with failures.');
      process.exit(1);
    } else {
      console.log('\n🎉 ALL 11 BREAKPOINTS VERIFIED RUNTIME: 0px OVERFLOW & ZERO HEADER CUTOFF.');
      process.exit(0);
    }
  } catch (err) {
    console.error('Fatal audit error:', err);
    cleanup();
    process.exit(1);
  }
}

runBreakpointAudit();
