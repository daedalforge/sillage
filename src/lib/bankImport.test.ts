import { describe, expect, it } from "vitest";
import {
  buildImportRows,
  decodeBankFile,
  parseBankAmount,
  parseBankDate,
  parseBankExport,
  suggestImportAccountId,
  type ParsedBankTransaction,
} from "./bankImport";
import type { Transaction } from "./types";

const societeGeneraleExport = [
  '="0123400012345678";01/01/2026;31/01/2026;3;31/01/2026;1 234,56 EUR',
  "",
  "Date de l'opération;Libellé;Détail de l'écriture;Montant de l'opération;Devise",
  "19/01/2026;VIR RECU 508160;VIR RECU 1234567834S DE: M MARTIN DUPONT MOTIF: LOYER REF: 1234 ;850,00;EUR",
  "18/01/2026;COTISATION JAZZ;COTISATION JAZZ ;-8,10;EUR",
  "17/01/2026;CARTE X1234 16/01 BOULANGERIE;CARTE X1234 16/01 BOULANGERIE DU MARCHE ;-3,20;EUR",
].join("\r\n");

describe("import Société Générale", () => {
  it("lit le format CSV de l'espace particuliers", () => {
    const parsed = parseBankExport(societeGeneraleExport, "operations.csv");

    expect(parsed.format).toBe("sg-csv");
    expect(parsed.accountNumber).toBe("0123400012345678");
    expect(parsed.periodStart).toBe("2026-01-01");
    expect(parsed.periodEnd).toBe("2026-01-31");
    expect(parsed.skipped).toBe(0);
    expect(parsed.transactions).toHaveLength(3);
    expect(parsed.transactions.map((transaction) => transaction.date)).toEqual([
      "2026-01-19",
      "2026-01-18",
      "2026-01-17",
    ]);
    expect(parsed.transactions.map((transaction) => transaction.amount)).toEqual([850, -8.1, -3.2]);
    expect(parsed.transactions.map((transaction) => transaction.label)).toEqual([
      "Virement reçu de M Martin Dupont",
      "Cotisation jazz",
      "Boulangerie du marche",
    ]);
  });

  it("retire carte, date, références et préfixes de paiement des libellés", () => {
    const parsed = parseBankExport(
      [
        "Date de l'opération;Libellé;Détail de l'écriture;Montant de l'opération;Devise",
        "08/12/2026;CARTE X5811 08/12 RELAIS BATTERIE 110634204063038IOPD;;-45,17;EUR",
        "23/12/2026;CARTE X0255 23/12 CTP VALLAURIS 110635800495781IOPD;;-41,70;EUR",
        "19/12/2026;CARTE X5811 19/12 E LECLERC 110635504285045IOPD;;-78,77;EUR",
        "16/12/2026;CARTE X5811 16/12 L D A 110634601502663IOPD;;-1,70;EUR",
        "18/12/2026;CARTE X5811 17/12 PAYPAL *CARREFOUR COMMERCE ELECTRONIQUE 110635200386336IOPD;;-46,52;EUR",
        "16/12/2026;CARTE X5811 16/12 INDIGO 060603 110635103882850IOPD;;-0,70;EUR",
        "14/12/2026;PRELEVEMENT EUROPEEN 7205471636 DE: SDC LES NEREIDES 3 HI ID: FR28ZZZ815664 MOTIF: PRL. SYNDIC;;-196,41;EUR",
      ].join("\n")
    );

    expect(parsed.transactions.map((transaction) => transaction.label)).toEqual([
      "Relais batterie",
      "CTP vallauris",
      "E leclerc",
      "LDA",
      "Carrefour",
      "Indigo",
      "SDC les nereides",
    ]);
  });

  it("génère des clés stables et distinctes", () => {
    const first = parseBankExport(societeGeneraleExport);
    const second = parseBankExport(societeGeneraleExport);

    expect(first.transactions.map((transaction) => transaction.key)).toEqual(
      second.transactions.map((transaction) => transaction.key)
    );
    expect(new Set(first.transactions.map((transaction) => transaction.key)).size).toBe(3);
  });

  it("distingue deux opérations identiques le même jour", () => {
    const parsed = parseBankExport(
      [
        "Date;Libellé;Montant de l'opération;Devise",
        "01/02/2026;BOULANGERIE;-5,00;EUR",
        "01/02/2026;BOULANGERIE;-5,00;EUR",
      ].join("\n")
    );

    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0].key).not.toBe(parsed.transactions[1].key);
  });

  it("ignore les lignes non monétaires", () => {
    const parsed = parseBankExport(
      [
        "Date;Libellé;Montant de l'opération;Devise",
        "01/02/2026;BOULANGERIE;-5,00;EUR",
        "01/02/2026;PRIX EN DOLLARS;-5,00;USD",
        "01/02/2026;LIGNE VIDE;pas un montant;EUR",
        "Solde;;;;",
      ].join("\n")
    );

    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.skipped).toBe(2);
  });

  it("lit un CSV générique avec des colonnes Débit et Crédit", () => {
    const parsed = parseBankExport(
      [
        "Date;Libellé;Débit;Crédit;Devise",
        "01/02/2026;Loyer;800,00;;EUR",
        "02/02/2026;Salaire;;1 500,00;EUR",
        "03/02/2026;Ajustement;10,00;20,00;EUR",
      ].join("\n")
    );

    expect(parsed.format).toBe("csv");
    expect(parsed.transactions.map((transaction) => transaction.amount)).toEqual([-800, 1500, 10]);
    expect(parsed.transactions.map((transaction) => transaction.label)).toEqual([
      "Loyer",
      "Salaire",
      "Ajustement",
    ]);
  });

  it("lit un ancien format Société Générale avec libellé interbancaire", () => {
    const parsed = parseBankExport(
      [
        "SG VILLEFRANCHE SAONE",
        "SCI SAPA",
        "Solde au;05/04/2011",
        "Solde;2 563,11;EUR",
        "Date;Nature de l'opération;Débit;Crédit;Devise;Date de valeur;Libellé interbancaire;Commentaire",
        "01/02/2026;Paiement carte;12,50;;EUR;02/02/2026;PAIEMENT CB BOULANGERIE;CARTE X1234",
      ].join("\n")
    );

    expect(parsed.format).toBe("csv");
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0]).toMatchObject({
      date: "2026-02-01",
      label: "Boulangerie",
      amount: -12.5,
    });
  });

  it("lit un CSV séparé par des virgules avec des libellés entre guillemets", () => {
    const parsed = parseBankExport(
      [
        "Date,Description,Amount,Currency",
        '2026-02-03,"Coffee, shop",-4.50,EUR',
      ].join("\r\n")
    );

    expect(parsed.format).toBe("csv");
    expect(parsed.transactions).toEqual([
      expect.objectContaining({
        date: "2026-02-03",
        label: "Coffee, shop",
        amount: -4.5,
      }),
    ]);
  });
});

describe("lecture des montants et des dates", () => {
  it("accepte les formats français et les signes usuels", () => {
    expect(parseBankAmount("1 234,56")).toBeCloseTo(1234.56);
    expect(parseBankAmount("- 8,10")).toBeCloseTo(-8.1);
    expect(parseBankAmount("12,50-")).toBeCloseTo(-12.5);
    expect(parseBankAmount("(12,50)")).toBeCloseTo(-12.5);
    expect(parseBankAmount("−53,57")).toBeCloseTo(-53.57);
    expect(parseBankAmount("1,234.56")).toBeCloseTo(1234.56);
    expect(parseBankAmount("1.234,56")).toBeCloseTo(1234.56);
    expect(parseBankAmount("800,00 EUR")).toBeCloseTo(800);
    expect(parseBankAmount("1 234")).toBeCloseTo(1234);
    expect(parseBankAmount("0,00")).toBe(0);
    expect(parseBankAmount("pas un montant")).toBeNull();
  });

  it("accepte les dates françaises, ISO et les heures", () => {
    expect(parseBankDate("19/01/2026")).toBe("2026-01-19");
    expect(parseBankDate("1/2/26")).toBe("2026-02-01");
    expect(parseBankDate("2026-01-19")).toBe("2026-01-19");
    expect(parseBankDate("19.01.2026")).toBe("2026-01-19");
    expect(parseBankDate("19/01/2026 12:30")).toBe("2026-01-19");
    expect(parseBankDate("2026-01-19T00:00:00")).toBe("2026-01-19");
    expect(parseBankDate("31/02/2026")).toBeNull();
  });

  it("décode UTF-8 et Windows-1252", () => {
    expect(decodeBankFile(new TextEncoder().encode("Déjà"))).toBe("Déjà");
    expect(decodeBankFile(new Uint8Array([0x44, 0xe9, 0x6a, 0xe0]))).toBe("Déjà");
  });
});

describe("aperçu de l’import", () => {
  function existingTransaction(overrides: Partial<Transaction>): Transaction {
    return {
      id: 1,
      date: "2026-01-10",
      label: "Existant",
      amount: 10,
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

  function parsedRow(
    key: string,
    date: string,
    amount: number,
    label = key
  ): ParsedBankTransaction {
    return { key, date, amount, label };
  }

  it("classe les opérations nouvelles, semblables et déjà importées", () => {
    const imported = existingTransaction({
      id: 1,
      date: "2026-01-10",
      amount: 5,
      label: "Café",
      importKey: "k1",
      importSource: "Société Générale (CSV)",
    });
    const manual = existingTransaction({
      id: 2,
      date: "2026-01-11",
      amount: 800,
      label: "Loyer manuel",
    });
    const otherImported = existingTransaction({
      id: 3,
      date: "2026-01-13",
      amount: 3.2,
      label: "Ancien",
      importKey: "other",
      importSource: "Import CSV",
    });
    const rows = buildImportRows(
      [
        parsedRow("k1", "2026-01-10", -5),
        parsedRow("k2", "2026-01-11", -800),
        parsedRow("k3", "2026-01-12", 2000),
        parsedRow("k4", "2026-01-11", -800),
        parsedRow("k5", "2026-01-13", -3.2),
      ],
      1,
      [imported, manual, otherImported]
    );

    expect(rows.map((row) => row.status)).toEqual([
      "imported",
      "similar",
      "new",
      "new",
      "similar",
    ]);
    expect(rows.map((row) => row.selected)).toEqual([false, false, true, true, false]);
    expect(rows[1].similarLabel).toBe("Loyer manuel");
    expect(rows[4].similarLabel).toBe("Ancien");
  });

  it("distingue une opération déjà importée de la suivante identique", () => {
    const existing = existingTransaction({
      date: "2026-01-10",
      amount: 5,
      label: "Café",
      importKey: "k1",
      importSource: "Société Générale (CSV)",
    });
    const rows = buildImportRows(
      [parsedRow("k1", "2026-01-10", -5), parsedRow("k2", "2026-01-10", -5, "Café bis")],
      1,
      [existing]
    );

    expect(rows.map((row) => row.status)).toEqual(["imported", "new"]);
  });

  it("prend en compte les transferts entrants et sortants", () => {
    const incoming = existingTransaction({
      id: 10,
      date: "2026-01-14",
      kind: "transfer",
      amount: 100,
      accountId: 2,
      toAccountId: 1,
      label: "Virement entrant",
    });
    const outgoing = existingTransaction({
      id: 11,
      date: "2026-01-15",
      kind: "transfer",
      amount: 50,
      accountId: 1,
      toAccountId: 2,
      label: "Virement sortant",
    });
    const rows = buildImportRows(
      [parsedRow("k1", "2026-01-14", 100), parsedRow("k2", "2026-01-15", -50)],
      1,
      [incoming, outgoing]
    );

    expect(rows.map((row) => row.status)).toEqual(["similar", "similar"]);
    expect(rows[0].similarLabel).toBe("Virement entrant");
  });

  it("reconnaît la contrepartie d'un virement interne malgré un libellé différent", () => {
    const transfer = existingTransaction({
      id: 1,
      date: "2026-12-02",
      label: "Transfert mensuel aurelie",
      amount: 88.25,
      kind: "transfer",
      categoryId: null,
      accountId: 13,
      toAccountId: 7,
    });
    const rows = buildImportRows(
      [
        parsedRow(
          "k1",
          "2026-12-01",
          88.25,
          "VIR RECU 9633519768808 DE: LUCIEN VAUTHIER LUCIEN V"
        ),
      ],
      7,
      [transfer]
    );

    expect(rows[0].status).toBe("similar");
    expect(rows[0].selected).toBe(false);
    expect(rows[0].similarLabel).toBe("Transfert mensuel aurelie");
    expect(rows[0].similarDate).toBe("2026-12-02");
  });

  it("rapproche une opération d'une date proche lorsque le libellé se recoupe", () => {
    const existing = existingTransaction({
      date: "2026-12-05",
      amount: 74.92,
      label: "Apple CTLM",
    });
    const rows = buildImportRows(
      [
        parsedRow(
          "k1",
          "2026-12-07",
          -74.92,
          "CARTE X0255 05/12 CARTE X0255 05/12 CTLM APPLE COMMERCE ELECTRONIQUE"
        ),
      ],
      1,
      [existing]
    );

    expect(rows[0].status).toBe("similar");
    expect(rows[0].selected).toBe(false);
    expect(rows[0].similarLabel).toBe("Apple CTLM");
    expect(rows[0].similarDate).toBe("2026-12-05");
  });

  it("reprend le libellé et la catégorie des opérations déjà enregistrées", () => {
    const existing = [
      existingTransaction({
        id: 1,
        date: "2026-11-03",
        label: "Leclerc",
        amount: 73.16,
        categoryId: 20,
      }),
      existingTransaction({
        id: 2,
        date: "2026-11-02",
        label: "Boulanger",
        amount: 13.77,
        categoryId: 17,
      }),
      existingTransaction({
        id: 3,
        date: "2026-11-05",
        label: "Carrefour",
        amount: 52.41,
        categoryId: 20,
      }),
      existingTransaction({
        id: 4,
        date: "2026-11-06",
        label: "Cafe k",
        amount: 16.1,
        categoryId: 17,
      }),
      existingTransaction({
        id: 5,
        date: "2026-11-07",
        label: "ddfip",
        amount: 1307.12,
        kind: "income",
        categoryId: 24,
      }),
    ];
    const rows = buildImportRows(
      [
        parsedRow(
          "k1",
          "2026-12-10",
          -195.98,
          "CARTE X5811 10/12 E LECLERC 110634501323564IOPD"
        ),
        parsedRow("k2", "2026-12-11", -169.34, "CARTE X5811 13/12 BOULANGER 110634807049952IOPD"),
        parsedRow(
          "k3",
          "2026-12-12",
          -8.79,
          "CARTE X0255 12/12 CARREFOUR ANTIB 110634804934637IOPD"
        ),
        parsedRow("k4", "2026-12-13", -12.1, "CARTE X0255 10/12 CAFE DES POTIERS 110634501697365IOPD"),
        parsedRow("k5", "2026-12-14", -5, "CARTE X0255 13/12 INCONNU 110634804934638IOPD"),
        parsedRow(
          "k6",
          "2026-12-22",
          1038.25,
          "VIR RECU 8282674162S DE: DDFIP ALPES MARITIMES MOTIF: REMUNERATION DU 12/2026"
        ),
      ],
      1,
      existing,
      { expenseCategoryId: 18, incomeCategoryId: 14 }
    );

    expect(rows.map((row) => row.label)).toEqual([
      "Leclerc",
      "Boulanger",
      "Carrefour",
      "Cafe des potiers",
      "Inconnu",
      "ddfip",
    ]);
    expect(rows.map((row) => row.categoryId)).toEqual([20, 17, 20, 17, 18, 24]);
    expect(rows.map((row) => row.categorySource)).toEqual([
      "history",
      "history",
      "history",
      "history",
      "default",
      "history",
    ]);
  });

  it("ne confond pas un montant identique avec un autre commerçant ou un autre mois", () => {
    const otherShop = existingTransaction({
      date: "2026-12-02",
      amount: 16.99,
      label: "Apple music",
    });
    const previousMonth = existingTransaction({
      id: 2,
      date: "2026-11-05",
      amount: 7.99,
      label: "Netflix",
    });
    const rows = buildImportRows(
      [
        parsedRow("k1", "2026-11-30", -16.99, "CARTE X0255 28/11 OUEST HARMONIE"),
        parsedRow("k2", "2026-12-05", -7.99, "CARTE X0255 04/12 NETFLIX"),
      ],
      1,
      [otherShop, previousMonth]
    );

    expect(rows.map((row) => row.status)).toEqual(["new", "new"]);
  });

  it("reconnaît un salaire net déjà éclaté en plusieurs opérations", () => {
    const gross = existingTransaction({
      id: 1,
      date: "2026-12-01",
      amount: 4637.5,
      kind: "income",
      label: "saas-office",
    });
    const retention = existingTransaction({
      id: 2,
      date: "2026-12-01",
      amount: 1011.21,
      label: "saas-office",
    });
    const savings = existingTransaction({
      id: 3,
      date: "2026-12-01",
      amount: 258.59,
      kind: "transfer",
      accountId: 1,
      toAccountId: 2,
      label: "saas-office",
    });
    const rows = buildImportRows(
      [
        parsedRow(
          "k1",
          "2026-12-24",
          3367.7,
          "VIR RECU 848396 VIR RECU 8483968142S DE: SAAS OFFICE MOTIF: Virement SAAS OFFICE"
        ),
      ],
      1,
      [gross, retention, savings]
    );

    expect(rows[0].status).toBe("similar");
    expect(rows[0].similarLabel).toBe("saas-office");
    expect(rows[0].similarDate).toBe("2026-12-01");
  });

  it("reconnaît plusieurs lignes déjà regroupées en une seule opération", () => {
    const combined = existingTransaction({
      date: "2026-12-03",
      amount: 61.8,
      label: "Boulangerie bm",
    });
    const rows = buildImportRows(
      [
        parsedRow("k1", "2026-11-30", -54, "CARTE X5811 28/11 CARTE X5811 28/11 BOULANGERIE BM"),
        parsedRow("k2", "2026-11-30", -7.8, "CARTE X0255 29/11 CARTE X0255 29/11 BOULANGERIE BM"),
      ],
      1,
      [combined]
    );

    expect(rows.map((row) => row.status)).toEqual(["similar", "similar"]);
    expect(rows.map((row) => row.similarLabel)).toEqual(["Boulangerie bm", "Boulangerie bm"]);
  });

  it("propose le compte qui contient déjà les opérations du relevé", () => {
    const existing = existingTransaction({
      date: "2026-12-05",
      amount: 74.92,
      label: "Apple CTLM",
      accountId: 2,
    });
    const transactions = [
      parsedRow("k1", "2026-12-07", -74.92, "CARTE X0255 05/12 CTLM APPLE"),
    ];

    expect(suggestImportAccountId(transactions, [{ id: 1 }, { id: 2 }], [existing])).toBe(2);
    expect(
      suggestImportAccountId(
        [parsedRow("k2", "2026-12-07", -12, "CARTE X0255 INCONNU")],
        [{ id: 1 }, { id: 2 }],
        [existing]
      )
    ).toBeNull();
  });
});
