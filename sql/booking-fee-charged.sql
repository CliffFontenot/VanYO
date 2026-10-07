-- Applied once, after receipts-rebook-stats-v1. Marker id: booking-fee-charged-v1.
-- fee_bani is the VanYO booking fee actually charged, in bani.
-- Null means a payment from before the fee was collected. amount_ron stays the ticket fare.

ALTER TABLE payments ADD COLUMN IF NOT EXISTS fee_bani integer;

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_fee_bani_check;

ALTER TABLE payments ADD CONSTRAINT payments_fee_bani_check
  CHECK (fee_bani IS NULL OR (fee_bani >= 0 AND fee_bani <= 20000));
