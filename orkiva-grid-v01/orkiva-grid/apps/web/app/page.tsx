import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { Metric } from '@/components/Metric';
import { AssetCard } from '@/components/AssetCard';
import { assets } from '@/lib/data';

export default function Home(){return <AppShell>
  <section className="page home-page">
    <div className="hero-grid"><div className="hero-copy"><span className="eyebrow">✦ ORKIVA INTELLIGENCE</span><h1>The operating system for <span>intelligent physical advertising.</span></h1><p>Tell Orkiva your objective and budget. GRID plans, finds, buys, activates, verifies and optimizes physical media.</p>
      <div className="prompt-card"><span className="spark">✦</span><div><small>Ask Orkiva AI</small><strong>Promote my new café around Dubai Marina to drive store visits for AED 20,000 over 14 days.</strong></div><Link href="/planner" className="primary">Generate Campaign →</Link></div>
      <div className="chips"><span>Store Visits</span><span>Awareness</span><span>Launch</span><span>Event Promotion</span><span>App Installs</span></div>
    </div><div className="hero-art"><div className="cityline"><i/><i/><i/><i/><i/><i/></div><div className="billboard"><small>CONTEXTUAL CREATIVE</small><b>JUST<br/>AROUND<br/>THE CORNER</b><em>LIVE CAMPAIGN</em></div></div></div>
    <div className="metrics"><Metric label="Total Assets" value="5,240" sub="+12% this month"/><Metric label="Venues" value="312" sub="+8% this month"/><Metric label="Networks" value="27" sub="+9% this month"/><Metric label="Verified Uptime" value="96.7%" sub="Last 30 days"/></div>
    <div className="section-head"><div><small>PERSONALIZED FOR YOUR BUSINESS</small><h2>AI Recommended for You</h2></div><Link href="/marketplace">View marketplace →</Link></div>
    <div className="asset-grid">{assets.slice(0,4).map(a=><AssetCard key={a.id} asset={a}/>)}</div>
  </section>
</AppShell>}
