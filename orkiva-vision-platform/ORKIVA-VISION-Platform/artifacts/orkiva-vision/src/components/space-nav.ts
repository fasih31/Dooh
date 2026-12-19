import {
  Activity, BarChart3, Bot, Building2, CircleDollarSign, ClipboardCheck, Compass, Gauge, Headphones, HeartPulse, Home, Inbox,
  Map, Monitor, Palette, Printer, Radio, Send, Settings2, ShieldCheck, Siren, Tags, Target, TrendingUp, Users, Wallet, Workflow, Zap,
} from 'lucide-react';
import type { PortalId } from '@/lib/workspace-context';
import type { Space } from '@/lib/market-client';

/**
 * One short menu per space. The nine old portals still decide what a person
 * may open; these menus only show the pages each space needs, in plain words.
 */

export type SpaceNavItem = {
  href: string;
  label: string;
  labelAr: string;
  /** A shorter name for the phone tab bar, where room is tight. */
  short?: string;
  shortAr?: string;
  icon: typeof Gauge;
  exact?: boolean;
  /** Portals whose route guard lets them open this page. Leave out when every signed-in person can. */
  allowed?: PortalId[];
  /** Roles needed on top of the portal, when the page has a role guard. */
  roles?: string[];
  /** Shown under "More" so the main menu keeps only the few things the role does every day. */
  more?: boolean;
};

export const spaceNames: Record<Space, { en: string; ar: string; short: string }> = {
  brands: { en: 'Advertisers and agencies', ar: 'المعلنون والوكالات', short: 'Advertise' },
  owners: { en: 'Screen owners', ar: 'أصحاب الشاشات', short: 'My screens' },
  government: { en: 'Government', ar: 'الجهة الحكومية', short: 'Government' },
  team: { en: 'ORKIVA team', ar: 'فريق ORKIVA', short: 'ORKIVA team' },
};

const HOME = '__home__';
const buyers: PortalId[] = ['advertiser', 'agency', 'admin'];

export const spaceNavigation: Record<Space, SpaceNavItem[]> = {
  brands: [
    { href: HOME, label: 'Home', labelAr: 'الرئيسية', icon: Home, exact: true },
    { href: '/send-ad', label: 'Book screens', labelAr: 'احجز شاشات', short: 'Book', shortAr: 'احجز', icon: Send },
    { href: '/campaigns', label: 'Your ads', labelAr: 'إعلاناتك', icon: Target, allowed: ['advertiser', 'agency', 'creative', 'approver', 'publisher', 'admin'] },
    { href: '/results', label: 'Results', labelAr: 'النتائج', icon: TrendingUp },
    { href: '/billing', label: 'Bills', labelAr: 'الفواتير', icon: CircleDollarSign },
    { href: '/market-map', label: 'Screen map', labelAr: 'خريطة الشاشات', shortAr: 'الخريطة', icon: Map, more: true },
    { href: '/studio', label: 'Ad studio', labelAr: 'استوديو الإعلانات', icon: Palette, allowed: ['advertiser', 'agency', 'publisher', 'creative', 'approver', 'compliance', 'admin'], more: true },
    { href: '/moments', label: 'Moments', labelAr: 'اللحظات', icon: Zap, allowed: ['advertiser', 'agency', 'publisher', 'ai-admin', 'admin'], more: true },
    { href: '/team', label: 'Team', labelAr: 'الفريق', icon: Users, allowed: ['advertiser', 'agency', 'workspace-admin'], more: true },
    { href: '/workflows', label: 'Workflows', labelAr: 'سير العمل', icon: Workflow, more: true },
  ],
  owners: [
    { href: HOME, label: 'Home', labelAr: 'الرئيسية', icon: Home, exact: true },
    { href: '/listings', label: 'My screens', labelAr: 'شاشاتي', icon: Monitor, allowed: ['publisher', 'admin'] },
    { href: '/earnings', label: 'Bookings and money', labelAr: 'الحجوزات والأرباح', shortAr: 'الأرباح', icon: Wallet },
    { href: '/screen-health', label: 'Screen health', labelAr: 'حالة الشاشات', shortAr: 'الحالة', icon: HeartPulse },
    // The brands that booked your screens: dashboard, list and a page per customer.
    { href: '/customers', label: 'Customers', labelAr: 'العملاء', icon: Users },
    { href: '/print-jobs', label: 'Print jobs', labelAr: 'أعمال الطباعة', shortAr: 'الطباعة', icon: Printer, more: true },
    { href: '/pricing-ai', label: 'AI pricing', labelAr: 'التسعير الذكي', icon: Tags, more: true },
    { href: '/market-map', label: 'Screen map', labelAr: 'خريطة الشاشات', shortAr: 'الخريطة', icon: Map, more: true },
    { href: '/app/regulator', label: 'Permits and player', labelAr: 'التصاريح والمشغل', icon: ShieldCheck, allowed: ['compliance', 'publisher', 'operations', 'admin'], more: true },
    { href: '/team', label: 'Team', labelAr: 'الفريق', icon: Users, allowed: ['publisher', 'workspace-admin'], more: true },
    { href: '/workflows', label: 'Workflows', labelAr: 'سير العمل', icon: Workflow, more: true },
  ],
  government: [
    { href: '/app/regulator', label: 'Live view', labelAr: 'العرض المباشر', shortAr: 'مباشر', icon: Radio, exact: true },
    { href: '/approvals-queue', label: 'Ads to approve', labelAr: 'إعلانات بانتظار الموافقة', shortAr: 'للموافقة', icon: ClipboardCheck },
    { href: '/emergency', label: 'Emergency messages', labelAr: 'رسائل الطوارئ', shortAr: 'الطوارئ', icon: Siren },
    { href: '/area-reports', label: 'Reports', labelAr: 'التقارير', icon: BarChart3 },
    { href: '/market-map', label: 'Screen map', labelAr: 'خريطة الشاشات', shortAr: 'الخريطة', icon: Map, more: true },
  ],
  team: [
    { href: '/admin-overview', label: 'Admin', labelAr: 'الإدارة', icon: Gauge, exact: true },
    { href: '/app/regulator', label: 'All screens', labelAr: 'كل الشاشات', shortAr: 'الشاشات', icon: Monitor, allowed: ['compliance', 'publisher', 'operations', 'admin'] },
    { href: '/screen-health', label: 'Screen health', labelAr: 'حالة الشاشات', shortAr: 'الحالة', icon: HeartPulse, more: true },
    { href: '/print-jobs', label: 'Print jobs', labelAr: 'أعمال الطباعة', shortAr: 'الطباعة', icon: Printer, more: true },
    { href: '/area-reports', label: 'Reports', labelAr: 'التقارير', icon: BarChart3 },
    { href: '/support-inbox', label: 'Support inbox', labelAr: 'صندوق الدعم', shortAr: 'الدعم', icon: Headphones },
    // Every onboarded company. Its pages carry the admin menu (components/admin-sections.ts).
    { href: '/admin/customers', label: 'Customers', labelAr: 'العملاء', icon: Building2 },
    { href: '/market-map', label: 'Screen map', labelAr: 'خريطة الشاشات', shortAr: 'الخريطة', icon: Map, more: true },
    { href: '/listings', label: 'Listings', labelAr: 'القوائم', icon: Compass, more: true },
    { href: '/app/ai-control', label: 'AI settings', labelAr: 'إعدادات الذكاء', icon: Bot, allowed: ['ai-admin', 'admin'], more: true },
    { href: '/activity', label: 'Activity', labelAr: 'النشاط', icon: Activity, more: true },
    { href: '/workflows', label: 'Workflows', labelAr: 'سير العمل', icon: Workflow, more: true },
  ],
};

export const sharedNavigation: SpaceNavItem[] = [
  { href: '/help', label: 'Help', labelAr: 'المساعدة', icon: Headphones, more: true },
  { href: '/settings', label: 'Settings', labelAr: 'الإعدادات', icon: Settings2, more: true },
];

export function navigationFor(space: Space, portal: PortalId, role: string, homePath: string): SpaceNavItem[] {
  return [...spaceNavigation[space], ...sharedNavigation]
    .filter((item) => (!item.allowed || item.allowed.includes(portal)) && (!item.roles || item.roles.includes(role)))
    .map((item) => (item.href === HOME ? { ...item, href: homePath } : item))
    .filter((item, index, items) => items.findIndex((other) => other.href === item.href) === index);
}
