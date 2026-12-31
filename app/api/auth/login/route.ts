import { cookies } from "next/headers";
import { createPortalSession, createPortalSessionWithId, PORTAL_SESSION_COOKIE } from "../../../chatgpt-auth";
import { deploymentTarget } from "../../../deployment-isolation";
import { portalSecurityEnabled, registerPortalSession } from "../../../portal-session-store";
import { supabaseConfig, supabaseRest } from "../../../supabase-rest";

export const dynamic="force-dynamic";

async function logStagingAuthRejection(response: Response) {
  if (deploymentTarget() !== "staging") return;
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  const upstreamCode = [
    response.headers.get("x-sb-error-code"), payload?.error_code, payload?.code, payload?.error,
  ].find(value => typeof value === "string" && /^[a-z][a-z0-9_]{1,63}$/.test(value)) ?? null;
  const gatewayReason = [payload?.message, payload?.msg].some(value =>
    typeof value === "string" && value.trim().toLowerCase() === "invalid api key") ? "invalid_api_key" : null;
  const requestId = response.headers.get("sb-request-id");
  console.warn("staging_supabase_password_auth_rejected", JSON.stringify({
    status: response.status,
    code: upstreamCode ?? gatewayReason,
    requestId: requestId && /^[0-9a-f-]{16,64}$/i.test(requestId) ? requestId : null,
  }));
}

export async function POST(request:Request){
  const body=await request.json().catch(()=>null)as{email?:string;password?:string}|null;const email=body?.email?.trim().toLowerCase()??"";const password=body?.password??"";
  if(!email||!password)return Response.json({error:"Email and password are required"},{status:400});
  const {url,secret}=supabaseConfig();const authResponse=await fetch(`${url}/auth/v1/token?grant_type=password`,{method:"POST",headers:{apikey:secret,"Content-Type":"application/json"},body:JSON.stringify({email,password}),cache:"no-store"});
  if(!authResponse.ok){
    await logStagingAuthRejection(authResponse);
    return Response.json({error:"Incorrect email or password"},{status:401});
  }
  const membership=await supabaseRest<Array<{active:boolean}>>(`customer_users?select=active&email=eq.${encodeURIComponent(email)}&limit=1`);if(!membership[0]?.active)return Response.json({error:"This account does not have active portal access"},{status:403});
  let signedCookie=createPortalSession(email);
  if(portalSecurityEnabled()){
    const prepared=createPortalSessionWithId(email);
    if(!await registerPortalSession(email,prepared.sessionId,prepared.expiresAt,"password"))return Response.json({error:"Portal sign-in is temporarily unavailable."},{status:503});
    signedCookie=prepared.cookie;
  }
  (await cookies()).set(PORTAL_SESSION_COOKIE,signedCookie,{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:60*60*24*7});return Response.json({ok:true});
}
