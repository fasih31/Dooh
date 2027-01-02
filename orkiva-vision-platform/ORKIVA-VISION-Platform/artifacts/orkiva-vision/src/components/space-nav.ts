import {
  Activity, BarChart3, Bot, Building2, CircleDollarSign, ClipboardCheck, Compass, Gauge, Headphones, HeartPulse, History, Home,
  Map, Monitor, Palette, Printer, Radio, Send, Settings2, Siren, Tags, Target, TrendingUp, Users, Wallet, Workflow,
} from 'lucide-react';
import type { PortalId } from '@/lib/workspace-context';
import type { Space } from '@/lib/space';
import { currentApprovalMode, type ApprovalMode } from '@/lib/approval-authority';

/**
 * One short menu per space. The nine old portals still decide what a person
 * may open; these menus only show the pages each space needs, in plain words.
 * A label is the page's own title, word for word, so people know they arrived.
 */

export type SpaceNavItem = {
  href: string;
  label: string;
  labelAr: string;
  /** A shorter name for the phone tab bar, where room is tight. */
  short?: string;
  shortAr?: string;
  /** Kept when a page is renamed, so the checks that look for its menu link still find it. */
  testId?: string;
  icon: typeof Gauge;
  exact?: boolean;
  /** Portals whose route guard lets them open this page. Leave out when every signed-in person can. */
  allowed?: PortalId[];
  /** Roles needed on top of the portal, when the page has a role guard. */
  roles?: string[];
  /** Only for people who run their company: its owner and administrators. The page's server route checks the same. */
  managers?: boolean;
  /** Shown under "More" so the main menu keeps only the few things the role does every day. */
  more?: boolean;
  /** Which short list under "More" it belongs to. Left out means the tools. */
  group?: MoreGroup;
};

/** The short lists under "More", in this order, each with its own small heading. */
export type MoreGroup = 'tools' | 'company' | 'you';
export const moreGroups: Array<{ id: MoreGroup; label: string; labelAr: string }> = [
  { id: 'tools', label: 'Tools', labelAr: 'الأدوات' },
  { id: 'company', label: 'Company', labelAr: 'الشركة' },
  { id: 'you', label: 'Help and settings', labelAr: 'المساعدة والإعدادات' },
];

const GOVERNMENT_NAME = { en: 'Government', ar: 'الجهة الحكومية', short: 'Government' };
const VERIFICATION_NAME = { en: 'ORKIVA Verification', ar: 'التحقق من ORKIVA', short: 'Verification' };

/** The reviewer's space name: "Government", or "ORKIVA Verification" while ORKIVA has switched government review off. */
export function reviewerSpaceName(mode: ApprovalMode = currentApprovalMode()) {
  return mode === 'orkiva' ? VERIFICATION_NAME : GOVERNMENT_NAME;
}

export const spaceNames: Record<Space, { en: string; ar: string; short: string }> = {
  brands: { en: 'Advertisers and agencies', ar: 'المعلنون والوكالات', short: 'Advertise' },
  owners: { en: 'Screen owners', ar: 'أصحاب الشاشات', short: 'Your screens' },
  // Only government offices are in this space, so it keeps its name in both modes.
  government: GOVERNMENT_NAME,
  team: { en: 'ORKIVA team', ar: 'فريق ORKIVA', short: 'ORKIVA team' },
};

/** While ORKIVA Verification is on, the team's reviewers get the reviewer's pages in their menu. */
const verificationNavigation: SpaceNavItem[] = [
  { href: '/approvals-queue', label: 'Ads to verify', labelAr: 'إعلانات بانتظار التحقق', short: 'Verify', shortAr: 'للتحقق', icon: ClipboardCheck, allowed: ['admin', 'compliance'] },
  { href: '/emergency', label: 'Emergency messages', labelAr: 'رسائل الطوارئ', short: 'Alerts', shortAr: 'الطوارئ', icon: Siren, allowed: ['admin', 'compliance'], more: true },
];

const HOME = '__home__';
/** The company's own record of what happened. */
const ACTIVITY: SpaceNavItem = { href: '/activity', label: 'Activity', labelAr: 'النشاط', icon: Activity, managers: true, more: true, group: 'company' };

export const spaceNavigation: Record<Space, SpaceNavItem[]> = {
  brands: [
    { href: HOME, label: 'Home', labelAr: 'الرئيسية', icon: Home, exact: true },
    { href: '/send-ad', label: 'Book screens', labelAr: 'احجز شاشات', short: 'Book', shortAr: 'احجز', icon: Send },
    { href: '/campaigns', label: 'Your ads', labelAr: 'إعلاناتك', icon: Target, allowed: ['advertiser', 'agency', 'creative', 'approver', 'publisher', 'admin'] },
    { href: '/results', label: 'Results', labelAr: 'النتائج', icon: TrendingUp },
    { href: '/billing', label: 'Bills', labelAr: 'الفواتير', icon: CircleDollarSign },
    { href: '/market-map', label: 'Screen map', labelAr: 'خريطة الشاشات', shortAr: 'الخريطة', icon: Map, more: true },
    { href: '/studio', label: 'Ad maker', labelAr: 'صانع الإعلانات', icon: Palette, more: true },
    { href: '/team', label: 'Your team', labelAr: 'فريقك', short: 'Team', shortAr: 'الفريق', testId: 'team', icon: Users, allowed: ['advertiser', 'agency', 'workspace-admin'], more: true, group: 'company' },
    ACTIVITY,
    { href: '/workflows', label: 'Workflows', labelAr: 'سير العمل', icon: Workflow, more: true, group: 'company' },
  ],
  owners: [
    { href: HOME, label: 'Home', labelAr: 'الرئيسية', icon: Home, exact: true },
    { href: '/listings', label: 'Your screens', labelAr: 'شاشاتك', short: 'Screens', shortAr: 'شاشاتك', testId: 'my-screens', icon: Monitor, allowed: ['publisher', 'admin'] },
    { href: '/earnings', label: 'Bookings and earnings', labelAr: 'الحجوزات والأرباح', testId: 'bookings-and-money', short: 'Earnings', shortAr: 'الأرباح', icon: Wallet },
    { href: '/screen-health', label: 'Screen health', labelAr: 'حالة الشاشات', short: 'Health', shortAr: 'الحالة', icon: HeartPulse },
    // The brands that booked your screens: dashboard, list and a page per customer.
    { href: '/customers', label: 'Your customers', labelAr: 'عملاؤك', short: 'Customers', shortAr: 'العملاء', testId: 'customers', icon: Users },
    { href: '/print-jobs', label: 'Print jobs', labelAr: 'أعمال الطباعة', shortAr: 'الطباعة', icon: Printer, more: true },
    { href: '/pricing-ai', label: 'Suggested prices', labelAr: 'أسعار مقترحة', icon: Tags, more: true },
    { href: '/market-map', label: 'Screen map', labelAr: 'خريطة الشاشات', shortAr: 'الخريطة', icon: Map, more: true },
    { href: '/app/regulator', label: 'Play record', labelAr: 'سجل العرض', icon: History, allowed: ['compliance', 'publisher', 'operations', 'admin'], more: true },
    { href: '/team', label: 'Your team', labelAr: 'فريقك', short: 'Team', shortAr: 'الفريق', testId: 'team', icon: Users, allowed: ['publisher', 'workspace-admin'], more: true, group: 'company' },
    ACTIVITY,
    { href: '/workflows', label: 'Workflows', labelAr: 'سير العمل', icon: Workflow, more: true, group: 'company' },
  ],
  government: [
    { href: '/app/regulator', label: 'Live view', labelAr: 'العرض المباشر', short: 'Live', shortAr: 'مباشر', icon: Radio, exact: true },
    { href: '/approvals-queue', label: 'Ads to approve', labelAr: 'إعلانات بانتظار الموافقة', short: 'Approve', shortAr: 'للموافقة', icon: ClipboardCheck },
    { href: '/emergency', label: 'Emergency messages', labelAr: 'رسائل الطوارئ', short: 'Alerts', shortAr: 'الطوارئ', icon: Siren },
    { href: '/area-reports', label: 'Reports', labelAr: 'التقارير', icon: BarChart3 },
    { href: '/activity', label: 'Activity', labelAr: 'النشاط', icon: Activity, more: true, group: 'company' },
    { href: '/market-map', label: 'Screen map', labelAr: 'خريطة الشاشات', shortAr: 'الخريطة', icon: Map, more: true },
  ],
  team: [
    { href: '/admin-overview', label: 'Admin dashboard', labelAr: 'لوحة الإدارة', short: 'Admin', shortAr: 'الإدارة', testId: 'admin', icon: Gauge, exact: true },
    { href: '/app/regulator', label: 'All screens', labelAr: 'كل الشاشات', short: 'Screens', shortAr: 'الشاشات', icon: Monitor, allowed: ['compliance', 'publisher', 'operations', 'admin'] },
    { href: '/screen-health', label: 'Screen health', labelAr: 'حالة الشاشات', shortAr: 'الحالة', icon: HeartPulse, more: true },
    { href: '/print-jobs', label: 'Print jobs', labelAr: 'أعمال الطباعة', shortAr: 'الطباعة', icon: Printer, more: true },
    { href: '/area-reports', label: 'Reports', labelAr: 'التقارير', icon: BarChart3 },
    { href: '/support-inbox', label: 'Support inbox', labelAr: 'صندوق الدعم', short: 'Support', shortAr: 'الدعم', icon: Headphones },
    // Every onboarded company. Its pages carry the admin menu (components/admin-sections.ts).
    { href: '/admin/customers', label: 'Customer dashboard', labelAr: 'لوحة العملاء', short: 'Customers', shortAr: 'العملاء', testId: 'customers', icon: Building2 },
    { href: '/market-map', label: 'Screen map', labelAr: 'خريطة الشاشات', shortAr: 'الخريطة', icon: Map, more: true },
    { href: '/listings', label: 'Listings', labelAr: 'القوائم', icon: Compass, more: true },
    { href: '/admin/ai-guardrails', label: 'AI guardrails', labelAr: 'ضوابط الذكاء الاصطناعي', icon: Bot, more: true },
    { href: '/activity', label: 'Activity', labelAr: 'النشاط', icon: Activity, more: true, group: 'company' },
    { href: '/workflows', label: 'Workflows', labelAr: 'سير العمل', icon: Workflow, more: true, group: 'company' },
  ],
};

export const sharedNavigation: SpaceNavItem[] = [
  { href: '/help', label: 'Help', labelAr: 'المساعدة', icon: Headphones, more: true, group: 'you' },
  { href: '/settings', label: 'Settings', labelAr: 'الإعدادات', icon: Settings2, more: true, group: 'you' },
];

export function navigationFor(space: Space, portal: PortalId, role: string, homePath: string, mode: ApprovalMode = currentApprovalMode(), manager = false): SpaceNavItem[] {
  const extra = space === 'team' && mode === 'orkiva' ? verificationNavigation : [];
  // While ORKIVA Verification is on, a government office has no queue, live view or emergency messages to open.
  const own = space === 'government' && mode === 'orkiva' ? [] : spaceNavigation[space];
  return [...own.slice(0, 1), ...extra, ...own.slice(1), ...sharedNavigation]
    .filter((item) => (!item.allowed || item.allowed.includes(portal)) && (!item.roles || item.roles.includes(role)) && (!item.managers || manager))
    .map((item) => (item.href === HOME ? { ...item, href: homePath } : item))
    .filter((item, index, items) => items.findIndex((other) => other.href === item.href) === index);
}
