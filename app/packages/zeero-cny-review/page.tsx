import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "../../../db";
import { customerUsers } from "../../../db/schema";
import { getChatGPTUser } from "../../chatgpt-auth";
import { assertDeploymentIsolation } from "../../deployment-isolation";
import { PackageControl } from "../../package-control";
import { readPackageReviewSamples, readPricingReviewSamples } from "./samples";

const stagingHost = "shopee-hub-v2-260731-git-cod-e05b8d-shopeehubctg-5199s-projects.vercel.app";

export const dynamic = "force-dynamic";

export default async function ZeeroCnyReview({ searchParams }: { searchParams: Promise<{ pricingCards?: string }> }) {
  if ((await headers()).get("host") !== stagingHost || assertDeploymentIsolation() !== "staging") notFound();
  const pricingCards = (await searchParams).pricingCards === "1";
  const title = pricingCards ? "Package pricing review" : "Zeero CNY Package Review";

  const user = await getChatGPTUser();
  if (!user) notFound();
  const db = await getDb();
  const [member] = await db.select({ role: customerUsers.role, active: customerUsers.active })
    .from(customerUsers).where(eq(customerUsers.email, user.email.toLowerCase())).limit(1);
  if (!member?.active || member.role !== "superadmin") {
    return <main className="workspace"><section className="page">
      <h1>{title}</h1>
      <p>Sign in with a Staging Super Admin account to view this review.</p>
      <Link href="/?section=packages">Back to Packages &amp; Pricing</Link>
    </section></main>;
  }

  const samples = pricingCards
    ? readPricingReviewSamples(process.env.STAGING_PACKAGE_CARD_REVIEW)
    : readPackageReviewSamples(process.env.STAGING_ZEERO_CNY_REVIEW);
  if (!samples) notFound();

  const storeName = pricingCards ? title : "Zeero Skincare Official";
  return <main className="workspace"><section className="page">
    <h1>{storeName}</h1>
    {pricingCards && <p>Saved package prices and dates. The Early Bird example shows a 25 January start.</p>}
    <PackageControl storeId="" storeName={storeName} canCreate={false}
      staging allowSamplePreview reviewSamples={samples} />
  </section></main>;
}
