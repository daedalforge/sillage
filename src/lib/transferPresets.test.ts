import { describe, expect, it } from "vitest";
import { emptyShoppingState } from "./shopping";
import {
  BUILTIN_TRANSFER_PRESETS,
  allTransferPresets,
  computeAccountAutoForecast,
  createCustomTransferPreset,
} from "./transferPresets";
import type { Account, AppState, Recurrence, Transaction } from "./types";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 2,
    name: "Perso",
    kind: "checking",
    provider: "",
    balance: 100,
    initialBalance: 0,
    note: "",
    ...overrides,
  };
}

function makeRecurrence(overrides: Partial<Recurrence> = {}): Recurrence {
  return {
    id: 1,
    label: "Forfait mobile",
    amount: 20,
    kind: "expense",
    categoryId: null,
    accountId: 2,
    toAccountId: null,
    toEnvelopeId: null,
    creditId: null,
    note: "",
    frequency: "monthly",
    nextDate: "2027-01-10",
    endDate: null,
    active: true,
    fixed: true,
    ...overrides,
  };
}

function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 1,
    date: "2027-01-02",
    label: "Opération manuelle",
    amount: 50,
    kind: "expense",
    categoryId: null,
    accountId: 2,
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

function makeState(overrides: Partial<AppState> = {}): AppState {
  const account = makeAccount();
  return {
    currentMonth: "2027-01",
    today: "2027-01-01",
    categories: [],
    accounts: [account],
    credits: [],
    envelopes: [],
    transactions: [],
    recurrences: [],
    budgets: [],
    monthPlans: [],
    monthGoals: [],
    snapshots: [],
    shopping: emptyShoppingState(),
    nutrition: [],
    settings: {
      demo: false,
      profileName: "Test",
      defaultAccountId: 1,
      emergencySavingsMonths: 6,
      emergencySavingsRate: 2,
      investmentRate: 5,
    },
    databasePath: "/tmp/sillage.db",
    backupDirectory: "/tmp/backups",
    ...overrides,
  };
}

describe("transferPresets", () => {
  it("calcule le virement nécessaire pour finir le mois à 10 € avec prélèvements automatiques", () => {
    const account = makeAccount({ id: 2, balance: 100 });
    const state = makeState({
      accounts: [account],
      recurrences: [
        makeRecurrence({ id: 1, label: "Mobile", amount: 20, nextDate: "2027-01-05" }),
        makeRecurrence({ id: 2, label: "Assurance", amount: 150, nextDate: "2027-01-15" }),
      ],
    });

    const forecast = computeAccountAutoForecast(state, account, {
      targetBalance: 10,
      includeIncomes: true,
      includeYearly: true,
    });

    expect(forecast.currentBalance).toBe(100);
    expect(forecast.expensesTotal).toBe(170);
    expect(forecast.projectedBalance).toBe(-70);
    expect(forecast.recommendedTransfer).toBe(80);
  });

  it("retourne 0 € si le solde projeté dépasse déjà l'objectif", () => {
    const account = makeAccount({ id: 2, balance: 200 });
    const state = makeState({
      accounts: [account],
      recurrences: [makeRecurrence({ id: 1, amount: 40, nextDate: "2027-01-10" })],
    });

    const forecast = computeAccountAutoForecast(state, account, {
      targetBalance: 10,
      includeIncomes: true,
      includeYearly: true,
    });

    expect(forecast.projectedBalance).toBe(160);
    expect(forecast.recommendedTransfer).toBe(0);
  });

  it("gère l'inclusion/exclusion des revenus automatiques et des récurrences annuelles", () => {
    const account = makeAccount({ id: 2, balance: 50 });
    const state = makeState({
      accounts: [account],
      recurrences: [
        makeRecurrence({ id: 1, label: "Charge mensuelle", amount: 100, kind: "expense", frequency: "monthly", nextDate: "2027-01-10" }),
        makeRecurrence({ id: 2, label: "Remboursement", amount: 30, kind: "income", frequency: "monthly", nextDate: "2027-01-20" }),
        makeRecurrence({ id: 3, label: "Cloud annuel", amount: 60, kind: "expense", frequency: "yearly", nextDate: "2027-01-25" }),
      ],
    });

    const withAll = computeAccountAutoForecast(state, account, {
      targetBalance: 10,
      includeIncomes: true,
      includeYearly: true,
    });
    expect(withAll.expensesTotal).toBe(160);
    expect(withAll.incomesTotal).toBe(30);
    expect(withAll.recommendedTransfer).toBe(90);

    const withoutIncomesAndYearly = computeAccountAutoForecast(state, account, {
      targetBalance: 10,
      includeIncomes: false,
      includeYearly: false,
    });
    expect(withoutIncomesAndYearly.expensesTotal).toBe(100);
    expect(withoutIncomesAndYearly.incomesTotal).toBe(0);
    expect(withoutIncomesAndYearly.rawIncomesTotal).toBe(30);
    expect(withoutIncomesAndYearly.recommendedTransfer).toBe(60);
  });

  it("inclut les opérations déjà prévues à une date future dans le mois et évite les doublons", () => {
    const account = makeAccount({ id: 2, balance: 150 });
    const state = makeState({
      today: "2027-01-06",
      accounts: [account],
      transactions: [
        // Opération déjà prévue pour le mois (future) : exclue de accountCurrentBalance, donc incluse dans le pré-calcul
        makeTransaction({ id: 10, date: "2027-01-18", label: "Achat prévu", amount: 50, kind: "expense", accountId: 2, recurrenceId: null }),
        // Échéance déjà enregistrée pour la récurrence #1 (passée <= today) : déjà dans le solde actuel
        makeTransaction({ id: 11, date: "2027-01-05", amount: 25, kind: "expense", accountId: 2, recurrenceId: 1 }),
        // Échéance récurrente déjà saisie à une date future : comptée une seule fois via la transaction
        makeTransaction({ id: 12, date: "2027-01-20", label: "Loyer", amount: 30, kind: "expense", accountId: 2, recurrenceId: 4 }),
      ],
      recurrences: [
        makeRecurrence({ id: 1, label: "Déjà passée", amount: 25, nextDate: "2027-01-05", active: true }),
        makeRecurrence({ id: 2, label: "À venir", amount: 80, nextDate: "2027-01-12", active: true }),
        makeRecurrence({ id: 3, label: "En pause", amount: 999, nextDate: "2027-01-15", active: false }),
        makeRecurrence({ id: 4, label: "Loyer", amount: 30, nextDate: "2027-01-20", active: true }),
      ],
    });

    const forecast = computeAccountAutoForecast(state, account, {
      targetBalance: 10,
      includeIncomes: true,
      includeYearly: true,
    });

    // Solde actuel = 150 - (-50 future) - (-30 future) = 230
    expect(forecast.currentBalance).toBe(230);
    // Sorties = 80 (récurrence #2) + 50 (prévue #10) + 30 (prévue #12, pas doublée avec récurrence #4) = 160
    expect(forecast.expensesTotal).toBe(160);
    expect(forecast.projectedBalance).toBe(70);
    expect(forecast.recommendedTransfer).toBe(0);
    expect(forecast.items.find((i) => i.recurrenceId === 1 && i.source === "recurrence")?.alreadyPosted).toBe(true);
    expect(forecast.items.find((i) => i.recurrenceId === 4 && i.source === "recurrence")?.alreadyPosted).toBe(true);
    expect(forecast.items.find((i) => i.transactionId === 10)?.source).toBe("planned");
  });

  it("prend en compte les virements récurrents sortants et entrants", () => {
    const account = makeAccount({ id: 2, balance: 100 });
    const state = makeState({
      accounts: [account],
      recurrences: [
        makeRecurrence({
          id: 1,
          label: "Épargne mensuelle",
          amount: 120,
          kind: "transfer",
          accountId: 2,
          toAccountId: 3,
          nextDate: "2027-01-10",
        }),
        makeRecurrence({
          id: 2,
          label: "Virement reçu",
          amount: 40,
          kind: "transfer",
          accountId: 1,
          toAccountId: 2,
          nextDate: "2027-01-08",
        }),
      ],
    });

    const forecast = computeAccountAutoForecast(state, account, {
      targetBalance: 10,
      includeIncomes: true,
      includeYearly: true,
    });

    expect(forecast.expensesTotal).toBe(120);
    expect(forecast.incomesTotal).toBe(40);
    expect(forecast.projectedBalance).toBe(20);
    expect(forecast.recommendedTransfer).toBe(0);
  });

  it("crée et combine les pré-réglages personnalisés avec les intégrés", () => {
    const custom = createCustomTransferPreset({
      name: "  Coussin 50 €  ",
      targetBalance: 50.126,
      includeIncomes: false,
      includeYearly: true,
    });

    expect(custom.name).toBe("Coussin 50 €");
    expect(custom.targetBalance).toBe(50.13);
    expect(custom.builtIn).toBe(false);

    const list = allTransferPresets([custom]);
    expect(list.length).toBe(BUILTIN_TRANSFER_PRESETS.length + 1);
    expect(list[0].id).toBe("free");
    expect(list[1].id).toBe("end-10");
    expect(list[2].id).toBe(custom.id);
  });
});
