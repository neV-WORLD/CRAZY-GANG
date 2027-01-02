import { expect, test, devices, type Page } from '@playwright/test';
const SHOTS = process.env.SHOTS || 'test-results/shots';
const SETUP = 'code-de-creation-de-test-123456';

async function secretFields(p: Page, secret: string) {
  await p.getByLabel('Secret personnel').fill(secret);
  await p.getByLabel('Confirme le secret').fill(secret);
  await p.getByRole('button', { name: 'Valider' }).click();
}
const send = async (p: Page, text: string) => { await p.getByRole('textbox', { name: 'Message' }).fill(text); await p.getByRole('button', { name: 'Envoyer' }).click(); };
const menu = (p: Page) => p.getByRole('button', { name: 'Ouvrir le menu' }).click();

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
  await expect(a.getByRole('heading', { name: 'Créer le propriétaire' })).toBeVisible();
  await a.screenshot({ path: `${SHOTS}/1-acces.png` });
  await a.getByLabel('Code de création').fill(SETUP);
  await a.getByLabel('Surnom').fill('Boss');
  await secretFields(a, 'secret-du-boss');
  await expect(a.getByRole('heading', { name: /Salon général/ })).toBeVisible();

  // Deux invitations individuelles depuis le panneau.
  await menu(a); await a.getByRole('button', { name: /Admin/ }).click();
  const links: string[] = [];
  for (let i = 0; i < 2; i++) {
    const before = links[0] || '';
    await a.getByRole('button', { name: 'Créer une invitation' }).click();
    await expect.poll(async () => (await a.getByTestId('invite-link').inputValue().catch(() => '')) !== before).toBe(true);
    links.push(await a.getByTestId('invite-link').inputValue());
  }
  expect(links[0]).not.toBe(links[1]);
  await a.getByRole('button', { name: 'Fermer' }).click();

  await b.goto(links[0]);
  await b.getByLabel('Surnom').fill('Kira');
  await secretFields(b, 'secret-de-kira');
  await expect(b.getByRole('heading', { name: /Salon général/ })).toBeVisible();

  await send(a, 'Bienvenue dans le gang @Kira');
  await expect(b.getByText('Bienvenue dans le gang')).toBeVisible();
  await b.getByRole('button', { name: 'Expression de l’avatar' }).click();
  await b.getByRole('button', { name: 'Expression fou rire' }).click();
  await send(b, 'Enfin ! https://example.org');
  await expect(a.getByText('Enfin !')).toBeVisible();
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
  await menu(b); await b.getByRole('button', { name: 'Message privé à Boss' }).click();
  await expect(b.getByRole('heading', { name: 'Boss' })).toBeVisible();
  await send(b, 'Entre nous seulement');
  await menu(a); await a.getByRole('button', { name: /Entre nous seulement/ }).click();
  await expect(a.locator('article', { hasText: 'Entre nous seulement' })).toBeVisible();
  await expect(b.getByText('✓✓ lu')).toBeVisible();

  // Coupure réseau : brouillon et file d'envoi, sans doublon à la reprise.
  await friend.c.setOffline(true);
  await send(b, 'envoyé hors ligne');
  await expect(b.getByText('envoi en attente')).toBeVisible();
  await friend.c.setOffline(false);
  await expect(a.locator('article', { hasText: 'envoyé hors ligne' })).toHaveCount(1, { timeout: 20000 });
  await a.screenshot({ path: `${SHOTS}/3-prive.png` });

  // Permission retirée par le propriétaire, appliquée chez le membre.
  await menu(a); await a.getByRole('button', { name: /Admin/ }).click();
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
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const i of manifest.icons) expect((await page.request.get(i.src)).ok()).toBe(true);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.getByRole('button', { name: 'Entrer' }).waitFor();
  await page.getByLabel('Surnom').fill('Boss');
  await page.getByLabel('Secret personnel').fill('secret-du-boss');
  await page.getByRole('button', { name: 'Entrer' }).click();
  for (const [w, h, n] of [[820, 1180, 'tablette'], [1366, 850, 'ordinateur']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await expect(page.getByRole('heading', { name: /Salon général/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    await page.screenshot({ path: `${SHOTS}/5-${n}.png` });
  }
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
  expect(cached.some((u) => u.includes('/api/'))).toBe(false);
});
