import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';

const engines = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const engine = process.env.BROWSER || 'chromium';
const widths = [320, 359, 360, 375, 390, 414, 480, 599, 600, 601, 639, 640, 641, 672, 673,
  767, 768, 820, 869, 870, 871, 959, 960, 961, 1023, 1024, 1025, 1280, 1440, 1920, 2560, 3840];
const windows = [...widths.map(width => ({width, height: 900})),
  {width: 320, height: 568}, {width: 568, height: 320}, {width: 844, height: 390}, {width: 768, height: 1024}];

async function horizontalFit(locator, label) {
  const box = await locator.evaluate(el => {
    const { left, right, width } = el.getBoundingClientRect();
    return { left, right, width, viewport: document.documentElement.clientWidth };
  });
  assert.ok(box.width > 0 && box.left >= -1 && box.right <= box.viewport + 1, label + ': ' + JSON.stringify(box));
}

test('Studio layout, controls and state survive viewport changes · ' + engine, {timeout: 120000}, async () => {
  const server = await preview({preview: {host: '127.0.0.1', port: 0}});
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await engines[engine].launch(engine === 'chromium' ? {
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
    } : {});
    for (const [mode, route] of [['vocal', '/'], ['production', '/?production']]) {
      const page = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, reducedMotion: 'reduce'});
      await page.route('**/*', req => req.request().url().startsWith(origin) ? req.continue() : req.abort());
      await page.goto(origin + route);
      const vocal = mode === 'vocal';
      const shell = page.locator(vocal ? '.v-studio' : '[data-studio-production]');
      const menu = shell.getByRole('button', {name: 'Studio menu', exact: true});
      const primary = shell.getByRole('button', {name: vocal ? 'Record' : 'Play arrangement', exact: true});
      const workspace = vocal ? page.locator('.v-lanes') : shell.locator('main');
      await primary.waitFor();
      await page.keyboard.press("Control+k");
      const palette=page.getByRole("dialog",{name:"Studio commands"});
      await palette.getByRole("searchbox").fill("Node Matrix");
      await palette.getByRole("searchbox").press("Enter");
      await page.locator("dialog.jb .jb-map").waitFor({timeout:8000});
      await page.keyboard.press("Escape");
      await page.locator("dialog.jb").waitFor({state:"detached",timeout:4000});
      await page.keyboard.press('Control+k');
      await palette.getByRole('searchbox').fill('Track stacks');
      await palette.getByRole('searchbox').press('Enter');
      const stacks=page.getByRole('dialog',{name:'Track stacks'});
      const member=stacks.locator('button.jd-member').first();
      await member.waitFor({state:'visible',timeout:8000});
      await horizontalFit(member,'First track in stack dialog');
      await member.tap({timeout:15000});
      assert.equal(await member.getAttribute('aria-pressed'),'true');
      await stacks.getByRole('button',{name:'Create stack'}).click();
      await stacks.getByRole('button',{name:'Collapse Drums'}).click();
      if(vocal)assert.equal(await shell.getByLabel("Lead Vocal track controls").count(),0);
      await stacks.getByRole('button',{name:'Expand Drums'}).click();
      await stacks.getByRole('button',{name:'Ungroup'}).click();
      await stacks.getByRole('button',{name:'Close'}).click();
      if(!vocal){
        await page.keyboard.press('Control+k');
        await palette.getByRole('searchbox').fill('Export mixer stems');
        await palette.getByRole('searchbox').press('Enter');
        const stems=page.getByRole('dialog',{name:'Export mixer stems'});
        await stems.waitFor({timeout:6000});
        await horizontalFit(stems,'Mixer stem selector');
        const zip=stems.getByRole('button',{name:/Export ZIP/});
        assert.ok(await zip.isDisabled());
        await stems.locator('.jd-member').first().click();
        assert.ok(await zip.isEnabled());
        await stems.getByRole('button',{name:'Close'}).click();
      }
      if(vocal){
        await page.keyboard.press('Control+k');
        await palette.getByRole('searchbox').fill('Vocal Chain');
        await palette.getByRole('searchbox').press('Enter');
        const guide=page.getByRole('dialog',{name:'Vocal Chain'});
        await guide.getByLabel('Chain preset').selectOption('Clean Lead');
        await guide.getByLabel('Chain air').press('ArrowRight');
        await guide.getByRole('button',{name:'Cancel'}).click();
        await page.keyboard.press('h');
        const history=page.getByRole('dialog',{name:'Session history'});
        await history.waitFor({timeout:4000});
        assert.doesNotMatch(await history.innerText(),/Vocal Chain/);
        await history.getByRole('button',{name:'Close'}).click();
      }
      await menu.press('Space');
      await shell.getByRole('button',{name:'Studio Booth',exact:true}).click();
      const booth=page.locator('dialog.jb');
      const fxTitle=booth.getByRole('heading',{name:'FX & Plugins',exact:true});
      await fxTitle.waitFor();
      for(const width of [320,390,768,1440]) {
        await page.setViewportSize({width,height:844});
        await horizontalFit(fxTitle,mode+' FX title '+width);
      }
      await page.setViewportSize({width:390,height:844});
      const hit=name=>booth.getByRole('button',{name,exact:true}).click({timeout:5000});
      await booth.locator('canvas[data-drawn="silent"]').waitFor({timeout:7000});
      await booth.getByLabel('Input',{exact:true}).selectOption('Design preview');
      await hit('4D');
      // Stage intentionally suspends WebGL when off-screen. Mobile controls
      // can scroll the canvas below the fold; bring it back into view like a
      // musician inspecting the selected scene, then require a real 4D frame.
      await booth.locator('canvas[aria-label="Orbit scene with arrow keys"]').scrollIntoViewIfNeeded();
      await booth.locator('canvas[data-drawn="cymatic-engine"][data-dimension="4d"]').waitFor({timeout:15000});
      await hit('Node Matrix · 63');
      await booth.getByRole('heading',{name:'Audio Node Matrix',exact:true}).waitFor();
      await booth.getByLabel('Search FX').fill('Denoise');
      assert.match(await booth.locator('.jb-list').innerText(),/Restore/);
      await hit('Mesh');
      await booth.getByLabel('Search FX').fill('Compressor');
      await booth.locator('.jb-list button').first().click();
      await hit('Add JD Compressor');
      await hit('Flow');
      await booth.locator('.jb-flow button').filter({hasText:'JD Compressor'}).first().click();
      const threshold=booth.getByRole('slider',{name:'Threshold dB',exact:true}).first();
      const initial=await threshold.inputValue();
      await threshold.press('ArrowLeft');
      assert.notEqual(await threshold.inputValue(),initial);
      await hit('Undo last edit');
      assert.equal(await threshold.inputValue(),initial);
      if(!vocal){
        await booth.getByText('Rack parameters',{exact:true}).click();
        await hit('Automate Ratio');
        const lane=shell.locator('[data-jd-lane]');
        await lane.waitFor({timeout:5000});
        const point=lane.getByRole('button',{name:'Add point',exact:true});
        await point.click();
        await point.click();
        const value=lane.getByRole('slider',{name:/Ratio value/});
        await value.press('ArrowRight');
        const saved=await value.inputValue();
        await point.press('a');
        await lane.waitFor({state:'detached',timeout:4000});
        await page.keyboard.press('a');
        await lane.waitFor({timeout:4000});
        assert.equal(await value.inputValue(),saved);
        await lane.getByRole('button',{name:'Close lane'}).click();
        await menu.press('Space');
        await shell.getByRole('button',{name:'Studio Booth',exact:true}).click();
        await booth.getByLabel('Search FX').fill('Compressor');
        await booth.locator('.jb-list button').first().click();
        await booth.getByText('Rack parameters',{exact:true}).click();
        await hit('Automate Ratio');
        await lane.waitFor({timeout:5000});
        assert.equal(await lane.locator('select[aria-label$=" point"] option').count(),2);
        await lane.getByRole('button',{name:'Close lane'}).click();
        await menu.press('Space');
        await shell.getByRole('button',{name:'Studio Booth',exact:true}).click();
        await booth.getByLabel('Search FX').fill('Compressor');
        await booth.locator('.jb-list button').first().click();
      }
      await hit('Remove');
      for(const width of [320,768,1440]){
        await page.setViewportSize({width,height:844});
        assert.ok(await booth.evaluate(el=>el.scrollWidth<=el.clientWidth+1),mode+' Booth '+width);
        await horizontalFit(booth.locator('.jb-stage'),mode+' scene '+width);
      }
      await hit('Close Studio Booth');
      await page.setViewportSize({width:1440,height:900});
      const pane=vocal?'Vocal racks':'Browser';
      const position=shell.getByLabel(pane+' position',{exact:true});
      if(!vocal)await shell.getByRole('tab',{name:'Playlist',exact:true}).click();
      if(!vocal){
        await shell.getByRole('button',{name:/^Track actions /}).first().click();
        const actions=page.getByRole('dialog').filter({hasText:'rack effects'});
        for (const width of [320,390,768,1440]){
          await page.setViewportSize({width,height:844});
          await horizontalFit(actions,'Track actions '+width);
        }
        await actions.getByRole('button',{name:'Cancel',exact:true}).click();
      }
      await position.selectOption('Float',{timeout:6000});
      const floating=shell.locator('aside[data-jd-dock="Float"]');
      await floating.waitFor({timeout:5000});
      assert.equal(await floating.evaluate(e=>getComputedStyle(e).position),'fixed');
      await shell.getByRole('button',{name:'Pin '+pane,exact:true}).click();
      assert.equal(await position.isDisabled(),true);
      const workspaceButton=shell.getByRole('button',{name:'Workspace',exact:true});
      const switchPreset=async label=>{
        await workspaceButton.click();
        await palette.getByRole('button',{name:new RegExp(label+' workspace')}).click();
      };
      await switchPreset('Mix & Master');
      if(!vocal)await shell.locator('details.jd-rack[open]').first().waitFor({timeout:5000});
      else assert.equal(await position.inputValue(),'Default');
      await switchPreset('Production');
      await floating.waitFor({timeout:5000});
      assert.equal(await position.isDisabled(),true);
      await page.setViewportSize({width:390,height:844});
      assert.notEqual(await floating.evaluate(e=>getComputedStyle(e).position),'fixed');
      await page.setViewportSize({width:1440,height:900});
      await shell.getByRole('button',{name:'Pin '+pane,exact:true}).click();
      await position.selectOption('Rail');
      await shell.getByRole('button',{name:'Expand '+pane,exact:true}).click();
      if(!vocal){
        await shell.getByRole('tab',{name:'Mixer',exact:true}).click();
        await shell.locator('[data-jd-strip]').first().press('Shift+F10');
        const context=page.getByRole('dialog',{name:'Channel actions'});
        await context.waitFor({timeout:4000});
        await context.getByRole('button',{name:'Close',exact:true}).click();
        await shell.getByRole('tab',{name:'Playlist',exact:true}).click();
      }
      await page.setViewportSize({width:390,height:844});
      for (const rack of await shell.locator('.jd-rack:visible').all()) {
        await rack.locator(':scope > summary').press('Enter');
        await horizontalFit(rack.getByLabel('Add JD effect'), mode+' JD catalog');
        await rack.locator(':scope > summary').press('Enter');
      }
      if (vocal) {
        const volume = shell.getByRole('slider', {name: 'Track volume: Lead Vocal', exact: true});
        await volume.press('ArrowLeft');
        const level = await volume.inputValue();
        const bpm = shell.getByRole('spinbutton', {name: 'BPM'});
        await shell.getByRole('button', {name: 'Increase BPM', exact: true}).tap();
        const tempo = await bpm.inputValue();
        await page.setViewportSize({width: 844,height: 390});
        assert.equal(await volume.inputValue(), level);
        assert.equal(await bpm.inputValue(), tempo);
      } else {
        const tabs = shell.getByRole('tablist', {name: 'DAW Workspaces'});
        const rack = tabs.getByRole('tab', {name: 'Channel Rack'});
        await tabs.getByRole('tab', {name: 'Playlist'}).press('ArrowRight');
        await page.setViewportSize({width: 844,height: 390});
        assert.equal(await rack.getAttribute('aria-selected'), 'true');
        await rack.press('Home');
        await page.setViewportSize({width:320,height:660});
        const slide = page.getByRole('button', {name:'Slide clip content', exact:true});
        await slide.tap();
        assert.equal(await slide.getAttribute('aria-pressed'),'true');
        await page.setViewportSize({width:768,height:900});
        assert.equal(await slide.getAttribute('aria-pressed'),'true');
      }

      for (const size of windows) {
        await page.setViewportSize(size);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const label = mode + ' ' + size.width + '×' + size.height;
        for (const control of [menu, primary, workspace,shell.getByRole('button',{name:'Project key',exact:true}),shell.locator('.jd-command').getByRole('button',{name:'Mixer',exact:true}),shell.locator('.jd-command').getByRole('button',{name:'Master',exact:true})]) await horizontalFit(control, label);
        assert.equal(await shell.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, label);
        if (!vocal) {
          for (const name of ['Slice clip','Slide clip content','Stretch all audio clips','Zoom in timeline'])
            await horizontalFit(shell.getByRole('group',{name:'Playlist tools'}).getByRole('button',{name,exact:true}), label + ' ' + name);
          const foot = shell.getByRole('contentinfo', {name: 'Production status and utilities'});
          for (const name of ['Splice library','Sample pitch','Cloud presets','Suno and Lyria services'])
            await horizontalFit(foot.getByRole('button', {name, exact: true}), label + ' ' + name);
        }
        if (process.env.ADAPTIVE_SCREENSHOTS && [320,568,768,1440].includes(size.width)) {
          await mkdir(process.env.ADAPTIVE_SCREENSHOTS, {recursive: true});
          await page.screenshot({path: process.env.ADAPTIVE_SCREENSHOTS + '/' + engine + '-' + mode + '-' + size.width + '-' + size.height + '.png'});
        }
      }

      await page.setViewportSize({width: 320, height: 660});
      await menu.press('Space');
      const account = shell.getByRole('button', {name: 'Account center', exact: true});
      await account.waitFor();
      await horizontalFit(account, mode + ' menu');
      if (vocal) {
        const settings = shell.getByRole('button', {name:'Settings',exact:true});
        if (await settings.getAttribute('aria-expanded') !== 'true') await settings.press('Space');
        const measure = shell.getByRole('button', {name:'Measure latency',exact:true});
        await measure.scrollIntoViewIfNeeded();
        await horizontalFit(measure, 'Vocal latency calibration');
      }
      await account.press('Escape');
      assert.ok(await menu.evaluate(el => document.activeElement === el));
      if (!vocal) {
        const status = shell.locator('.production-status summary');
        await status.press('Space');
        await shell.getByText(/^Latency:/).waitFor();
        await status.press('Space');
        await shell.getByRole('button', {name:'Sample pitch',exact:true}).tap();
        await page.getByRole('dialog').getByRole('button', {name:'Close',exact:true}).tap();
      }

      const launcher = page.getByRole('button', {name: 'Open Co-Pilot chat'});
      await launcher.tap();
      const draft = page.getByRole('textbox', {name: 'Vraag de Studio Co-Pilot'});
      // Wait until the offline Firebase account check has had a chance to settle.
      await page.getByRole('region', {name: 'Studio Co-Pilot chat'}).waitFor();
      await draft.fill('Mijn ongestuurde mixvraag');
      for (const size of [{width:568,height:320}, {width:320,height:500}, {width:1440,height:900}]) {
        await page.setViewportSize(size);
        await horizontalFit(draft, mode + ' chat');
        assert.equal(await draft.inputValue(), 'Mijn ongestuurde mixvraag');
        const send = page.getByRole('button', {name:'Versturen', exact:true});
        const bounds = await send.boundingBox();
        assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= size.height);
      }
      await draft.press('Escape');
      await launcher.waitFor();
      assert.ok(await launcher.evaluate(el => document.activeElement === el));
      await page.close();
    }
  } finally {
    await browser?.close();
    await new Promise(resolve => server.httpServer.close(resolve));
  }
});
