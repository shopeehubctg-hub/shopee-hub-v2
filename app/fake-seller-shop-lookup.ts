const shopHost = "https://shopee.com.my";
const shopIdPattern = /^[0-9]{1,24}$/;
const shopEntityTypes = new Set(["Store","OnlineStore","LocalBusiness","Organization"]);

export function verifiedPublicShopName(html: string, shopId: string) {
  if (!shopIdPattern.test(shopId)) return null;
  const names = new Set<string>();
  for (const script of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    let entry: unknown;
    try { entry=JSON.parse(script[1]); } catch { continue; }
    const nodes = Array.isArray(entry) ? entry : entry && typeof entry==="object" && "@graph" in entry && Array.isArray(entry["@graph"])
      ? entry["@graph"] : [entry];
    for (const node of nodes) {
      if (!node || typeof node!=="object" || typeof node.name!=="string" || typeof node.url!=="string") continue;
      const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
      if (!types.some(type=>shopEntityTypes.has(type))) continue;
      let url: URL;
      try { url=new URL(node.url,shopHost); } catch { continue; }
      if (url.origin!==shopHost || url.username || url.password || url.pathname.replace(/\/$/,"")!==`/shop/${shopId}`) continue;
      const name=node.name.trim();
      if (name && name.length<=200 && !/[\u0000-\u001f\u007f]/.test(name) && !/^shopee(?: malaysia)?$/i.test(name)) names.add(name);
    }
  }
  return names.size===1 ? [...names][0] : null;
}

export async function lookupPublicShopNames(ids: string[], signal: AbortSignal) {
  const names = new Map<string,string>();
  let restricted=false;
  let noMetadata=0;
  for (const id of ids) {
    if (signal.aborted || !shopIdPattern.test(id)) break;
    try {
      const response = await fetch(`${shopHost}/shop/${id}`,{
        headers:{accept:"text/html"},redirect:"manual",cache:"no-store",signal,
      });
      if (response.status===403 || response.status===429 || /\/verify\b/i.test(response.headers.get("location")??"")) {
        restricted=true;
        break;
      }
      if (!response.ok || !response.headers.get("content-type")?.toLowerCase().includes("text/html") || !response.body) continue;
      const reader=response.body.getReader();
      const decoder=new TextDecoder();
      let html="";
      let length=0;
      while (length<768_000) {
        const {done,value}=await reader.read();
        if (done) break;
        length+=value.length;
        html+=decoder.decode(value,{stream:true});
      }
      await reader.cancel();
      if (/<title[^>]*>[^<]*(?:traffic verification|robot check|access denied|security verification)|<form[^>]+action=["'][^"']*\/verify\b/i.test(html)) {
        restricted=true;
        break;
      }
      const name=verifiedPublicShopName(html,id);
      if (name) {
        names.set(id,name);
        noMetadata=0;
      } else if (++noMetadata>=2) {
        // The storefront can return a generic JavaScript shell instead of shop details.
        break;
      }
    } catch {
      if (signal.aborted) break;
    }
  }
  return {names,restricted};
}
