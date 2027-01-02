import { describe, expect, it } from "vitest";
import {
  bankAlertKind,
  bankCounterparty,
  bankSelectionSummary,
  fromToLabel,
  groupBankLines,
  stripSendPrefix,
  usableBankName,
} from "./bankLineDisplay";

const card = {
  id: "c1",
  amount: -657.42,
  description: "FNB :-) R657.42 reserved for purchase @ Suid Deel Vleis 171 from Current a/c..563591 using card..4552. 21Dec 13:16",
  reference: null,
};
const card2 = {
  id: "c2",
  amount: -415,
  description: "FNB :-) R415.00 reserved for purchase @ N6 Padstal 63 from Current a/c..563591 using card..4552. 21Dec 12:45",
  reference: null,
};
const uber1 = {
  id: "u1",
  amount: -140.5,
  description: "FNB :-) R140.50 reserved for purchase @ Dl*uber Cpt from Current a/c..563591 using card..6215. 19Dec 22:08",
  reference: null,
};
const uber2 = {
  id: "u2",
  amount: -109.99,
  description: "FNB :-) R109.99 reserved for purchase @ Dl*uber Cpt from Current a/c..563591 using card..6215. 19Dec 21:24",
  reference: null,
};
const payOut = {
  id: "p1",
  amount: -14400,
  description: "FNB :-) R14400.00 paid from Current a/c..563591 @ Smartapp. Ref.Abie Croy. 21Dec 10:21",
  reference: "Abie Croy",
};
const sendOut = {
  id: "p2",
  amount: -1500,
  description: "FNB :-) R1500.00 paid from Current a/c..563591 @ Smartapp. Ref.Send Johan Botha. 20Dec 16:15",
  reference: "Send Johan Botha",
};
const atm = {
  id: "a1",
  amount: -3000,
  description: "FNB :-) R3000.00 withdrawn from Current a/c..563591 @ 00604316 ATM. 19Dec 10:53",
  reference: null,
};
const moneyIn = {
  id: "in1",
  amount: 8500,
  description: "FNB :-) R8500.00 paid to Current a/c..563591 @ Eft. Ref.Walter Warner. 13Dec 00:00",
  reference: "Walter Warner",
};
const invoiceRef = {
  id: "in2",
  amount: 39741.75,
  description: "FNB :-) R39741.75 paid to Current a/c..563591 @ Online Banking. Ref.0010028.  7Dec 19:31",
  reference: "0010028",
};

describe("bank from/to labels", () => {
  it("reads the card merchant from the full alert, even when the reference is empty", () => {
    expect(bankCounterparty(card)).toMatchObject({ name: "Suid Deel Vleis 171", source: "description", kind: "card_purchase" });
    expect(fromToLabel(card).text).toBe("To: Suid Deel Vleis 171");
  });

  it("uses the stored reference as the payee on a Smartapp payment", () => {
    expect(fromToLabel(payOut).text).toBe("To: Abie Croy");
  });

  it("strips the FNB Send prefix so the payee name is plain", () => {
    expect(stripSendPrefix("Send Johan Botha")).toBe("Johan Botha");
    expect(fromToLabel(sendOut).text).toBe("To: Johan Botha");
  });

  it("labels money in as From and keeps a client name", () => {
    expect(fromToLabel(moneyIn).text).toBe("From: Walter Warner");
  });

  it("does not invent a name from an invoice number, and says the name is missing", () => {
    expect(usableBankName("0010028")).toBeNull();
    expect(usableBankName("Q-2026-0075")).toBeNull();
    expect(fromToLabel(invoiceRef)).toMatchObject({ name: null, text: "From: not named on this line" });
  });

  it("uses the ATM place on a cash withdrawal", () => {
    expect(fromToLabel(atm).text).toBe("To: 00604316 ATM");
    expect(bankAlertKind(atm)).toBe("cash_withdrawal");
  });

  it("reads statement narratives such as Payment To and OB PMT", () => {
    expect(fromToLabel({ amount: -500, description: "FNB App Payment To Fourways Ac Helderb", reference: "Massair Ind CC" }).text).toBe("To: Massair Ind CC");
    expect(fromToLabel({ amount: 5839.29, description: "FNB OB PMT ANDRE BLOM INV15", reference: null }).text).toBe("From: ANDRE BLOM INV15");
    expect(fromToLabel({ amount: -1150, description: "ONE STOP SHOP CT", reference: null }).text).toBe("To: ONE STOP SHOP CT");
    expect(fromToLabel({ amount: -85, description: "#MONTHLY ACCOUNT FEE", reference: null }).name).toBeNull();
  });
});

describe("bank grouping", () => {
  it("groups two spends to the same merchant and leaves unique lines ungrouped", () => {
    const groups = groupBankLines([uber1, card, uber2, payOut], true);
    const uber = groups.find((g) => g.title === "Dl*uber Cpt");
    expect(uber?.grouped).toBe(true);
    expect(uber?.lines.map((l) => l.id)).toEqual(["u1", "u2"]);
    expect(uber?.total).toBe(-250.49);
    const singles = groups.find((g) => g.key === "singles");
    expect(singles?.lines.map((l) => l.id)).toEqual(["c1", "p1"]);
  });

  it("groups unnamed card purchases by alert type", () => {
    const unnamedA = { id: "x1", amount: -10, description: "FNB :-) R10.00 reserved for purchase @  from Current a/c..563591 using card..4552. 21Dec 13:16", reference: null };
    const unnamedB = { id: "x2", amount: -20, description: "FNB :-) R20.00 reserved for purchase @  from Current a/c..563591 using card..4552. 21Dec 12:00", reference: null };
    const groups = groupBankLines([unnamedA, unnamedB], true);
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("Card purchases");
    expect(groups[0].lines).toHaveLength(2);
  });

  it("returns one flat list when grouping is off", () => {
    const groups = groupBankLines([uber1, uber2, card2], false);
    expect(groups).toHaveLength(1);
    expect(groups[0].grouped).toBe(false);
    expect(groups[0].lines).toHaveLength(3);
  });
});

describe("bank multi-select", () => {
  const lines = [
    { id: "c1", amount: -657.42 },
    { id: "c2", amount: -415 },
    { id: "p1", amount: -14400 },
    { id: "in1", amount: 8500 },
  ];

  it("totals the selected spends and allows bulk allocate", () => {
    const s = bankSelectionSummary(lines, ["c1", "c2", "p1"]);
    expect(s.count).toBe(3);
    expect(s.total).toBe(-15472.42);
    expect(s.canBulkAllocate).toBe(true);
    expect(s.allocateBlockedReason).toBeNull();
  });

  it("blocks bulk Allocate when money in is selected, and still counts Ignore", () => {
    const s = bankSelectionSummary(lines, ["c1", "in1"]);
    expect(s.count).toBe(2);
    expect(s.canBulkAllocate).toBe(false);
    expect(s.moneyInCount).toBe(1);
    expect(s.allocateBlockedReason).toMatch(/one line at a time/i);
  });
});
