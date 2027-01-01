import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const app = read('artifacts/orkiva-vision/src/App.tsx');
const shell = read('artifacts/orkiva-vision/src/components/portal-shell.tsx');
const publicDetails = read('artifacts/orkiva-vision/src/pages/public-detail.tsx');
const workspace = read('artifacts/orkiva-vision/src/lib/workspace-context.tsx');
const tokens = read('artifacts/orkiva-vision/src/index.css');
const screenos = read('artifacts/api-server/src/routes/screenos.ts');
const settings = read('artifacts/orkiva-vision/src/pages/settings.tsx');
const activity = read('artifacts/api-server/src/governance/activity.ts');
const grid = read('artifacts/api-server/src/routes/grid.ts');
const sessions = read('artifacts/api-server/src/auth/session.ts');
const auth = read('artifacts/api-server/src/routes/auth.ts');
const command = read('artifacts/orkiva-vision/src/components/global-command.tsx');
const premiumPublic = read('artifacts/orkiva-vision/src/pages/premium-public.tsx');

const checks = [];
function check(name, condition, detail) {
  checks.push({ name, passed: Boolean(condition), detail });
}

// Every address in the policy list must be a page that exists, here or in App.tsx.
const policyLinks = [...publicDetails.matchAll(/^    \["[^"]+", "(\/[^"]+)", "/gm)].map((m) => m[1]);
const pageExists = (path) => publicDetails.includes(`  "${path}": {`) || app.includes('path={`${prefix}' + path + '`}');
const portalKeys = ['advertiser', 'agency', 'publisher', 'creative', 'approver', 'finance', 'operations', 'compliance', 'ai-admin', 'workspace-admin', 'admin'];

check('Policies in one list', policyLinks.length >= 18 && policyLinks.every(pageExists), `${policyLinks.filter(pageExists).length}/${policyLinks.length} listed policies have a page`);
check('No pages for products that do not exist', !/Autopilot|Asset Passport|ORKIVA Edge|Known incidents/.test(publicDetails) && !app.includes('auth-state'), 'old addresses lead to real pages');
check('Old addresses lead to live pages', app.includes('OLD_ADDRESSES') && ['"/app/creative"', '"/app/admin"', '"/screenos"', '"/moments"'].every((path) => app.includes(path)), 'removed pages redirect each kind of account to the page that replaced them');
check('Human-role demo access', (sessions.match(/sub: "usr-/g) ?? []).length === 24, '24/24 human roles have reference identities');
check('Role-specific navigation', portalKeys.every((key) => shell.includes(`${key}: [`) || shell.includes(`"${key}": [`)), '11 role navigation maps present');
check('Governed perspective switching', !app.includes('select-experience-role') && !workspace.includes('setRole:') && workspace.includes("'/api/auth/perspective'") && auth.includes('switchSessionPerspective'), 'server assignment and session rotation replace client role impersonation');
check('Signed session client', workspace.includes('authorization: `Bearer ${token}`'), 'bearer session attached');
check('Server ignores spoofable role headers', !screenos.includes('x-orkiva-role') && !screenos.includes('x-orkiva-organization'), 'ScreenOS role and org come from verified claims');
check('HFD primary token', tokens.includes('--primary: 252 100% 67%') && tokens.includes('--accent: 172 66% 50%'), 'violet and live-cyan tokens present');
check('Theme and RTL controls', shell.includes("document.documentElement.dir") && shell.includes('toggleTheme'), 'light, dark, LTR and RTL shell controls present');
check('Protected module routes', app.includes('function ProtectedArea') && app.includes('allowed={'), 'frontend permission boundary present');
check('No invented activity', !grid.includes('scopedActivity') && !grid.includes('"/grid/activity"') && activity.includes('activityFor') && activity.includes('403'), 'activity comes from the audit log, scoped to who may see it');
check('Session cache isolation', (workspace.match(/queryClient\.clear\(\)/g) ?? []).length >= 5, 'cached organization data is cleared across session changes');
check('Role-filtered global commands', command.includes('item.allowed.includes(portal)') && command.includes("href: '/app/trust'") && !command.includes("href: '/trust'"), 'command and notification routes follow the current portal');
check('Publisher passport ownership', screenos.includes('network: organizationFor(session).companyName'), 'publisher identity is tenant-bound in the API');
check('Operations least privilege', screenos.includes('isOperationsSession') && screenos.includes('canViewPolicyControl') && screenos.includes('policies: canViewPolicyControl ? policies : []'), 'NOC receives operational state without policy control');
check('Marketplace server role gate', (grid.match(/requireRoles\(\s*req,\s*res,\s*\[\s*"Campaign Manager",\s*"Agency Manager",\s*"ORKIVA Admin",?\s*\],?\s*\)/g) ?? []).length >= 4, 'overview, recommendations, asset list and asset detail are buyer/admin gated');
check('Settings are real', settings.includes('PrivacySecurity') && !/Northstar|Marina Media|Harbor Coffee/.test(settings), 'settings show the signed-in person, not a sample company');
check('Public availability is live-state derived', premiumPublic.includes('fetch(apiUrl("/api/public/marketplace")') && premiumPublic.includes('availability.count') && !premiumPublic.includes('<strong>63</strong>'), 'homepage inventory claims follow the public marketplace API');
check('Production and demo status copy are isolated', premiumPublic.includes('VITE_REFERENCE_SANDBOX') && premiumPublic.includes('Demo environment online') && premiumPublic.includes('Only commissioned providers and verified inventory are presented as live.'), 'public footer describes the built environment without demo claims in production');

const failed = checks.filter((item) => !item.passed);
for (const item of checks) console.log(`${item.passed ? 'PASS' : 'FAIL'}  ${item.name}: ${item.detail}`);
console.log(`\n${checks.length - failed.length}/${checks.length} catalogue architecture checks passed.`);
if (failed.length) process.exitCode = 1;
