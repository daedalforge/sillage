use super::{
    delete_setting, get_setting, refresh_current_snapshot, round2, set_setting, ACCOUNT_KINDS,
    CASH_KINDS, ENVELOPE_KINDS,
};
use crate::models::*;
use anyhow::{bail, Context, Result};
use chrono::{Duration, Local, Months, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};

pub(crate) fn query_categories(conn: &Connection) -> Result<Vec<Category>> {
    let mut statement = conn.prepare(
        "SELECT id, name, kind, color, withholding FROM categories ORDER BY CASE kind WHEN 'expense' THEN 0 ELSE 1 END, id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(Category {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            color: row.get(3)?,
            withholding: row.get::<_, i64>(4)? != 0,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn query_accounts(conn: &Connection) -> Result<Vec<Account>> {
    let mut statement = conn.prepare(
        "SELECT id, name, kind, provider, balance, initial_balance, note FROM accounts ORDER BY id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(Account {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            provider: row.get(3)?,
            balance: row.get(4)?,
            initial_balance: row.get(5)?,
            note: row.get(6)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn query_credits(conn: &Connection) -> Result<Vec<Credit>> {
    let mut statement = conn.prepare(
        "SELECT id, name, lender, initial_amount, remaining, rate, monthly_payment, start_date, end_date, icon
         FROM credits ORDER BY id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(Credit {
            id: row.get(0)?,
            name: row.get(1)?,
            lender: row.get(2)?,
            initial_amount: row.get(3)?,
            remaining: row.get(4)?,
            rate: row.get(5)?,
            monthly_payment: row.get(6)?,
            start_date: row.get(7)?,
            end_date: row.get(8)?,
            icon: row.get(9)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn query_envelopes(conn: &Connection) -> Result<Vec<Envelope>> {
    let mut statement = conn.prepare(
        "SELECT id, name, kind, provider, contributions
         FROM envelopes ORDER BY id",
    )?;
    let mut envelopes = statement
        .query_map([], |row| {
            Ok(Envelope {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                provider: row.get(3)?,
                contributions: row.get(4)?,
                supports: Vec::new(),
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    for envelope in &mut envelopes {
        envelope.supports = query_supports(conn, envelope.id)?;
    }
    Ok(envelopes)
}

fn query_supports(conn: &Connection, envelope_id: i64) -> Result<Vec<Support>> {
    let mut statement = conn.prepare(
        "SELECT id, envelope_id, name, value, color, is_cash,
                symbol, resolved_symbol, quantity, invested_amount, unit_price, quote_currency, quoted_at
         FROM supports WHERE envelope_id = ?1 ORDER BY is_cash DESC, id",
    )?;
    let rows = statement.query_map(params![envelope_id], |row| {
        Ok(Support {
            id: row.get(0)?,
            envelope_id: row.get(1)?,
            name: row.get(2)?,
            value: row.get(3)?,
            color: row.get(4)?,
            is_cash: row.get::<_, i64>(5)? != 0,
            symbol: row.get(6)?,
            resolved_symbol: row.get(7)?,
            quantity: row.get(8)?,
            invested_amount: row.get(9)?,
            unit_price: row.get(10)?,
            quote_currency: row.get(11)?,
            quoted_at: row.get(12)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn row_to_transaction(row: &rusqlite::Row<'_>) -> rusqlite::Result<Transaction> {
    Ok(Transaction {
        id: row.get(0)?,
        date: row.get(1)?,
        label: row.get(2)?,
        amount: row.get(3)?,
        kind: row.get(4)?,
        category_id: row.get(5)?,
        account_id: row.get(6)?,
        to_account_id: row.get(7)?,
        to_envelope_id: row.get(8)?,
        credit_id: row.get(9)?,
        credit_principal: row.get(10)?,
        note: row.get(11)?,
        recurring: row.get::<_, i64>(12)? != 0,
        recurrence_id: row.get(13)?,
        import_source: row.get(14)?,
        import_key: row.get(15)?,
    })
}

pub(crate) const TRANSACTION_COLUMNS: &str = "id, date, label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, credit_principal, note, recurring, recurrence_id, import_source, import_key";

pub(crate) fn query_transactions(conn: &Connection) -> Result<Vec<Transaction>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {TRANSACTION_COLUMNS} FROM transactions ORDER BY date DESC, id DESC"
    ))?;
    let rows = statement.query_map([], row_to_transaction)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn fetch_transaction(conn: &Connection, id: i64) -> Result<Transaction> {
    conn.query_row(
        &format!("SELECT {TRANSACTION_COLUMNS} FROM transactions WHERE id = ?1"),
        params![id],
        row_to_transaction,
    )
    .optional()?
    .with_context(|| format!("opération introuvable : {id}"))
}

const RECURRENCE_COLUMNS: &str = "id, label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, note, frequency, next_date, end_date, active, fixed";

fn row_to_recurrence(row: &rusqlite::Row<'_>) -> rusqlite::Result<Recurrence> {
    Ok(Recurrence {
        id: row.get(0)?,
        label: row.get(1)?,
        amount: row.get(2)?,
        kind: row.get(3)?,
        category_id: row.get(4)?,
        account_id: row.get(5)?,
        to_account_id: row.get(6)?,
        to_envelope_id: row.get(7)?,
        credit_id: row.get(8)?,
        note: row.get(9)?,
        frequency: row.get(10)?,
        next_date: row.get(11)?,
        end_date: row.get(12)?,
        active: row.get::<_, i64>(13)? != 0,
        fixed: row.get::<_, i64>(14)? != 0,
    })
}

pub(crate) fn query_recurrences(conn: &Connection) -> Result<Vec<Recurrence>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {RECURRENCE_COLUMNS} FROM recurrences ORDER BY active DESC, next_date, id"
    ))?;
    let rows = statement.query_map([], row_to_recurrence)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn fetch_recurrence(conn: &Connection, id: i64) -> Result<Recurrence> {
    conn.query_row(
        &format!("SELECT {RECURRENCE_COLUMNS} FROM recurrences WHERE id = ?1"),
        params![id],
        row_to_recurrence,
    )
    .optional()?
    .with_context(|| format!("récurrence introuvable : {id}"))
}

pub(crate) fn query_budgets(conn: &Connection) -> Result<Vec<BudgetRow>> {
    let mut statement =
        conn.prepare("SELECT month, category_id, amount FROM budgets ORDER BY month, category_id")?;
    let rows = statement.query_map([], |row| {
        Ok(BudgetRow {
            month: row.get(0)?,
            category_id: row.get(1)?,
            amount: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn query_month_plans(conn: &Connection) -> Result<Vec<MonthPlan>> {
    let mut statement = conn
        .prepare("SELECT month, expected_income, fixed_included FROM month_plans ORDER BY month")?;
    let rows = statement.query_map([], |row| {
        Ok(MonthPlan {
            month: row.get(0)?,
            expected_income: row.get(1)?,
            fixed_included: row.get::<_, i64>(2)? != 0,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn query_month_goals(conn: &Connection) -> Result<Vec<MonthGoal>> {
    let mut statement =
        conn.prepare("SELECT month, savings, investment FROM month_goals ORDER BY month")?;
    let rows = statement.query_map([], |row| {
        Ok(MonthGoal {
            month: row.get(0)?,
            savings: row.get(1)?,
            investment: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn query_snapshots(conn: &Connection) -> Result<Vec<Snapshot>> {
    let mut statement =
        conn.prepare("SELECT month, value FROM net_worth_snapshots ORDER BY month")?;
    let rows = statement.query_map([], |row| {
        Ok(Snapshot {
            month: row.get(0)?,
            value: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn load_settings(conn: &Connection) -> Result<Settings> {
    let demo = get_setting(conn, "demo_mode")?.as_deref() == Some("1");
    let profile_name =
        get_setting(conn, "profile_name")?.unwrap_or_else(|| "Mon espace".to_string());
    let default_account_id =
        get_setting(conn, "default_account_id")?.and_then(|value| value.parse::<i64>().ok());
    let emergency_savings_months = get_setting(conn, "emergency_savings_months")?
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(6);
    let emergency_savings_rate = get_setting(conn, "emergency_savings_rate")?
        .and_then(|value| value.parse::<f64>().ok())
        .unwrap_or(0.0);
    let investment_rate = get_setting(conn, "investment_rate")?
        .and_then(|value| value.parse::<f64>().ok())
        .unwrap_or(0.0);
    Ok(Settings {
        demo,
        profile_name,
        default_account_id,
        emergency_savings_months,
        emergency_savings_rate,
        investment_rate,
    })
}

pub(crate) fn is_cash_kind(kind: &str) -> bool {
    CASH_KINDS.contains(&kind)
}

fn fetch_account(conn: &Connection, id: i64) -> Result<Account> {
    conn.query_row(
        "SELECT id, name, kind, provider, balance, initial_balance, note FROM accounts WHERE id = ?1",
        params![id],
        |row| {
            Ok(Account {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                provider: row.get(3)?,
                balance: row.get(4)?,
                initial_balance: row.get(5)?,
                note: row.get(6)?,
            })
        },
    )
    .optional()?
    .with_context(|| format!("compte introuvable : {id}"))
}

fn fetch_category(conn: &Connection, id: i64) -> Result<Category> {
    conn.query_row(
        "SELECT id, name, kind, color, withholding FROM categories WHERE id = ?1",
        params![id],
        |row| {
            Ok(Category {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                color: row.get(3)?,
                withholding: row.get::<_, i64>(4)? != 0,
            })
        },
    )
    .optional()?
    .with_context(|| format!("catégorie introuvable : {id}"))
}

fn fetch_credit(conn: &Connection, id: i64) -> Result<Credit> {
    conn.query_row(
        "SELECT id, name, lender, initial_amount, remaining, rate, monthly_payment, start_date, end_date, icon
         FROM credits WHERE id = ?1",
        params![id],
        |row| {
            Ok(Credit {
                id: row.get(0)?,
                name: row.get(1)?,
                lender: row.get(2)?,
                initial_amount: row.get(3)?,
                remaining: row.get(4)?,
                rate: row.get(5)?,
                monthly_payment: row.get(6)?,
                start_date: row.get(7)?,
                end_date: row.get(8)?,
                icon: row.get(9)?,
            })
        },
    )
    .optional()?
    .with_context(|| format!("crédit introuvable : {id}"))
}

pub(crate) fn validate_date(value: &str) -> Result<()> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| anyhow::anyhow!("Date invalide : {value}"))?;
    Ok(())
}

pub(crate) fn validate_month(value: &str) -> Result<()> {
    let candidate = format!("{value}-01");
    NaiveDate::parse_from_str(&candidate, "%Y-%m-%d")
        .map_err(|_| anyhow::anyhow!("Mois invalide : {value}"))?;
    if value.len() != 7 || value.as_bytes().get(4) != Some(&b'-') {
        bail!("Mois invalide : {value}");
    }
    Ok(())
}

pub(crate) fn advance_recurrence_date(date: &str, frequency: &str) -> Result<String> {
    let parsed = NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .map_err(|_| anyhow::anyhow!("Date de récurrence invalide : {date}"))?;
    let next = match frequency {
        "weekly" => parsed.checked_add_signed(Duration::days(7)),
        "monthly" => parsed.checked_add_months(Months::new(1)),
        "quarterly" => parsed.checked_add_months(Months::new(3)),
        "yearly" => parsed.checked_add_months(Months::new(12)),
        _ => bail!("Fréquence de récurrence inconnue."),
    }
    .ok_or_else(|| anyhow::anyhow!("La prochaine échéance sort des dates représentables."))?;
    Ok(next.format("%Y-%m-%d").to_string())
}

pub(crate) fn recurring_transaction_key(transaction: &Transaction) -> String {
    serde_json::to_string(&(
        transaction.kind.as_str(),
        transaction.label.as_str(),
        round2(transaction.amount),
        transaction.category_id,
        transaction.account_id,
        transaction.to_account_id,
        transaction.to_envelope_id,
        transaction.credit_id,
    ))
    .unwrap_or_default()
}

pub(crate) fn validate_finite_non_negative(value: f64, field: &str) -> Result<()> {
    if !value.is_finite() || value < 0.0 {
        bail!("{field} doit être un nombre positif.");
    }
    Ok(())
}

fn validate_finite(value: f64, field: &str) -> Result<()> {
    if !value.is_finite() {
        bail!("{field} doit être un nombre valide.");
    }
    Ok(())
}

fn count_category_usage(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT
           (SELECT COUNT(*) FROM transactions WHERE category_id = ?1) +
           (SELECT COUNT(*) FROM recurrences WHERE category_id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

fn count_account_usage(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT
           (SELECT COUNT(*) FROM transactions WHERE account_id = ?1 OR to_account_id = ?1) +
           (SELECT COUNT(*) FROM recurrences WHERE account_id = ?1 OR to_account_id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

fn count_credit_usage(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT
           (SELECT COUNT(*) FROM transactions WHERE credit_id = ?1) +
           (SELECT COUNT(*) FROM recurrences WHERE credit_id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

fn count_envelope_usage(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT
           (SELECT COUNT(*) FROM transactions WHERE to_envelope_id = ?1) +
           (SELECT COUNT(*) FROM recurrences WHERE to_envelope_id = ?1)",
        params![id],
        |row| row.get(0),
    )?)
}

fn ensure_cash_support(conn: &Connection, envelope_id: i64) -> Result<i64> {
    conn.query_row(
        "SELECT id FROM supports WHERE envelope_id = ?1 AND is_cash = 1 ORDER BY id LIMIT 1",
        params![envelope_id],
        |row| row.get(0),
    )
    .optional()?
    .map_or_else(
        || {
            conn.execute(
                "INSERT INTO supports(envelope_id, name, value, color, is_cash)
                 VALUES (?1, 'Liquidités', 0, '#c9d8cc', 1)",
                params![envelope_id],
            )?;
            Ok(conn.last_insert_rowid())
        },
        Ok,
    )
}

fn add_balance(conn: &Connection, account_id: i64, delta: f64) -> Result<()> {
    let changed = conn.execute(
        "UPDATE accounts SET balance = ROUND(balance + ?1, 2) WHERE id = ?2",
        params![round2(delta), account_id],
    )?;
    if changed == 0 {
        bail!("Compte introuvable : {account_id}");
    }
    Ok(())
}

pub(crate) fn apply_side_effects(
    conn: &Connection,
    transaction: &Transaction,
    direction: f64,
) -> Result<()> {
    let direction = if direction >= 0.0 { 1.0 } else { -1.0 };
    match transaction.kind.as_str() {
        "expense" => {
            add_balance(
                conn,
                transaction.account_id,
                -transaction.amount * direction,
            )?;
            if let (Some(credit_id), Some(principal)) =
                (transaction.credit_id, transaction.credit_principal)
            {
                conn.execute(
                    "UPDATE credits SET remaining = ROUND(remaining - ?1, 2) WHERE id = ?2",
                    params![round2(principal * direction), credit_id],
                )?;
            }
        }
        "income" => {
            add_balance(conn, transaction.account_id, transaction.amount * direction)?;
        }
        "transfer" => {
            add_balance(
                conn,
                transaction.account_id,
                -transaction.amount * direction,
            )?;
            if let Some(to_account_id) = transaction.to_account_id {
                add_balance(conn, to_account_id, transaction.amount * direction)?;
            } else if let Some(to_envelope_id) = transaction.to_envelope_id {
                let changed = conn.execute(
                    "UPDATE envelopes
                     SET contributions = ROUND(contributions + ?1, 2)
                     WHERE id = ?2",
                    params![round2(transaction.amount * direction), to_envelope_id],
                )?;
                if changed == 0 {
                    bail!("Enveloppe introuvable : {to_envelope_id}");
                }
                let support_id = ensure_cash_support(conn, to_envelope_id)?;
                conn.execute(
                    "UPDATE supports SET value = ROUND(value + ?1, 2) WHERE id = ?2",
                    params![round2(transaction.amount * direction), support_id],
                )?;
            } else {
                bail!("Transfert sans destination.");
            }
        }
        _ => bail!("Type d’opération inconnu : {}", transaction.kind),
    }
    Ok(())
}

pub(crate) fn compute_credit_principal(
    conn: &Connection,
    credit_id: Option<i64>,
    amount: f64,
) -> Result<Option<f64>> {
    let Some(credit_id) = credit_id else {
        return Ok(None);
    };
    let credit = fetch_credit(conn, credit_id)?;
    let remaining = credit.remaining.max(0.0);
    let interest = remaining * credit.rate / 100.0 / 12.0;
    let principal = (amount - interest).clamp(0.0, remaining);
    Ok(Some(round2(principal)))
}

pub(crate) fn validate_transaction(conn: &Connection, input: &TransactionInput) -> Result<()> {
    if !input.amount.is_finite() || input.amount <= 0.0 {
        bail!("Le montant doit être strictement positif.");
    }
    if input.label.trim().is_empty() {
        bail!("Le libellé est obligatoire.");
    }
    validate_date(&input.date)?;
    if !["expense", "income", "transfer"].contains(&input.kind.as_str()) {
        bail!("Type d’opération inconnu.");
    }
    let account = fetch_account(conn, input.account_id)?;
    if !is_cash_kind(&account.kind) {
        bail!("Les opérations ne peuvent être saisies que sur un compte courant, un livret ou des espèces.");
    }

    match input.kind.as_str() {
        "expense" => {
            if input.to_account_id.is_some() || input.to_envelope_id.is_some() {
                bail!("Une dépense ne peut pas avoir de destination.");
            }
            let category_id = input
                .category_id
                .ok_or_else(|| anyhow::anyhow!("La catégorie est obligatoire."))?;
            let category = fetch_category(conn, category_id)?;
            if category.kind != "expense" {
                bail!("Cette catégorie n’est pas une catégorie de dépense.");
            }
            if let Some(credit_id) = input.credit_id {
                fetch_credit(conn, credit_id)?;
            }
        }
        "income" => {
            if input.to_account_id.is_some()
                || input.to_envelope_id.is_some()
                || input.credit_id.is_some()
            {
                bail!("Un revenu ne peut pas avoir de destination ni de crédit associé.");
            }
            let category_id = input
                .category_id
                .ok_or_else(|| anyhow::anyhow!("La catégorie est obligatoire."))?;
            let category = fetch_category(conn, category_id)?;
            if category.kind != "income" {
                bail!("Cette catégorie n’est pas une catégorie de revenu.");
            }
        }
        "transfer" => {
            if input.credit_id.is_some() {
                bail!("Un transfert ne peut pas être lié à un crédit.");
            }
            let destinations = usize::from(input.to_account_id.is_some())
                + usize::from(input.to_envelope_id.is_some());
            if destinations != 1 {
                bail!("Un transfert doit avoir une seule destination.");
            }
            if let Some(to_account_id) = input.to_account_id {
                if to_account_id == input.account_id {
                    bail!("Le compte de destination doit être différent du compte source.");
                }
                let destination = fetch_account(conn, to_account_id)?;
                if !is_cash_kind(&destination.kind) {
                    bail!("Le compte de destination doit être un compte courant, un livret ou des espèces.");
                }
            }
            if let Some(to_envelope_id) = input.to_envelope_id {
                conn.query_row(
                    "SELECT id FROM envelopes WHERE id = ?1",
                    params![to_envelope_id],
                    |row| row.get::<_, i64>(0),
                )
                .optional()?
                .ok_or_else(|| anyhow::anyhow!("Enveloppe introuvable."))?;
            }
        }
        _ => {}
    }

    Ok(())
}

pub(crate) fn transaction_from_input(id: i64, input: &TransactionInput) -> Transaction {
    Transaction {
        id,
        date: input.date.clone(),
        label: input.label.trim().to_string(),
        amount: round2(input.amount),
        kind: input.kind.clone(),
        category_id: if input.kind == "transfer" {
            None
        } else {
            input.category_id
        },
        account_id: input.account_id,
        to_account_id: if input.kind == "transfer" {
            input.to_account_id
        } else {
            None
        },
        to_envelope_id: if input.kind == "transfer" {
            input.to_envelope_id
        } else {
            None
        },
        credit_id: if input.kind == "expense" {
            input.credit_id
        } else {
            None
        },
        credit_principal: None,
        note: input.note.trim().to_string(),
        recurring: input.recurring,
        recurrence_id: None,
        import_source: None,
        import_key: None,
    }
}

pub(crate) fn insert_transaction(conn: &Connection, transaction: &Transaction) -> Result<i64> {
    conn.execute(
        "INSERT INTO transactions(date, label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, credit_principal, note, recurring, recurrence_id, import_source, import_key)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            transaction.date,
            transaction.label,
            transaction.amount,
            transaction.kind,
            transaction.category_id,
            transaction.account_id,
            transaction.to_account_id,
            transaction.to_envelope_id,
            transaction.credit_id,
            transaction.credit_principal,
            transaction.note,
            if transaction.recurring { 1 } else { 0 },
            transaction.recurrence_id,
            transaction.import_source,
            transaction.import_key,
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

fn update_transaction(conn: &Connection, transaction: &Transaction) -> Result<()> {
    let changed = conn.execute(
        "UPDATE transactions
         SET date = ?1, label = ?2, amount = ?3, kind = ?4, category_id = ?5, account_id = ?6,
             to_account_id = ?7, to_envelope_id = ?8, credit_id = ?9, credit_principal = ?10,
             note = ?11, recurring = ?12
         WHERE id = ?13",
        params![
            transaction.date,
            transaction.label,
            transaction.amount,
            transaction.kind,
            transaction.category_id,
            transaction.account_id,
            transaction.to_account_id,
            transaction.to_envelope_id,
            transaction.credit_id,
            transaction.credit_principal,
            transaction.note,
            if transaction.recurring { 1 } else { 0 },
            transaction.id,
        ],
    )?;
    if changed == 0 {
        bail!("Opération introuvable : {}", transaction.id);
    }
    Ok(())
}

pub fn save_category(conn: &mut Connection, input: CategoryInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom de la catégorie est obligatoire.");
    }
    if input.kind != "expense" && input.kind != "income" {
        bail!("Type de catégorie inconnu.");
    }
    let color = if input.color.trim().is_empty() {
        "#7d8b82"
    } else {
        input.color.trim()
    };
    let withholding = input.kind == "expense" && input.withholding;

    let tx = conn.transaction()?;
    let duplicate: Option<i64> = tx
        .query_row(
            "SELECT id FROM categories
             WHERE name = ?1 COLLATE NOCASE AND kind = ?2
               AND (?3 IS NULL OR id != ?3)",
            params![name, input.kind, input.id],
            |row| row.get(0),
        )
        .optional()?;
    if duplicate.is_some() {
        bail!("Une catégorie porte déjà ce nom.");
    }

    if let Some(id) = input.id {
        let existing = fetch_category(&tx, id)?;
        if existing.kind != input.kind && count_category_usage(&tx, id)? > 0 {
            bail!(
                "Cette catégorie est utilisée par des opérations ou des récurrences : son type ne peut plus changer."
            );
        }
        tx.execute(
            "UPDATE categories SET name = ?1, kind = ?2, color = ?3, withholding = ?4 WHERE id = ?5",
            params![name, input.kind, color, withholding, id],
        )?;
        if input.kind == "income" {
            tx.execute("DELETE FROM budgets WHERE category_id = ?1", params![id])?;
        }
    } else {
        tx.execute(
            "INSERT INTO categories(name, kind, color, withholding) VALUES (?1, ?2, ?3, ?4)",
            params![name, input.kind, color, withholding],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn delete_category(conn: &mut Connection, input: CategoryDeleteInput) -> Result<()> {
    let tx = conn.transaction()?;
    let category = fetch_category(&tx, input.id)?;
    let usage = count_category_usage(&tx, input.id)?;
    let target = if let Some(target_id) = input.reassign_to {
        if target_id == input.id {
            bail!("La catégorie de remplacement doit être différente de la catégorie supprimée.");
        }
        let target = fetch_category(&tx, target_id)?;
        if target.kind != category.kind {
            bail!("La catégorie de remplacement doit être du même type.");
        }
        Some(target)
    } else {
        if usage > 0 {
            bail!(
                "La catégorie « {} » est utilisée par des opérations ou des récurrences. Réaffectez-les avant de la supprimer.",
                category.name
            );
        }
        None
    };

    if let Some(target) = target {
        tx.execute(
            "UPDATE transactions SET category_id = ?1 WHERE category_id = ?2",
            params![target.id, input.id],
        )?;
        tx.execute(
            "UPDATE recurrences SET category_id = ?1 WHERE category_id = ?2",
            params![target.id, input.id],
        )?;
        let old_budgets: Vec<(String, f64)> = {
            let mut statement =
                tx.prepare("SELECT month, amount FROM budgets WHERE category_id = ?1")?;
            let rows = statement.query_map(params![input.id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        for (month, amount) in old_budgets {
            let existing: Option<f64> = tx
                .query_row(
                    "SELECT amount FROM budgets WHERE month = ?1 AND category_id = ?2",
                    params![month, target.id],
                    |row| row.get(0),
                )
                .optional()?;
            if existing.is_some() {
                tx.execute(
                    "UPDATE budgets SET amount = amount + ?1 WHERE month = ?2 AND category_id = ?3",
                    params![amount, month, target.id],
                )?;
            } else {
                tx.execute(
                    "UPDATE budgets SET category_id = ?1 WHERE month = ?2 AND category_id = ?3",
                    params![target.id, month, input.id],
                )?;
            }
        }
    }
    tx.execute(
        "DELETE FROM budgets WHERE category_id = ?1",
        params![input.id],
    )?;
    tx.execute("DELETE FROM categories WHERE id = ?1", params![input.id])?;
    tx.commit()?;
    Ok(())
}

pub fn save_account(conn: &mut Connection, input: AccountInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom du compte est obligatoire.");
    }
    if !ACCOUNT_KINDS.contains(&input.kind.as_str()) {
        bail!("Type de compte inconnu.");
    }
    validate_finite(input.initial_balance, "Le solde initial")?;
    let initial_balance = round2(input.initial_balance);

    let tx = conn.transaction()?;
    if let Some(id) = input.id {
        let existing = fetch_account(&tx, id)?;
        if existing.kind != input.kind && count_account_usage(&tx, id)? > 0 {
            bail!(
                "Ce compte est utilisé par des opérations ou des récurrences : son type ne peut plus changer."
            );
        }
        if existing.kind != input.kind
            && !is_cash_kind(&input.kind)
            && get_setting(&tx, "default_account_id")?.and_then(|value| value.parse::<i64>().ok())
                == Some(id)
        {
            delete_setting(&tx, "default_account_id")?;
        }
        let balance = round2(existing.balance + initial_balance - existing.initial_balance);
        tx.execute(
            "UPDATE accounts
             SET name = ?1, kind = ?2, provider = ?3, balance = ?4, initial_balance = ?5, note = ?6
             WHERE id = ?7",
            params![
                name,
                input.kind,
                input.provider.trim(),
                balance,
                initial_balance,
                input.note.trim(),
                id
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO accounts(name, kind, provider, balance, initial_balance, note)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                name,
                input.kind,
                input.provider.trim(),
                initial_balance,
                initial_balance,
                input.note.trim()
            ],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_account(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let account = fetch_account(&tx, id)?;
    if count_account_usage(&tx, id)? > 0 {
        bail!(
            "Le compte « {} » est utilisé par des opérations ou des récurrences. Supprimez-les ou déplacez-les d’abord.",
            account.name
        );
    }
    if get_setting(&tx, "default_account_id")?.and_then(|value| value.parse::<i64>().ok())
        == Some(id)
    {
        delete_setting(&tx, "default_account_id")?;
    }
    tx.execute("DELETE FROM accounts WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_credit(conn: &mut Connection, input: CreditInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom du crédit est obligatoire.");
    }
    validate_finite(input.initial_amount, "Le capital initial")?;
    validate_finite(input.remaining, "Le capital restant dû")?;
    validate_finite(input.rate, "Le taux")?;
    validate_finite(input.monthly_payment, "La mensualité")?;
    if input.initial_amount < 0.0
        || input.remaining < 0.0
        || input.rate < 0.0
        || input.monthly_payment < 0.0
    {
        bail!("Les montants d’un crédit ne peuvent pas être négatifs.");
    }
    validate_date(&input.start_date)?;
    validate_date(&input.end_date)?;
    if input.end_date < input.start_date {
        bail!("La date de fin doit être postérieure à la date de début.");
    }
    let icon = if input.icon.trim().is_empty() {
        "credit-card"
    } else {
        input.icon.trim()
    };

    let tx = conn.transaction()?;
    if let Some(id) = input.id {
        fetch_credit(&tx, id)?;
        tx.execute(
            "UPDATE credits
             SET name = ?1, lender = ?2, initial_amount = ?3, remaining = ?4, rate = ?5,
                 monthly_payment = ?6, start_date = ?7, end_date = ?8, icon = ?9
             WHERE id = ?10",
            params![
                name,
                input.lender.trim(),
                round2(input.initial_amount),
                round2(input.remaining),
                input.rate,
                round2(input.monthly_payment),
                input.start_date,
                input.end_date,
                icon,
                id
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO credits(name, lender, initial_amount, remaining, rate, monthly_payment, start_date, end_date, icon)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                name,
                input.lender.trim(),
                round2(input.initial_amount),
                round2(input.remaining),
                input.rate,
                round2(input.monthly_payment),
                input.start_date,
                input.end_date,
                icon
            ],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_credit(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let credit = fetch_credit(&tx, id)?;
    if count_credit_usage(&tx, id)? > 0 {
        bail!(
            "Le crédit « {} » est lié à des opérations ou des récurrences. Détachez-les avant de le supprimer.",
            credit.name
        );
    }
    tx.execute("DELETE FROM credits WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

fn ensure_provision_kind_transition(old_kind: Option<&str>, new_kind: &str) -> Result<()> {
    if let Some(old_kind) = old_kind {
        if (old_kind == "provision") != (new_kind == "provision") {
            bail!(
                "Une provision ne peut pas être transformée en placement, ni un placement en provision."
            );
        }
    }
    Ok(())
}

fn envelope_kind(conn: &Connection, id: i64) -> Result<String> {
    Ok(conn.query_row(
        "SELECT kind FROM envelopes WHERE id = ?1",
        params![id],
        |row| row.get(0),
    )?)
}

pub fn save_envelope(conn: &mut Connection, input: EnvelopeInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom de l’enveloppe est obligatoire.");
    }
    if !ENVELOPE_KINDS.contains(&input.kind.as_str()) {
        bail!("Type d’enveloppe inconnu.");
    }
    validate_finite(input.contributions, "Les versements")?;
    if input.contributions < 0.0 {
        bail!("Les versements ne peuvent pas être négatifs.");
    }
    let tx = conn.transaction()?;
    if let Some(id) = input.id {
        conn_envelope_guard(&tx, id)?;
        let old_kind = envelope_kind(&tx, id)?;
        ensure_provision_kind_transition(Some(&old_kind), &input.kind)?;
        tx.execute(
            "UPDATE envelopes
             SET name = ?1, kind = ?2, provider = ?3, contributions = ?4
             WHERE id = ?5",
            params![
                name,
                input.kind,
                input.provider.trim(),
                round2(input.contributions),
                id
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO envelopes(name, kind, provider, contributions)
             VALUES (?1, ?2, ?3, ?4)",
            params![
                name,
                input.kind,
                input.provider.trim(),
                round2(input.contributions)
            ],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_envelope_full(conn: &mut Connection, input: EnvelopeFullInput) -> Result<()> {
    let name = input.name.trim();
    if name.is_empty() {
        bail!("Le nom de l’enveloppe est obligatoire.");
    }
    if !ENVELOPE_KINDS.contains(&input.kind.as_str()) {
        bail!("Type d’enveloppe inconnu.");
    }
    validate_finite(input.contributions, "Les versements")?;
    if input.contributions < 0.0 {
        bail!("Les versements ne peuvent pas être négatifs.");
    }
    let cash_supports = input
        .supports
        .iter()
        .filter(|support| support.is_cash)
        .count();
    if cash_supports > 1 {
        bail!("Une enveloppe ne peut avoir qu’une seule poche de liquidités.");
    }
    for support in &input.supports {
        if support.name.trim().is_empty() {
            bail!("Le nom d’un support est obligatoire.");
        }
        validate_finite(support.value, "La valeur d’un support")?;
        if !support.is_cash {
            if let Some(quantity) = support.quantity {
                validate_finite(quantity, "La quantité d’un support")?;
                if quantity <= 0.0 {
                    bail!("La quantité d’un support doit être strictement positive.");
                }
            }
            if let Some(invested) = support.invested_amount {
                validate_finite(invested, "Le montant investi d’un support")?;
                if invested < 0.0 {
                    bail!("Le montant investi d’un support ne peut pas être négatif.");
                }
            }
            if let Some(unit_price) = support.unit_price {
                validate_finite(unit_price, "Le cours unitaire d’un support")?;
                if unit_price < 0.0 {
                    bail!("Le cours unitaire d’un support ne peut pas être négatif.");
                }
            }
        }
    }
    let tx = conn.transaction()?;
    let envelope_id = if let Some(id) = input.id {
        conn_envelope_guard(&tx, id)?;
        if count_envelope_usage(&tx, id)? > 0 && cash_supports == 0 {
            bail!(
                "Cette enveloppe reçoit des transferts ou des récurrences : gardez une poche de liquidités."
            );
        }
        let old_kind = envelope_kind(&tx, id)?;
        ensure_provision_kind_transition(Some(&old_kind), &input.kind)?;
        tx.execute(
            "UPDATE envelopes
             SET name = ?1, kind = ?2, provider = ?3, contributions = ?4
             WHERE id = ?5",
            params![
                name,
                input.kind,
                input.provider.trim(),
                round2(input.contributions),
                id
            ],
        )?;
        id
    } else {
        tx.execute(
            "INSERT INTO envelopes(name, kind, provider, contributions)
             VALUES (?1, ?2, ?3, ?4)",
            params![
                name,
                input.kind,
                input.provider.trim(),
                round2(input.contributions)
            ],
        )?;
        tx.last_insert_rowid()
    };

    tx.execute(
        "DELETE FROM supports WHERE envelope_id = ?1",
        params![envelope_id],
    )?;
    for support in &input.supports {
        let color = if support.color.trim().is_empty() {
            "#5f8771"
        } else {
            support.color.trim()
        };
        let (
            symbol,
            resolved_symbol,
            quantity,
            invested_amount,
            unit_price,
            quote_currency,
            quoted_at,
            effective_value,
        ) = if support.is_cash {
            (
                String::new(),
                String::new(),
                None,
                None,
                None,
                String::new(),
                None,
                round2(support.value),
            )
        } else {
            let clean_symbol = support.symbol.trim().to_uppercase();
            let clean_resolved = if clean_symbol.is_empty() {
                String::new()
            } else {
                support.resolved_symbol.trim().to_uppercase()
            };
            let clean_qty = support.quantity;
            let clean_invested = support.invested_amount.map(round2);
            let clean_price = if clean_symbol.is_empty() {
                None
            } else {
                support.unit_price
            };
            let clean_currency = if clean_symbol.is_empty() {
                String::new()
            } else {
                support.quote_currency.trim().to_uppercase()
            };
            let clean_quoted_at = if clean_symbol.is_empty() {
                None
            } else {
                support
                    .quoted_at
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string)
            };
            let computed_value = match (clean_qty, clean_price) {
                (Some(q), Some(p)) if !clean_symbol.is_empty() && p > 0.0 => round2(q * p),
                _ => round2(support.value),
            };
            (
                clean_symbol,
                clean_resolved,
                clean_qty,
                clean_invested,
                clean_price,
                clean_currency,
                clean_quoted_at,
                computed_value,
            )
        };
        tx.execute(
            "INSERT INTO supports(
                envelope_id, name, value, color, is_cash,
                symbol, resolved_symbol, quantity, invested_amount, unit_price, quote_currency, quoted_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                envelope_id,
                support.name.trim(),
                effective_value,
                color,
                if support.is_cash { 1 } else { 0 },
                symbol,
                resolved_symbol,
                quantity,
                invested_amount,
                unit_price,
                quote_currency,
                quoted_at,
            ],
        )?;
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

#[derive(Debug, Clone)]
pub struct TrackedSupportTarget {
    pub support_id: i64,
    pub envelope_id: i64,
    pub symbol: String,
    pub resolved_symbol: String,
    pub quantity: f64,
}

#[derive(Debug, Clone)]
pub struct SupportQuoteUpdate {
    pub support_id: i64,
    pub resolved_symbol: String,
    pub unit_price: f64,
    pub quote_currency: String,
    pub quoted_at: String,
}

pub fn list_tracked_supports(
    conn: &Connection,
    envelope_id: Option<i64>,
) -> Result<Vec<TrackedSupportTarget>> {
    let mut statement = conn.prepare(
        "SELECT s.id, s.envelope_id, s.symbol, s.resolved_symbol, s.quantity
         FROM supports s
         JOIN envelopes e ON e.id = s.envelope_id
         WHERE s.is_cash = 0
           AND e.kind <> 'provision'
           AND TRIM(s.symbol) <> ''
           AND s.quantity IS NOT NULL
           AND s.quantity > 0
           AND (?1 IS NULL OR s.envelope_id = ?1)
         ORDER BY s.id",
    )?;
    let rows = statement.query_map(params![envelope_id], |row| {
        Ok(TrackedSupportTarget {
            support_id: row.get(0)?,
            envelope_id: row.get(1)?,
            symbol: row.get(2)?,
            resolved_symbol: row.get(3)?,
            quantity: row.get(4)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn apply_support_quote_updates(
    conn: &mut Connection,
    updates: &[SupportQuoteUpdate],
) -> Result<usize> {
    if updates.is_empty() {
        return Ok(0);
    }
    let tx = conn.transaction()?;
    let mut updated = 0_usize;
    for update in updates {
        validate_finite(update.unit_price, "Le cours unitaire")?;
        if update.unit_price <= 0.0 {
            continue;
        }
        let changed = tx.execute(
            "UPDATE supports
             SET resolved_symbol = ?1,
                 unit_price = ?2,
                 quote_currency = ?3,
                 quoted_at = ?4,
                 value = ROUND(quantity * ?2, 2)
             WHERE id = ?5
               AND is_cash = 0
               AND quantity IS NOT NULL
               AND quantity > 0",
            params![
                update.resolved_symbol.trim().to_uppercase(),
                update.unit_price,
                update.quote_currency.trim().to_uppercase(),
                update.quoted_at.trim(),
                update.support_id,
            ],
        )?;
        updated += changed;
    }
    if updated > 0 {
        refresh_current_snapshot(&tx)?;
    }
    tx.commit()?;
    Ok(updated)
}

fn conn_envelope_guard(conn: &Connection, id: i64) -> Result<()> {
    let found: Option<i64> = conn
        .query_row(
            "SELECT id FROM envelopes WHERE id = ?1",
            params![id],
            |row| row.get(0),
        )
        .optional()?;
    found
        .map(|_| ())
        .ok_or_else(|| anyhow::anyhow!("Enveloppe introuvable : {id}"))
}

pub fn delete_envelope(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    conn_envelope_guard(&tx, id)?;
    if count_envelope_usage(&tx, id)? > 0 {
        bail!(
            "Cette enveloppe est liée à des transferts ou des récurrences. Détachez-les avant de la supprimer."
        );
    }
    tx.execute("DELETE FROM envelopes WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_transaction(conn: &mut Connection, input: TransactionInput) -> Result<()> {
    if input.amount.is_finite() && round2(input.amount) <= 0.0 {
        bail!("Le montant doit être strictement positif.");
    }
    let tx = conn.transaction()?;
    validate_transaction(&tx, &input)?;
    let old = match input.id {
        Some(id) => Some(fetch_transaction(&tx, id)?),
        None => None,
    };
    if let Some(old) = &old {
        apply_side_effects(&tx, old, -1.0)?;
    }

    let mut transaction = transaction_from_input(input.id.unwrap_or(0), &input);
    if transaction.kind == "expense" {
        transaction.credit_principal =
            compute_credit_principal(&tx, transaction.credit_id, transaction.amount)?;
    }

    if let Some(old) = old {
        transaction.id = old.id;
        update_transaction(&tx, &transaction)?;
    } else {
        transaction.id = insert_transaction(&tx, &transaction)?;
    }
    apply_side_effects(&tx, &transaction, 1.0)?;
    reconcile_recurrence_occurrences(&tx)?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_transaction(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let transaction = fetch_transaction(&tx, id)?;
    apply_side_effects(&tx, &transaction, -1.0)?;
    tx.execute("DELETE FROM transactions WHERE id = ?1", params![id])?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn import_transactions(conn: &mut Connection, input: ImportInput) -> Result<()> {
    let ImportInput {
        account_id,
        expense_category_id,
        income_category_id,
        source,
        keep_balance,
        transactions,
    } = input;
    let tx = conn.transaction()?;
    let account = fetch_account(&tx, account_id)?;
    if !is_cash_kind(&account.kind) {
        bail!(
            "Les opérations ne peuvent être importées que sur un compte courant, un livret ou des espèces."
        );
    }
    let expense_category = fetch_category(&tx, expense_category_id)?;
    if expense_category.kind != "expense" {
        bail!("La catégorie des dépenses importées doit être une catégorie de dépense.");
    }
    let income_category = fetch_category(&tx, income_category_id)?;
    if income_category.kind != "income" {
        bail!("La catégorie des revenus importés doit être une catégorie de revenu.");
    }
    let source = source.trim();
    let source = if source.is_empty() {
        "Import CSV"
    } else {
        source
    };
    let mut inserted_net = 0.0;

    for row in transactions {
        let key = row.key.trim();
        if key.is_empty() {
            bail!("Clé d’import manquante.");
        }
        let exists: bool = tx.query_row(
            "SELECT EXISTS(
               SELECT 1 FROM transactions WHERE account_id = ?1 AND import_key = ?2
             )",
            params![account_id, key],
            |row| row.get(0),
        )?;
        if exists {
            continue;
        }
        let amount = round2(row.amount);
        if !amount.is_finite() || amount == 0.0 {
            bail!("Le montant importé doit être différent de zéro.");
        }
        let kind = if amount < 0.0 { "expense" } else { "income" };
        let fallback_category_id = if amount < 0.0 {
            expense_category_id
        } else {
            income_category_id
        };
        let category_id = match row.category_id {
            Some(id) => {
                let category = fetch_category(&tx, id)?;
                if category.kind != kind {
                    bail!(
                        "La catégorie choisie pour « {} » ne correspond pas au type d’opération.",
                        row.label.trim()
                    );
                }
                id
            }
            None => fallback_category_id,
        };
        let label = row.label.trim();
        let transaction_input = TransactionInput {
            id: None,
            date: row.date.clone(),
            label: label.to_string(),
            amount: amount.abs(),
            kind: kind.to_string(),
            category_id: Some(category_id),
            account_id,
            to_account_id: None,
            to_envelope_id: None,
            credit_id: None,
            note: String::new(),
            recurring: false,
        };
        validate_transaction(&tx, &transaction_input)?;
        let mut transaction = transaction_from_input(0, &transaction_input);
        transaction.import_source = Some(source.to_string());
        transaction.import_key = Some(key.to_string());
        let id = insert_transaction(&tx, &transaction)?;
        transaction.id = id;
        apply_side_effects(&tx, &transaction, 1.0)?;
        inserted_net += amount;
    }

    if keep_balance && inserted_net != 0.0 {
        tx.execute(
            "UPDATE accounts
             SET initial_balance = ROUND(initial_balance - ?1, 2),
                 balance = ROUND(balance - ?1, 2)
             WHERE id = ?2",
            params![round2(inserted_net), account_id],
        )?;
    }
    reconcile_recurrence_occurrences(&tx)?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

fn validate_recurrence(conn: &Connection, input: &RecurrenceInput) -> Result<()> {
    if !["weekly", "monthly", "quarterly", "yearly"].contains(&input.frequency.as_str()) {
        bail!("Fréquence de récurrence inconnue.");
    }
    validate_date(&input.next_date)?;
    if let Some(end_date) = input
        .end_date
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        validate_date(end_date)?;
        if end_date < input.next_date.as_str() {
            bail!("La date de fin doit être postérieure ou égale à la prochaine échéance.");
        }
    }
    validate_transaction(
        conn,
        &TransactionInput {
            id: None,
            date: input.next_date.clone(),
            label: input.label.clone(),
            amount: input.amount,
            kind: input.kind.clone(),
            category_id: input.category_id,
            account_id: input.account_id,
            to_account_id: input.to_account_id,
            to_envelope_id: input.to_envelope_id,
            credit_id: input.credit_id,
            note: input.note.clone(),
            recurring: true,
        },
    )
}

pub fn save_recurrence(conn: &mut Connection, input: RecurrenceInput) -> Result<()> {
    let tx = conn.transaction()?;
    validate_recurrence(&tx, &input)?;
    let kind = input.kind.as_str();
    let category_id = if kind == "transfer" {
        None
    } else {
        input.category_id
    };
    let to_account_id = if kind == "transfer" {
        input.to_account_id
    } else {
        None
    };
    let to_envelope_id = if kind == "transfer" {
        input.to_envelope_id
    } else {
        None
    };
    let credit_id = if kind == "expense" {
        input.credit_id
    } else {
        None
    };
    let fixed = if kind == "expense" && credit_id.is_none() {
        input.fixed
    } else {
        true
    };
    let end_date = input
        .end_date
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let label = input.label.trim();
    let note = input.note.trim();
    let source_transaction = match (input.id, input.source_transaction_id) {
        (None, Some(source_id)) => {
            let source = fetch_transaction(&tx, source_id)?;
            if source.recurrence_id.is_some() {
                bail!("Cette opération est déjà rattachée à une récurrence.");
            }
            if source.kind != kind {
                bail!("La récurrence doit garder le type de l’opération d’origine.");
            }
            if input.next_date.as_str() <= source.date.as_str() {
                bail!("La prochaine échéance doit être postérieure à l’opération d’origine.");
            }
            Some(source)
        }
        _ => None,
    };

    if let Some(id) = input.id {
        fetch_recurrence(&tx, id)?;
        tx.execute(
            "UPDATE recurrences
             SET label = ?1, amount = ?2, kind = ?3, category_id = ?4, account_id = ?5,
                 to_account_id = ?6, to_envelope_id = ?7, credit_id = ?8, note = ?9,
                 frequency = ?10, next_date = ?11, end_date = ?12, active = ?13,
                 fixed = ?14
             WHERE id = ?15",
            params![
                label,
                round2(input.amount),
                kind,
                category_id,
                input.account_id,
                to_account_id,
                to_envelope_id,
                credit_id,
                note,
                input.frequency,
                input.next_date,
                end_date,
                if input.active { 1 } else { 0 },
                if fixed { 1 } else { 0 },
                id
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO recurrences(label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, note, frequency, next_date, end_date, active, fixed)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                label,
                round2(input.amount),
                kind,
                category_id,
                input.account_id,
                to_account_id,
                to_envelope_id,
                credit_id,
                note,
                input.frequency,
                input.next_date,
                end_date,
                if input.active { 1 } else { 0 },
                if fixed { 1 } else { 0 }
            ],
        )?;
        if let Some(source) = source_transaction {
            let recurrence_id = tx.last_insert_rowid();
            tx.execute(
                "UPDATE transactions SET recurrence_id = ?1, recurring = 1 WHERE id = ?2",
                params![recurrence_id, source.id],
            )?;
        }
    }
    reconcile_recurrence_occurrences(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_recurrence(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    fetch_recurrence(&tx, id)?;
    tx.execute("DELETE FROM recurrences WHERE id = ?1", params![id])?;
    tx.commit()?;
    Ok(())
}

pub fn set_recurrence_active(conn: &mut Connection, id: i64, active: bool) -> Result<()> {
    let tx = conn.transaction()?;
    let recurrence = fetch_recurrence(&tx, id)?;
    if active {
        if let Some(end_date) = recurrence.end_date.as_deref() {
            if recurrence.next_date.as_str() > end_date {
                bail!("Cette récurrence est terminée. Modifiez sa date de fin pour la reprendre.");
            }
        }
    }
    tx.execute(
        "UPDATE recurrences SET active = ?1 WHERE id = ?2",
        params![if active { 1 } else { 0 }, id],
    )?;
    tx.commit()?;
    Ok(())
}

fn next_recurrence_state(recurrence: &Recurrence) -> Result<(String, bool)> {
    let next_date = advance_recurrence_date(&recurrence.next_date, &recurrence.frequency)?;
    let active = match recurrence.end_date.as_deref() {
        Some(end_date) => next_date.as_str() <= end_date,
        None => true,
    };
    Ok((next_date, active))
}

pub(crate) fn reconcile_recurrence_occurrences(conn: &Connection) -> Result<()> {
    let recurrences = query_recurrences(conn)?;
    for recurrence in recurrences {
        if !recurrence.active {
            continue;
        }
        let mut next_date = recurrence.next_date.clone();
        let mut active = recurrence.active;
        loop {
            if !active {
                break;
            }
            if let Some(end_date) = recurrence.end_date.as_deref() {
                if next_date.as_str() > end_date {
                    break;
                }
            }
            let candidate: Option<i64> = conn
                .query_row(
                    "SELECT id FROM transactions
                     WHERE recurrence_id IS NULL
                       AND date = ?1
                       AND kind = ?2
                       AND label = ?3
                       AND ABS(amount - ?4) < 0.005
                       AND category_id IS ?5
                       AND account_id = ?6
                       AND to_account_id IS ?7
                       AND to_envelope_id IS ?8
                       AND credit_id IS ?9
                     ORDER BY id
                     LIMIT 1",
                    params![
                        next_date,
                        recurrence.kind,
                        recurrence.label,
                        recurrence.amount,
                        recurrence.category_id,
                        recurrence.account_id,
                        recurrence.to_account_id,
                        recurrence.to_envelope_id,
                        recurrence.credit_id,
                    ],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(transaction_id) = candidate else {
                break;
            };
            conn.execute(
                "UPDATE transactions SET recurrence_id = ?1, recurring = 1 WHERE id = ?2",
                params![recurrence.id, transaction_id],
            )?;
            let mut state = recurrence.clone();
            state.next_date = next_date;
            let (advanced, next_active) = next_recurrence_state(&state)?;
            next_date = advanced;
            active = next_active;
        }
        if next_date != recurrence.next_date || active != recurrence.active {
            conn.execute(
                "UPDATE recurrences SET next_date = ?1, active = ?2 WHERE id = ?3",
                params![next_date, if active { 1 } else { 0 }, recurrence.id],
            )?;
        }
    }
    Ok(())
}

fn post_next_occurrence(conn: &Connection, recurrence: &Recurrence) -> Result<Recurrence> {
    if !recurrence.active {
        bail!("La récurrence « {} » est en pause.", recurrence.label);
    }
    if let Some(end_date) = recurrence.end_date.as_deref() {
        if recurrence.next_date.as_str() > end_date {
            bail!("La récurrence « {} » est terminée.", recurrence.label);
        }
    }
    let input = TransactionInput {
        id: None,
        date: recurrence.next_date.clone(),
        label: recurrence.label.clone(),
        amount: recurrence.amount,
        kind: recurrence.kind.clone(),
        category_id: recurrence.category_id,
        account_id: recurrence.account_id,
        to_account_id: recurrence.to_account_id,
        to_envelope_id: recurrence.to_envelope_id,
        credit_id: recurrence.credit_id,
        note: recurrence.note.clone(),
        recurring: true,
    };
    validate_transaction(conn, &input)?;
    let mut transaction = transaction_from_input(0, &input);
    transaction.recurrence_id = Some(recurrence.id);
    if transaction.kind == "expense" {
        transaction.credit_principal =
            compute_credit_principal(conn, transaction.credit_id, transaction.amount)?;
    }
    insert_transaction(conn, &transaction)?;
    apply_side_effects(conn, &transaction, 1.0)?;

    let (next_date, active) = next_recurrence_state(recurrence)?;
    conn.execute(
        "UPDATE recurrences SET next_date = ?1, active = ?2 WHERE id = ?3",
        params![next_date, if active { 1 } else { 0 }, recurrence.id],
    )?;
    let mut updated = recurrence.clone();
    updated.next_date = next_date;
    updated.active = active;
    Ok(updated)
}

pub fn post_recurrence(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let recurrence = fetch_recurrence(&tx, id)?;
    post_next_occurrence(&tx, &recurrence)?;
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn skip_recurrence(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let recurrence = fetch_recurrence(&tx, id)?;
    if !recurrence.active {
        bail!("La récurrence « {} » est en pause.", recurrence.label);
    }
    let (next_date, active) = next_recurrence_state(&recurrence)?;
    tx.execute(
        "UPDATE recurrences SET next_date = ?1, active = ?2 WHERE id = ?3",
        params![next_date, if active { 1 } else { 0 }, id],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn post_due_recurrences(conn: &mut Connection) -> Result<()> {
    let tx = conn.transaction()?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    let mut recurrences = query_recurrences(&tx)?;
    for recurrence in recurrences.iter_mut() {
        let mut guard = 0;
        while recurrence.active && recurrence.next_date.as_str() <= today.as_str() && guard < 600 {
            *recurrence = post_next_occurrence(&tx, recurrence)?;
            guard += 1;
        }
    }
    refresh_current_snapshot(&tx)?;
    tx.commit()?;
    Ok(())
}

pub fn save_budget(conn: &mut Connection, input: BudgetInput) -> Result<()> {
    validate_month(&input.month)?;
    validate_finite_non_negative(input.expected_income, "Le revenu prévu")?;

    let tx = conn.transaction()?;
    for line in &input.lines {
        validate_finite_non_negative(line.amount, "Le budget")?;
        let category = fetch_category(&tx, line.category_id)?;
        if category.kind != "expense" {
            bail!("Seules les catégories de dépenses peuvent recevoir un budget.");
        }
    }

    tx.execute(
        "INSERT INTO month_plans(month, expected_income, fixed_included) VALUES (?1, ?2, 0)
         ON CONFLICT(month) DO UPDATE SET expected_income = excluded.expected_income,
                                        fixed_included = 0",
        params![input.month, round2(input.expected_income)],
    )?;
    tx.execute("DELETE FROM budgets WHERE month = ?1", params![input.month])?;
    for line in &input.lines {
        tx.execute(
            "INSERT INTO budgets(month, category_id, amount) VALUES (?1, ?2, ?3)
             ON CONFLICT(month, category_id) DO UPDATE SET amount = excluded.amount",
            params![input.month, line.category_id, round2(line.amount)],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn save_month_goals(conn: &mut Connection, input: MonthGoalsInput) -> Result<()> {
    validate_month(&input.month)?;
    for (value, label) in [
        (input.savings, "Le montant d’épargne"),
        (input.investment, "Le montant d’investissement"),
    ] {
        if let Some(value) = value {
            validate_finite_non_negative(value, label)?;
        }
    }

    let tx = conn.transaction()?;
    if input.savings.is_none() && input.investment.is_none() {
        tx.execute(
            "DELETE FROM month_goals WHERE month = ?1",
            params![input.month],
        )?;
    } else {
        tx.execute(
            "INSERT INTO month_goals(month, savings, investment) VALUES (?1, ?2, ?3)
             ON CONFLICT(month) DO UPDATE SET savings = excluded.savings,
                                            investment = excluded.investment",
            params![
                input.month,
                input.savings.map(round2),
                input.investment.map(round2)
            ],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn save_settings(conn: &mut Connection, input: SettingsInput) -> Result<()> {
    let name = input.profile_name.trim();
    if name.is_empty() {
        bail!("Le nom affiché est obligatoire.");
    }
    let tx = conn.transaction()?;
    set_setting(&tx, "profile_name", name)?;
    tx.commit()?;
    Ok(())
}

pub fn save_goals(conn: &mut Connection, input: GoalsInput) -> Result<()> {
    if input.emergency_savings_months < 0 || input.emergency_savings_months > 120 {
        bail!("Le nombre de mois d’épargne doit être compris entre 0 et 120.");
    }
    for (value, label) in [
        (input.emergency_savings_rate, "Le taux d’épargne"),
        (input.investment_rate, "Le taux d’investissement"),
    ] {
        if !value.is_finite() || !(0.0..=100.0).contains(&value) {
            bail!("{label} doit être compris entre 0 et 100.");
        }
    }
    let tx = conn.transaction()?;
    set_setting(
        &tx,
        "emergency_savings_months",
        &input.emergency_savings_months.to_string(),
    )?;
    set_setting(
        &tx,
        "emergency_savings_rate",
        &round2(input.emergency_savings_rate).to_string(),
    )?;
    set_setting(
        &tx,
        "investment_rate",
        &round2(input.investment_rate).to_string(),
    )?;
    tx.commit()?;
    Ok(())
}

pub fn set_default_account(conn: &mut Connection, id: Option<i64>) -> Result<()> {
    if let Some(account_id) = id {
        let account = fetch_account(conn, account_id)?;
        if !is_cash_kind(&account.kind) {
            bail!(
                "Seuls les comptes courants, livrets ou espèces peuvent être choisis comme compte par défaut."
            );
        }
        set_setting(conn, "default_account_id", &account_id.to_string())?;
    } else {
        delete_setting(conn, "default_account_id")?;
    }
    Ok(())
}
