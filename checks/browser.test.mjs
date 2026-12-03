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
  await t.test('preserves archive search, navigation, details, download and theme settings', async () => {
    await alice.goto(origin);
    await alice.getByRole('heading',{ name:'Welcome to Kubo Archive' }).waitFor();
    assert.equal(await alice.locator('html').getAttribute('data-theme'),'graphite');
    await alice.getByText('No projects yet.',{exact:true}).waitFor();
    assert.equal(await alice.getByRole('button',{name:'+ Add project'}).count(),0);
    await alice.getByRole('button',{name:'Menu'}).click();
    assert.equal(await alice.locator('#drawer .drawer-discord').getAttribute('href'),'https://discord.gg/xbPFykgEX4');
    await alice.locator('#drawer').getByRole('link',{ name:'Settings' }).click();
    await alice.locator('#themeTrigger').click();
    await alice.getByRole('radio',{ name:'Ocean theme' }).click();
    await alice.reload();
    assert.equal(await alice.locator('html').getAttribute('data-theme'),'ocean');
    await alice.getByRole('button',{ name:'Reset settings' }).click();
    assert.equal(await alice.locator('html').getAttribute('data-theme'),'graphite');
  });
  await t.test('signs in, displays Discord avatars and opens the profile dialog', async () => {
    for (const page of [alice,bob]) {
      await page.goto(origin + '/#/chat');
      await page.getByRole('button',{name:'Log in with Discord'}).click();
      await page.getByRole('button',{name:'Account',exact:true}).waitFor();
      await page.getByRole('button',{name:'Account',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Your profile'});
      await dialog.getByText('Reputation',{exact:true}).waitFor();
      assert.match(await dialog.locator('img').getAttribute('src'),/^https:\/\/cdn\.discordapp\.com\//);
      await dialog.getByRole('button',{name:'Close account'}).click();
    }
  });
  await t.test('polls across devices, escapes text, votes and handles mobile swipe', async () => {
    const payload='<img src=x onerror=alert(1)> ' + 'longtext'.repeat(16);
    await alice.locator('#discussionText').fill(payload);
    await alice.getByRole('button',{ name:'Send',exact:true }).click();
    await bob.getByText(payload,{ exact:true }).waitFor({ timeout:18000 });
    const message=bob.locator('[data-item]').filter({ hasText:payload });
    assert.equal(await message.locator('img').count(),1);
    await message.getByRole('button',{ name:/^Like/ }).click();
    await message.getByRole('button',{ name:'Like (1)' }).waitFor();
    await message.getByRole('button',{ name:/^Dislike/ }).click();
    await message.getByRole('button',{ name:'Dislike (1)' }).waitFor();
    await message.getByRole('button',{ name:'Dislike (1)' }).click();
    await message.getByRole('button',{ name:'Dislike (0)' }).waitFor();
    await message.getByRole('button',{ name:'Reply to Alice' }).click();
    await bob.locator('#discussionText').fill('Reply from the other browser');
    await bob.getByRole('button',{name:'Send',exact:true}).click();
    await alice.getByText('Reply from the other browser',{exact:true}).waitFor({timeout:18000});
    const mobileItem=alice.locator('[data-item]').filter({hasText:'Reply from the other browser'});
    const box=await mobileItem.locator('p').boundingBox();
    const devtools=await alice.context().newCDPSession(alice);
    await devtools.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+12,y:box.y+7}]});
    for (const dx of [18,38,64,80]) {
      await devtools.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x+12+dx,y:box.y+7}]});
    }
    await devtools.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await alice.getByText('Replying to Bob',{ exact:true }).waitFor();
    assert.ok(await alice.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const notices=alice.getByRole('button',{ name:/^Notifications/ });
    await notices.click();
    await alice.getByRole('dialog',{ name:'Notifications' }).getByText('replied to your message').waitFor();
    await alice.getByRole('button',{ name:'Mark all as read' }).click();
    await alice.getByText('0 unread',{ exact:true }).waitFor();
    await alice.getByRole('dialog',{ name:'Notifications' }).getByRole('button',{ name:'Close', exact:true }).click();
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
    await bob.getByRole('button',{name:'+ Add project'}).click();
    const form=bob.getByRole('dialog',{name:'Add project'});
    await form.getByRole('textbox',{name:'Title'}).fill('Graphite HUD');
    await form.getByRole('combobox',{name:'Filter'}).selectOption('tools');
    await form.getByRole('textbox',{name:'Short description'}).fill('A minimal HUD');
    await form.getByRole('textbox',{name:'Full description'}).fill('Full <b>description</b> text');
    assert.equal(await form.getByRole('textbox',{name:'Version'}).count(),0);
    assert.equal(await form.getByRole('textbox',{name:'License'}).count(),0);
    await form.getByRole('textbox',{name:'Link name'}).fill('Main');
    await form.getByRole('textbox',{name:'Download link'}).fill('https://downloads.example.org/hud.jar');
    await form.getByRole('button',{name:'+ Add link'}).click();
    await form.getByRole('textbox',{name:'Link name'}).nth(1).fill('Mirror');
    await form.getByRole('textbox',{name:'Download link'}).nth(1).fill('https://downloads.example.org/mirror.jar');
    await form.getByRole('button',{name:'+ Photo by link'}).click();
    await form.getByRole('textbox',{name:'Photo link'}).fill('https://images.example.org/cover.png');
    await form.locator('[data-upload-image]').setInputFiles({ name:'shot.png', mimeType:'image/png', buffer:image });
    await form.getByRole('textbox',{name:'Photo link'}).nth(1).waitFor();
    assert.match(await form.getByRole('textbox',{name:'Photo link'}).nth(1).inputValue(),/\/project-images\/.+\.png$/);
    await form.getByRole('button',{name:'Publish',exact:true}).click();
    await bob.getByRole('heading',{name:'Graphite HUD',exact:true}).waitFor();
    await bob.getByText('Full <b>description</b> text',{exact:true}).waitFor();
    projectUrl=bob.url();
    await bob.getByRole('group',{name:'Photos'}).waitFor();
    assert.equal(await bob.locator('.project-gallery img').count(),2);
    assert.equal(await bob.locator('[data-download-count]').textContent(),'0');
    const popup=bob.waitForEvent('popup');
    await bob.getByRole('button',{name:'↓ Download'}).nth(1).click();
    const tab=await popup;
    await tab.waitForURL('https://downloads.example.org/mirror.jar');
    await tab.close();
    await bob.locator('[data-download-count]').filter({ hasText:'1' }).waitFor();
    await bob.goto(origin + '/#/');
    await bob.getByRole('button',{name:'Edit filters'}).click();
    const filters=bob.getByRole('dialog',{name:'Edit filters'});
    await filters.getByRole('checkbox').nth(2).check();
    await filters.getByRole('textbox',{name:'New filter'}).fill('Resource packs');
    await filters.getByRole('button',{name:'Save',exact:true}).click();
    await bob.getByText('Filters saved').waitFor();
    const options=await bob.locator('#filter option').allTextContents();
    assert.deepEqual(options,['All','Projects','Tools','Analyses','Resource packs']);
    await bob.getByRole('heading',{name:'Graphite HUD'}).click();
    await bob.getByRole('button',{name:'Edit',exact:true}).click();
    const edit=bob.getByRole('dialog',{name:'Edit project'});
    await edit.getByRole('textbox',{name:'Title'}).fill('Graphite HUD 2');
    await edit.getByRole('button',{name:'Save',exact:true}).click();
    await bob.getByRole('heading',{name:'Graphite HUD 2',exact:true}).waitFor();
    await alice.goto(origin + '/#/');
    await alice.getByRole('heading',{name:'Graphite HUD 2'}).waitFor();
    assert.equal(await alice.getByRole('button',{name:'+ Add project'}).count(),0);
    assert.equal(await alice.getByRole('button',{name:'Edit filters'}).count(),0);
    assert.match(await alice.locator('#grid article .thumb img').getAttribute('src'),/images\.example\.org/);
    await alice.getByRole('searchbox',{name:'Search the archive'}).fill('graphite');
    assert.equal(await alice.locator('#grid article').count(),1);
    await alice.getByRole('heading',{name:'Graphite HUD 2'}).click();
    await alice.getByRole('heading',{name:'Download'}).waitFor();
    assert.equal(await alice.getByRole('button',{name:'Edit',exact:true}).count(),0);
    await alice.getByRole('link',{name:'Back to archive'}).click();
    assert.equal(await alice.getByRole('searchbox',{name:'Search the archive'}).inputValue(),'graphite');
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
    await bob.goto(origin + '/#/chat');
    await bob.getByText('Connected',{exact:true}).waitFor();
    await bob.context().setOffline(true);
    await bob.getByText('Offline',{exact:true}).waitFor();
    await bob.context().setOffline(false);
    await bob.getByText('Connected',{exact:true}).waitFor();
  });
  await t.test('creates an organization, accepts invitations and publishes for it', async () => {
    await alice.goto(origin + '/#/organizations');
    await alice.getByRole('button',{name:'Create organization'}).click();
    const creator=alice.getByRole('dialog',{name:'Create organization'});
    await creator.getByRole('textbox',{name:'Name',exact:true}).fill('Graphite Group');
    await creator.getByRole('textbox',{name:'Description'}).fill('An organization shared across sessions.');
    await creator.getByRole('button',{name:'Create',exact:true}).click();
    await alice.getByRole('heading',{name:'Graphite Group',exact:true}).waitFor();
    const organizationUrl=alice.url();
    await alice.getByRole('button',{name:'Invite member',exact:true}).click();
    const invite=alice.getByRole('dialog',{name:'Invite member'});
    await invite.getByRole('textbox',{name:'Discord username or display name'}).fill('bob');
    await invite.getByRole('button',{name:'Search',exact:true}).click();
    await invite.getByRole('radio',{name:/Bob/}).check();
    await invite.getByRole('button',{name:'Send invitation',exact:true}).click();
    await alice.getByText('Invitation sent',{exact:true}).waitFor();
    await bob.goto(organizationUrl);
    await bob.getByRole('button',{name:/^Notifications/}).click();
    const notifications=bob.getByRole('dialog',{name:'Notifications'});
    await notifications.getByRole('button',{name:'Accept',exact:true}).click();
    await notifications.getByRole('button',{name:'Close',exact:true}).click();
    await bob.getByRole('button',{name:'Publish for organization'}).click();
    const post=bob.getByRole('dialog',{name:'New publication'});
    await post.getByRole('textbox',{name:'Title',exact:true}).fill('A publication for Graphite Group');
    await post.getByRole('textbox',{name:'Publication',exact:true}).fill('A shared organization publication.');
    await post.getByRole('button',{name:'Publish',exact:true}).click();
    await bob.getByRole('heading',{name:'A publication for Graphite Group'}).waitFor();
    await alice.reload();
    await alice.getByRole('heading',{name:'A publication for Graphite Group'}).waitFor();
  });
  assert.deepEqual(errors,[]);
});
