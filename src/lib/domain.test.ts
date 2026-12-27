import { describe, expect, it } from "vitest";
import {
  advanceRecurrenceDate,
  addMonthsIso,
  assetsAndLiabilities,
  budgetSummary,
  cashFlow,
  creditSchedule,
  dueRecurrenceCount,
  formatMoney,
  formatPercent,
  formatSignedMoney,
  getProjection,
  investmentEnvelopes,
  monthShift,
  netWorth,
  normalizeText,
  parseAmount,
  provisionEnvelopes,
  pendingRecurrences,
  recurrenceStatus,
  transactionAccountLabel,
  transactionDisplayAmount,
  upcomingRecurring,
} from "./domain";
import type { AppState, Credit, Recurrence, Transaction } from "./types";

function transaction(overrides: Partial<Transaction>): Transaction {
  return {
    id: 1,
    date: "2026-12-05",
    label: "Test",
    amount: 100,
    kind: "expense",
    categoryId: 1,
    accountId: 1,
    toAccountId: null,
    toEnvelopeId: null,
    creditId: null,
    creditPrincipal: null,
    note: "",
    recurring: false,
    recurrenceId: null,
    importSource: null,
    importKey: null,
    ...overrides,
  };
}

function recurrence(overrides: Partial<Recurrence>): Recurrence {
  return {
    id: 1,
    label: "Loyer",
    amount: 840,
    kind: "expense",
    categoryId: 1,
    accountId: 1,
    toAccountId: null,
    toEnvelopeId: null,
    creditId: null,
    note: "",
    frequency: "monthly",
    nextDate: "2026-12-15",
    endDate: null,
    active: true,
    ...overrides,
  };
}

function demoState(): AppState {
  return {
    categories: [
      { id: 1, name: "Alimentation", kind: "expense", color: "#5f8c53" },
      { id: 2, name: "Loisirs", kind: "expense", color: "#a25e85" },
      { id: 3, name: "Salaire", kind: "income", color: "#27745a" },
    ],
    accounts: [
      {
        id: 1,
        name: "Compte courant",
        kind: "checking",
        provider: "Banque",
        balance: 800,
        initialBalance: 800,
        note: "",
      },
    ],
    transactions: [
      transaction({ id: 1, date: "2026-12-05", amount: 100, categoryId: 1 }),
      transaction({ id: 2, date: "2026-12-10", amount: 60, categoryId: 2 }),
      transaction({
        id: 3,
        date: "2026-12-01",
        label: "Salaire",
        amount: 1000,
        kind: "income",
        categoryId: 3,
      }),
      transaction({
        id: 4,
        date: "2026-12-12",
        label: "Virement PEA",
        amount: 200,
        kind: "transfer",
        categoryId: null,
        toEnvelopeId: 1,
      }),
    ],
    recurrences: [],
    budgets: [
      { month: "2026-12", categoryId: 1, amount: 300 },
      { month: "2026-12", categoryId: 2, amount: 50 },
    ],
    monthPlans: [{ month: "2026-12", expectedIncome: 1000 }],
    credits: [],
    envelopes: [
      {
        id: 1,
        name: "PEA",
        kind: "pea",
        provider: "Courtier",
        contributions: 500,
        supports: [
          {
            id: 1,
            envelopeId: 1,
            name: "Fonds actions",
            value: 600,
            color: "#1e4d3b",
            isCash: false,
          },
        ],
      },
    ],
    snapshots: [
      { month: "2026-11", value: 1200 },
      { month: "2026-12", value: 1400 },
    ],
    settings: { demo: true, profileName: "Camille" },
    databasePath: "/tmp/sillage.db",
    backupDirectory: "/tmp/backups",
    today: "2026-12-20",
    currentMonth: "2026-12",
  };
}

describe("formatage et saisie", () => {
  it("formate les montants en euros", () => {
    expect(formatMoney(1234.5, 2).replace(/[\u00A0\u202F]/g, " ")).toBe("1 234,50 €");
    expect(formatMoney(-10)).toBe("−10\u00A0€");
    expect(formatSignedMoney(12.34, 2).replace(/[\u00A0\u202F]/g, " ")).toBe("+12,34 €");
    expect(formatPercent(12.5, 1).replace(/[\u00A0\u202F]/g, " ")).toBe("12,5 %");
  });

  it("lit les montants saisis avec séparateurs et devise", () => {
    expect(parseAmount("1\u202F234,56 €")).toBe(1234.56);
    expect(parseAmount("12.5")).toBe(12.5);
    expect(parseAmount("-42,00")).toBe(-42);
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("décale les mois et les dates sans perdre le jour valide", () => {
    expect(monthShift("2026-12", 1)).toBe("2027-01");
    expect(monthShift("2027-01", -1)).toBe("2026-12");
    expect(addMonthsIso("2026-01-31", 1)).toBe("2026-02-28");
  });

  it("normalise les recherches sans accents", () => {
    expect(normalizeText("Épargne de précaution")).toBe("epargne de precaution");
  });
});

describe("opérations", () => {
  it("inverse le signe d’affichage des dépenses et transferts", () => {
    expect(transactionDisplayAmount(transaction({ kind: "expense", amount: 100 }))).toBe(-100);
    expect(transactionDisplayAmount(transaction({ kind: "income", amount: 100 }))).toBe(100);
    expect(transactionDisplayAmount(transaction({ kind: "transfer", amount: 100 }))).toBe(-100);
  });

  it("présente les comptes source et destination", () => {
    const state = demoState();
    expect(transactionAccountLabel(state, transaction({ kind: "expense" }))).toBe("Compte courant");
    expect(transactionAccountLabel(state, transaction({ kind: "transfer", toEnvelopeId: 1 }))).toBe(
      "Compte courant → PEA"
    );
  });
});

describe("budgets et flux", () => {
  it("calcule le suivi budgétaire d’un mois", () => {
    const summary = budgetSummary(demoState(), "2026-12");
    expect(summary.hasBudget).toBe(true);
    expect(summary.expectedIncome).toBe(1000);
    expect(summary.actualIncome).toBe(1000);
    expect(summary.totalBudget).toBe(350);
    expect(summary.totalSpent).toBe(160);
    expect(summary.remaining).toBe(190);
    expect(summary.daysLeft).toBe(11);
    expect(summary.rows.find((row) => row.category.id === 2)?.over).toBe(true);
    expect(summary.rows.find((row) => row.category.id === 1)?.remaining).toBe(200);
  });

  it("sépare dépenses, revenus et transferts", () => {
    expect(cashFlow(demoState(), "2026-12")).toEqual({
      expenses: 160,
      income: 1000,
      transfers: 200,
      balance: 840,
    });
  });

  it("ne compte que les intérêts d’un remboursement de crédit dans le budget", () => {
    const state = demoState();
    state.transactions.push(
      transaction({
        id: 5,
        date: "2026-12-15",
        label: "Échéance crédit",
        amount: 651.24,
        categoryId: 1,
        creditId: 1,
        creditPrincipal: 455.61,
      })
    );

    const summary = budgetSummary(state, "2026-12");
    expect(summary.totalSpent).toBe(355.63);
    expect(summary.rows.find((row) => row.category.id === 1)?.spent).toBe(295.63);
  });

  it("calcule le patrimoine net", () => {
    expect(netWorth(demoState())).toBe(1400);
  });

  it("sépare les placements des provisions sans les sortir du patrimoine", () => {
    const state = demoState();
    state.envelopes.push({
      id: 2,
      name: "Impôt",
      kind: "provision",
      provider: "",
      contributions: 300,
      supports: [
        {
          id: 2,
          envelopeId: 2,
          name: "Liquidités",
          value: 300,
          color: "#c9d8cc",
          isCash: true,
        },
      ],
    });
    const totals = assetsAndLiabilities(state);
    expect(totals.investments).toBe(600);
    expect(totals.provisions).toBe(300);
    expect(totals.assets).toBe(1700);
    expect(netWorth(state)).toBe(1700);
    expect(investmentEnvelopes(state).map((envelope) => envelope.name)).toEqual(["PEA"]);
    expect(provisionEnvelopes(state).map((envelope) => envelope.name)).toEqual(["Impôt"]);
  });
});

describe("crédits", () => {
  it("amortit un crédit et le solde", () => {
    const credit: Credit = {
      id: 1,
      name: "Crédit test",
      lender: "Banque",
      initialAmount: 1000,
      remaining: 1000,
      rate: 12,
      monthlyPayment: 200,
      startDate: "2026-12-05",
      endDate: "2027-12-05",
      icon: "credit-card",
    };
    const schedule = creditSchedule(credit, 6);
    expect(schedule[0].interest).toBe(10);
    expect(schedule[0].principal).toBe(190);
    expect(schedule[0].remaining).toBe(810);
    expect(schedule[5].remaining).toBe(0);
  });
});

describe("projection", () => {
  it("ordonne les scénarios et produit douze mois", () => {
    const state = demoState();
    const prudent = getProjection(state, "prudent");
    const realiste = getProjection(state, "realiste");
    const volontariste = getProjection(state, "volontariste");
    expect(prudent.final).toBeLessThan(realiste.final);
    expect(realiste.final).toBeLessThan(volontariste.final);
    expect(realiste.series).toHaveLength(13);
    expect(realiste.months).toHaveLength(13);
    expect(realiste.start).toBe(1400);
  });
});

describe("récurrences", () => {
  it("avance une échéance selon son rythme", () => {
    expect(advanceRecurrenceDate("2026-12-05", "weekly")).toBe("2026-12-12");
    expect(advanceRecurrenceDate("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(advanceRecurrenceDate("2026-12-05", "quarterly")).toBe("2027-03-05");
    expect(advanceRecurrenceDate("2026-12-05", "yearly")).toBe("2027-12-05");
  });

  it("liste les échéances échues à confirmer", () => {
    const state = demoState();
    state.recurrences = [
      recurrence({ id: 1, label: "Loyer", nextDate: "2026-12-01" }),
      recurrence({ id: 2, label: "Abonnement", nextDate: "2026-11-20" }),
      recurrence({ id: 3, label: "En pause", nextDate: "2026-12-01", active: false }),
      recurrence({ id: 4, label: "Terminée", nextDate: "2026-12-01", endDate: "2026-11-30" }),
    ];
    const pending = pendingRecurrences(state);
    expect(pending.map((item) => item.recurrence.id)).toEqual([2, 1]);
    expect(pending.find((item) => item.recurrence.id === 2)?.dates).toEqual([
      "2026-11-20",
      "2026-12-20",
    ]);
    expect(dueRecurrenceCount(state)).toBe(3);
  });

  it("distingue les états d’une récurrence", () => {
    expect(recurrenceStatus(recurrence({}))).toBe("active");
    expect(recurrenceStatus(recurrence({ active: false }))).toBe("paused");
    expect(
      recurrenceStatus(recurrence({ active: false, endDate: "2026-11-30" }))
    ).toBe("finished");
  });

  it("n’affiche dans les prochaines échéances que les dates futures actives", () => {
    const state = demoState();
    state.recurrences = [
      recurrence({ id: 1, label: "Assurance", nextDate: "2026-12-22" }),
      recurrence({ id: 2, label: "Loyer", nextDate: "2026-12-01" }),
      recurrence({ id: 3, label: "Pause", nextDate: "2026-12-22", active: false }),
      recurrence({ id: 4, label: "Lointaine", nextDate: "2027-02-01" }),
    ];
    expect(upcomingRecurring(state, 14).map((item) => item.label)).toEqual(["Assurance"]);
  });
});
