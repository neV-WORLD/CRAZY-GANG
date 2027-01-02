import { expect, test, devices, type Page } from '@playwright/test';
const SHOTS = process.env.SHOTS || 'test-results/shots';
const SETUP = 'code-de-creation-de-test-123456';

async function secretFields(p: Page, secret: string) {
  await p.getByLabel('Secret personnel').fill(secret);
  await p.getByLabel('Confirme le secret').fill(secret);
  await p.getByRole('button', { name: 'Valider' }).click();
}
const send = async (p: Page, text: string) => { await p.getByRole('textbox', { name: 'Message' }).fill(text); await p.getByRole('button', { name: 'Envoyer' }).click(); };
const back = (p: Page) => p.getByRole('button', { name: 'Retour aux conversations' }).click();
const nav = (p: Page, name: string) => p.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: new RegExp(name) }).click();
const openAdmin = async (p: Page) => { await back(p); await p.getByRole('button', { name: 'Admin', exact: true }).click(); };
const general = (p: Page) => p.getByRole('button', { name: 'Ouvrir le Salon général' }).click();

test('parcours complet à deux membres sur téléphone', async ({ browser }) => {
  const errors: string[] = [];
  const make = async (d: (typeof devices)[string]) => {
    const c = await browser.newContext({ ...d, permissions: ['microphone'] });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && /Content Security|CORS/i.test(m.text()) && errors.push(m.text()));
    return { c, p };
  };
  const boss = await make(devices['Pixel 7']), friend = await make(devices['Galaxy S9+']);
  const a = boss.p, b = friend.p;

  await a.goto('/');
  await expect.poll(async () => a.locator('body').evaluate((el) => getComputedStyle(el).fontFamily)).toContain('-apple-system');
  await expect(a.getByRole('heading', { name: 'Créer le propriétaire' })).toBeVisible();
  await a.screenshot({ path: `${SHOTS}/1-acces.png` });
  await a.getByLabel('Code de création').fill(SETUP);
  await a.getByLabel('Surnom').fill('Boss');
  await secretFields(a, 'secret-du-boss');
  await expect(a.getByRole('heading', { name: 'Salut Boss' })).toBeVisible();
  await general(a);
  await expect(a.getByRole('heading', { name: /Salon général/ })).toBeVisible();

  // Deux invitations individuelles depuis le panneau.
  await openAdmin(a);
  await expect(a.locator('.admin-shell')).toBeVisible();
  await expect(a.locator('.admin-hero')).toContainText('Contrôle du');
  await expect(a.locator('.admin-metric')).toHaveCount(4);
  expect(await a.locator('.admin-shell').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await a.screenshot({ path: `${SHOTS}/13-admin-command-center.png` });
  const links: string[] = [];
  for (let i = 0; i < 2; i++) {
    const before = links[0] || '';
    await a.getByRole('button', { name: 'Créer une invitation' }).click();
    await expect.poll(async () => (await a.getByTestId('invite-link').inputValue().catch(() => '')) !== before).toBe(true);
    links.push(await a.getByTestId('invite-link').inputValue());
  }
  expect(links[0]).not.toBe(links[1]);
  await a.getByRole('button', { name: /Salons/ }).click();
  const identity = a.locator('.admin-group-identity');
  const groupNameInput = identity.getByRole('textbox', { name: 'Nom du groupe' });
  await groupNameInput.fill('CRΛZY');
  await identity.getByRole('button', { name: 'Ajouter メ' }).click();
  await expect(groupNameInput).toHaveValue('CRΛZYメ');
  await identity.getByRole('button', { name: 'Enregistrer le nom du groupe' }).click();
  await expect.poll(() => a.title()).toBe('CRΛZYメ');
  await a.getByRole('button', { name: 'Fermer' }).click();

  await b.goto(links[0]);
  await b.getByLabel('Surnom').fill('Kira');
  await secretFields(b, 'secret-de-kira');
  await expect(b.getByRole('heading', { name: 'Salut Kira' })).toBeVisible();
  await expect(b.getByRole('heading', { name: 'Portails du Gang' })).toBeVisible();
  await expect(b.getByRole('heading', { name: 'Cercle connecté' })).toBeVisible();
  await expect(b.getByRole('button', { name: 'Consulter le profil de Boss' })).toBeVisible();
  await b.getByRole('button', { name: 'Consulter le profil de Boss' }).click();
  await expect(b.getByRole('dialog', { name: 'Profil du membre' })).toBeVisible();
  await expect(b.getByRole('heading', { name: 'Boss' })).toBeVisible();
  for (const wait of [1200, 2000]) { await b.waitForTimeout(wait); console.log('DIAG ' + await b.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((x) => x.textContent === 'Envoyer un message')!, r = btn.getBoundingClientRect(), m = btn.closest('section')!;
    const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return JSON.stringify({ btn: [r.x, r.y, r.width, r.height], hit: e?.tagName + '.' + e?.className, win: [innerWidth, innerHeight, visualViewport!.width, visualViewport!.height, visualViewport!.scale, visualViewport!.offsetTop], doc: [document.documentElement.scrollWidth, document.documentElement.scrollHeight, scrollY], modal: [m.getBoundingClientRect().y, m.getBoundingClientRect().height, m.scrollTop, m.scrollHeight], wide: [...document.querySelectorAll('body *')].filter((x) => x.getBoundingClientRect().right > visualViewport!.width + 1).slice(0, 14).map((x) => { const q = x.getBoundingClientRect(); return x.tagName + '.' + String(x.getAttribute('class')) + ' ' + Math.round(q.left) + '>' + Math.round(q.right) + ' ' + getComputedStyle(x).position; }), anims: document.getAnimations().map((a: any) => (a.animationName || a.transitionProperty) + '@' + (a.effect?.target?.className || a.effect?.target?.tagName)) });
  })); }
  await b.getByRole('button', { name: 'Envoyer un message' }).click();
  await expect(b.getByRole('heading', { name: 'Boss' })).toBeVisible();
  await back(b);
  await nav(b, 'Accueil');

  await nav(a, 'Messages').catch(() => {});
  await a.getByRole('button', { name: /Salon général/ }).click();

  // Saisie en direct : texte d’état et trois points animés visibles chez l’autre membre.
  await general(b);
  await b.getByRole('textbox', { name: 'Message' }).fill('Je prépare un message');
  await expect(a.locator('.typing')).toContainText('Kira est en train d’écrire');
  await expect(a.locator('.typing .dots i')).toHaveCount(3);
  await send(b, 'Je suis là');
  await expect(a.locator('article', { hasText: 'Je suis là' })).toBeVisible();
  await expect(a.locator('.typing')).toBeEmpty();
  await back(b);
  await nav(b, 'Accueil');

  const mentionBox = a.getByRole('textbox', { name: 'Message' });
  await mentionBox.fill('Bienvenue dans le gang @Ki');
  await expect(a.getByRole('listbox', { name: 'Suggestions de membres' })).toBeVisible();
  await a.getByRole('option', { name: /@Kira/ }).click();
  await expect(mentionBox).toHaveValue('Bienvenue dans le gang @Kira ');
  await a.getByRole('button', { name: 'Envoyer' }).click();
  // Reçu (connectée mais sur l'accueil), puis lu seulement une fois la conversation affichée.
  await expect(a.getByRole('button', { name: /✓✓ reçu/ })).toBeVisible();
  await nav(b, 'Activités');
  await expect(b.getByText('t’a mentionné')).toBeVisible();
  await b.waitForTimeout(450);
  await b.screenshot({ path: `${SHOTS}/7-activites.png` });
  await nav(b, 'Accueil');
  await b.waitForTimeout(5200);
  await b.screenshot({ path: `${SHOTS}/8-accueil.png` });
  await general(b);
  await expect(b.locator('article', { hasText: 'Bienvenue dans le gang' })).toBeVisible();
  await expect(a.getByRole('button', { name: /✓✓ lu/ })).toBeVisible();
  await expect(a.locator('article', { hasText: 'Bienvenue dans le gang' }).locator('.status-checks i')).toHaveCount(2);
  await a.getByRole('button', { name: /✓✓ lu/ }).click();
  await expect(a.getByRole('dialog', { name: 'Infos du message' })).toContainText('Kira');
  await a.screenshot({ path: `${SHOTS}/9-infos.png` });
  await a.getByRole('button', { name: 'Fermer' }).click();
  await b.getByRole('button', { name: 'Expression de l’avatar' }).click();
  await b.getByRole('button', { name: 'Expression fou rire' }).click();
  await send(b, 'Enfin ! https://example.org');
  await expect(a.locator('article', { hasText: 'Enfin !' })).toBeVisible();

  // Glissement vers la droite : la conversation prépare une réponse au message précis.
  const messageBubble = a.locator('article', { hasText: 'Enfin !' }).locator('.bubble');
  await messageBubble.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + 24, y = r.top + Math.min(28, r.height / 2);
    const base = { bubbles: true, pointerId: 41, pointerType: 'touch', isPrimary: true, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...base, clientX: x, clientY: y, buttons: 1 }));
    el.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: x + 92, clientY: y, buttons: 1 }));
    el.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: x + 92, clientY: y, buttons: 0 }));
  });
  await expect(a.locator('.replying')).toContainText('Kira');
  await expect(a.locator('.replying')).toContainText('Enfin !');
  await a.getByRole('button', { name: 'Annuler la réponse' }).click();

  // Appui long : la palette rapide apparaît, puis un emoji est appliqué directement.
  await messageBubble.evaluate(async (el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + 24, y = r.top + Math.min(28, r.height / 2);
    const base = { bubbles: true, pointerId: 42, pointerType: 'touch', isPrimary: true, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...base, clientX: x, clientY: y, buttons: 1 }));
    await new Promise((resolve) => setTimeout(resolve, 560));
    el.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: x, clientY: y, buttons: 0 }));
  });
  const quickBar = a.locator('article', { hasText: 'Enfin !' }).getByRole('group', { name: 'Réactions rapides' });
  await expect(quickBar).toBeVisible();
  await quickBar.getByRole('button', { name: 'Réagir 😂' }).click();
  await expect(a.locator('.reaction-celebration')).toContainText('TU AS RÉAGI');
  await expect(a.locator('.reaction-celebration')).toContainText('😂');
  await expect(a.locator('.reaction-celebration-particles i')).toHaveCount(24);
  await expect(a.locator('.reaction-celebration')).toHaveCSS('pointer-events', 'none');
  await expect(a.locator('.reaction-celebration-card')).toHaveCount(0);
  await expect(a.locator('.chat')).toBeVisible();
  await expect(b.locator('.reaction-celebration')).toContainText('BOSS A RÉAGI');
  await expect(b.locator('.reaction-celebration')).toContainText('😂');
  await expect(b.locator('.reaction-celebration-particles i')).toHaveCount(24);
  await expect(b.locator('.reaction-celebration')).toHaveCSS('pointer-events', 'none');
  await expect(b.locator('.reaction-celebration-card')).toHaveCount(0);

  await b.getByRole('button', { name: 'Emojis et stickers' }).click();
  // Sélecteur complet : recherche en français, drapeau, insertion dans le message.
  await b.getByLabel('Chercher un emoji').fill('benin');
  await b.getByRole('button', { name: /Bénin/ }).click();
  await expect(b.getByRole('textbox', { name: 'Message' })).toHaveValue('🇧🇯');
  await b.getByLabel('Chercher un emoji').fill('');
  await b.screenshot({ path: `${SHOTS}/6-emojis.png` });
  await b.getByRole('textbox', { name: 'Message' }).fill('');
  await b.getByRole('button', { name: 'Stickers', exact: true }).click();
  await b.getByRole('button', { name: 'Sticker couronne' }).click();
  await expect(a.getByRole('img', { name: 'Sticker' })).toBeVisible();
  await a.locator('article', { hasText: 'Enfin !' }).getByRole('button', { name: 'Actions du message' }).click();
  await a.getByRole('button', { name: 'Réagir 🔥' }).click();
  await expect(b.getByRole('button', { name: 'Ajouter 🔥' })).toBeVisible();

  // Fichiers : image et texte, envoyés directement au stockage.
  const png = await a.screenshot();
  await a.getByTestId('file').setInputFiles([{ name: 'capture.png', mimeType: 'image/png', buffer: png.length < 290000 ? png : Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') },
    { name: 'liste.txt', mimeType: 'text/plain', buffer: Buffer.from('popcorn') }]);
  await expect(a.locator('.job progress[value="1"]')).toHaveCount(2);
  await a.getByRole('button', { name: 'Envoyer' }).click();
  await expect(b.getByRole('link', { name: /liste\.txt/ })).toBeVisible();
  await expect.poll(() => b.getByRole('img', { name: 'capture.png' }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  const dl = b.waitForEvent('download');
  await b.getByRole('link', { name: /liste\.txt/ }).click();
  expect((await dl).suggestedFilename()).toBe('liste.txt');

  // Note vocale avec le micro factice de Chromium.
  await b.getByRole('button', { name: 'Note vocale' }).click();
  await b.waitForTimeout(900);
  await b.getByRole('button', { name: 'Terminer la note vocale' }).click();
  await expect(b.locator('.job progress[value="1"]')).toHaveCount(1);
  await b.getByRole('button', { name: 'Envoyer' }).click();
  await expect(a.locator('article audio')).toHaveCount(1);
  await a.screenshot({ path: `${SHOTS}/2-salon.png` });

  // Message privé.
  await back(b); await nav(b, 'Explorer');
  await b.waitForTimeout(450);
  await b.screenshot({ path: `${SHOTS}/10-explorer.png` });
  await b.getByRole('button', { name: 'Écrire à Boss' }).click();
  await expect(b.getByRole('heading', { name: 'Boss' })).toBeVisible();
  await send(b, 'Entre nous seulement');
  await back(a); await a.getByRole('button', { name: /Entre nous seulement/ }).click();
  await expect(a.locator('article', { hasText: 'Entre nous seulement' })).toBeVisible();
  await expect(b.getByRole('button', { name: /✓✓ lu/ })).toBeVisible();
  await b.getByRole('button', { name: 'Détails de la conversation' }).click();
  await b.screenshot({ path: `${SHOTS}/11-details.png` });
  await b.getByRole('button', { name: 'Fermer' }).click();

  // Coupure réseau : brouillon et file d'envoi, sans doublon à la reprise.
  await friend.c.setOffline(true);
  await send(b, 'envoyé hors ligne');
  await expect(b.locator('.pending')).toContainText('envoi en attente');
  await friend.c.setOffline(false);
  await expect(a.locator('article', { hasText: 'envoyé hors ligne' })).toHaveCount(1, { timeout: 20000 });
  await a.screenshot({ path: `${SHOTS}/3-prive.png` });

  // Permission retirée par le propriétaire, appliquée chez le membre.
  await openAdmin(a);
  await a.locator('summary', { hasText: 'Kira' }).click();
  await a.screenshot({ path: `${SHOTS}/4-admin.png` });
  await a.getByLabel('Envoyer du texte').click();
  await expect(b.getByRole('textbox', { name: 'Message' })).toBeDisabled();
  await a.getByRole('button', { name: 'Suspendre' }).click();
  await expect(b.getByRole('heading', { name: 'Accès membre' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('PWA et tailles tablette / ordinateur', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Rejoins le gang en un geste.' })).toBeVisible({ timeout: 8000 });
  await page.getByRole('button', { name: 'Comment installer ?' }).click();
  await expect(page.locator('.cg-install-help')).toContainText('Ouvre le menu du navigateur');
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await expect(page.getByRole('heading', { name: 'Rejoins le gang en un geste.' })).toHaveCount(0);

  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const i of manifest.icons) expect((await page.request.get(i.src)).ok()).toBe(true);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.getByRole('button', { name: 'Entrer' }).waitFor();
  await page.getByLabel('Surnom').fill('Boss');
  await page.getByLabel('Secret personnel').fill('secret-du-boss');
  await page.getByRole('button', { name: 'Entrer' }).click();
  await expect(page.getByRole('heading', { name: 'Salut Boss' })).toBeVisible();
  // Espace Profil : identité, téléversement d’un avatar et persistance après sauvegarde.
  await page.getByRole('button', { name: 'Profil', exact: true }).click();
  await expect(page.locator('.profile-shell')).toBeVisible();
  await expect(page.locator('.profile-nav')).toBeVisible();
  await page.getByTestId('profile-avatar-input').setInputFiles({
    name: 'photo-profil.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
  });
  await expect(page.getByTestId('profile-avatar-preview')).toBeVisible();
  await expect(page.getByText('Photo de profil mise à jour.', { exact: true })).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.getByTestId('profile-avatar-preview').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Retirer', exact: true })).toBeVisible();
  const savedAvatar = await page.evaluate(async () => (await (await fetch('/api/me')).json()).avatar);
  expect(savedAvatar).toBeTruthy();

  // Surnom : symboles Unicode, palette rapide et persistance serveur.
  const nicknameInput = page.getByRole('textbox', { name: 'Surnom' });
  await nicknameInput.fill('Névメ');
  await page.locator('.profile-symbol-picker').getByRole('button', { name: 'Ajouter ✦' }).click();
  await expect(nicknameInput).toHaveValue('Névメ✦');
  await page.getByRole('button', { name: 'Enregistrer mon profil' }).click();
  await expect(page.getByText('Ton profil a été mis à jour.', { exact: true })).toBeVisible();
  await expect(page.locator('.profile-hero-copy h1')).toHaveText('Névメ✦');
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/api/me')).json()).nickname)).toBe('Névメ✦');
  await nicknameInput.fill('Boss');
  await page.getByRole('button', { name: 'Enregistrer mon profil' }).click();
  await expect(page.locator('.profile-hero-copy h1')).toHaveText('Boss');

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.locator('.profile-shell').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/14-profil-identite.png` });
  await page.getByRole('button', { name: 'Fermer' }).click();
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${SHOTS}/12-accueil-ordinateur.png` });
  await general(page);
  await expect(page.getByRole('heading', { name: /Salon général/ })).toBeVisible();
  await send(page, 'Message conservé hors connexion');
  await expect(page.getByRole('article').getByText('Message conservé hors connexion')).toBeVisible();
  await page.reload();
  await general(page);
  await expect(page.getByRole('article').getByText('Message conservé hors connexion')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.context().setOffline(true);
  await page.reload();
  await general(page);
  await expect(page.getByRole('article').getByText('Message conservé hors connexion')).toBeVisible();
  await page.context().setOffline(false);
  for (const [w, h, n] of [[820, 1180, 'tablette'], [1366, 850, 'ordinateur']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await expect(page.getByRole('heading', { name: /Salon général/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    await page.screenshot({ path: `${SHOTS}/5-${n}.png` });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.locator('.msg, .page, .chat').first().evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
  expect(cached.some((u) => u.includes('/api/'))).toBe(false);
});

test('un appel réduit reste connecté pendant la navigation', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.min.js', (route) => route.fulfill({
    status: 200,
    contentType: 'application/javascript; charset=utf-8',
    body: `window.LivekitClient = {
      RoomEvent: {
        TrackSubscribed: 'TrackSubscribed', TrackUnsubscribed: 'TrackUnsubscribed',
        ParticipantConnected: 'ParticipantConnected', ParticipantDisconnected: 'ParticipantDisconnected',
        Disconnected: 'Disconnected'
      },
      Track: { Source: { Camera: 'camera' } },
      Room: class {
        constructor() {
          this.remoteParticipants = new Map();
          this.localParticipant = {
            setMicrophoneEnabled: async () => {},
            setCameraEnabled: async () => {},
            getTrackPublication: () => undefined
          };
        }
        on() {}
        async connect() { window.__cgLiveKitConnected = true; }
        async disconnect() { window.__cgLiveKitDisconnects = (window.__cgLiveKitDisconnects || 0) + 1; }
      }
    };`,
  }));
  await page.route('**/api/rooms/*/calls', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const roomId = new URL(route.request().url()).pathname.split('/').at(-2)!;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        callId: 'call-e2e', roomId, kind: 'audio',
        serverUrl: 'wss://test.livekit.cloud', token: 'test-token', initiator: true,
      }),
    });
  });
  await page.route('**/api/calls/call-e2e/end', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));

  await page.goto('/');
  const later = page.getByRole('button', { name: 'Plus tard' });
  if (await later.isVisible().catch(() => false)) await later.click();
  await page.getByRole('button', { name: 'Entrer' }).waitFor();
  await page.getByLabel('Surnom').fill('Boss');
  await page.getByLabel('Secret personnel').fill('secret-du-boss');
  await page.getByRole('button', { name: 'Entrer' }).click();
  await expect(page.getByRole('heading', { name: 'Salut Boss' })).toBeVisible();
  await general(page);
  await expect(page.getByRole('heading', { name: /Salon général/ })).toBeVisible();
  const callButton = page.getByRole('button', { name: 'Appel audio' });
  await expect(callButton).toBeEnabled();
  await callButton.click();
  const fullCall = page.getByRole('dialog', { name: 'Appel CRAZY GANG' });
  await expect(fullCall).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__cgLiveKitConnected))).toBe(true);

  await page.getByRole('button', { name: 'Réduire l’appel' }).click();
  await expect(page.getByRole('region', { name: 'Appel CRAZY GANG' })).toBeVisible();
  await nav(page, 'Accueil');
  await expect(page.getByRole('heading', { name: 'Salut Boss' })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__cgLiveKitDisconnects || 0)).toBe(0);

  await page.getByRole('button', { name: 'Agrandir l’appel' }).click();
  await expect(fullCall).toBeVisible();
  await page.getByRole('button', { name: 'Raccrocher' }).click();
  await expect(fullCall).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__cgLiveKitDisconnects || 0)).toBe(1);
});
