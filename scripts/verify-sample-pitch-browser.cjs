const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

function toneWav(hz) {
  const size = 44100, b = Buffer.alloc(44 + size * 2);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(size, 24); b.writeUInt32LE(size * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36);
  b.writeUInt32LE(size * 2, 40);
  if (hz) for (let i = 0; i < size; i++) b.writeInt16LE(Math.round(10000 * Math.sin(i * 2 * Math.PI * hz / size)), 44 + i * 2);
  return b;
}

(async () => {
  const browser = await chromium.launch({...(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {}), args: ['--no-sandbox']});
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({viewport:{width,height:900}});
      const errors = [];
      const writes = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', request => { if (!['GET','HEAD','OPTIONS'].includes(request.method())) writes.push(request.url()); });
      await page.goto(new URL('/?production',process.env.STUDIO_URL || 'http://127.0.0.1:4173/').href);
      await page.getByRole('button',{name:'Sample pitch',exact:true}).click();
      const dlg = page.getByRole('dialog',{name:'Sample pitch'});
      const input = dlg.getByLabel('Choose an audio file', {exact:false});
      await input.setInputFiles({name:'tone440.wav',mimeType:'audio/wav',buffer:toneWav(440)});
      const readout = dlg.getByTestId('sample-pitch-result');
      await readout.waitFor();
      assert.match(await readout.innerText(), /A4.*440\.0 Hz/);
      await input.setInputFiles({name:'silence.wav',mimeType:'audio/wav',buffer:toneWav(0)});
      await dlg.getByText('No stable note detected.', {exact:false}).waitFor();
      assert.equal(await readout.count(), 0);
      await input.setInputFiles({name:'bad.wav',mimeType:'audio/wav',buffer:Buffer.from('bad')});
      await dlg.getByText('This audio file could not be decoded', {exact:false}).waitFor();
      await page.keyboard.press('Escape');
      await dlg.waitFor({state:'hidden'});
      assert.deepEqual(errors,[]);
      assert.deepEqual(writes,[]);
      console.log(width + 'px: correct A4, silence and corrupt file rejected, Escape closes, zero uploads');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exit(1)});
