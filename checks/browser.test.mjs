import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { setup } from './fixture.mjs';

const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDpoAAAAASUVORK5CYII=','base64');

test('Graphite archive, mobile controls and two isolated browser sessions', { timeout:95000 }, async t => {
  const backend=await setup();
  const origin=await backend.listen();
  const havePlaywrightBrowser = existsSync(chromium.executablePath());
  const executablePath = process.env.KUBO_CHROMIUM || (!havePlaywrightBrowser && existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  let browser;
  t.after(async () => {
    await browser?.close();
    await backend.close();
  });
  browser=await chromium.launch({ executablePath, headless:true, args:['--no-sandbox'] });
  const errors=[];
  async function windowFor(name, mobile = false) {
    const context=await browser.newContext({ ignoreHTTPSErrors:true, reducedMotion:'reduce',
      viewport:{ width:mobile ? 360 : 1280, height:mobile ? 760 : 900 }, isMobile:mobile, hasTouch:mobile });
    await context.route(url => url.pathname === '/api/auth' && url.searchParams.get('action') === 'login', async route => {
      const response=await route.fetch({ maxRedirects:0 });
      const authorize=new URL(response.headers().location);
      assert.equal(authorize.origin,'https://discord.com');
      backend.authorizations[name]=authorize.searchParams.get('code_challenge');
      await route.fulfill({ response, headers:{ ...response.headers(),
        location:origin + '/api/auth/callback?' + new URLSearchParams({ code:name, state:authorize.searchParams.get('state') })
      } });
    });
    await context.route('https://cdn.discordapp.com/**', route => route.fulfill({ status:200, contentType:'image/png', body:image }));
    const page=await context.newPage();
    page.setDefaultTimeout(6500);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type()==='error' && /content security policy|refused to execute/i.test(message.text())) errors.push(message.text());
    });
    return page;
  }
  const alice=await windowFor('alice',true);
  const bob=await windowFor('bob');
  await t.test('opens the archive, side menu, settings and the theme picker', async () => {
    await alice.goto(origin);
    await alice.getByRole('heading',{ name:'Kubo Archive', exact:true }).waitFor();
    assert.equal(await alice.locator('html').getAttribute('data-theme'),'black');
    await alice.getByText('No projects yet.',{exact:true}).waitFor();
    assert.equal(await alice.getByRole('button',{name:'Add project'}).count(),0);
    await alice.getByRole('button',{ name:'Menu' }).click();
    const menu=alice.getByRole('navigation',{ name:'Main' });
    assert.deepEqual(await menu.getByRole('link').allTextContents(),['Home','Settings','Rules','Users','Credits']);
    await menu.getByRole('link',{ name:'Settings' }).click();
    assert.equal(await alice.getByRole('link',{ name:/Discord server/ }).getAttribute('href'),'https://discord.gg/xbPFykgEX4');
    assert.equal(await alice.getByRole('link',{ name:/^Publications|^Organizations/ }).count(),0);
    await alice.locator('[data-theme-toggle]').click();
    await alice.getByRole('radio',{ name:'Ocean theme' }).click();
    assert.equal(await alice.locator('html').getAttribute('data-theme'),'ocean');
    await alice.getByRole('searchbox',{ name:'Search themes' }).fill('paper');
    await alice.getByRole('radio',{ name:'Paper theme' }).click();
    assert.equal(await alice.locator('html').getAttribute('data-mode'),'light');
    await alice.reload();
    assert.equal(await alice.locator('html').getAttribute('data-theme'),'paper');
    assert.equal(await alice.locator('html').getAttribute('data-mode'),'light');
    await alice.locator('[data-theme-toggle]').click();
    await alice.getByRole('radio',{ name:'Black theme' }).click();
    assert.equal(await alice.locator('html').getAttribute('data-mode'),'dark');
    await alice.goto(origin + '/#/rules');
    await alice.getByRole('heading',{ name:'Rules', exact:true }).waitFor();
    await alice.goto(origin + '/#/requests');
    await alice.getByRole('heading',{ name:'Request a project' }).waitFor();
  });
  await t.test('signs in, displays Discord avatars and opens the profile dialog', async () => {
    for (const page of [alice,bob]) {
      await page.goto(origin + '/#/chat');  // the chat was removed: its address leads home
      await page.waitForFunction(() => location.hash === '#/');
      assert.equal(await page.locator('a[href="#/chat"]').count(),0);
      await page.getByRole('button',{name:'Log in with Discord'}).click();
      await page.getByRole('button',{name:'Account',exact:true}).waitFor();
      await page.getByRole('button',{name:'Account',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Your profile'});
      await dialog.getByText('Reputation',{exact:true}).waitFor();
      assert.match(await dialog.locator('img').getAttribute('src'),/^https:\/\/cdn\.discordapp\.com\//);
      await dialog.getByRole('button',{name:'Close account'}).click();
    }
  });
  let projectUrl;
  await t.test('lets the site owner publish, edit and download projects', async () => {
    await backend.db.query("update public.profiles set role='owner' where username='bob'");
    await bob.context().route('https://downloads.example.org/**', route => route.fulfill({ status:200, contentType:'text/plain', body:'file' }));
    for (const page of [alice,bob]) {
      await page.context().route('https://images.example.org/**', route => route.fulfill({ status:200, contentType:'image/png', body:image }));
      await page.context().route('https://supabase.example/**', route => route.fulfill({ status:200, contentType:'image/png', body:image }));
    }
    await bob.goto(origin + '/#/');
    await bob.reload();
    await bob.getByRole('button',{name:'Add project'}).click();
    const form=bob.getByRole('dialog',{name:'Add project'});
    await form.getByRole('textbox',{name:'Title'}).fill('Graphite HUD');
    await form.getByRole('radio',{name:'Tools'}).check({ force:true });
    await form.getByRole('textbox',{name:'Short description'}).fill('A minimal HUD');
    await form.getByRole('textbox',{name:'Full description'}).fill('Full <b>description</b> text');
    assert.equal(await form.getByRole('textbox',{name:'Version'}).count(),0);
    assert.equal(await form.getByRole('textbox',{name:'Photo link'}).count(),0);
    // Uploading a file is the default; the slider switches to links.
    assert.equal(await form.getByRole('radio',{name:'File'}).getAttribute('aria-checked'),'true');
    assert.equal(await form.getByRole('button',{name:/^Add link/}).count(),0);
    await form.getByRole('radio',{name:'Link'}).click();
    assert.equal(await form.locator('[data-add-file]').isVisible(),false);
    await form.getByRole('button',{name:/^Add link/}).click();
    await form.getByRole('textbox',{name:'Button name'}).fill('Main');
    await form.getByRole('textbox',{name:'Download link'}).fill('https://downloads.example.org/hud.jar');
    await form.getByRole('button',{name:/^Add link/}).click();
    await form.getByRole('textbox',{name:'Button name'}).nth(1).fill('Mirror');
    await form.getByRole('textbox',{name:'Download link'}).nth(1).fill('https://downloads.example.org/mirror.jar');
    await form.locator('[data-upload-image]').setInputFiles([{ name:'cover.png', mimeType:'image/png', buffer:image },{ name:'shot.png', mimeType:'image/png', buffer:image }]);
    await form.locator('[data-image-row]').nth(1).waitFor();
    assert.match(await form.locator('input[name="image_url"]').first().inputValue(),/\/project-images\/.+\.png$/);
    await form.getByRole('button',{name:'Publish project',exact:true}).click();
    await bob.getByRole('heading',{name:'Graphite HUD',exact:true}).waitFor();
    await bob.getByText('Full <b>description</b> text',{exact:true}).waitFor();
    projectUrl=bob.url();
    await bob.getByRole('group',{name:'Photos'}).waitFor();
    assert.equal(await bob.locator('.project-gallery img').count(),2);
    assert.equal(await bob.locator('[data-download-count]').textContent(),'0');
    await bob.context().grantPermissions(['clipboard-read','clipboard-write'],{origin});
    await bob.getByRole('button',{name:'Share project'}).click();
    await bob.getByText('Link copied — paste it in Discord').waitFor();
    assert.equal(await bob.evaluate(() => navigator.clipboard.readText()), origin + '/tools/graphite-hud');
    await bob.getByRole('button',{name:/^Download 2 files/}).click();
    const downloads=bob.getByRole('region',{name:'Files'});
    await downloads.getByText('downloads.example.org').first().waitFor();
    const popup=bob.waitForEvent('popup');
    await downloads.getByRole('button',{name:'Download Mirror'}).click();
    const tab=await popup;
    await tab.waitForURL('https://downloads.example.org/mirror.jar');
    await tab.close();
    await bob.locator('[data-download-count]').filter({ hasText:'1' }).waitFor();
    await bob.getByRole('button',{name:/^Download 2 files/}).click();
    await downloads.waitFor({ state:'hidden' });
    await bob.goto(origin + '/#/');
    await bob.getByRole('button',{name:'Filters'}).click();
    const filters=bob.getByRole('dialog',{name:'Filters'});
    await filters.getByRole('button',{name:'Delete Reports'}).click();
    await filters.getByRole('button',{name:'Delete',exact:true}).click();
    await bob.getByText('Filter deleted').waitFor();
    await filters.getByRole('textbox',{name:'New filter name'}).fill('Resource packs');
    await filters.getByRole('button',{name:'Add filter',exact:true}).click();
    await bob.getByText('Filter added').waitFor();
    await filters.getByRole('button',{name:'Close'}).click();
    await bob.getByRole('radio',{name:/^Resource packs/}).waitFor();
    const options=await bob.locator('#filter [data-category]').evaluateAll(chips => chips.map(chip => chip.childNodes[1].textContent));
    assert.deepEqual(options,['All','Projects','Tools','Analyses','Resource packs']);
    await bob.getByRole('heading',{name:'Graphite HUD'}).click();
    await bob.getByRole('button',{name:'Edit project',exact:true}).click();
    const edit=bob.getByRole('dialog',{name:'Edit project'});
    await edit.getByRole('textbox',{name:'Title'}).fill('Graphite HUD 2');
    await edit.getByRole('button',{name:'Save changes',exact:true}).click();
    await bob.getByRole('heading',{name:'Graphite HUD 2',exact:true}).waitFor();
    await alice.goto(origin + '/#/');
    await alice.reload();  // alice is already on the home page, so goto alone would not refresh the catalog
    await alice.getByRole('heading',{name:'Graphite HUD 2'}).waitFor();
    assert.equal(await alice.getByRole('button',{name:'Add project'}).count(),0);
    assert.equal(await alice.getByRole('button',{name:'Filters'}).count(),0);
    assert.match(await alice.locator('#grid article .thumb img').getAttribute('src'),/\/project-images\//);
    await alice.getByRole('button',{name:'Search the archive'}).click();
    await alice.getByRole('searchbox',{name:'Search projects'}).fill('graphite');
    assert.equal(await alice.locator('#searchResults [data-search-row]').count(),1);
    await alice.keyboard.press('Enter');
    await alice.getByRole('button',{name:/^Download 2 files/}).waitFor();
    assert.equal(await alice.getByRole('button',{name:'Edit project',exact:true}).count(),0);
    await alice.getByRole('link',{name:'Back to archive'}).click();
    await alice.locator('#grid article').first().waitFor();
    await backend.db.query("update public.profiles set role='member' where username='bob'");
  });
  await t.test('shares archive comments, allows author edits, restores connection', async () => {
    for (const page of [alice,bob]) await page.goto(projectUrl);
    await alice.locator('#discussionText').fill('A shared archive comment');
    await alice.getByRole('button',{name:'Send',exact:true}).click();
    await alice.getByText('A shared archive comment',{exact:true}).waitFor();
    await bob.getByRole('button',{name:'Refresh',exact:true}).click();
    await bob.getByText('A shared archive comment',{ exact:true }).waitFor();
    await alice.getByRole('button',{name:'Edit',exact:true}).click();
    await alice.getByRole('dialog',{name:'Edit comment'}).getByRole('textbox').fill('Edited archive comment');
    await alice.getByRole('button',{name:'Edit comment',exact:true}).click();
    await alice.getByText('Edited archive comment',{exact:true}).waitFor();
    await alice.getByRole('button',{name:'Delete',exact:true}).click();
    await alice.getByRole('button',{name:'Delete comment',exact:true}).click();
    await alice.getByText('No comments yet.',{exact:true}).waitFor();
  });
  await t.test('verify page stands alone: verified members see the done state and a Discord link', async () => {
    await alice.goto(origin + '/#/verify');  // the old archive address leads to the standalone page
    await alice.waitForURL(origin + '/verify');
    await alice.getByRole('heading',{ level:1 }).waitFor();
    await alice.getByText('Successfully verified',{ exact:true }).waitFor();
    assert.equal(await alice.getByRole('link',{ name:'Open Discord' }).getAttribute('href'),'https://discord.com/channels/@me');
    assert.deepEqual(await alice.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href'))),['https://discord.com/channels/@me']);
    assert.equal(await alice.locator('.site-header, #app').count(),0);
    await alice.screenshot({ path:process.env.KUBO_SHOT || '/tmp/verify-page.png' });
  });
  await t.test('verify page: the owner changes the icon and background', async () => {
    await backend.db.query("update public.profiles set role='owner' where username='bob'");
    await bob.goto(origin + '/verify');
    await bob.getByRole('button',{ name:'Edit verify page' }).click();
    const dialog=bob.getByRole('dialog',{ name:'Edit verify page' });
    await dialog.locator('[data-photo="icon"] input[type=file]').setInputFiles({ name:'icon.png', mimeType:'image/png', buffer:image });
    await dialog.locator('[data-photo="image"] input[type=file]').setInputFiles({ name:'bg.png', mimeType:'image/png', buffer:image });
    await bob.waitForFunction(() => document.querySelector('input[name=icon]').value && document.querySelector('input[name=image]').value);
    await dialog.getByRole('textbox',{ name:'Title' }).fill('Kubo Verify');
    await dialog.getByRole('button',{ name:'Save' }).click();
    await bob.getByRole('heading',{ name:'Kubo Verify', level:1 }).waitFor();
    assert.match(await bob.locator('#vIcon').getAttribute('src'),/^https:\/\//);
    assert.ok(await bob.locator('#vbg.has-image').count());
    await bob.reload();
    await bob.getByRole('heading',{ name:'Kubo Verify', level:1 }).waitFor();
    assert.match(await bob.locator('#vIcon').getAttribute('src'),/^https:\/\//);
    await bob.screenshot({ path:'/tmp/verify-owner.png' });
    await backend.db.query("update public.profiles set role='member' where username='bob'");
  });
  await t.test('verify page: a guest verifies with Discord and comes back to /verify', async () => {
    const guest=await windowFor('dan');
    await guest.context().route(url => url.href.startsWith('https://discord.com/channels/'), route => route.fulfill({ status:200, contentType:'text/html', body:'discord' }));
    await guest.goto(origin + '/verify');
    await guest.screenshot({ path:'/tmp/verify-guest.png' });
    await guest.getByRole('button',{ name:'Verify with Discord' }).click();
    await guest.getByText('Successfully verified',{ exact:true }).waitFor();
    assert.equal(new URL(guest.url()).pathname,'/verify');
    await guest.screenshot({ path:'/tmp/verify-done.png' });
    await guest.waitForURL('https://discord.com/channels/@me');  // started here, so it opens Discord itself
    await guest.context().close();
  });
  assert.deepEqual(errors,[]);
});
