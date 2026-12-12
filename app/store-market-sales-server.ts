import 'server-only';
import { MARKET_CODES } from './markets';
import type { StoreProject } from './store-project-selection';
import { summarizeProjectMarketSales, type ProjectMarketSales, type StoreSale } from './store-sales-model';
import { supabaseRest } from './supabase-rest';

type MarketSale = StoreSale & {store_id: string};

type MarketScope={market:typeof MARKET_CODES[number];stores:string[]};
type Directory={projects:StoreProject[];ungroupedStores:Array<{
 id:string;market:typeof MARKET_CODES[number];serviceStatus:string;
}>};

async function readMarketDirectory(tenantId:string,actor:string) {
 return supabaseRest<Directory>('rpc/read_store_projects',{
  method:'POST',
  body:JSON.stringify({p_tenant:tenantId,p_actor:actor,p_admin:false}),
 });
}

export async function projectMarketSales(
 tenantId:string, actor:string, projectId:string, storeId:string, authorized:Set<string>,
 month:string, nextMonth:string, today:string,
):Promise<ProjectMarketSales[]|null>{
 const directory=await readMarketDirectory(tenantId,actor);
 const project=directory.projects.find(item=>item.id===projectId);
 if(!project?.markets.some(market=>market.stores.some(store=>store.id===storeId&&store.serviceStatus==='active')))return null;
 const markets=MARKET_CODES.flatMap(market=>{
  const country=project.markets.find(item=>item.market===market&&item.enabled===true);
  const stores=country?.stores.filter(store=>store.serviceStatus==='active'&&authorized.has(store.id)).map(store=>store.id)??[];
  return stores.length?[{market,stores:[...new Set(stores)]}]:[];
 });
 return markets.length>=2?readMarketSales(tenantId,markets,month,nextMonth,today):null;
}

export async function allMarketSales(
 tenantId:string,actor:string,authorized:Set<string>,month:string,nextMonth:string,today:string,
):Promise<ProjectMarketSales[]|null>{
 if(!authorized.size)return null;
 const directory=await readMarketDirectory(tenantId,actor);
 // The database projection assigns market codes only to canonical Shopee storefronts.
 const markets=MARKET_CODES.flatMap(market=>{
  const stores=[
   ...directory.ungroupedStores.filter(store=>store.market===market),
   ...directory.projects.flatMap(project=>project.markets
    .filter(country=>country.market===market&&country.enabled===true)
    .flatMap(country=>country.stores)),
  ].filter(store=>store.serviceStatus==='active'&&authorized.has(store.id)).map(store=>store.id);
  return stores.length?[{market,stores:[...new Set(stores)]}]:[];
 });
 return markets.length?readMarketSales(tenantId,markets,month,nextMonth,today):null;
}

async function readMarketSales(
 tenantId:string,markets:MarketScope[],month:string,nextMonth:string,today:string,
):Promise<ProjectMarketSales[]>{
 const marketDays=month===today.slice(0,7)
  ? Math.max(0,Number(today.slice(-2))-1)
  : new Date(new Date(nextMonth+'T00:00:00Z').getTime()-86_400_000).getUTCDate();
 return Promise.all(markets.map(async ({market,stores})=>{
  const rows:MarketSale[]=[];
  try {
   for(let start=0;start<stores.length;start+=25){
    const batch=stores.slice(start,start+25).map(id=>encodeURIComponent(JSON.stringify(id))).join(',');
    const query=`bigseller_store_daily?select=store_id,report_date,marketplace,currency,gross_revenue::text,canceled_orders,canceled_sales::text,synced_at&tenant_id=eq.${encodeURIComponent(tenantId)}&store_id=in.(${batch})&marketplace=eq.Shopee&report_date=gte.${month}-01&report_date=lt.${nextMonth}&report_date=lte.${today}&order=store_id.asc,report_date.asc,bigseller_store_name.asc`;
    for(let offset=0;;offset+=500){
     if(offset>=5000)throw Error('Unexpected number of market sales rows');
     const page=await supabaseRest<MarketSale[]>(`${query}&limit=500&offset=${offset}`);
     rows.push(...page);
     if(page.length<500)break;
    }
   }
   return summarizeProjectMarketSales(market,stores,rows,month,marketDays);
  }catch{
   return {...summarizeProjectMarketSales(market,stores,[],month,marketDays),status:'needs-review'};
  }
 }));
}
