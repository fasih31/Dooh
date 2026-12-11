import Link from 'next/link';
import { Brand } from './Brand';
import { nav } from '@/lib/data';

export function AppShell({ children, active = 'Overview' }: { children: React.ReactNode; active?: string }) {
  return <div className="shell">
    <aside className="sidebar">
      <Brand/>
      <nav>{nav.map(([label,href]) => <Link key={label} className={active===label?'active':''} href={href}><span className="navdot"/>{label}</Link>)}</nav>
      <div className="side-foot"><div className="avatar">SA</div><div><strong>Sara Al-Hammadi</strong><small>Brand Manager</small></div></div>
    </aside>
    <main>
      <header className="topbar"><div className="ask">✦ <span>Ask Orkiva AI anything…</span><kbd>⌘ K</kbd></div><div className="wallet"><small>Wallet Balance</small><b>AED 125,430</b></div><button className="iconbtn">＋</button></header>
      {children}
    </main>
  </div>
}
