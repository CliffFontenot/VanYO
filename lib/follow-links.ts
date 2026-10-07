import { query } from "@/lib/db";
import { rebookTargets } from "@/lib/rebook";
import { hashRideToken } from "@/lib/ride-token";
import { PAID_STATUS } from "@/lib/test-payment";

export type FollowLinks = {
  receiptPath: string | null;
  againHref: string | null;
  returnHref: string | null;
};

/** Receipt and rebook links for someone who already holds the follow token. */
export async function followBookingLinks(token: string): Promise<FollowLinks> {
  const empty = { receiptPath: null, againHref: null, returnHref: null };
  const trimmed = token.trim();
  if (trimmed.length < 16 || trimmed.length > 128) {
    return empty;
  }
  const rows = await query(
    (sql) => sql<ShareRow[]>`
      SELECT
        p.id AS payment_id,
        b.name,
        b.trip_id,
        COALESCE(p.headcount, 1) AS headcount,
        COALESCE(p.from_stop_id, b.stop_id) AS from_stop_id,
        COALESCE(p.to_stop_id, b.to_stop_id, t.to_stop_id) AS to_stop_id
      FROM ride_shares s
      JOIN boardings b ON b.id = s.boarding_id
      LEFT JOIN payments p
        ON p.subject = ${"boarding"}
        AND p.subject_id = b.id
        AND p.status = ${PAID_STATUS}
        AND p.label = ${"TEST"}
      LEFT JOIN trips t ON t.id = b.trip_id
      WHERE s.token_hash = ${hashRideToken(trimmed)}
      ORDER BY p.paid_at DESC NULLS LAST
      LIMIT 1
    `,
  );
  const row = rows[0];
  if (!row) {
    return empty;
  }
  const links =
    row.from_stop_id && row.to_stop_id
      ? await rebookTargets({
          fromStopId: row.from_stop_id,
          toStopId: row.to_stop_id,
          name: row.name,
          seats: row.headcount >= 1 ? row.headcount : 1,
          excludeTripId: row.trip_id,
        })
      : { againHref: null, returnHref: null };
  return {
    receiptPath: row.payment_id ? `/confirmare/${row.payment_id}` : null,
    againHref: links.againHref,
    returnHref: links.returnHref,
  };
}

type ShareRow = {
  payment_id: string | null;
  name: string;
  trip_id: string;
  headcount: number;
  from_stop_id: string | null;
  to_stop_id: string | null;
};
