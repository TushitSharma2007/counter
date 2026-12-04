// One-off clean-up of a test café created by mistake on the live database. Dry run by default:
//   node server/remove-test-cafe.ts C-1003 meera.8183@example.com          (lists what would go)
//   node server/remove-test-cafe.ts C-1003 meera.8183@example.com --delete (removes it)
// Refuses unless the café has no bills and its owner has exactly that email.
import { createAdminDb } from '@repo/db/admin';

process.loadEnvFile('.env.local');
const [code, email, flag] = process.argv.slice(2);
if (!code || !email)
  throw new Error('Usage: remove-test-cafe.ts <customer code> <owner email> [--delete]');
const db = createAdminDb({
  url: process.env.HQ_SUPABASE_URL ?? '',
  secretKey: process.env.HQ_SUPABASE_SECRET_KEY ?? '',
});

const { data: org, error } = await db
  .from('orgs')
  .select('id, name, customer_code')
  .eq('customer_code', code)
  .single();
if (error) throw error;
const { count: bills } = await db
  .from('orders')
  .select('id', { count: 'exact', head: true })
  .eq('org_id', org.id);
const { data: members } = await db.from('memberships').select('user_id, role').eq('org_id', org.id);
const { data: owner } = await db.rpc('hq_owner', { p_org: org.id });
const ownerEmail = (owner as { email?: string; userId?: string } | null)?.email;
const ownerId = (owner as { userId?: string } | null)?.userId;

console.log(`Café: ${org.name} (${org.customer_code})`);
console.log(
  `Bills: ${String(bills ?? 0)} · people: ${String(members?.length ?? 0)} · owner: ${ownerEmail ?? 'none'}`,
);
if ((bills ?? 0) > 0 || ownerEmail !== email || (members?.length ?? 0) !== 1) {
  throw new Error('Not the test café described; nothing removed.');
}
if (flag !== '--delete') {
  console.log('Dry run: nothing removed. Add --delete to remove it and its owner login.');
  process.exit(0);
}
const removed = await db.from('orgs').delete().eq('id', org.id);
if (removed.error) throw removed.error;
if (ownerId) {
  const gone = await db.auth.admin.deleteUser(ownerId);
  if (gone.error) throw gone.error;
}
console.log('Removed the café and its owner login.');
