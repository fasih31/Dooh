import { Activity, BadgeCheck, Globe2, Building2, ClipboardCheck, Gauge, Headphones, HeartPulse, LayoutDashboard, Percent, Settings2, ShieldCheck, Tags, Users, Wallet, Workflow } from 'lucide-react';
import type { PortalId } from '@/lib/workspace-context';
import type { Space } from '@/lib/market-client';
import { currentApprovalMode } from '@/lib/approval-authority';

/**
 * The menus inside an area: the ORKIVA team's admin, and a screen owner's
 * customers. A page whose address is listed here is drawn with this menu
 * beside it (see components/section-shell.tsx). Nothing else needs to change.
 *
 * TO ADD AN ADMIN SCREEN (pricing, help center, anything new):
 *   1. Add its route in App.tsx as usual, guarded for the team
 *      (<OnlyFor spaces={["team"]}>).
 *   2. Add one item to one of the four groups of ADMIN_SECTIONS below (Money,
 *      Companies, Content, Settings). Keep the groups to four: on a phone
 *      they open from one "All pages" button as a short grouped list. Give
 *      every label an Arabic labelAr.
 *   3. The page then shows inside the admin menu by itself. Leave out pages
 *      that need the full width, such as maps and live consoles: they stay in
 *      the main menu only.
 *   4. Add the address to marketplaceRoutes() in scripts/generate-orkiva-seo.mjs
 *      (and to public/_headers if it is not under /admin/), so a refreshed
 *      page loads and search engines leave it alone.
 *
 * The admin dashboard used to hold every admin panel on one page. Each panel
 * now has its own page (pages/market-commerce.tsx, AdminOverviewPage's part):
 * money, commission, company checks and settings, listed below.
 *
 * The main menu on the left (components/space-nav.ts) still lists the areas;
 * these sections are the menu inside each area. The server checks the role on
 * every request; a menu only helps people find pages.
 */

export type SectionItem = {
  href: string;
  label: string;
  labelAr: string;
  icon: typeof Gauge;
  /** Active only on this exact address. Otherwise addresses below it count too (/admin/customers/list/... and so on). */
  exact?: boolean;
  /** Other addresses that open this item, such as a customer's own page under the list. */
  also?: RegExp;
  /** Portals that may open the page. Leave out when everyone in the area can. */
  allowed?: PortalId[];
};

/** top: a section drawn above the others without a heading (the admin dashboard). */
export type Section = { id: string; label: string; labelAr: string; items: SectionItem[]; top?: boolean };

/** An area: one menu, for one space, with a name shown above it. */
export type SectionArea = { id: string; label: string; labelAr: string; sections: Section[] };

// ------------------------------------------------------------------ ORKIVA team admin

export const ADMIN_SECTIONS: Section[] = [
  {
    // The dashboard sits above the four groups, on its own.
    id: 'overview', label: 'Overview', labelAr: 'نظرة عامة', top: true,
    items: [
      { href: '/admin-overview', label: 'Admin dashboard', labelAr: 'لوحة الإدارة', icon: Gauge, exact: true },
    ],
  },
  {
    id: 'money', label: 'Money', labelAr: 'الأموال',
    items: [
      { href: '/admin/money', label: 'Payouts and invoices', labelAr: 'المدفوعات والفواتير', icon: Wallet },
      { href: '/admin/commission', label: 'Commission', labelAr: 'العمولة', icon: Percent },
      { href: '/admin/pricing', label: 'Pricing', labelAr: 'الأسعار', icon: Tags },
    ],
  },
  {
    id: 'companies', label: 'Companies', labelAr: 'الشركات',
    items: [
      { href: '/admin/customers', label: 'Customer dashboard', labelAr: 'لوحة العملاء', icon: LayoutDashboard, exact: true },
      { href: '/admin/customers/list', label: 'All companies', labelAr: 'كل الشركات', icon: Building2, also: /^\/admin\/customers\/(?!list$)[^/]+$/ },
      { href: '/admin/company-checks', label: 'Company checks', labelAr: 'التحقق من الشركات', icon: BadgeCheck },
      { href: '/support-inbox', label: 'Support inbox', labelAr: 'صندوق الدعم', icon: Headphones },
      // Help center pages slot in here, for example:
      // { href: '/admin/help-center', label: 'Help center', labelAr: 'مركز المساعدة', icon: BookOpen },
    ],
  },
  {
    id: 'content', label: 'Content', labelAr: 'المحتوى',
    items: [
      { href: '/approvals-queue', label: 'Ads to approve', labelAr: 'إعلانات بانتظار الموافقة', icon: ClipboardCheck },
      { href: '/screen-health', label: 'Screen health', labelAr: 'حالة الشاشات', icon: HeartPulse },
      { href: '/activity', label: 'Activity', labelAr: 'النشاط', icon: Activity },
    ],
  },
  {
    id: 'settings', label: 'Settings', labelAr: 'الإعدادات',
    items: [
      { href: '/admin/settings', label: 'Admin settings', labelAr: 'إعدادات الإدارة', icon: Settings2 },
      { href: '/admin/countries', label: 'Countries', labelAr: 'الدول', icon: Globe2, also: /^\/admin\/countries\// },
      { href: '/workflows', label: 'Workflows', labelAr: 'سير العمل', icon: Workflow },
      // AI guardrails: ORKIVA baseline (locked), the Vision product layer, and the blocked-requests log.
      { href: '/admin/ai-guardrails', label: 'AI guardrails', labelAr: 'ضوابط الذكاء الاصطناعي', icon: ShieldCheck },
    ],
  },
];

// ------------------------------------------------------------------ a screen owner's customers

export const COMPANY_CUSTOMER_SECTIONS: Section[] = [
  {
    id: 'customers', label: 'Customers', labelAr: 'العملاء',
    items: [
      { href: '/customers', label: 'Customer dashboard', labelAr: 'لوحة العملاء', icon: LayoutDashboard, exact: true },
      { href: '/customers/list', label: 'Your customers', labelAr: 'عملاؤك', icon: Users, also: /^\/customers\/(?!list$)[^/]+$/ },
    ],
  },
];

/**
 * A screen owner's company owner signs in to organization administration,
 * which counts as the brands space. The server still gives them their own
 * customers, so they get the same menu; other brand portals don't.
 */
const OWNER_ADMIN_SECTIONS: Section[] = COMPANY_CUSTOMER_SECTIONS.map((section) => ({
  ...section, items: section.items.map((item) => ({ ...item, allowed: ['workspace-admin'] as PortalId[] })),
}));

/** Which areas each space has. A space that is not listed has no inner menus. */
export const SECTION_AREAS: Partial<Record<Space, SectionArea[]>> = {
  team: [{ id: 'admin', label: 'ORKIVA admin', labelAr: 'إدارة ORKIVA', sections: ADMIN_SECTIONS }],
  owners: [{ id: 'customers', label: 'Customers', labelAr: 'العملاء', sections: COMPANY_CUSTOMER_SECTIONS }],
  brands: [{ id: 'customers', label: 'Customers', labelAr: 'العملاء', sections: OWNER_ADMIN_SECTIONS }],
};

const pathOnly = (location: string) => location.split(/[?#]/)[0] || '/';

export function itemActive(location: string, item: SectionItem): boolean {
  const path = pathOnly(location);
  if (item.also?.test(path)) return true;
  return item.exact ? path === item.href : path === item.href || path.startsWith(`${item.href}/`);
}

/** While ORKIVA Verification is on, the team verifies ads, so the queue is named as in the main menu. */
function named(item: SectionItem): SectionItem {
  return item.href === '/approvals-queue' && currentApprovalMode() === 'orkiva' ? { ...item, label: 'Ads to verify', labelAr: 'إعلانات بانتظار التحقق' } : item;
}

/** The area whose menu this page belongs to, with only the items this portal may open. */
export function areaFor(space: Space, portal: PortalId | null | undefined, location: string): SectionArea | null {
  for (const area of SECTION_AREAS[space] ?? []) {
    const sections = area.sections
      .map((section) => ({ ...section, items: section.items.filter((item) => !item.allowed || (portal && item.allowed.includes(portal))).map(named) }))
      .filter((section) => section.items.length > 0);
    if (sections.some((section) => section.items.some((item) => itemActive(location, item)))) return { ...area, sections };
  }
  return null;
}
