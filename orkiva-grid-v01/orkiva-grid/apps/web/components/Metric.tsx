export function Metric({label,value,sub}:{label:string;value:string;sub?:string}){return <div className="metric"><small>{label}</small><strong>{value}</strong>{sub&&<em>{sub}</em>}</div>}
