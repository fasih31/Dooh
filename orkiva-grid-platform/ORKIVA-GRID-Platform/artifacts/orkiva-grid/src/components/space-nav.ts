import {
  Activity, BarChart3, Bot, CircleDollarSign, ClipboardCheck, Compass, Gauge, Headphones, HeartPulse, Home, Inbox,
  Map, Monitor, Palette, PlusCircle, Radio, Send, Settings2, ShieldCheck, Siren, Sparkles, Tags, Target, TrendingUp, Users, Wallet, Zap,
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
  icon: typeof Gauge;
  exact?: boolean;
  /** Portals whose route guard lets them open this page. Leave out when every signed-in person can. */
  allowed?: PortalId[];
  /** Roles needed on top of the portal, when the page has a role guard. */
  roles?: string[];
};

export const spaceNames: Record<Space, { en: string; ar: string; short: string }> = {
  brands: { en: 'Advertisers and agencies', ar: 'المعلنون والوكالات', short: 'Advertise' },
  owners: { en: 'Screen owners', ar: 'أصحاب الشاشات', short: 'My screens' },
  government: { en: 'Government', ar: 'الجهة الحكومية', short: 'Government' },
  team: { en: 'ORKIVA team', ar: 'فريق أوركيفا', short: 'ORKIVA team' },
};

const HOME = '__home__';
const buyers: PortalId[] = ['advertiser', 'agency', 'admin'];

export const spaceNavigation: Record<Space, SpaceNavItem[]> = {
  brands: [
    { href: HOME, label: 'Home', labelAr: 'الرئيسية', icon: Home, exact: true },
    { href: '/planner', label: 'Plan with AI', labelAr: 'خطط بالذكاء الاصطناعي', icon: Sparkles, allowed: ['advertiser', 'agency', 'ai-admin', 'admin'] },
    { href: '/marketplace?view=map', label: 'Screen map', labelAr: 'خريطة الشاشات', icon: Map, allowed: buyers },
    { href: '/campaigns', label: 'Campaigns', labelAr: 'الحملات', icon: Target, allowed: ['advertiser', 'agency', 'creative', 'approver', 'publisher', 'admin'] },
    { href: '/studio', label: 'AI ad maker', labelAr: 'صانع الإعلانات', icon: Palette, allowed: ['advertiser', 'agency', 'publisher', 'creative', 'approver', 'compliance', 'admin'] },
    { href: '/send-ad', label: 'Send an ad', labelAr: 'أرسل إعلاناً', icon: Send },
    { href: '/moments', label: 'Moments', labelAr: 'اللحظات', icon: Zap, allowed: ['advertiser', 'agency', 'publisher', 'ai-admin', 'admin'] },
    { href: '/results', label: 'Results', labelAr: 'النتائج', icon: TrendingUp },
    { href: '/finance', label: 'Pay and invoices', labelAr: 'الدفع والفواتير', icon: CircleDollarSign, allowed: ['advertiser', 'agency', 'publisher', 'finance', 'admin'] },
    { href: '/workspace', label: 'Team', labelAr: 'الفريق', icon: Users, allowed: ['advertiser', 'agency', 'workspace-admin', 'admin'], roles: ['Organization Owner', 'Advertiser — Enterprise', 'Agency Administrator'] },
  ],
  owners: [
    { href: HOME, label: 'Home', labelAr: 'الرئيسية', icon: Home, exact: true },
    { href: '/screenos/publisher', label: 'My screens', labelAr: 'شاشاتي', icon: Monitor, exact: true, allowed: ['publisher', 'finance', 'admin'] },
    { href: '/screenos/publisher/assets/new', label: 'Add a screen', labelAr: 'أضف شاشة', icon: PlusCircle, allowed: ['publisher', 'admin'] },
    { href: '/pricing-ai', label: 'AI pricing', labelAr: 'التسعير الذكي', icon: Tags },
    { href: '/screenos/exchange', label: 'Bookings', labelAr: 'الحجوزات', icon: Inbox, allowed: ['advertiser', 'agency', 'publisher', 'approver', 'finance', 'admin'] },
    { href: '/screen-health', label: 'Screen health', labelAr: 'حالة الشاشات', icon: HeartPulse },
    { href: '/finance', label: 'Earnings and payouts', labelAr: 'الأرباح والمدفوعات', icon: Wallet, allowed: ['advertiser', 'agency', 'publisher', 'finance', 'admin'] },
    { href: '/app/regulator', label: 'Permits and player', labelAr: 'التصاريح والمشغل', icon: ShieldCheck, allowed: ['compliance', 'publisher', 'operations', 'admin'] },
    { href: '/workspace', label: 'Team', labelAr: 'الفريق', icon: Users, allowed: ['publisher', 'admin'], roles: ['Publisher Administrator'] },
  ],
  government: [
    { href: '/app/regulator', label: 'Live view', labelAr: 'العرض المباشر', icon: Radio, exact: true },
    { href: '/approvals-queue', label: 'Ads to approve', labelAr: 'إعلانات للموافقة', icon: ClipboardCheck },
    { href: '/emergency', label: 'Emergency messages', labelAr: 'رسائل الطوارئ', icon: Siren },
    { href: '/area-reports', label: 'Reports', labelAr: 'التقارير', icon: BarChart3 },
  ],
  team: [
    { href: HOME, label: 'Home', labelAr: 'الرئيسية', icon: Home, exact: true },
    { href: '/app/regulator', label: 'All screens', labelAr: 'كل الشاشات', icon: Monitor, allowed: ['compliance', 'publisher', 'operations', 'admin'] },
    { href: '/screen-health', label: 'Screen health', labelAr: 'حالة الشاشات', icon: HeartPulse },
    { href: '/area-reports', label: 'Reports', labelAr: 'التقارير', icon: BarChart3 },
    { href: '/support-inbox', label: 'Support inbox', labelAr: 'صندوق الدعم', icon: Headphones },
    { href: '/marketplace', label: 'Marketplace', labelAr: 'السوق', icon: Compass, allowed: buyers },
    { href: '/app/ai-control', label: 'AI settings', labelAr: 'إعدادات الذكاء', icon: Bot, allowed: ['ai-admin', 'admin'] },
    { href: '/workspace', label: 'Team and access', labelAr: 'الفريق والصلاحيات', icon: Users, allowed: ['admin'], roles: ['Internal ORKIVA Admin', 'ORKIVA Platform Administrator', 'Super Admin'] },
    { href: '/activity', label: 'Activity', labelAr: 'النشاط', icon: Activity },
  ],
};

export const sharedNavigation: SpaceNavItem[] = [
  { href: '/help', label: 'Help', labelAr: 'المساعدة', icon: Headphones },
  { href: '/settings', label: 'Settings', labelAr: 'الإعدادات', icon: Settings2 },
];

export function navigationFor(space: Space, portal: PortalId, role: string, homePath: string): SpaceNavItem[] {
  return [...spaceNavigation[space], ...sharedNavigation]
    .filter((item) => (!item.allowed || item.allowed.includes(portal)) && (!item.roles || item.roles.includes(role)))
    .map((item) => (item.href === HOME ? { ...item, href: homePath } : item))
    .filter((item, index, items) => items.findIndex((other) => other.href === item.href) === index);
}
