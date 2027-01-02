/** Which of the four spaces a signed-in person is in. Kept apart from lib/market-client, so the router and the help chat don't pull in the whole client. */
export type Space = 'brands' | 'owners' | 'government' | 'team';

/** Mirrors the server: the regulator, then ORKIVA staff, then screen owners; everyone else is a brand. */
const OWNER_ROLES = new Set(['Publisher / Media Owner', 'Venue Owner / Partner', 'Publisher Operations User', 'Publisher Administrator', 'Publisher Operations', 'Publisher Finance User']);
type Who = { role: string; organizationId: string; perspectives?: Array<{ role: string; organizationId: string }> };
export function spaceOf(session: Who): Space {
  if (session.role === 'Regulator') return 'government';
  if (session.organizationId.startsWith('org-orkiva')) return 'team';
  if (OWNER_ROLES.has(session.role)) return 'owners';
  // A company owner's administration role says nothing about the company's type, so their other role there decides.
  if (session.role === 'Organization Owner' && session.perspectives?.some((p) => p.organizationId === session.organizationId && OWNER_ROLES.has(p.role))) return 'owners';
  return 'brands';
}

/** The owner of the company the person is signed in to, whichever of their roles there is in use. */
export const isCompanyOwner = (session: Who) => session.role === 'Organization Owner' || Boolean(session.perspectives?.some((p) => p.organizationId === session.organizationId && p.role === 'Organization Owner'));
/** Runs a brand, agency or screen owner company: its owner or an administrator there. Mirrors the server's managesCompany. */
export const managesCompany = (session: Who & { profile?: string }) => ['brands', 'owners'].includes(spaceOf(session)) && (isCompanyOwner(session) || session.profile === 'Owner' || session.profile === 'Administrator');
