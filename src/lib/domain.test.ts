import { describe, expect, it } from "vitest";
import {
  accountAvailableOnDate,
  accountBalanceOnDate,
  accountFlowOnDate,
  advanceRecurrenceDate,
  addMonthsIso,
  assetsAndLiabilities,
  budgetForecast,
  budgetSummary,
  cashFlow,
  cashFlowOf,
  computeBudgetGoals,
  creditOnlyCategoryIds,
  creditSchedule,
  defaultCashAccount,
  dueRecurrenceCount,
  emergencySavingsBalance,
  envelopeCostSummary,
  formatAmountInput,
  formatMoney,
  formatPercent,
  formatPreciseMoney,
  formatSignedMoney,
  getProjection,
  hasStaleTrackedSupports,
  simulateProjection,
  investmentEnvelopes,
  isDefaultCashAccount,
  isRecurringTransaction,
  labelSuggestions,
  monthShift,
  netWorth,
  normalizeText,
  openingBankBalance,
  openingBankDeficit,
  parseAmount,
  peaSummary,
  provisionEnvelopes,
  recurrenceDatesInMonth,
  recurrencePresetFromTransaction,
  pendingRecurrences,
  recurrenceStatus,
  supportGain,
  supportGainPercent,
  supportPru,
  totalCashBalanceOnDate,
  totalCashAvailableOnDate,
  treasurySummary,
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
    fixed: true,
    ...overrides,
  };
}

function demoState(): AppState {
  return {
    categories: [
      { id: 1, name: "Alimentation", kind: "expense", color: "#5f8c53", withholding: false },
      { id: 2, name: "Loisirs", kind: "expense", color: "#a25e85", withholding: false },
      { id: 3, name: "Salaire", kind: "income", color: "#27745a", withholding: false },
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
    monthPlans: [{ month: "2026-12", expectedIncome: 1000, fixedIncluded: false }],
    monthGoals: [],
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
    settings: {
      demo: true,
      profileName: "Camille",
      defaultAccountId: null,
      emergencySavingsMonths: 6,
      emergencySavingsRate: 0,
      investmentRate: 0,
    },
    databasePath: "/tmp/sillage.db",
    backupDirectory: "/tmp/backups",
    today: "2026-12-20",
    currentMonth: "2026-12",
  };
}

describe("compte par défaut", () => {
  it("suit le compte choisi dans les réglages", () => {
    const state = demoState();
    state.accounts.push({
      id: 2,
      name: "Livret",
      kind: "savings",
      provider: "Banque",
      balance: 500,
      initialBalance: 500,
      note: "",
    });
    state.settings.defaultAccountId = 2;
    expect(defaultCashAccount(state)?.id).toBe(2);
    expect(isDefaultCashAccount(state, 2)).toBe(true);
    expect(isDefaultCashAccount(state, 1)).toBe(false);
  });

  it("retombe sur le premier compte d’espèces si le choix n’est plus valide", () => {
    const state = demoState();
    state.accounts.push(
      {
        id: 2,
        name: "Voiture",
        kind: "vehicle",
        provider: "",
        balance: 1000,
        initialBalance: 1000,
        note: "",
      },
      {
        id: 3,
        name: "Livret",
        kind: "savings",
        provider: "Banque",
        balance: 500,
        initialBalance: 500,
        note: "",
      }
    );
    state.settings.defaultAccountId = 2;
    expect(defaultCashAccount(state)?.id).toBe(1);
  });
});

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
    expect(parseAmount("1,23456789")).toBeCloseTo(1.23456789, 10);
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("conserve les décimales illimitées d'un prix unitaire", () => {
    expect(formatAmountInput(1.23456789)).toBe("1,23456789");
    expect(formatPreciseMoney(1.23456789).replace(/[\u00A0\u202F]/g, " ")).toBe("1,23456789 €");
    expect(formatPreciseMoney(2)).toBe("2,00\u00A0€");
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

  it("reconnaît une opération récurrente par son marqueur ou sa récurrence", () => {
    expect(isRecurringTransaction(transaction({ recurring: true }))).toBe(true);
    expect(isRecurringTransaction(transaction({ recurrenceId: 4 }))).toBe(true);
    expect(isRecurringTransaction(transaction({}))).toBe(false);
  });
});

describe("suggestions de libellés", () => {
  it("propose les libellés du même type qui commencent par la saisie", () => {
    const state = demoState();
    state.transactions = [
      transaction({ id: 1, label: "Carrefour Market", date: "2026-12-05", categoryId: 1 }),
      transaction({ id: 2, label: "Carburant", date: "2026-12-01", categoryId: 2 }),
      transaction({
        id: 3,
        label: "Carrefour",
        date: "2026-12-12",
        kind: "income",
        categoryId: 3,
      }),
      transaction({ id: 4, label: "Loyer", date: "2026-12-02", categoryId: 2 }),
    ];

    expect(labelSuggestions(state, "expense", "car").map((item) => item.label)).toEqual([
      "Carburant",
      "Carrefour Market",
    ]);
    expect(labelSuggestions(state, "expense", "")).toEqual([]);
    expect(labelSuggestions(state, "expense", "market")).toEqual([]);
  });

  it("regroupe les variantes d’un libellé et reprend les champs de la plus récente", () => {
    const state = demoState();
    state.transactions = [
      transaction({
        id: 1,
        label: "Épargne",
        date: "2026-12-05",
        categoryId: 1,
        note: "ancienne note",
      }),
      transaction({
        id: 2,
        label: "epargne",
        date: "2026-12-10",
        categoryId: 2,
        note: "note récente",
      }),
    ];

    expect(labelSuggestions(state, "expense", "EPARGNE")).toEqual([
      {
        label: "epargne",
        categoryId: 2,
        creditId: null,
        note: "note récente",
      },
    ]);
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
    expect(summary.referenceIncome).toBe(1000);
    expect(summary.recurringIncome).toBe(0);
    expect(summary.fixedTotal).toBe(0);
    expect(summary.disposable).toBe(1000);
    expect(summary.margin).toBe(650);
    expect(summary.legacyBudget).toBe(false);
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

  it("calcule le même résumé sur une sélection d’opérations", () => {
    const state = demoState();
    const selection = state.transactions.filter(
      (transaction) => transaction.categoryId === 2
    );
    expect(cashFlowOf(selection)).toEqual({
      expenses: 60,
      income: 0,
      transfers: 0,
      balance: -60,
    });
  });

  it("exclut les remboursements de crédit du budget variable", () => {
    const state = demoState();
    state.credits = [
      {
        id: 1,
        name: "Crédit test",
        lender: "Banque",
        initialAmount: 1000,
        remaining: 500,
        rate: 2,
        monthlyPayment: 651.24,
        startDate: "2026-01-05",
        endDate: "2027-12-05",
        icon: "credit-card",
      },
    ];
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
    expect(summary.fixedTotal).toBe(651.24);
    expect(summary.totalSpent).toBe(160);
    expect(summary.rows.find((row) => row.category.id === 1)?.spent).toBe(100);
  });

  it("calcule le patrimoine net", () => {
    expect(netWorth(demoState())).toBe(600);
  });

  it("tient les comptes et les provisions hors du patrimoine", () => {
    const state = demoState();
    state.accounts[0].balance += 300;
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
    expect(totals.accounts).toBe(1100);
    expect(totals.goods).toBe(0);
    expect(totals.assets).toBe(600);
    expect(netWorth(state)).toBe(600);
    expect(treasurySummary(state)).toEqual({
      accounts: 1100,
      provisions: 300,
      available: 1100,
      total: 1400,
    });
    expect(investmentEnvelopes(state).map((envelope) => envelope.name)).toEqual(["PEA"]);
    expect(provisionEnvelopes(state).map((envelope) => envelope.name)).toEqual(["Impôt"]);
  });

  it("compte les biens dans le patrimoine et les laisse hors trésorerie", () => {
    const state = demoState();
    state.accounts.push({
      id: 2,
      name: "Voiture",
      kind: "vehicle",
      provider: "",
      balance: 5000,
      initialBalance: 5000,
      note: "",
    });
    expect(netWorth(state)).toBe(5600);
    expect(treasurySummary(state).accounts).toBe(800);
    expect(assetsAndLiabilities(state).goods).toBe(5000);
  });
});

describe("provisions autonomes", () => {
  function provisionState(): AppState {
    const state = demoState();
    state.accounts = [
      {
        id: 1,
        name: "Courant",
        kind: "checking",
        provider: "",
        balance: 1000,
        initialBalance: 1000,
        note: "",
      },
      {
        id: 2,
        name: "Livret",
        kind: "savings",
        provider: "",
        balance: 500,
        initialBalance: 500,
        note: "",
      },
    ];
    state.transactions = [];
    state.envelopes = [
      {
        id: 1,
        name: "Impôt",
        kind: "provision",
        provider: "",
        contributions: 300,
        supports: [
          {
            id: 1,
            envelopeId: 1,
            name: "Liquidités",
            value: 300,
            color: "#c9d8cc",
            isCash: true,
          },
        ],
      },
    ];
    return state;
  }

  it("tient une provision hors des comptes et hors patrimoine", () => {
    const state = provisionState();
    expect(accountAvailableOnDate(state, state.accounts[0], "2026-12-20")).toBe(1000);
    expect(netWorth(state)).toBe(0);
    expect(treasurySummary(state)).toEqual({
      accounts: 1500,
      provisions: 300,
      available: 1500,
      total: 1800,
    });
  });

  it("débite le compte source lors d’un virement vers une provision", () => {
    const state = provisionState();
    state.accounts[0].balance -= 100;
    state.envelopes[0].contributions += 100;
    state.envelopes[0].supports[0].value += 100;
    state.transactions.push(
      transaction({
        id: 10,
        date: "2026-12-10",
        kind: "transfer",
        categoryId: null,
        amount: 100,
        accountId: 1,
        toEnvelopeId: 1,
      })
    );
    expect(state.accounts[0].balance).toBe(900);
    expect(accountAvailableOnDate(state, state.accounts[0], "2026-12-09")).toBe(1000);
    expect(accountAvailableOnDate(state, state.accounts[0], "2026-12-10")).toBe(900);
    expect(netWorth(state)).toBe(0);
  });

  it("débite le compte source sans créditer un compte hébergeur", () => {
    const state = provisionState();
    state.accounts[1].balance -= 100;
    state.envelopes[0].contributions += 100;
    state.envelopes[0].supports[0].value += 100;
    state.transactions.push(
      transaction({
        id: 11,
        date: "2026-12-10",
        kind: "transfer",
        categoryId: null,
        amount: 100,
        accountId: 2,
        toEnvelopeId: 1,
      })
    );
    expect(state.accounts[0].balance).toBe(1000);
    expect(state.accounts[1].balance).toBe(400);
    expect(accountBalanceOnDate(state, state.accounts[0], "2026-12-10")).toBe(1000);
    expect(accountBalanceOnDate(state, state.accounts[1], "2026-12-10")).toBe(400);
    expect(treasurySummary(state)).toEqual({
      accounts: 1400,
      provisions: 400,
      available: 1400,
      total: 1800,
    });
    expect(netWorth(state)).toBe(0);
  });

  it("calcule le total disponible du jour après un virement vers une provision", () => {
    const state = provisionState();
    state.accounts[0].balance -= 100;
    state.envelopes[0].contributions += 100;
    state.envelopes[0].supports[0].value += 100;
    state.transactions.push(
      transaction({
        id: 12,
        date: "2026-12-10",
        kind: "transfer",
        categoryId: null,
        amount: 100,
        accountId: 1,
        toEnvelopeId: 1,
      })
    );
    expect(accountAvailableOnDate(state, state.accounts[0], "2026-12-09")).toBe(1000);
    expect(accountAvailableOnDate(state, state.accounts[0], "2026-12-10")).toBe(900);
    expect(totalCashAvailableOnDate(state, "2026-12-09")).toBe(1500);
    expect(totalCashAvailableOnDate(state, "2026-12-10")).toBe(1400);
  });
});

describe("mouvements et soldes du jour", () => {
  function dayState(): AppState {
    const state = demoState();
    state.accounts[0].initialBalance = 800;
    state.accounts[0].balance = 1630;
    state.transactions = [
      transaction({
        id: 1,
        date: "2026-12-01",
        label: "Salaire",
        amount: 1000,
        kind: "income",
        categoryId: 3,
      }),
      transaction({ id: 2, date: "2026-12-05", amount: 100, categoryId: 1 }),
      transaction({ id: 3, date: "2026-12-20", amount: 20, categoryId: 1 }),
      transaction({ id: 4, date: "2026-12-25", amount: 50, categoryId: 1 }),
    ];
    return state;
  }

  it("calcule le montant du jour pour un compte", () => {
    const state = dayState();
    expect(accountFlowOnDate(state, 1, "2026-12-20")).toBe(-20);
    expect(accountFlowOnDate(state, 1, "2026-12-19")).toBe(0);
  });

  it("calcule le solde du jour sans les opérations postérieures", () => {
    const state = dayState();
    expect(accountBalanceOnDate(state, state.accounts[0], "2026-12-20")).toBe(1680);
    expect(accountBalanceOnDate(state, state.accounts[0], "2026-12-24")).toBe(1680);
    expect(accountBalanceOnDate(state, state.accounts[0], "2026-12-25")).toBe(1630);
  });

  it("calcule la trésorerie sur le solde à aujourd’hui", () => {
    const state = dayState();
    expect(treasurySummary(state).accounts).toBe(1680);
  });

  it("additionne le solde du jour des comptes bancaires, livrets et espèces", () => {
    const state = dayState();
    state.accounts.push({
      id: 2,
      name: "Livret",
      kind: "savings",
      provider: "Banque",
      balance: 500,
      initialBalance: 500,
      note: "",
    });
    expect(totalCashBalanceOnDate(state, "2026-12-20")).toBe(2180);
  });

  it("compte les virements entrants et sortants du jour", () => {
    const state = dayState();
    state.accounts.push({
      id: 2,
      name: "Livret",
      kind: "savings",
      provider: "",
      balance: 400,
      initialBalance: 500,
      note: "",
    });
    state.accounts[0].balance += 100;
    state.transactions.push(
      transaction({
        id: 5,
        date: "2026-12-20",
        label: "Virement interne",
        amount: 100,
        kind: "transfer",
        categoryId: null,
        accountId: 2,
        toAccountId: 1,
      })
    );
    expect(accountFlowOnDate(state, 1, "2026-12-20")).toBe(80);
    expect(accountFlowOnDate(state, 2, "2026-12-20")).toBe(-100);
  });
});

describe("pré-calcul et budget variable", () => {
  function previewState(): AppState {
    const state = demoState();
    state.monthPlans = [];
    state.transactions = [];
    state.budgets = [];
    state.envelopes.push({
      id: 2,
      name: "Travaux",
      kind: "provision",
      provider: "",
      contributions: 100,
      supports: [
        {
          id: 2,
          envelopeId: 2,
          name: "Liquidités",
          value: 100,
          color: "#c9d8cc",
          isCash: true,
        },
      ],
    });
    state.credits = [
      {
        id: 1,
        name: "Crédit test",
        lender: "Banque",
        initialAmount: 1000,
        remaining: 500,
        rate: 2,
        monthlyPayment: 150,
        startDate: "2026-01-05",
        endDate: "2027-12-05",
        icon: "credit-card",
      },
    ];
    state.recurrences = [
      recurrence({
        id: 1,
        label: "Salaire",
        amount: 2000,
        kind: "income",
        categoryId: 3,
        nextDate: "2026-12-01",
      }),
      recurrence({ id: 2, label: "Loyer", amount: 800, nextDate: "2026-12-05" }),
      recurrence({
        id: 3,
        label: "Courses",
        amount: 50,
        nextDate: "2026-12-06",
        frequency: "weekly",
        fixed: false,
      }),
      recurrence({
        id: 4,
        label: "Virement PEA",
        amount: 200,
        kind: "transfer",
        categoryId: null,
        toEnvelopeId: 1,
        nextDate: "2026-12-10",
      }),
      recurrence({
        id: 5,
        label: "Provision travaux",
        amount: 100,
        kind: "transfer",
        categoryId: null,
        toEnvelopeId: 2,
        nextDate: "2026-12-11",
      }),
    ];
    return state;
  }

  it("sépare revenus, charges fixes, épargne, investissement et dépenses variables", () => {
    const preview = budgetForecast(previewState(), "2026-12");
    expect(preview.hasData).toBe(true);
    expect(preview.incomeTotal).toBe(2000);
    expect(preview.referenceIncome).toBe(2000);
    expect(preview.incomeSource).toBe("recurrences");
    expect(preview.fixedTotal).toBe(950);
    expect(preview.fixedLines.map((line) => line.label)).toEqual(["Loyer", "Crédit test"]);
    expect(preview.savingsTotal).toBe(0);
    expect(preview.investmentTotal).toBe(200);
    expect(preview.provisionTotal).toBe(100);
    expect(preview.variableTotal).toBe(200);
    expect(preview.disposable).toBe(550);
  });

  it("reprend le revenu prévu au plan quand aucun revenu n’est récurrent", () => {
    const state = previewState();
    state.recurrences = state.recurrences.filter((item) => item.kind !== "income");
    state.monthPlans = [{ month: "2026-12", expectedIncome: 1000, fixedIncluded: false }];
    const preview = budgetForecast(state, "2026-12");
    expect(preview.incomeSource).toBe("plan");
    expect(preview.referenceIncome).toBe(1000);
  });

  it("utilise le revenu prévu au plan en priorité", () => {
    const state = previewState();
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2500, fixedIncluded: false }];
    const preview = budgetForecast(state, "2026-12");
    expect(preview.incomeSource).toBe("plan");
    expect(preview.referenceIncome).toBe(2500);
    expect(preview.disposable).toBe(1050);
  });

  it("reprend les revenus reçus en dernier recours", () => {
    const state = previewState();
    state.recurrences = state.recurrences.filter((item) => item.kind !== "income");
    state.transactions = [
      transaction({
        id: 10,
        date: "2026-12-10",
        kind: "income",
        amount: 1200,
        categoryId: 3,
      }),
    ];
    const preview = budgetForecast(state, "2026-12");
    expect(preview.incomeSource).toBe("actual");
    expect(preview.referenceIncome).toBe(1200);
    expect(preview.actualIncome).toBe(1200);
  });

  it("ne compte pas deux fois une échéance déjà enregistrée", () => {
    const state = previewState();
    state.transactions = [
      transaction({
        id: 10,
        date: "2026-12-05",
        label: "Loyer",
        amount: 800,
        recurrenceId: 2,
      }),
    ];
    state.recurrences = state.recurrences.map((item) =>
      item.id === 2 ? { ...item, nextDate: "2027-01-05" } : item
    );
    const preview = budgetForecast(state, "2026-12");
    const rent = preview.fixedLines.find((line) => line.recurrenceId === 2);
    expect(rent).toMatchObject({ posted: 800, planned: 0, amount: 800 });
    expect(preview.fixedTotal).toBe(950);
  });

  it("compte le crédit lié à une récurrence une seule fois", () => {
    const state = previewState();
    state.recurrences.push(
      recurrence({
        id: 6,
        label: "Échéance crédit",
        amount: 150,
        creditId: 1,
        nextDate: "2026-12-15",
      })
    );
    const preview = budgetForecast(state, "2026-12");
    expect(preview.fixedLines.filter((line) => line.creditId === 1)).toHaveLength(1);
    expect(preview.fixedTotal).toBe(950);
  });

  function budgetWithFixedCharges(fixedIncluded: boolean): AppState {
    const state = previewState();
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2500, fixedIncluded }];
    state.transactions = [
      transaction({
        id: 10,
        date: "2026-12-15",
        amount: 150,
        categoryId: 1,
        creditId: 1,
      }),
    ];
    state.budgets = [
      { month: "2026-12", categoryId: 1, amount: 1200 },
      { month: "2026-12", categoryId: 2, amount: 100 },
    ];
    return state;
  }

  it("déduit les charges fixes d’un budget hérité", () => {
    const summary = budgetSummary(budgetWithFixedCharges(true), "2026-12");
    expect(summary.legacyBudget).toBe(true);
    expect(summary.legacyAdjusted).toBe(true);
    expect(summary.fixedTotal).toBe(950);
    expect(summary.variableRecurringTotal).toBe(200);
    expect(summary.rows.find((row) => row.category.id === 1)?.budget).toBe(50);
    expect(summary.rows.find((row) => row.category.id === 2)?.budget).toBe(100);
    expect(summary.totalBudget).toBe(150);
    expect(summary.totalSpent).toBe(0);
    expect(summary.disposable).toBe(1050);
    expect(summary.margin).toBe(900);
  });

  it("ne déduit plus les charges fixes d’un budget variable", () => {
    const summary = budgetSummary(budgetWithFixedCharges(false), "2026-12");
    expect(summary.legacyBudget).toBe(false);
    expect(summary.legacyAdjusted).toBe(false);
    expect(summary.totalBudget).toBe(1300);
    expect(summary.margin).toBe(-250);
  });

  it("ne considère pas comme défini un budget absorbé par les charges fixes", () => {
    const state = previewState();
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2500, fixedIncluded: true }];
    state.transactions = [
      transaction({
        id: 10,
        date: "2026-12-15",
        amount: 150,
        categoryId: 1,
        creditId: 1,
      }),
    ];
    state.budgets = [{ month: "2026-12", categoryId: 1, amount: 950 }];
    const summary = budgetSummary(state, "2026-12");
    expect(summary.totalBudget).toBe(0);
    expect(summary.hasBudget).toBe(false);
  });

  it("exclut les charges fixes et les crédits des dépenses variables", () => {
    const state = previewState();
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2000, fixedIncluded: false }];
    state.recurrences = state.recurrences.map((item) =>
      item.id === 2 ? { ...item, nextDate: "2027-01-05" } : item
    );
    state.transactions = [
      transaction({
        id: 10,
        date: "2026-12-05",
        amount: 800,
        categoryId: 1,
        recurrenceId: 2,
      }),
      transaction({
        id: 11,
        date: "2026-12-15",
        amount: 150,
        categoryId: 1,
        creditId: 1,
      }),
      transaction({
        id: 12,
        date: "2026-12-08",
        amount: 40,
        categoryId: 2,
      }),
    ];
    const summary = budgetSummary(state, "2026-12");
    expect(summary.fixedTotal).toBe(950);
    expect(summary.totalSpent).toBe(40);
    expect(summary.rows.find((row) => row.category.id === 2)?.spent).toBe(40);
  });

  it("déduit les dépenses variables récurrentes en amont du budget variable", () => {
    const state = previewState();
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2000, fixedIncluded: false }];
    state.recurrences = state.recurrences.map((item) =>
      item.id === 3 ? { ...item, nextDate: "2027-01-06" } : item
    );
    state.transactions = [
      transaction({
        id: 20,
        date: "2026-12-06",
        label: "Courses",
        amount: 50,
        categoryId: 1,
        recurrenceId: 3,
      }),
    ];

    const summary = budgetSummary(state, "2026-12");
    expect(summary.variableRecurringTotal).toBe(50);
    expect(summary.totalSpent).toBe(0);
    expect(summary.rows.find((row) => row.category.id === 1)?.spent).toBe(0);
    expect(summary.disposable).toBe(700);
    expect(summary.margin).toBe(700);
  });

  it("calcule le solde bancaire d’avant les transactions du mois", () => {
    const state = previewState();
    state.envelopes = [];
    state.accounts = [
      {
        id: 1,
        name: "Courant 1",
        kind: "checking",
        provider: "Banque",
        balance: 100,
        initialBalance: 0,
        note: "",
      },
      {
        id: 2,
        name: "Courant 2",
        kind: "checking",
        provider: "Banque",
        balance: -400,
        initialBalance: 0,
        note: "",
      },
      {
        id: 3,
        name: "Livret",
        kind: "savings",
        provider: "Banque",
        balance: -500,
        initialBalance: 0,
        note: "",
      },
      {
        id: 4,
        name: "Espèces",
        kind: "cash",
        provider: "",
        balance: -300,
        initialBalance: 0,
        note: "",
      },
    ];
    state.transactions = [
      transaction({
        id: 30,
        date: "2026-12-01",
        amount: 50,
        categoryId: 1,
        accountId: 1,
      }),
    ];

    expect(openingBankBalance(state, "2026-12")).toBe(-250);
    expect(openingBankDeficit(state, "2026-12")).toBe(250);
  });

  it("ne déduit plus les provisions du solde bancaire au début du mois", () => {
    const state = previewState();
    state.accounts = [
      {
        id: 1,
        name: "Courant",
        kind: "checking",
        provider: "Banque",
        balance: 1000,
        initialBalance: 1000,
        note: "",
      },
    ];
    state.transactions = [];
    state.envelopes = [
      {
        id: 1,
        name: "Impôt",
        kind: "provision",
        provider: "",
        contributions: 1200,
        supports: [
          {
            id: 1,
            envelopeId: 1,
            name: "Liquidités",
            value: 1200,
            color: "#c9d8cc",
            isCash: true,
          },
        ],
      },
    ];

    expect(openingBankBalance(state, "2026-12")).toBe(1000);
    expect(openingBankDeficit(state, "2026-12")).toBe(0);
  });

  it("n’ajoute pas un solde bancaire positif au reste à vivre", () => {
    const state = previewState();
    state.accounts = [
      {
        id: 1,
        name: "Courant",
        kind: "checking",
        provider: "Banque",
        balance: 2000,
        initialBalance: 0,
        note: "",
      },
    ];

    expect(openingBankBalance(state, "2026-12")).toBe(2000);
    expect(openingBankDeficit(state, "2026-12")).toBe(0);
    const summary = budgetSummary(state, "2026-12");
    expect(summary.openingBankDeficit).toBe(0);
    expect(summary.disposable).toBe(550);
  });

  it("déduit le découvert bancaire du reste à vivre", () => {
    const state = previewState();
    state.accounts = [
      {
        id: 1,
        name: "Courant",
        kind: "checking",
        provider: "Banque",
        balance: -300,
        initialBalance: 0,
        note: "",
      },
    ];

    const forecast = budgetForecast(state, "2026-12");
    const summary = budgetSummary(state, "2026-12");
    expect(forecast.openingBankBalance).toBe(-300);
    expect(forecast.openingBankDeficit).toBe(300);
    expect(forecast.disposable).toBe(250);
    expect(summary.openingBankDeficit).toBe(300);
    expect(summary.disposable).toBe(250);
    expect(summary.goals.emergencyMonthlyExpenses).toBe(1150);
  });

  it("retire du budget variable une catégorie réservée aux remboursements de crédit", () => {
    const state = previewState();
    state.categories.push({
      id: 4,
      name: "Crédits",
      kind: "expense",
      color: "#7e7b6a",
      withholding: false,
    });
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2500, fixedIncluded: false }];
    state.transactions = [
      transaction({
        id: 10,
        date: "2026-12-15",
        amount: 150,
        categoryId: 4,
        creditId: 1,
      }),
    ];
    state.budgets = [
      { month: "2026-12", categoryId: 4, amount: 150 },
      { month: "2026-12", categoryId: 2, amount: 100 },
    ];

    expect(creditOnlyCategoryIds(state).has(4)).toBe(true);
    const summary = budgetSummary(state, "2026-12");
    expect(summary.rows.some((row) => row.category.id === 4)).toBe(false);
    expect(summary.totalBudget).toBe(100);
    expect(summary.totalSpent).toBe(0);
  });

  it("retire aussi une catégorie de crédit prévue par une récurrence", () => {
    const state = previewState();
    state.categories.push({
      id: 4,
      name: "Crédits",
      kind: "expense",
      color: "#7e7b6a",
      withholding: false,
    });
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2500, fixedIncluded: false }];
    state.recurrences.push(
      recurrence({
        id: 6,
        label: "Échéance crédit",
        amount: 150,
        categoryId: 4,
        creditId: 1,
        nextDate: "2026-12-15",
      })
    );
    state.budgets = [{ month: "2026-12", categoryId: 4, amount: 150 }];

    const summary = budgetSummary(state, "2026-12");
    expect(summary.rows.some((row) => row.category.id === 4)).toBe(false);
    expect(summary.totalBudget).toBe(0);
    expect(summary.hasBudget).toBe(false);
  });

  it("ignore le reliquat d’un budget hérité sur une catégorie de crédit", () => {
    const state = previewState();
    state.categories.push({
      id: 4,
      name: "Crédits",
      kind: "expense",
      color: "#7e7b6a",
      withholding: false,
    });
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2500, fixedIncluded: true }];
    state.transactions = [
      transaction({
        id: 10,
        date: "2026-12-15",
        amount: 150,
        categoryId: 4,
        creditId: 1,
      }),
    ];
    state.budgets = [
      { month: "2026-12", categoryId: 4, amount: 300 },
      { month: "2026-12", categoryId: 2, amount: 100 },
    ];

    const summary = budgetSummary(state, "2026-12");
    expect(summary.legacyBudget).toBe(true);
    expect(summary.rows.some((row) => row.category.id === 4)).toBe(false);
    expect(summary.totalBudget).toBe(100);
  });

  it("garde le budget variable d’une catégorie qui mélange crédit et dépenses courantes", () => {
    const state = previewState();
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2500, fixedIncluded: false }];
    state.transactions = [
      transaction({
        id: 10,
        date: "2026-12-15",
        amount: 150,
        categoryId: 1,
        creditId: 1,
      }),
      transaction({
        id: 11,
        date: "2026-12-08",
        amount: 40,
        categoryId: 1,
      }),
    ];
    state.budgets = [{ month: "2026-12", categoryId: 1, amount: 300 }];

    expect(creditOnlyCategoryIds(state).has(1)).toBe(false);
    const summary = budgetSummary(state, "2026-12");
    expect(summary.rows.find((row) => row.category.id === 1)?.budget).toBe(300);
    expect(summary.totalBudget).toBe(300);
    expect(summary.totalSpent).toBe(40);
  });

  it("déduit les prélèvements sur revenu du brut sans les budgéter", () => {
    const state = previewState();
    state.categories.push({
      id: 9,
      name: "Social contributions",
      kind: "expense",
      color: "#c06a55",
      withholding: true,
    });
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2000, fixedIncluded: false }];
    state.transactions = [
      transaction({
        id: 20,
        date: "2026-12-01",
        label: "Cotisations",
        amount: 300,
        categoryId: 9,
      }),
    ];
    state.budgets = [
      { month: "2026-12", categoryId: 9, amount: 300 },
      { month: "2026-12", categoryId: 2, amount: 100 },
    ];

    const forecast = budgetForecast(state, "2026-12");
    expect(forecast.withholdingTotal).toBe(300);
    expect(forecast.netIncome).toBe(1700);
    expect(forecast.disposable).toBe(250);
    expect(forecast.incomeLines.length).toBeGreaterThan(0);

    const summary = budgetSummary(state, "2026-12");
    expect(summary.withholdingTotal).toBe(300);
    expect(summary.withholdingRows).toMatchObject([
      { category: { id: 9 }, amount: 300, spent: 300 },
    ]);
    expect(summary.netIncome).toBe(1700);
    expect(summary.rows.some((row) => row.category.id === 9)).toBe(false);
    expect(summary.totalBudget).toBe(100);
    expect(summary.totalSpent).toBe(0);
  });

  it("anticipe le prélèvement budgété quand rien n’est encore payé", () => {
    const state = previewState();
    state.categories.push({
      id: 9,
      name: "Social contributions",
      kind: "expense",
      color: "#c06a55",
      withholding: true,
    });
    state.monthPlans = [{ month: "2027-01", expectedIncome: 2000, fixedIncluded: false }];
    state.budgets = [{ month: "2027-01", categoryId: 9, amount: 250 }];

    const forecast = budgetForecast(state, "2027-01");
    expect(forecast.withholdingTotal).toBe(250);
    expect(forecast.netIncome).toBe(1750);
    expect(forecast.disposable).toBe(250);
  });

  it("répartit l’épargne puis l’investissement avant le budget variable", () => {
    const goals = computeBudgetGoals({
      emergencyMonths: 6,
      savingsRate: 10,
      investmentRate: 20,
      netIncome: 2000,
      fixedTotal: 500,
      variableRecurringTotal: 0,
      openingBankDeficit: 0,
      provisionTotal: 100,
      variableBudget: 1000,
      emergencyBalance: 1000,
      savingsPlanned: 0,
      investmentPlanned: 0,
    });
    expect(goals.emergencyMonthlyExpenses).toBe(1500);
    expect(goals.emergencyTarget).toBe(9000);
    expect(goals.emergencyRemaining).toBe(8000);
    expect(goals.savingsMonthlyGoal).toBe(200);
    expect(goals.savingsReserved).toBe(200);
    expect(goals.investmentMonthlyGoal).toBe(400);
    expect(goals.investmentPossible).toBe(400);
    expect(goals.investmentReserved).toBe(400);
    expect(goals.disposable).toBe(800);
  });

  it("propose une recommandation et permet d’ajuster les montants du mois", () => {
    const base = {
      emergencyMonths: 6,
      savingsRate: 10,
      investmentRate: 20,
      netIncome: 2000,
      fixedTotal: 500,
      variableRecurringTotal: 0,
      openingBankDeficit: 0,
      provisionTotal: 100,
      variableBudget: 1000,
      emergencyBalance: 1000,
      savingsPlanned: 0,
      investmentPlanned: 0,
    };
    const recommended = computeBudgetGoals(base);
    expect(recommended.availableBeforeSavings).toBe(1400);
    expect(recommended.savingsMonthlyGoal).toBe(200);
    expect(recommended.investmentRecommended).toBe(400);
    expect(recommended.savingsOverridden).toBe(false);
    expect(recommended.investmentOverridden).toBe(false);

    const adjusted = computeBudgetGoals({
      ...base,
      savingsOverride: 50,
      investmentOverride: 0,
    });
    expect(adjusted.savingsTarget).toBe(50);
    expect(adjusted.savingsReserved).toBe(50);
    expect(adjusted.savingsOverridden).toBe(true);
    expect(adjusted.investmentTarget).toBe(0);
    expect(adjusted.investmentReserved).toBe(0);
    expect(adjusted.investmentOverridden).toBe(true);
    expect(adjusted.disposable).toBe(1350);
  });

  it("plafonne les montants choisis par le disponible, épargne prioritaire", () => {
    const goals = computeBudgetGoals({
      emergencyMonths: 6,
      savingsRate: 10,
      investmentRate: 20,
      netIncome: 2000,
      fixedTotal: 500,
      variableRecurringTotal: 0,
      openingBankDeficit: 0,
      provisionTotal: 100,
      variableBudget: 1000,
      emergencyBalance: 1000,
      savingsPlanned: 0,
      investmentPlanned: 0,
      savingsOverride: 2000,
      investmentOverride: 1000,
    });
    expect(goals.savingsReserved).toBe(1400);
    expect(goals.investmentAvailable).toBe(0);
    expect(goals.investmentPossible).toBe(0);
    expect(goals.investmentReserved).toBe(0);
    expect(goals.investmentShortfall).toBe(1000);
    expect(goals.disposable).toBe(0);
  });

  it("garde les virements récurrents comme minimum des montants choisis", () => {
    const goals = computeBudgetGoals({
      emergencyMonths: 6,
      savingsRate: 10,
      investmentRate: 20,
      netIncome: 2000,
      fixedTotal: 500,
      variableRecurringTotal: 0,
      openingBankDeficit: 0,
      provisionTotal: 100,
      variableBudget: 1000,
      emergencyBalance: 1000,
      savingsPlanned: 300,
      investmentPlanned: 50,
      savingsOverride: 100,
      investmentOverride: 0,
    });
    expect(goals.savingsTarget).toBe(100);
    expect(goals.savingsReserved).toBe(300);
    expect(goals.investmentReserved).toBe(50);
    expect(goals.investmentShortfall).toBe(0);
    expect(goals.disposable).toBe(1050);
  });

  it("applique les montants d’objectif enregistrés pour le mois", () => {
    const state = previewState();
    state.settings.emergencySavingsRate = 10;
    state.settings.investmentRate = 20;
    state.recurrences = state.recurrences.filter((item) => item.kind !== "transfer");
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2000, fixedIncluded: false }];
    state.budgets = [];
    state.monthGoals = [{ month: "2026-12", savings: 50, investment: 0 }];

    const summary = budgetSummary(state, "2026-12");
    expect(summary.goals.savingsOverridden).toBe(true);
    expect(summary.goals.savingsReserved).toBe(50);
    expect(summary.goals.investmentOverridden).toBe(true);
    expect(summary.goals.investmentReserved).toBe(0);
  });

  it("déduit les dépenses variables récurrentes avant les objectifs", () => {
    const goals = computeBudgetGoals({
      emergencyMonths: 6,
      savingsRate: 10,
      investmentRate: 20,
      netIncome: 2000,
      fixedTotal: 500,
      variableRecurringTotal: 200,
      openingBankDeficit: 0,
      provisionTotal: 100,
      variableBudget: 800,
      emergencyBalance: 1000,
      savingsPlanned: 0,
      investmentPlanned: 0,
    });
    expect(goals.emergencyMonthlyExpenses).toBe(1500);
    expect(goals.savingsReserved).toBe(200);
    expect(goals.investmentReserved).toBe(400);
    expect(goals.disposable).toBe(600);
  });

  it("réduit l’épargne et l’investissement disponibles du découvert bancaire", () => {
    const goals = computeBudgetGoals({
      emergencyMonths: 6,
      savingsRate: 10,
      investmentRate: 20,
      netIncome: 2000,
      fixedTotal: 500,
      variableRecurringTotal: 0,
      openingBankDeficit: 600,
      provisionTotal: 100,
      variableBudget: 800,
      emergencyBalance: 0,
      savingsPlanned: 0,
      investmentPlanned: 0,
    });
    expect(goals.emergencyMonthlyExpenses).toBe(1300);
    expect(goals.savingsReserved).toBe(200);
    expect(goals.investmentReserved).toBe(400);
    expect(goals.disposable).toBe(200);
  });

  it("arrête l’épargne de précaution une fois la cible atteinte", () => {
    const goals = computeBudgetGoals({
      emergencyMonths: 6,
      savingsRate: 10,
      investmentRate: 20,
      netIncome: 2000,
      fixedTotal: 500,
      variableRecurringTotal: 0,
      openingBankDeficit: 0,
      provisionTotal: 100,
      variableBudget: 1000,
      emergencyBalance: 9500,
      savingsPlanned: 0,
      investmentPlanned: 0,
    });
    expect(goals.emergencyReached).toBe(true);
    expect(goals.savingsMonthlyGoal).toBe(0);
    expect(goals.savingsReserved).toBe(0);
    expect(goals.investmentReserved).toBe(400);
    expect(goals.disposable).toBe(1000);
  });

  it("plafonne l’investissement par ce qui reste après l’épargne", () => {
    const goals = computeBudgetGoals({
      emergencyMonths: 6,
      savingsRate: 50,
      investmentRate: 50,
      netIncome: 1000,
      fixedTotal: 600,
      variableRecurringTotal: 0,
      openingBankDeficit: 0,
      provisionTotal: 100,
      variableBudget: 200,
      emergencyBalance: 0,
      savingsPlanned: 0,
      investmentPlanned: 0,
    });
    expect(goals.savingsReserved).toBe(300);
    expect(goals.investmentMonthlyGoal).toBe(500);
    expect(goals.investmentPossible).toBe(0);
    expect(goals.investmentReserved).toBe(0);
    expect(goals.investmentShortfall).toBe(500);
    expect(goals.disposable).toBe(0);
  });

  it("ne compte pas deux fois les virements récurrents d’épargne et d’investissement", () => {
    const state = previewState();
    state.monthPlans = [{ month: "2026-12", expectedIncome: 2000, fixedIncluded: false }];
    state.budgets = [{ month: "2026-12", categoryId: 1, amount: 300 }];
    state.settings.emergencySavingsMonths = 6;
    state.settings.emergencySavingsRate = 10;
    state.settings.investmentRate = 20;
    state.accounts.push({
      id: 2,
      name: "Livret",
      kind: "savings",
      provider: "Banque",
      balance: 1000,
      initialBalance: 1000,
      note: "",
    });
    state.recurrences.push(
      recurrence({
        id: 6,
        label: "Virement Livret",
        amount: 150,
        kind: "transfer",
        categoryId: null,
        toAccountId: 2,
        nextDate: "2026-12-12",
      })
    );

    const forecast = budgetForecast(state, "2026-12");
    expect(forecast.savingsTotal).toBe(150);
    expect(forecast.investmentTotal).toBe(200);
    expect(forecast.provisionTotal).toBe(100);
    expect(forecast.disposable).toBe(400);

    const summary = budgetSummary(state, "2026-12");
    expect(summary.goals.emergencyTarget).toBe(8700);
    expect(summary.goals.emergencyBalance).toBe(1000);
    expect(summary.goals.savingsMonthlyGoal).toBe(200);
    expect(summary.goals.savingsReserved).toBe(200);
    expect(summary.goals.savingsTopUp).toBe(50);
    expect(summary.goals.investmentReserved).toBe(400);
    expect(summary.goals.investmentTopUp).toBe(200);
    expect(summary.disposable).toBe(150);
    expect(summary.margin).toBe(-150);
  });

  it("mesure l’épargne de précaution sur les comptes d’épargne disponibles", () => {
    const state = demoState();
    state.accounts.push({
      id: 2,
      name: "Livret",
      kind: "savings",
      provider: "Banque",
      balance: 1000,
      initialBalance: 1000,
      note: "",
    });
    state.envelopes.push({
      id: 2,
      name: "Travaux",
      kind: "provision",
      provider: "",
      contributions: 200,
      supports: [
        {
          id: 2,
          envelopeId: 2,
          name: "Liquidités",
          value: 200,
          color: "#c9d8cc",
          isCash: true,
        },
      ],
    });
    expect(emergencySavingsBalance(state)).toBe(1000);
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
    expect(realiste.start).toBe(600);
  });

  it("déduit les charges fixes de l’épargne projetée", () => {
    const state = demoState();
    state.recurrences = [
      recurrence({ id: 1, label: "Loyer", amount: 300, nextDate: "2026-12-05" }),
    ];
    const summary = budgetSummary(state, "2026-12");
    expect(summary.fixedTotal).toBe(300);
    expect(summary.referenceIncome).toBe(1000);
    expect(summary.totalBudget).toBe(350);
    expect(getProjection(state, "realiste").savingsMonthly).toBe(350);
  });

  it("déduit les prélèvements sur revenu de l’épargne projetée", () => {
    const state = demoState();
    state.categories.push({
      id: 9,
      name: "Social contributions",
      kind: "expense",
      color: "#c06a55",
      withholding: true,
    });
    state.transactions.push(
      transaction({
        id: 10,
        date: "2026-12-01",
        label: "Cotisations",
        amount: 200,
        categoryId: 9,
      })
    );
    const summary = budgetSummary(state, "2026-12");
    expect(summary.netIncome).toBe(800);
    expect(getProjection(state, "realiste").savingsMonthly).toBe(450);
  });

  it("simule une projection personnalisée avec épargne, rendement et apport", () => {
    const state = demoState();
    const base = simulateProjection(state, { savingsMonthly: 300, annualReturn: 4, lumpSum: 0 });
    const boosted = simulateProjection(state, { savingsMonthly: 500, annualReturn: 6, lumpSum: 2000 });
    expect(base.series).toHaveLength(13);
    expect(boosted.final).toBeGreaterThan(base.final + 4000);
    expect(boosted.lumpSum).toBe(2000);
    expect(boosted.savingsTotal).toBe(8000);
  });
});

describe("récurrences", () => {
  it("reprend tous les champs d’une opération pour créer une récurrence", () => {
    const source = transaction({
      id: 42,
      date: "2026-12-05",
      label: "Loyer",
      amount: 840,
      categoryId: 2,
      accountId: 1,
      note: "Chaque mois",
    });
    expect(recurrencePresetFromTransaction(source)).toMatchObject({
      label: "Loyer",
      amount: 840,
      kind: "expense",
      categoryId: 2,
      accountId: 1,
      note: "Chaque mois",
      frequency: "monthly",
      nextDate: "2027-01-05",
      sourceTransactionId: 42,
      fixed: true,
    });
  });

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

  it("liste les échéances d’un mois, y compris plusieurs dans le même mois", () => {
    expect(
      recurrenceDatesInMonth(
        recurrence({ nextDate: "2026-12-06", frequency: "weekly" }),
        "2026-12"
      )
    ).toEqual(["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"]);
    expect(
      recurrenceDatesInMonth(
        recurrence({ nextDate: "2026-10-15", frequency: "monthly" }),
        "2026-12"
      )
    ).toEqual(["2026-12-15"]);
    expect(
      recurrenceDatesInMonth(
        recurrence({ nextDate: "2026-11-20", endDate: "2026-12-15" }),
        "2027-01"
      )
    ).toEqual([]);
    expect(
      recurrenceDatesInMonth(
        recurrence({ nextDate: "2026-12-01", active: false }),
        "2026-12"
      )
    ).toEqual([]);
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

describe("PEA et plus/moins-value par support", () => {
  it("calcule le PRU, la valeur actuelle et la +/- value support par support et au global", () => {
    const state = demoState();
    state.envelopes = [
      {
        id: 1,
        name: "Bourse Direct",
        kind: "pea",
        provider: "Bourse Direct",
        contributions: 21500,
        supports: [
          {
            id: 10,
            envelopeId: 1,
            name: "Amundi MSCI World",
            value: 16960,
            color: "#1e4d3b",
            isCash: false,
            symbol: "LU1681043599",
            resolvedSymbol: "CW8.PA",
            quantity: 32,
            investedAmount: 14400,
            unitPrice: 530,
            quoteCurrency: "EUR",
            quotedAt: new Date().toISOString(),
          },
          {
            id: 11,
            envelopeId: 1,
            name: "Amundi PEA Emerging",
            value: 3650,
            color: "#4e8a6a",
            isCash: false,
            symbol: "PAEEM.PA",
            resolvedSymbol: "PAEEM.PA",
            quantity: 146,
            investedAmount: 3800,
            unitPrice: 25,
            quoteCurrency: "EUR",
            quotedAt: null,
          },
          {
            id: 12,
            envelopeId: 1,
            name: "Liquidités",
            value: 1700,
            color: "#c9d8cc",
            isCash: true,
          },
        ],
      },
    ];

    const summary = peaSummary(state);
    expect(summary.supports).toHaveLength(2);
    expect(summary.supportsValue).toBe(20610);
    expect(summary.cashValue).toBe(1700);
    expect(summary.totalValue).toBe(22310);
    expect(summary.basisMode).toBe("supports");
    expect(summary.investedBasis).toBe(18200);
    expect(summary.gain).toBe(2410);
    expect(summary.gainPercent).toBeCloseTo((2410 / 18200) * 100, 5);
    expect(summary.trackedCount).toBe(2);
    expect(summary.missingCostCount).toBe(0);

    const world = summary.supports[0];
    expect(world.tickerLabel).toBe("CW8.PA");
    expect(world.pru).toBe(450);
    expect(world.gain).toBe(2560);
    expect(supportPru(world.support)).toBe(450);
    expect(supportGain(world.support)).toBe(2560);
    expect(supportGainPercent(world.support)).toBeCloseTo((2560 / 14400) * 100, 5);

    const em = summary.supports[1];
    expect(em.gain).toBe(-150);
    expect(hasStaleTrackedSupports(state)).toBe(true);
  });

  it("n’inclut pas une ligne sans montant acheté dans la plus-value partielle et bascule sur les versements si aucun achat n’est renseigné", () => {
    const state = demoState();
    state.envelopes = [
      {
        id: 1,
        name: "PEA Test",
        kind: "pea",
        provider: "",
        contributions: 5000,
        supports: [
          {
            id: 1,
            envelopeId: 1,
            name: "Ligne avec PRU",
            value: 3300,
            color: "#1e4d3b",
            isCash: false,
            investedAmount: 3000,
          },
          {
            id: 2,
            envelopeId: 1,
            name: "Ligne ancienne sans PRU",
            value: 2200,
            color: "#4e8a6a",
            isCash: false,
          },
        ],
      },
    ];

    const partial = peaSummary(state);
    expect(partial.basisMode).toBe("partial_supports");
    expect(partial.investedBasis).toBe(3000);
    expect(partial.comparedValue).toBe(3300);
    expect(partial.gain).toBe(300);
    expect(partial.missingCostCount).toBe(1);

    state.envelopes[0].supports[0].investedAmount = null;
    const legacy = peaSummary(state);
    expect(legacy.basisMode).toBe("contributions");
    expect(legacy.investedBasis).toBe(5000);
    expect(legacy.gain).toBe(500);
    expect(envelopeCostSummary(state.envelopes[0]).gain).toBe(500);
  });
});
