(() => {
  "use strict";

  const NBSP = "\u00A0";
  const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dayMonth = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short" });
  const monthNames = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

  const VIEW_META = {
    dashboard: {
      title: "Vue d’ensemble",
      subtitle: "Le mois en cours et le patrimoine, sans détour.",
      month: true,
    },
    budgets: {
      title: "Budgets",
      subtitle: "Ce que vous avez prévu, ce qu’il reste, ce qui dépasse.",
      month: true,
    },
    projection: {
      title: "Projection",
      subtitle: "Votre trajectoire à 12 mois, avec des hypothèses claires.",
      month: false,
    },
    operations: {
      title: "Opérations",
      subtitle: "Tous les mouvements, filtrables et classés.",
      month: true,
    },
    comptes: {
      title: "Comptes",
      subtitle: "Vos comptes et vos biens, avec leur dernière valeur.",
      month: false,
    },
    patrimoine: {
      title: "Patrimoine",
      subtitle: "Ce que vous possédez, ce que vous devez, ce qui reste.",
      month: false,
    },
    investissements: {
      title: "Investissements",
      subtitle: "PEA, assurance vie, versements et supports.",
      month: false,
    },
    credits: {
      title: "Crédits",
      subtitle: "Capital restant dû, mensualités et dates de fin.",
      month: false,
    },
    categories: {
      title: "Catégories",
      subtitle: "Les dépenses et les revenus, rangés à votre façon.",
      month: false,
    },
  };

  const CATEGORY_META = {
    Logement: { kind: "expense", color: "#a4713e" },
    Alimentation: { kind: "expense", color: "#5f8c53" },
    Transport: { kind: "expense", color: "#4b7c9b" },
    Loisirs: { kind: "expense", color: "#a25e85" },
    Santé: { kind: "expense", color: "#5a927d" },
    Abonnements: { kind: "expense", color: "#7f6b9e" },
    Shopping: { kind: "expense", color: "#c06a55" },
    Crédits: { kind: "expense", color: "#7e7b6a" },
    Divers: { kind: "expense", color: "#7d8b82" },
    Salaire: { kind: "income", color: "#27745a" },
    Freelance: { kind: "income", color: "#3e8b66" },
    Remboursements: { kind: "income", color: "#6b9b8a" },
    Dividendes: { kind: "income", color: "#b69043" },
    "Autres revenus": { kind: "income", color: "#8a8d7a" },
    Transfert: { kind: "transfer", color: "#4b7c9b" },
  };

  const EXPENSE_CATEGORIES = ["Logement", "Alimentation", "Transport", "Loisirs", "Santé", "Abonnements", "Shopping", "Crédits", "Divers"];
  const INCOME_CATEGORIES = ["Salaire", "Freelance", "Remboursements", "Dividendes", "Autres revenus"];
  const ACCOUNT_NAMES = ["Compte courant", "Livret A", "LDDS", "PEA", "Assurance vie", "Espèces", "Voiture"];

  const BUDGETS = [
    { category: "Logement", budget: 920 },
    { category: "Alimentation", budget: 460 },
    { category: "Transport", budget: 200 },
    { category: "Loisirs", budget: 200 },
    { category: "Santé", budget: 90 },
    { category: "Abonnements", budget: 80 },
    { category: "Shopping", budget: 160 },
    { category: "Crédits", budget: 355 },
    { category: "Divers", budget: 255 },
  ];

  const OPERATIONS = [
    { date: "2026-12-27", label: "Boulangerie Landemaine", category: "Alimentation", account: "Compte courant", amount: -7.5 },
    { date: "2026-12-27", label: "Concert — Salle Rameau", category: "Loisirs", account: "Compte courant", amount: -49.5 },
    { date: "2026-12-26", label: "Carrefour Market", category: "Alimentation", account: "Compte courant", amount: -64.3 },
    { date: "2026-12-24", label: "SNCF Connect", category: "Transport", account: "Compte courant", amount: -78 },
    { date: "2026-12-23", label: "Netflix", category: "Abonnements", account: "Compte courant", amount: -14.49, recurring: true },
    { date: "2026-12-22", label: "Salaire — Atelier Nord", category: "Salaire", account: "Compte courant", amount: 2900, recurring: true, type: "income" },
    { date: "2026-12-22", label: "Cinéma Le Zola", category: "Loisirs", account: "Compte courant", amount: -12.5 },
    { date: "2026-12-21", label: "Mission freelance", category: "Freelance", account: "Compte courant", amount: 320, type: "income" },
    { date: "2026-12-20", label: "Le Comptoir", category: "Loisirs", account: "Compte courant", amount: -62 },
    { date: "2026-12-20", label: "Marché de Noël", category: "Alimentation", account: "Compte courant", amount: -42.8 },
    { date: "2026-12-19", label: "Pharmacie du Canal", category: "Santé", account: "Compte courant", amount: -24.5 },
    { date: "2026-12-18", label: "Darty — casque audio", category: "Shopping", account: "Compte courant", amount: -108 },
    { date: "2026-12-17", label: "TotalEnergies", category: "Transport", account: "Compte courant", amount: -62 },
    { date: "2026-12-16", label: "Don association", category: "Divers", account: "Compte courant", amount: -26 },
    { date: "2026-12-14", label: "E.Leclerc", category: "Alimentation", account: "Compte courant", amount: -54.2 },
    { date: "2026-12-13", label: "Restaurant Le Grand Cerf", category: "Loisirs", account: "Compte courant", amount: -96 },
    { date: "2026-12-12", label: "Virement vers Livret A", category: "Transfert", account: "Compte courant", toAccount: "Livret A", amount: -300, type: "transfer" },
    { date: "2026-12-11", label: "Le Petit Casino", category: "Alimentation", account: "Compte courant", amount: -23.7 },
    { date: "2026-12-10", label: "Prêt personnel", category: "Crédits", account: "Compte courant", amount: -104, recurring: true },
    { date: "2026-12-09", label: "Frais bancaires", category: "Divers", account: "Compte courant", amount: -12 },
    { date: "2026-12-08", label: "Crédit ordinateur", category: "Crédits", account: "Compte courant", amount: -39, recurring: true },
    { date: "2026-12-08", label: "Boulangerie Landemaine", category: "Alimentation", account: "Compte courant", amount: -5.2 },
    { date: "2026-12-08", label: "Virement vers Assurance vie", category: "Transfert", account: "Compte courant", toAccount: "Assurance vie", amount: -150, type: "transfer" },
    { date: "2026-12-06", label: "Ticket TCL", category: "Transport", account: "Compte courant", amount: -8 },
    { date: "2026-12-05", label: "Crédit auto", category: "Crédits", account: "Compte courant", amount: -212, recurring: true },
    { date: "2026-12-05", label: "Virement vers PEA", category: "Transfert", account: "Compte courant", toAccount: "PEA", amount: -300, type: "transfer" },
    { date: "2026-12-04", label: "Free — box et mobile", category: "Abonnements", account: "Compte courant", amount: -39.99, recurring: true },
    { date: "2026-12-03", label: "EDF — électricité", category: "Logement", account: "Compte courant", amount: -80, recurring: true },
    { date: "2026-12-03", label: "Carrefour Market", category: "Alimentation", account: "Compte courant", amount: -71.3 },
    { date: "2026-12-03", label: "Doctolib — consultation", category: "Santé", account: "Compte courant", amount: -31.5 },
    { date: "2026-12-03", label: "Service presse", category: "Abonnements", account: "Compte courant", amount: -9.5, recurring: true },
    { date: "2026-12-02", label: "Spotify", category: "Abonnements", account: "Compte courant", amount: -11.99, recurring: true },
    { date: "2026-12-02", label: "iCloud+", category: "Abonnements", account: "Compte courant", amount: -2.99, recurring: true },
    { date: "2026-12-01", label: "Loyer", category: "Logement", account: "Compte courant", amount: -840, recurring: true },
    { date: "2026-12-01", label: "Courses hebdo", category: "Alimentation", account: "Compte courant", amount: -97 },
  ];

  const SORTED_OPERATIONS = OPERATIONS
    .map((operation, index) => ({ ...operation, index }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.index - b.index);

  const NET_WORTH_SERIES = [40820, 41640, 42320, 43180, 43960, 44780, 45600, 46280, 47190, 48020, 50136, 51420];

  const PROJECTION_SCENARIOS = {
    prudent: {
      label: "Prudent",
      final: 60950,
      percent: 18.5,
      savingsMonthly: 400,
      rate: 2.0,
      savingsTotal: 4800,
      debt: 3950,
      gain: 780,
    },
    realiste: {
      label: "Réaliste",
      final: 62960,
      percent: 22.4,
      savingsMonthly: 500,
      rate: 4.0,
      savingsTotal: 6000,
      debt: 3950,
      gain: 1590,
    },
    volontariste: {
      label: "Volontariste",
      final: 65600,
      percent: 27.6,
      savingsMonthly: 650,
      rate: 6.0,
      savingsTotal: 7800,
      debt: 3950,
      gain: 2430,
    },
  };

  const state = {
    view: null,
    scenario: "realiste",
    search: "",
    account: "",
    category: "",
    showAll: false,
  };

  const toast = document.getElementById("toast");
  let toastTimer = null;
  let chartResizeTimer = null;

  function money(value, decimals = 0) {
    const amount = Math.abs(Number(value) || 0);
    const formatted = decimals === 0 ? nf0.format(amount) : decimals === 1 ? nf1.format(amount) : nf2.format(amount);
    return `${formatted}${NBSP}€`;
  }

  function signedMoney(value, decimals = 2) {
    const amount = Number(value) || 0;
    if (amount === 0) return money(0, decimals);
    const sign = amount > 0 ? "+" : "−";
    return `${sign}${money(amount, decimals)}`;
  }

  function percent(value, decimals = 1) {
    const formatted = decimals === 0 ? nf0.format(value) : nf1.format(value);
    return `${formatted}${NBSP}%`;
  }

  function plural(count, singular, pluralForm) {
    return count > 1 ? pluralForm : singular;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function normalize(value) {
    return String(value)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function formatDay(dateString) {
    return dayMonth.format(new Date(`${dateString}T12:00:00`));
  }

  function typeOf(operation) {
    if (operation.type) return operation.type;
    return operation.amount < 0 ? "expense" : "income";
  }

  function operationAccountLabel(operation) {
    return operation.type === "transfer" && operation.toAccount
      ? `${operation.account} → ${operation.toAccount}`
      : operation.account;
  }

  function createIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 3300);
  }

  function entryFor(operation) {
    const kind = typeOf(operation);
    const amountClass = kind === "income" ? " amount--income" : kind === "transfer" ? " amount--transfer" : "";
    const category = CATEGORY_META[operation.category] || { color: "#7d8b82" };
    const recurring = operation.recurring
      ? `<span class="recurring-mark" title="Opération récurrente"><i data-lucide="repeat-2" aria-hidden="true"></i><span class="sr-only">Opération récurrente</span></span>`
      : "";
    return {
      category,
      amountMarkup: `<span class="amount${amountClass}">${signedMoney(operation.amount, 2)}</span>`,
      labelMarkup: `<span class="op-label">${escapeHtml(operation.label)}${recurring}</span>`,
    };
  }

  function renderRecentOperations() {
    const body = document.querySelector("[data-recent-operations]");
    if (!body) return;
    body.innerHTML = SORTED_OPERATIONS.slice(0, 6).map((operation) => {
      const entry = entryFor(operation);
      return `
        <tr>
          <td class="op-date">${escapeHtml(formatDay(operation.date))}</td>
          <td>${entry.labelMarkup}</td>
          <td><span class="category-chip"><i class="cat-dot" style="--cat:${entry.category.color}"></i>${escapeHtml(operation.category)}</span></td>
          <td class="num">${entry.amountMarkup}</td>
        </tr>`;
    }).join("");
    createIcons();
  }

  function filteredOperations() {
    const search = normalize(state.search.trim());
    return SORTED_OPERATIONS.filter((operation) => {
      if (state.account && operation.account !== state.account && operation.toAccount !== state.account) return false;
      if (state.category && operation.category !== state.category) return false;
      if (!search) return true;
      const haystack = normalize([operation.label, operation.category, operation.account, operation.toAccount || ""].join(" "));
      return haystack.includes(search);
    });
  }

  function renderOperations() {
    const body = document.getElementById("operations-body");
    const countNode = document.getElementById("operations-count");
    const empty = document.getElementById("operations-empty");
    const more = document.getElementById("operations-more");
    const tableWrap = document.querySelector(".operations-panel .table-wrap");
    if (!body) return;

    const filtered = filteredOperations();
    const limit = 14;
    const visible = state.showAll ? filtered : filtered.slice(0, limit);

    body.innerHTML = visible.map((operation) => {
      const entry = entryFor(operation);
      return `
        <tr>
          <td class="op-date">${escapeHtml(formatDay(operation.date))}</td>
          <td>${entry.labelMarkup}</td>
          <td><span class="category-chip"><i class="cat-dot" style="--cat:${entry.category.color}"></i>${escapeHtml(operation.category)}</span></td>
          <td class="op-account">${escapeHtml(operationAccountLabel(operation))}</td>
          <td class="num">${entry.amountMarkup}</td>
        </tr>`;
    }).join("");

    if (countNode) {
      countNode.textContent = filtered.length === 0
        ? "Aucune opération"
        : `${filtered.length} ${plural(filtered.length, "opération", "opérations")}`;
    }
    if (empty) empty.hidden = filtered.length !== 0;
    if (tableWrap) tableWrap.hidden = filtered.length === 0;
    if (more) {
      more.hidden = filtered.length <= limit || state.showAll;
      more.textContent = `Afficher plus d’opérations`;
    }
    createIcons();
  }

  function fillFilterSelect(select, values) {
    if (!select) return;
    for (const value of values) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.append(option);
    }
  }

  function setupOperationFilters() {
    fillFilterSelect(document.getElementById("account-filter"), ACCOUNT_NAMES);
    fillFilterSelect(document.getElementById("category-filter"), [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, "Transfert"]);

    const search = document.getElementById("operation-search");
    const account = document.getElementById("account-filter");
    const category = document.getElementById("category-filter");
    const more = document.getElementById("operations-more");

    search?.addEventListener("input", () => {
      state.search = search.value;
      state.showAll = false;
      renderOperations();
    });
    account?.addEventListener("change", () => {
      state.account = account.value;
      state.showAll = false;
      renderOperations();
    });
    category?.addEventListener("change", () => {
      state.category = category.value;
      state.showAll = false;
      renderOperations();
    });
    more?.addEventListener("click", () => {
      state.showAll = true;
      renderOperations();
    });
  }

  function spentByCategory() {
    return SORTED_OPERATIONS.reduce((totals, operation) => {
      if (typeOf(operation) === "expense") {
        totals[operation.category] = (totals[operation.category] || 0) + Math.abs(operation.amount);
      }
      return totals;
    }, {});
  }

  function operationsForCategory(category, kind) {
    return SORTED_OPERATIONS.filter((operation) => operation.category === category && typeOf(operation) === kind);
  }

  function renderBudgetList() {
    const container = document.querySelector("[data-budget-list]");
    if (!container) return;
    const totals = spentByCategory();

    container.innerHTML = BUDGETS.map(({ category, budget }) => {
      const spent = totals[category] || 0;
      const remaining = budget - spent;
      const isOver = remaining < -0.005;
      const progress = budget > 0 ? Math.min(100, (spent / budget) * 100) : 0;
      const color = CATEGORY_META[category]?.color || "#7d8b82";
      const remainingText = isOver ? `−${money(remaining)}` : money(remaining);
      return `
        <div class="budget-item${isOver ? " is-over" : ""}">
          <div class="budget-item-main">
            <span class="category-inline"><i class="cat-dot" style="--cat:${color}"></i>${escapeHtml(category)}</span>
          </div>
          <div class="budget-item-spent">${money(spent)} <span>/ ${money(budget)}</span></div>
          <div class="budget-item-left">${remainingText}</div>
          <button class="icon-button icon-button--tiny" type="button" aria-label="Ajuster le budget de ${escapeHtml(category.toLowerCase())}" data-toast="Maquette : l’ajustement du budget de ${escapeHtml(category.toLowerCase())} sera connecté au développement."><i data-lucide="pencil" aria-hidden="true"></i></button>
          <div class="budget-item-bar"><div class="meter meter--thin" aria-hidden="true"><span class="${isOver ? "is-over" : ""}" style="width:${progress}%"></span></div></div>
        </div>`;
    }).join("");
    createIcons();
  }

  function renderCategoryList(kind) {
    const container = document.querySelector(`[data-category-list="${kind}"]`);
    if (!container) return;
    const categories = kind === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
    const rows = categories.map((category) => {
      const color = CATEGORY_META[category]?.color || "#7d8b82";
      const operations = operationsForCategory(category, kind);
      const count = operations.length;
      const sum = operations.reduce((total, operation) => total + operation.amount, 0);
      const countText = count === 0
        ? "Aucune opération en décembre"
        : `${count} ${plural(count, "opération", "opérations")} en décembre`;
      const budget = BUDGETS.find((item) => item.category === category)?.budget;
      const figure = kind === "expense" ? money(budget || 0) : money(sum);
      const figureLabel = kind === "expense" ? "budget mensuel" : "reçus ce mois-ci";
      return `
        <div class="category-row">
          <i class="cat-dot" style="--cat:${color}"></i>
          <div class="category-main"><strong>${escapeHtml(category)}</strong><span>${escapeHtml(countText)}</span></div>
          <div class="category-figure"><strong>${figure}</strong><span>${figureLabel}</span></div>
          <button class="icon-button icon-button--tiny" type="button" aria-label="Modifier la catégorie ${escapeHtml(category.toLowerCase())}" data-toast="Maquette : la modification de la catégorie ${escapeHtml(category.toLowerCase())} sera connectée au développement."><i data-lucide="pencil" aria-hidden="true"></i></button>
        </div>`;
    }).join("");
    container.innerHTML = rows;
    createIcons();
  }

  function renderCategoryCounts() {
    const expenseCount = document.querySelector("[data-expense-count]");
    const incomeCount = document.querySelector("[data-income-count]");
    if (expenseCount) expenseCount.textContent = String(EXPENSE_CATEGORIES.length);
    if (incomeCount) incomeCount.textContent = String(INCOME_CATEGORIES.length);
  }

  /* Charts */

  function formatAxisTick(value) {
    if (value === 0) return "0 €";
    if (Math.abs(value) >= 1000) {
      const thousands = value / 1000;
      return `${Number.isInteger(thousands) ? thousands : nf1.format(thousands)} k€`;
    }
    return money(value);
  }

  function smoothPath(points) {
    const count = points.length;
    if (count === 0) return "";
    const fixed = (value) => (Math.round(value * 100) / 100).toString();
    if (count === 1) return `M ${fixed(points[0].x)} ${fixed(points[0].y)}`;

    const dx = [];
    const slopes = [];
    for (let i = 0; i < count - 1; i += 1) {
      dx[i] = points[i + 1].x - points[i].x;
      slopes[i] = (points[i + 1].y - points[i].y) / dx[i];
    }

    const tangents = new Array(count);
    tangents[0] = slopes[0];
    tangents[count - 1] = slopes[count - 2];
    for (let i = 1; i < count - 1; i += 1) {
      tangents[i] = slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
    }
    for (let i = 0; i < count - 1; i += 1) {
      if (slopes[i] === 0) {
        tangents[i] = 0;
        tangents[i + 1] = 0;
      } else {
        const a = tangents[i] / slopes[i];
        const b = tangents[i + 1] / slopes[i];
        const norm = Math.sqrt(a * a + b * b);
        if (norm > 3) {
          const scale = 3 / norm;
          tangents[i] = scale * a * slopes[i];
          tangents[i + 1] = scale * b * slopes[i];
        }
      }
    }

    let path = `M ${fixed(points[0].x)} ${fixed(points[0].y)}`;
    for (let i = 0; i < count - 1; i += 1) {
      const width = dx[i];
      const cp1x = points[i].x + width / 3;
      const cp1y = points[i].y + (tangents[i] * width) / 3;
      const cp2x = points[i + 1].x - width / 3;
      const cp2y = points[i + 1].y - (tangents[i + 1] * width) / 3;
      path += ` C ${fixed(cp1x)} ${fixed(cp1y)}, ${fixed(cp2x)} ${fixed(cp2y)}, ${fixed(points[i + 1].x)} ${fixed(points[i + 1].y)}`;
    }
    return path;
  }

  function drawLineChart(container, spec) {
    const width = Math.round(container.clientWidth);
    const height = Math.round(container.clientHeight);
    if (width < 20 || height < 20) return;

    const series = spec.series;
    const pointCount = series[0].values.length;
    const margin = {
      top: spec.top ?? 10,
      right: spec.right ?? 12,
      bottom: spec.bottom ?? 26,
      left: spec.left ?? 42,
    };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    if (plotWidth <= 0 || plotHeight <= 0) return;

    const yMin = spec.yMin;
    const yMax = spec.yMax;
    const x = (index) => margin.left + (pointCount === 1 ? plotWidth / 2 : (index / (pointCount - 1)) * plotWidth);
    const y = (value) => margin.top + (1 - (value - yMin) / (yMax - yMin)) * plotHeight;
    const fixed = (value) => (Math.round(value * 100) / 100).toString();
    const themeClass = spec.theme === "dark" ? "chart-svg--dark" : "chart-svg--light";
    const parts = [
      `<svg class="chart-svg ${themeClass}" viewBox="0 0 ${width} ${height}" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true" focusable="false">`,
    ];

    for (const tick of spec.yTicks || []) {
      const yPosition = y(tick);
      parts.push(`<line class="chart-grid-line" x1="${fixed(margin.left)}" y1="${fixed(yPosition)}" x2="${fixed(width - margin.right)}" y2="${fixed(yPosition)}"></line>`);
      if (spec.showYLabels !== false) {
        parts.push(`<text class="chart-axis-text" x="${fixed(margin.left - 8)}" y="${fixed(yPosition)}" text-anchor="end" dominant-baseline="middle">${escapeHtml(formatAxisTick(tick))}</text>`);
      }
    }

    for (const tick of spec.xTicks || []) {
      if (tick.index < 0 || tick.index >= pointCount) continue;
      const anchor = tick.index === 0 ? "start" : tick.index === pointCount - 1 ? "end" : "middle";
      parts.push(`<text class="chart-axis-text" x="${fixed(x(tick.index))}" y="${height - 5}" text-anchor="${anchor}">${escapeHtml(tick.label)}</text>`);
    }

    if (spec.area) {
      const baseline = y(yMin);
      for (const item of series) {
        if (!item.active) continue;
        const points = item.values.map((value, index) => ({ x: x(index), y: y(value) }));
        const areaPath = `${smoothPath(points)} L ${fixed(points[pointCount - 1].x)} ${fixed(baseline)} L ${fixed(points[0].x)} ${fixed(baseline)} Z`;
        parts.push(`<path class="chart-area" d="${areaPath}"></path>`);
      }
    }

    for (const item of series) {
      const points = item.values.map((value, index) => ({ x: x(index), y: y(value) }));
      parts.push(`<path class="chart-line${item.active ? " is-active" : " is-muted"}" d="${smoothPath(points)}"></path>`);
    }

    if (spec.points !== false) {
      for (const item of series) {
        if (!item.active) continue;
        parts.push(`<circle class="chart-point" cx="${fixed(x(pointCount - 1))}" cy="${fixed(y(item.values[pointCount - 1]))}" r="3.6"></circle>`);
      }
    }

    if (spec.endLabels) {
      for (const item of series) {
        const label = item.label ? escapeHtml(item.label) : "";
        if (!label) continue;
        const classSuffix = item.active ? " is-active" : " is-muted";
        parts.push(`<text class="chart-end-label${classSuffix}" x="${fixed(width - margin.right + 8)}" y="${fixed(y(item.values[pointCount - 1]))}" text-anchor="start" dominant-baseline="middle">${label}</text>`);
      }
    }

    parts.push("</svg>");
    container.innerHTML = parts.join("");
  }

  function drawNetWorthChart() {
    const container = document.querySelector('[data-chart="networth"]');
    if (!container) return;
    drawLineChart(container, {
      theme: "dark",
      series: [{ values: NET_WORTH_SERIES, active: true, label: "Patrimoine net" }],
      yMin: 38000,
      yMax: 53000,
      yTicks: [40000, 45000, 50000],
      xTicks: [
        { index: 0, label: "janv." },
        { index: 3, label: "avr." },
        { index: 6, label: "juil." },
        { index: 9, label: "oct." },
        { index: 11, label: "déc." },
      ],
      area: true,
      left: 42,
      right: 12,
      bottom: 25,
    });
  }

  function drawHistoryChart() {
    const container = document.querySelector('[data-chart="wealth-history"]');
    if (!container) return;
    drawLineChart(container, {
      series: [{ values: NET_WORTH_SERIES, active: true, label: "Patrimoine net" }],
      yMin: 38000,
      yMax: 53000,
      yTicks: [40000, 45000, 50000],
      xTicks: [
        { index: 0, label: "janv." },
        { index: 3, label: "avr." },
        { index: 6, label: "juil." },
        { index: 9, label: "oct." },
        { index: 11, label: "déc." },
      ],
      area: true,
      left: 42,
      right: 12,
      bottom: 25,
    });
  }

  function buildProjectionSeries(scenario) {
    const start = 51420;
    const investedStart = 36940;
    const otherStart = start - investedStart;
    const monthlyRate = Math.pow(1 + scenario.rate / 100, 1 / 12) - 1;
    const raw = [];

    for (let month = 0; month <= 12; month += 1) {
      const growth = Math.pow(1 + monthlyRate, month);
      const investments = investedStart * growth
        + (monthlyRate === 0
          ? scenario.savingsMonthly * month
          : scenario.savingsMonthly * ((growth - 1) / monthlyRate));
      const principalRepaid = scenario.debt * (month / 12);
      raw.push(investments + otherStart + principalRepaid);
    }

    const correction = scenario.final - raw[12];
    return raw.map((value, index) => value + correction * (index / 12));
  }

  function drawProjectionChart() {
    const container = document.querySelector('[data-chart="projection"]');
    if (!container) return;
    const series = Object.entries(PROJECTION_SCENARIOS)
      .map(([key, scenario]) => ({
        key,
        label: scenario.label,
        values: buildProjectionSeries(scenario),
        active: key === state.scenario,
      }))
      .sort((a, b) => Number(a.active) - Number(b.active));

    drawLineChart(container, {
      series,
      yMin: 50000,
      yMax: 68000,
      yTicks: [50000, 55000, 60000, 65000],
      xTicks: [
        { index: 0, label: "déc. 26" },
        { index: 4, label: "avr. 27" },
        { index: 8, label: "août 27" },
        { index: 12, label: "déc. 27" },
      ],
      area: true,
      endLabels: true,
      left: 44,
      right: 82,
      bottom: 27,
    });
  }

  function drawDebtChart() {
    const container = document.querySelector('[data-chart="debt-projection"]');
    if (!container) return;
    const values = Array.from({ length: 13 }, (_, month) => 8130 - ((8130 - 4180) * month) / 12);
    drawLineChart(container, {
      series: [{ values, active: true, label: "4 180 €" }],
      yMin: 0,
      yMax: 9000,
      yTicks: [0, 4000, 8000],
      xTicks: [
        { index: 0, label: "déc. 26" },
        { index: 4, label: "avr. 27" },
        { index: 8, label: "août 27" },
        { index: 12, label: "déc. 27" },
      ],
      area: true,
      endLabels: true,
      left: 38,
      right: 68,
      bottom: 26,
    });
  }

  function drawCharts() {
    drawNetWorthChart();
    drawHistoryChart();
    drawProjectionChart();
    drawDebtChart();
  }

  function updateProjectionUI() {
    const scenario = PROJECTION_SCENARIOS[state.scenario];
    const delta = scenario.final - 51420;

    document.querySelectorAll("[data-proj-final]").forEach((node) => {
      node.textContent = money(scenario.final);
    });
    document.querySelectorAll("[data-proj-delta]").forEach((node) => {
      node.textContent = `+${money(delta)}`;
    });
    document.querySelectorAll("[data-proj-percent]").forEach((node) => {
      node.textContent = percent(scenario.percent);
    });
    document.querySelectorAll("[data-proj-active]").forEach((node) => {
      node.textContent = scenario.label.toLowerCase();
    });
    document.querySelectorAll("[data-proj-savings-month]").forEach((node) => {
      node.textContent = money(scenario.savingsMonthly);
    });
    document.querySelectorAll("[data-proj-return]").forEach((node) => {
      node.textContent = percent(scenario.rate);
    });
    document.querySelectorAll("[data-proj-savings-total]").forEach((node) => {
      node.textContent = money(scenario.savingsTotal);
    });
    document.querySelectorAll("[data-proj-gain]").forEach((node) => {
      node.textContent = money(scenario.gain);
    });

    const values = buildProjectionSeries(scenario);
    const milestoneIndex = values.findIndex((value) => value >= 60000);
    const milestoneText = milestoneIndex > 0
      ? `${monthNames[milestoneIndex - 1]} 2027`
      : "après décembre 2027";
    document.querySelectorAll("[data-milestone-60k]").forEach((node) => {
      node.textContent = milestoneText;
    });

    document.querySelectorAll("[data-scenario]").forEach((button) => {
      const isActive = button.dataset.scenario === state.scenario;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });

    drawProjectionChart();
  }

  /* Navigation */

  function showView(viewId) {
    if (!VIEW_META[viewId]) viewId = "dashboard";
    if (state.view === viewId) return;

    state.view = viewId;
    const meta = VIEW_META[viewId];

    document.querySelectorAll("[data-view-panel]").forEach((panel) => {
      const isActive = panel.dataset.viewPanel === viewId;
      panel.classList.toggle("is-active", isActive);
      panel.setAttribute("aria-hidden", String(!isActive));
    });

    document.querySelectorAll("[data-view-link]").forEach((link) => {
      const isActive = link.dataset.viewLink === viewId;
      link.classList.toggle("is-active", isActive);
      if (isActive) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    const title = document.getElementById("view-title");
    const subtitle = document.getElementById("view-subtitle");
    if (title) title.textContent = meta.title;
    if (subtitle) subtitle.textContent = meta.subtitle;

    const monthSwitcher = document.getElementById("month-switcher");
    if (monthSwitcher) monthSwitcher.hidden = !meta.month;

    document.title = `Sillage — ${meta.title}`;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });

    window.requestAnimationFrame(() => {
      drawCharts();
    });
  }

  function navigateTo(viewId, push = true) {
    if (!VIEW_META[viewId]) return;
    if (push) window.history.pushState({ view: viewId }, "", `#${viewId}`);
    showView(viewId);
  }

  function showViewFromLocation() {
    const requested = window.location.hash.replace("#", "");
    showView(VIEW_META[requested] ? requested : "dashboard");
  }

  function setupNavigation() {
    document.addEventListener("click", (event) => {
      const link = event.target.closest('a[href^="#"]');
      if (!link) return;
      const viewId = link.getAttribute("href").slice(1);
      if (!VIEW_META[viewId]) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigateTo(viewId);
    });

    window.addEventListener("popstate", showViewFromLocation);
    window.addEventListener("hashchange", showViewFromLocation);

    document.querySelectorAll("[data-open-operation]").forEach((button) => {
      button.addEventListener("click", openOperationDialog);
    });

    const searchButton = document.getElementById("global-search");
    searchButton?.addEventListener("click", focusOperationsSearch);

    document.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        focusOperationsSearch();
      }
    });

    document.querySelectorAll("[data-month-step]").forEach((button) => {
      button.addEventListener("click", () => {
        showToast("Maquette : seul décembre 2026 est disponible.");
      });
    });

    document.querySelectorAll("[data-scenario]").forEach((button) => {
      button.addEventListener("click", () => {
        const next = button.dataset.scenario;
        if (!PROJECTION_SCENARIOS[next] || state.scenario === next) return;
        state.scenario = next;
        updateProjectionUI();
      });
    });
  }

  function focusOperationsSearch() {
    if (state.view !== "operations") {
      navigateTo("operations");
    }
    window.setTimeout(() => {
      const input = document.getElementById("operation-search");
      if (!input) return;
      input.focus();
      input.select();
    }, 60);
  }

  /* Dialog */

  let operationDialog = null;
  let operationForm = null;
  let categorySelect = null;
  let destinationSelect = null;

  function fillOperationCategories(kind) {
    if (!categorySelect) return;
    const categories = kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    categorySelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Choisir une catégorie";
    placeholder.disabled = true;
    placeholder.selected = true;
    categorySelect.append(placeholder);
    for (const category of categories) {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      categorySelect.append(option);
    }
  }

  function syncOperationForm() {
    if (!operationForm) return;
    const type = operationForm.querySelector('input[name="operation-type"]:checked')?.value || "expense";
    const isTransfer = type === "transfer";
    const categoryField = document.getElementById("category-field");
    const destinationField = document.getElementById("destination-field");

    if (categoryField) categoryField.hidden = isTransfer;
    if (destinationField) destinationField.hidden = !isTransfer;
    if (categorySelect) {
      categorySelect.disabled = isTransfer;
      categorySelect.required = !isTransfer;
    }
    if (destinationSelect) {
      destinationSelect.disabled = !isTransfer;
      destinationSelect.required = isTransfer;
    }
    if (isTransfer) {
      categorySelect.value = "";
    } else {
      fillOperationCategories(type);
    }
  }

  function openOperationDialog() {
    if (!operationDialog || operationDialog.open) return;
    operationForm.reset();
    const dateInput = document.getElementById("operation-date");
    if (dateInput) dateInput.value = "2026-12-27";
    syncOperationForm();
    operationDialog.showModal();
    window.requestAnimationFrame(() => {
      const amountInput = document.getElementById("operation-amount");
      amountInput?.focus();
    });
  }

  function setupDialog() {
    operationDialog = document.getElementById("operation-dialog");
    operationForm = document.getElementById("operation-form");
    categorySelect = document.getElementById("operation-category");
    destinationSelect = document.getElementById("operation-destination");

    if (!operationDialog || !operationForm) return;

    operationForm.addEventListener("submit", (event) => {
      event.preventDefault();
      operationDialog.close();
      showToast("Aperçu : l’opération n’est pas enregistrée.");
    });

    operationForm.querySelectorAll('input[name="operation-type"]').forEach((input) => {
      input.addEventListener("change", syncOperationForm);
    });

    operationForm.addEventListener("reset", () => {
      window.setTimeout(syncOperationForm, 0);
    });

    operationDialog.addEventListener("click", (event) => {
      if (event.target === operationDialog) operationDialog.close();
    });

    document.querySelectorAll("[data-close-dialog]").forEach((button) => {
      button.addEventListener("click", () => operationDialog.close());
    });
  }

  /* Transfer form and tooltip-style demo actions */

  function setupDemoActions() {
    document.addEventListener("click", (event) => {
      const target = event.target.closest("[data-toast]");
      if (!target) return;
      showToast(target.dataset.toast);
    });

    const transferForm = document.getElementById("transfer-form");
    transferForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      showToast("Aperçu : le virement n’est pas enregistré.");
    });
  }

  /* Init */

  function init() {
    setupNavigation();
    setupOperationFilters();
    setupDialog();
    setupDemoActions();

    renderRecentOperations();
    renderOperations();
    renderBudgetList();
    renderCategoryList("expense");
    renderCategoryList("income");
    renderCategoryCounts();
    updateProjectionUI();

    const requested = window.location.hash.replace("#", "");
    const initialView = VIEW_META[requested] ? requested : "dashboard";
    window.history.replaceState({ view: initialView }, "", `#${initialView}`);
    showView(initialView);

    createIcons();
    window.requestAnimationFrame(() => drawCharts());
    window.setTimeout(() => drawCharts(), 120);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => drawCharts());
    }

    window.addEventListener("resize", () => {
      window.clearTimeout(chartResizeTimer);
      chartResizeTimer = window.setTimeout(drawCharts, 90);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
