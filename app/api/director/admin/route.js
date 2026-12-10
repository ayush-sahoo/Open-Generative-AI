import { timingSafeEqual } from 'node:crypto';
import { createInvite, listInvites, updateInvite } from '../../../../lib/director/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isAdmin(req) {
  const want = process.env.DIRECTOR_ADMIN_TOKEN;
  const got = req.headers.get('x-admin-token') || '';
  if (!want || want.length < 16) return false; // admin disabled unless a strong token is configured
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

const deny = () => Response.json({ error: 'Unauthorized' }, { status: 401 });

export async function GET(req) {
  if (!isAdmin(req)) return deny();
  return Response.json({ invites: listInvites() });
}

// Create:  { "label": "Priya", "credits": 12 }
// Update:  { "id": "...", "addCredits": 5, "revoked": false }
export async function POST(req) {
  if (!isAdmin(req)) return deny();
  const b = await req.json().catch(() => ({}));
  if (b.id) {
    const inv = updateInvite(String(b.id), { addCredits: b.addCredits, revoked: b.revoked });
    return inv ? Response.json({ invite: inv }) : Response.json({ error: 'Not found' }, { status: 404 });
  }
  const { id, code } = createInvite({ label: b.label, credits: b.credits });
  return Response.json({ id, code, note: 'Share this code now; it cannot be shown again.' });
}
