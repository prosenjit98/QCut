-- PRD v0.5 / DECISIONS D-40: "A chair is not reserved for anyone. Whichever chair gets empty first
-- takes the next person from the queue." Chairs are FREE or BUSY only; a call never binds a chair.
--
-- Safe on live data, including open queue days:
--   * Every RESERVED chair becomes FREE with no entry. Each former reservation belonged to exactly one
--     called entry, so afterwards "outstanding calls <= FREE active chairs" (invariant I3) still holds
--     on every open day, and no new free slot appears (I7 liveness is unchanged): the engine's next
--     commit sees the same calls and the same number of usable chairs.
--   * Called (NEAR) entries keep their call, grace and place; only their chair number is cleared.
--     SERVING entries keep their BUSY chair untouched.
--   * Pending undo records describe the old chair binding. They live 10 s, so they are dropped.
--   * Versions of touched rows are bumped so clients holding an old board refetch.
-- Untouched on purpose: the partial unique index "QueueEntry_one_active_per_customer" and the
-- SealedRecord append-only trigger (both created as raw SQL in the init migration).

BEGIN;

-- 1. Calls no longer hold a chair: only SERVING entries keep chairNo.
UPDATE "QueueEntry"
SET "chairNo" = NULL, "version" = "version" + 1
WHERE "chairNo" IS NOT NULL AND "state" <> 'SERVING';

-- 2. RESERVED chairs become FREE (and any stray holder on a FREE chair is cleared).
UPDATE "Chair"
SET "state" = 'FREE', "entryId" = NULL
WHERE "state" = 'RESERVED' OR ("state" = 'FREE' AND "entryId" IS NOT NULL);

-- 3. Open days: drop old-style undo records and bump the day version (clients refetch the board).
UPDATE "QueueDay"
SET "undos" = '[]'::jsonb, "version" = "version" + 1
WHERE "status" <> 'CLOSED';

-- 4. Remove RESERVED from the enum (Postgres cannot drop an enum value in place: swap the type).
ALTER TYPE "ChairState" RENAME TO "ChairState_old";
CREATE TYPE "ChairState" AS ENUM ('FREE', 'BUSY');
ALTER TABLE "Chair" ALTER COLUMN "state" DROP DEFAULT;
ALTER TABLE "Chair" ALTER COLUMN "state" TYPE "ChairState" USING ("state"::text::"ChairState");
ALTER TABLE "Chair" ALTER COLUMN "state" SET DEFAULT 'FREE';
DROP TYPE "ChairState_old";

COMMIT;
