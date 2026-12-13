const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
(async () => {
 const browser = await chromium.launch({...(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {}), args:['--no-sandbox','--autoplay-policy=user-gesture-required']});
 try {
  for (const fallback of [false,true]) {
   const page = await browser.newPage({ viewport:{width:1440,height:950} });
   const failures = [];
   page.on('pageerror', e => failures.push(e.message));
   if (fallback) await page.addInitScript(() => {
    Object.defineProperty(AudioContext.prototype, 'audioWorklet', {
     configurable: true, get: () => ({ addModule: async () => { throw Error('Simulated worklet load failure'); } }),
    });
   });
   await page.goto(new URL('/?production',process.env.STUDIO_URL || 'http://127.0.0.1:4173/').href);
   await page.getByRole('tab',{name:/Mixer/i}).click();
   const peak = page.getByTestId('master-sample-peak');
   assert.equal(await peak.textContent(), '−∞');
   await page.getByRole('button',{name:'Play arrangement'}).click();
   const mode = fallback ? 'Analyser' : 'AudioWorklet';
   await page.waitForFunction(mode => {
    const n = document.querySelector('[data-testid="master-sample-peak"]');
    return n?.dataset.meterMode === mode && /^-?\d+\.\d/.test(n?.textContent ?? '');
   },mode,{timeout:8000});
   const reading = await peak.textContent();
   await page.getByRole('button',{name:'Stop playback'}).click();
   await page.waitForFunction(() => document.querySelector('[data-testid="master-sample-peak"]')?.textContent === '−∞',null,{timeout:12000});
   assert.deepEqual(failures,[]);
   console.log(JSON.stringify({mode,reading,idle:'−∞',afterStop:'−∞',pageErrors:failures,browser:browser.version()}));
   await page.close();
  }
 } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exit(1)});
