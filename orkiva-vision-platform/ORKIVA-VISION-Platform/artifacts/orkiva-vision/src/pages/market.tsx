/**
 * The marketplace's main pages each have a file of their own. This list keeps their shared address,
 * for anything that needs several of them; a page on its own is imported from its own file (App.tsx).
 */
export { SendAdPage } from '@/components/booking/send-ad';
export { ResultsPage } from '@/pages/results';
export { ApprovalsQueuePage } from '@/pages/reviews';
export { EmergencyPage } from '@/pages/emergency';
export { AreaReportsPage } from '@/pages/reports';
export { ScreenHealthPage } from '@/pages/screen-health';
export { PricingAiPage } from '@/pages/suggested-prices';
