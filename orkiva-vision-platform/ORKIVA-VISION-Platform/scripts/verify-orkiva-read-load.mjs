// Uses existing disposable demo sessions and the runtime verifier's loopback-only request helper.
// Ten groups of ten actual GETs, hard request/concurrency bounds and shared abort deadline.
// Never run against a non-loopback URL, a non-database demo, or a non-CI opted-in runtime.
const MAX_REQUESTS = 100;
const MAX_PARALLEL = 10;
const DEADLINE_MS = 20_000;
const A = "advertiser@northstar.demo";
const B = "smb@harborcoffee.demo";
const prohibitedPublicKeys = new Set(["cpm","footfall","latitude","longitude","price","cost","budget","spent","publisherorganizationid","ownerorganizationid","organizationid","contactemail","phone"]);
const prohibitedCampaignKeys = new Set(["organizationId","agencyOrganizationId","publisherOrganizationIds"]);

function expectedIds(offset) {
  return Array.from({length:10}, (_,i) => "cmp-demo-" + String(1+offset+i*3).padStart(3,"0")).sort();
}
const aIds=expectedIds(0), bIds=expectedIds(1);
const identicalIds=(rows,expected)=>Array.isArray(rows)&&rows.length===expected.length&&JSON.stringify(rows.map(x=>x?.id).sort())===JSON.stringify(expected)&&rows.every(x=>x&&typeof x==="object"&&!Object.keys(x).some(k=>prohibitedCampaignKeys.has(k)));
function publicRedacted(value) {
  if (!value || typeof value!=="object") return true;
  if (Array.isArray(value)) return value.every(publicRedacted);
  return Object.entries(value).every(([key,v])=>!prohibitedPublicKeys.has(key.toLowerCase().replace(/[_-]/g,""))&&publicRedacted(v));
}
export async function runReadLoadSample({baseUrl,requireDatabase,sessions,accounts,request}) {
  const parsed = new URL(baseUrl);
  if (process.env.ORKIVA_CI_READ_LOAD!=="true" || !requireDatabase || parsed.href!=="http://127.0.0.1:5001/" ||
      typeof sessions.get(A)!=="string" || typeof sessions.get(B)!=="string") {
    return {passed:false, summary:"Refused before traffic: expected dedicated loopback CI demo and both synthetic sessions"};
  }
  const a=accounts.find(x=>x.email===A), b=accounts.find(x=>x.email===B);
  if (a?.organizationId!=="org-northstar" || b?.organizationId!=="org-harbor-coffee" || a.role!=="Campaign Manager" || b.role!=="Advertiser — Individual / SMB") {
    return {passed:false,summary:"Refused before traffic: synthetic scope identity mismatch"};
  }
  const sessionMatches=(body,account)=>{
    const s=body?.session??body;
    return s?.role===account.role&&s?.portal===account.portal&&s?.organizationId===account.organizationId;
  };
  const ownCampaign=(body,id)=>body?.id===id&&Object.keys(body).every(k=>!prohibitedCampaignKeys.has(k));
  const tests=[
    {name:"northstar-session",actor:A,path:"/api/auth/session",status:200,valid:body=>sessionMatches(body,a)},
    {name:"harbor-session",actor:B,path:"/api/auth/session",status:200,valid:body=>sessionMatches(body,b)},
    {name:"northstar-list",actor:A,path:"/api/grid/campaigns",status:200,valid:body=>identicalIds(body,aIds)},
    {name:"harbor-list",actor:B,path:"/api/grid/campaigns",status:200,valid:body=>identicalIds(body,bIds)},
    {name:"northstar-own-campaign",actor:A,path:"/api/grid/campaigns/cmp-demo-001",status:200,valid:body=>ownCampaign(body,"cmp-demo-001")},
    {name:"harbor-own-campaign",actor:B,path:"/api/grid/campaigns/cmp-demo-002",status:200,valid:body=>ownCampaign(body,"cmp-demo-002")},
    {name:"northstar-denied-harbor",actor:A,path:"/api/grid/campaigns/cmp-demo-002",status:404,valid:body=>body?.error==="Campaign not found"&&!body?.id},
    {name:"harbor-denied-northstar",actor:B,path:"/api/grid/campaigns/cmp-demo-001",status:404,valid:body=>body?.error==="Campaign not found"&&!body?.id},
    {name:"anonymous-denied-campaigns",actor:null,path:"/api/grid/campaigns",status:401,valid:body=>body?.code==="AUTH_REQUIRED"&&!Array.isArray(body)},
    {name:"anonymous-redacted-marketplace",actor:null,path:"/api/public/marketplace",status:200,valid:body=>Array.isArray(body?.sites)&&body.sites.length===30&&publicRedacted(body)},
  ];
  const abort=new AbortController();
  let timedOut=false,requests=0,active=0,peak=0;
  const entries=[];
  const start=performance.now();
  const timer=setTimeout(()=>{timedOut=true;abort.abort();},DEADLINE_MS);
  async function measure(t) {
    const at=performance.now();requests++;active++;peak=Math.max(peak,active);
    let status=0, failure="";
    try {
      const response=await request(t.path,t.actor?sessions.get(t.actor):undefined,{method:"GET",signal:abort.signal});
      status=response.status;
      const body=await response.json();
      if (status!==t.status)failure="unexpected-status";
      else if(!t.valid(body))failure="scope-or-catalogue-contract";
    } catch { failure=abort.signal.aborted?"deadline-aborted":"fetch-or-parse-error"; }
    finally { active--;entries.push({name:t.name,persona:t.actor===A?"northstar":t.actor===B?"harbor":"anonymous",status,ms:performance.now()-at,failure}); }
  }
  try {
    for(let i=0;i<10;i++){
      if(abort.signal.aborted||performance.now()-start>=DEADLINE_MS){timedOut=true;abort.abort();break;}
      if(tests.length>MAX_PARALLEL||requests+tests.length>MAX_REQUESTS)throw new Error("request budget exceeded");
      await Promise.all(tests.map(measure));
    }
  } finally { clearTimeout(timer); }
  const elapsedMs=Number((performance.now()-start).toFixed(2));
  const sorted=entries.map(x=>x.ms).sort((x,y)=>x-y);
  const q=p=>sorted.length?Number(sorted[Math.max(0,Math.ceil(p*sorted.length)-1)].toFixed(2)):null;
  const statuses={}, personas={};
  for(const e of entries){statuses[e.status]=(statuses[e.status]??0)+1;personas[e.persona]=(personas[e.persona]??0)+1;}
  const failed=entries.filter(x=>x.failure).map(({name,persona,status,failure})=>({name,persona,status,failure}));
  const metrics={attempts:requests,completed:entries.length,peakParallel:peak,elapsedMs,deadlineMs:DEADLINE_MS,timedOut,p50Ms:q(.5),p95Ms:q(.95),p99Ms:q(.99),maxMs:q(1),statuses,personas,failed};
  console.log("VISION_SYNTHETIC_LOCALHOST_READ_SAMPLE "+JSON.stringify(metrics));
  return {passed:requests===MAX_REQUESTS&&entries.length===MAX_REQUESTS&&peak===MAX_PARALLEL&&!timedOut&&elapsedMs<=DEADLINE_MS&&failed.length===0,summary:`${entries.length}/${MAX_REQUESTS} read requests; ${failed.length} unexpected; p95=${metrics.p95Ms}ms; total=${elapsedMs}ms`};
}
