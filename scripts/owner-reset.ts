// Récupération du propriétaire : crée un lien valable 1 h pour choisir un nouveau secret.
// Usage : DATABASE_URL=... npx tsx scripts/owner-reset.ts
import { loadConfig } from '../server/config.js';
import { createPool } from '../server/db.js';
import { sha, token } from '../server/auth.js';
const db = createPool(loadConfig());
const owner = (await db.query(`SELECT user_id FROM group_memberships WHERE role='owner'`)).rows[0];
if (!owner) throw new Error('Aucun propriétaire.');
const t = token();
await db.query(`INSERT INTO invitations(token_hash,label,target_user_id,expires_at) VALUES($1,'récupération',$2,now()+interval '1 hour')`, [sha(t), owner.user_id]);
console.log(`Ouvre : <adresse de l'application>/#invite=${t}`);
await db.end();
