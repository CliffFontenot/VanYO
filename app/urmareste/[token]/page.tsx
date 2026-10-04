import type { Metadata } from "next";
import { connection } from "next/server";
import { RideFollow } from "@/components/ride-follow";
import { readPublicRide } from "@/lib/ride-share";

export const metadata: Metadata = {
  title: "Urmărește cursa",
  robots: { index: false, follow: false },
};

type FollowPageProps = {
  params: Promise<{ token: string }>;
};

export default async function FollowRidePage(props: FollowPageProps) {
  await connection();
  const { token } = await props.params;
  const result = await readPublicRide(token);
  if (!result.ok) {
    return (
      <article>
        <h1 className="font-display text-4xl leading-none text-pine-deep">Urmărește cursa</h1>
        <p role="alert" className="mt-4 text-base font-medium text-ink">
          {result.message}
        </p>
      </article>
    );
  }
  return <RideFollow token={token} initial={result.view} />;
}
