import { ExpectedDateTap } from "@/components/invoicing/ExpectedDateTap";
import { remainingIsRetention, shownDepositDate, shownFinalDate, shownRetentionDate } from "@/lib/expectedDateEdit";
import { primaryInvoice, type HouseMoney } from "@/lib/projectTracker";

/** Deposit and retention (or final) expected dates on a house info card. */
export function HouseExpectedDates({
  money,
  preview = false,
  onSaved,
}: {
  money?: HouseMoney;
  preview?: boolean;
  onSaved?: () => void;
}) {
  const inv = primaryInvoice(money);
  if (!inv || !money) return null;
  const retention = remainingIsRetention(inv.paid, inv.total);
  const depositDate = shownDepositDate(inv);
  const restDate = retention ? shownRetentionDate(inv) : shownFinalDate(inv);
  return (
    <div className="mt-1 flex flex-col items-start gap-0.5" data-testid="house-expected-dates" onClick={(event) => event.stopPropagation()}>
      <ExpectedDateTap invoiceId={inv.id} part="deposit" date={depositDate} label="Deposit expected" preview={preview} onSaved={onSaved} />
      {retention
        ? <ExpectedDateTap invoiceId={inv.id} part="retention" date={restDate} label="Retention expected" preview={preview} onSaved={onSaved} />
        : <ExpectedDateTap invoiceId={inv.id} part="final" date={restDate} label="Final expected" preview={preview} onSaved={onSaved} />}
    </div>
  );
}
