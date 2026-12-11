import Link from 'next/link';
export function AssetCard({asset}:{asset:any}) { return <article className="asset-card">
  <div className={`asset-visual ${asset.gradient}`}><span className="live">● {asset.status}</span><span className="screen-mock"><b>YOUR BRAND</b><small>in the right place</small></span></div>
  <div className="asset-copy"><div className="row"><div><strong>{asset.name}</strong><small>{asset.type} · {asset.district}</small></div><b className="match">{asset.match}%</b></div>
    <div className="mini-stats"><span>Trust <b>{asset.trust}</b></span><span>Visibility <b>{asset.visibility}</b></span><span>Uptime <b>{asset.uptime}</b></span></div>
    <div className="row bottom"><span>From <b>AED {asset.price}</b> / window</span><Link className="secondary" href={`/assets/${asset.id}`}>Passport</Link></div>
  </div>
</article> }
