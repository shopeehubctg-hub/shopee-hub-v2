import { eq } from "drizzle-orm";
import { getDb } from "../../../../../db";
import { customerUsers } from "../../../../../db/schema";
import { getChatGPTUser } from "../../../../chatgpt-auth";
import { canAccessModule } from "../../../../module-access";
import { packageImageDestinations } from "../../../../package-image-destination";
import {
  packageDriveFolderStatus,
  packageDriveOrigin,
  packageDriveOwner,
  packageDriveTenant,
  packageImageDriveToken,
} from "../../image-drive";

const privateHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
};

async function isDriveOwner(request: Request) {
  if (new URL(request.url).origin !== packageDriveOrigin()) return false;
  const user = await getChatGPTUser();
  if (user?.email?.toLowerCase() !== packageDriveOwner) return false;
  const db = await getDb();
  const [membership] = await db.select().from(customerUsers)
    .where(eq(customerUsers.email, packageDriveOwner)).limit(1);
  return membership?.active && membership.role === "superadmin" &&
    membership.tenantId === packageDriveTenant && await canAccessModule(db, membership, "packages");
}

export async function GET(request: Request) {
  if (!await isDriveOwner(request)) return new Response(null, { status: 404, headers: privateHeaders });
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Package image folders | Shopee Hub Dashboard</title>
  <style>
    body{margin:0;background:#f5f7fa;color:#182333;font:16px/1.5 "Noto Sans",system-ui,sans-serif}
    main{box-sizing:border-box;max-width:760px;margin:0 auto;padding:32px 20px 56px}
    h1{margin:16px 0 6px;font-size:1.7rem;line-height:1.25}
    h2{font-size:1.05rem;margin:0 0 8px}
    p{margin:0 0 16px;color:#48586b}
    a{color:#175c76}
    button{font:inherit;background:#fff;color:#17536b;border:1px solid #bbcbd5;border-radius:6px;padding:6px 12px;cursor:pointer}
    :is(button,a):focus-visible{outline:2px solid #175c76;outline-offset:2px}
    button:disabled{opacity:.6;cursor:wait}
    #folder-status{margin-top:18px}
    ul{margin:0;padding:0;list-style:none;border:1px solid #dce4eb;border-radius:8px;background:#fff}
    li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 14px}
    li+li{border-top:1px solid #edf0f3}
    .status{color:#556674;font-size:.9rem}
    .connected{color:#17624c}
    @media (max-width:410px){li{align-items:start}button{flex-shrink:0;padding-inline:8px}}
  </style>
  <script src="https://apis.google.com/js/api.js" defer></script>
  <script src="/package-drive-folder-picker.js" defer></script>
</head>
<body><main>
  <a href="/?section=packages">Back to Packages &amp; Pricing</a>
  <h1>Package image folders</h1>
  <p>Connect the company Drive, then choose each project’s Dashboard Upload folder. The folder list shows which projects can receive images.</p>
  <a href="/api/packages/images/oauth/callback?start=1">Connect company Drive</a>
  <div id="folder-status" role="status" aria-live="polite">Checking Drive connection…</div>
  <section id="folder-section" hidden aria-labelledby="folder-heading">
    <h2 id="folder-heading">Project folders</h2>
    <ul id="project-folders"></ul>
  </section>
</main></body>
</html>`, {headers: {
    ...privateHeaders,
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; script-src 'self' https://apis.google.com https://www.gstatic.com; style-src 'unsafe-inline'; connect-src 'self' https://apis.google.com https://www.googleapis.com; frame-src https://docs.google.com https://drive.google.com https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  }});
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== packageDriveOrigin() || !await isDriveOwner(request)) {
    return new Response(null, { status: 404, headers: privateHeaders });
  }
  const body = await request.json().catch(() => null);
  const destinations = packageImageDestinations();
  const action = body?.action;
  const chosen = destinations.find(destination => destination.folder === body?.folder);
  if ((action !== "picker" && action !== "check") || !chosen) {
    return new Response(null, { status: 400, headers: privateHeaders });
  }
  try {
    const token = await packageImageDriveToken();
    if (action === "check") {
      return Response.json({status: await packageDriveFolderStatus(token, chosen.folder)}, {headers: privateHeaders});
    }
    const developerKey = process.env.PACKAGE_DRIVE_PICKER_API_KEY;
    const appId = process.env.PACKAGE_DRIVE_PICKER_PROJECT_NUMBER;
    if (!developerKey || !appId || !/^\d+$/.test(appId)) {
      return Response.json({error:"Google Picker is not configured for this environment."}, {status:503, headers:privateHeaders});
    }
    return Response.json({token, developerKey, appId}, {headers:privateHeaders});
  } catch {
    return Response.json({error:"Reconnect the company Google Drive and try again."}, {status:503, headers:privateHeaders});
  }
}
