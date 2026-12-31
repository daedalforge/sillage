use super::migrations::initialize_initial_balances;
use super::set_setting;
use super::shopping::{seed_initial_stock_events, validate_shopping, write_shopping};
use crate::models::*;
use anyhow::Result;
use chrono::{Datelike, Duration, Local};
use rusqlite::{params, Connection};

pub(crate) fn insert_default_categories(conn: &Connection) -> Result<()> {
    let categories = [
        (1_i64, "Logement", "expense", "#a4713e"),
        (2, "Alimentation", "expense", "#5f8c53"),
        (3, "Transport", "expense", "#4b7c9b"),
        (4, "Loisirs", "expense", "#a25e85"),
        (5, "Santé", "expense", "#5a927d"),
        (6, "Abonnements", "expense", "#7f6b9e"),
        (7, "Shopping", "expense", "#c06a55"),
        (8, "Crédits", "expense", "#7e7b6a"),
        (9, "Divers", "expense", "#7d8b82"),
        (10, "Salaire", "income", "#27745a"),
        (11, "Freelance", "income", "#3e8b66"),
        (12, "Remboursements", "income", "#6b9b8a"),
        (13, "Dividendes", "income", "#b69043"),
        (14, "Autres revenus", "income", "#8a8d7a"),
    ];

    for (id, name, kind, color) in categories {
        conn.execute(
            "INSERT INTO categories(id, name, kind, color) VALUES (?1, ?2, ?3, ?4)",
            params![id, name, kind, color],
        )?;
    }
    Ok(())
}

#[allow(clippy::type_complexity)]
pub(crate) fn insert_demo(conn: &Connection) -> Result<()> {
    insert_default_categories(conn)?;
    set_setting(conn, "demo_mode", "1")?;
    set_setting(conn, "profile_name", "Camille Martin")?;

    let accounts = [
        (
            1_i64,
            "Compte courant",
            "checking",
            "BoursoBank",
            3240.0,
            "Compte du quotidien",
        ),
        (
            2,
            "Livret A",
            "savings",
            "BoursoBank",
            8450.0,
            "Épargne de précaution",
        ),
        (
            3,
            "LDDS",
            "savings",
            "BoursoBank",
            2100.0,
            "Épargne disponible",
        ),
        (4, "Espèces", "cash", "", 120.0, "Liquide à la maison"),
        (
            5,
            "Voiture",
            "vehicle",
            "",
            8700.0,
            "Peugeot 208, valeur estimée",
        ),
    ];
    for (id, name, kind, provider, balance, note) in accounts {
        conn.execute(
            "INSERT INTO accounts(id, name, kind, provider, balance, note)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, name, kind, provider, balance, note],
        )?;
    }

    let credits = [
        (
            1_i64,
            "Crédit auto",
            "BoursoBank",
            14900.0,
            6480.0,
            3.4,
            212.0,
            "2024-09-05",
            "2029-08-05",
            "car",
        ),
        (
            2,
            "Crédit ordinateur",
            "Darty",
            1890.0,
            420.0,
            0.0,
            39.0,
            "2025-12-08",
            "2027-11-08",
            "laptop",
        ),
        (
            3,
            "Prêt personnel",
            "Cofidis",
            4000.0,
            1230.0,
            4.9,
            104.0,
            "2025-01-10",
            "2028-01-10",
            "user",
        ),
    ];
    for (id, name, lender, initial, remaining, rate, monthly, start, end, icon) in credits {
        conn.execute(
            "INSERT INTO credits(id, name, lender, initial_amount, remaining, rate, monthly_payment, start_date, end_date, icon)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![id, name, lender, initial, remaining, rate, monthly, start, end, icon],
        )?;
    }

    let envelopes = [
        (1_i64, "Bourse Direct", "pea", "Bourse Direct", 21500.0),
        (2, "Linxea Spirit 2", "av", "Linxea", 11800.0),
    ];
    for (id, name, kind, provider, contributions) in envelopes {
        conn.execute(
            "INSERT INTO envelopes(id, name, kind, provider, contributions)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, name, kind, provider, contributions],
        )?;
    }

    let supports = [
        (1_i64, 1, "Amundi MSCI World", 16960.0, "#1e4d3b", 0),
        (2, 1, "iShares MSCI Emerging Markets", 3650.0, "#4e8a6a", 0),
        (3, 1, "Amundi Nasdaq-100", 1870.0, "#8db37f", 0),
        (4, 1, "Liquidités", 1700.0, "#c9d8cc", 1),
        (5, 2, "Fonds en euros", 4860.0, "#6b7e9c", 0),
        (6, 2, "ETF MSCI World", 5100.0, "#2e6b52", 0),
        (7, 2, "SCPI", 2800.0, "#c49a4a", 0),
    ];
    for (id, envelope_id, name, value, color, is_cash) in supports {
        conn.execute(
            "INSERT INTO supports(id, envelope_id, name, value, color, is_cash)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, envelope_id, name, value, color, is_cash],
        )?;
    }

    let transactions: [(
        &str,
        &str,
        f64,
        &str,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        Option<f64>,
        i64,
    ); 35] = [
        (
            "2026-12-27",
            "Boulangerie Landemaine",
            7.5,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-27",
            "Concert — Salle Rameau",
            49.5,
            "expense",
            Some(4),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-26",
            "Carrefour Market",
            64.3,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-24",
            "SNCF Connect",
            78.0,
            "expense",
            Some(3),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-23",
            "Netflix",
            14.49,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-22",
            "Salaire — Atelier Nord",
            2900.0,
            "income",
            Some(10),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-22",
            "Cinéma Le Zola",
            12.5,
            "expense",
            Some(4),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-21",
            "Mission freelance",
            320.0,
            "income",
            Some(11),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-20",
            "Le Comptoir",
            62.0,
            "expense",
            Some(4),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-20",
            "Marché de Noël",
            42.8,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-19",
            "Pharmacie du Canal",
            24.5,
            "expense",
            Some(5),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-18",
            "Darty — casque audio",
            108.0,
            "expense",
            Some(7),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-17",
            "TotalEnergies",
            62.0,
            "expense",
            Some(3),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-16",
            "Don association",
            26.0,
            "expense",
            Some(9),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-14",
            "E.Leclerc",
            54.2,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-13",
            "Restaurant Le Grand Cerf",
            96.0,
            "expense",
            Some(4),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-12",
            "Virement vers Livret A",
            300.0,
            "transfer",
            None,
            Some(2),
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-11",
            "Le Petit Casino",
            23.7,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-10",
            "Prêt personnel",
            104.0,
            "expense",
            Some(8),
            None,
            None,
            Some(3),
            Some(98.58),
            1,
        ),
        (
            "2026-12-09",
            "Frais bancaires",
            12.0,
            "expense",
            Some(9),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-08",
            "Crédit ordinateur",
            39.0,
            "expense",
            Some(8),
            None,
            None,
            Some(2),
            Some(39.0),
            1,
        ),
        (
            "2026-12-08",
            "Boulangerie Landemaine",
            5.2,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-08",
            "Virement vers Assurance vie",
            150.0,
            "transfer",
            None,
            None,
            Some(2),
            None,
            None,
            0,
        ),
        (
            "2026-12-06",
            "Ticket TCL",
            8.0,
            "expense",
            Some(3),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-05",
            "Crédit auto",
            212.0,
            "expense",
            Some(8),
            None,
            None,
            Some(1),
            Some(193.09),
            1,
        ),
        (
            "2026-12-05",
            "Virement vers PEA",
            300.0,
            "transfer",
            None,
            None,
            Some(1),
            None,
            None,
            0,
        ),
        (
            "2026-12-04",
            "Free — box et mobile",
            39.99,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-03",
            "EDF — électricité",
            80.0,
            "expense",
            Some(1),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-03",
            "Carrefour Market",
            71.3,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-03",
            "Doctolib — consultation",
            31.5,
            "expense",
            Some(5),
            None,
            None,
            None,
            None,
            0,
        ),
        (
            "2026-12-03",
            "Service presse",
            9.5,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-02",
            "Spotify",
            11.99,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-02",
            "iCloud+",
            2.99,
            "expense",
            Some(6),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-01",
            "Loyer",
            840.0,
            "expense",
            Some(1),
            None,
            None,
            None,
            None,
            1,
        ),
        (
            "2026-12-01",
            "Courses hebdo",
            97.0,
            "expense",
            Some(2),
            None,
            None,
            None,
            None,
            0,
        ),
    ];

    for (
        index,
        (
            date,
            label,
            amount,
            kind,
            category_id,
            to_account_id,
            to_envelope_id,
            credit_id,
            credit_principal,
            recurring,
        ),
    ) in transactions.into_iter().enumerate()
    {
        conn.execute(
            "INSERT INTO transactions(id, date, label, amount, kind, category_id, account_id, to_account_id, to_envelope_id, credit_id, credit_principal, note, recurring)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8, ?9, ?10, '', ?11)",
            params![
                (index + 1) as i64,
                date,
                label,
                amount,
                kind,
                category_id,
                to_account_id,
                to_envelope_id,
                credit_id,
                credit_principal,
                recurring,
            ],
        )?;
    }

    let budgets = [
        (1_i64, 0.0),
        (2, 460.0),
        (3, 200.0),
        (4, 200.0),
        (5, 90.0),
        (6, 1.04),
        (7, 160.0),
        (8, 0.0),
        (9, 255.0),
    ];
    for (category_id, amount) in budgets {
        conn.execute(
            "INSERT INTO budgets(month, category_id, amount) VALUES ('2026-12', ?1, ?2)",
            params![category_id, amount],
        )?;
    }
    conn.execute(
        "INSERT INTO month_plans(month, expected_income, fixed_included)
         VALUES ('2026-12', 3220.0, 0)",
        [],
    )?;

    let snapshots = [
        ("2026-01", 29777.0),
        ("2026-02", 30376.0),
        ("2026-03", 30872.0),
        ("2026-04", 31499.0),
        ("2026-05", 32068.0),
        ("2026-06", 32666.0),
        ("2026-07", 33264.0),
        ("2026-08", 33760.0),
        ("2026-09", 34424.0),
        ("2026-10", 35030.0),
        ("2026-11", 36573.0),
        ("2026-12", 37510.0),
    ];
    for (month, value) in snapshots {
        conn.execute(
            "INSERT INTO net_worth_snapshots(month, value) VALUES (?1, ?2)",
            params![month, value],
        )?;
    }

    let mut shopping = demo_shopping_state();
    crate::nutrition::apply_demo_nutrition(conn, &mut shopping)?;
    validate_shopping(&shopping)?;
    write_shopping(conn, &shopping)?;
    initialize_initial_balances(conn)?;
    Ok(())
}

pub(crate) fn current_week_start() -> String {
    let today = Local::now().date_naive();
    let offset = today.weekday().num_days_from_monday() as i64;
    (today - Duration::days(offset))
        .format("%Y-%m-%d")
        .to_string()
}

fn demo_product_unit(product_id: i64) -> (&'static str, &'static str) {
    match product_id {
        1 | 3 | 4 | 11 | 16 => ("paquet", "paquets"),
        2 => ("brique", "briques"),
        5 => ("bouteille", "bouteilles"),
        6 | 8 | 10 => ("boîte", "boîtes"),
        7 => ("plaquette", "plaquettes"),
        9 => ("pot", "pots"),
        12 => ("tube", "tubes"),
        13 | 18 => ("flacon", "flacons"),
        14 => ("savon", "savons"),
        15 => ("bidon", "bidons"),
        17 => ("rouleau", "rouleaux"),
        _ => ("unité", "unités"),
    }
}

pub(crate) fn demo_shopping_state() -> ShoppingState {
    let week_start = current_week_start();
    let products = vec![
        ShoppingProduct {
            id: 1,
            name: "Café en grains 500 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 2,
            name: "Lait demi-écrémé 1 L".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 3,
            name: "Pâtes complètes 500 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 4,
            name: "Riz basmati 1 kg".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 5,
            name: "Huile d’olive vierge 75 cl".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 6,
            name: "Tomates concassées 400 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 7,
            name: "Beurre doux 250 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 8,
            name: "Œufs plein air × 6".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 9,
            name: "Yaourts nature 125 g".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 10,
            name: "Thé vert 20 sachets".to_string(),
            category: "food".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 11,
            name: "Papier toilette 12 rouleaux".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 12,
            name: "Dentifrice 75 ml".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 13,
            name: "Shampoing 400 ml".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 14,
            name: "Savon de Marseille 100 g".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 15,
            name: "Lessive 30 lavages".to_string(),
            category: "home".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 16,
            name: "Éponges × 3".to_string(),
            category: "home".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 17,
            name: "Sacs-poubelle 20 L".to_string(),
            category: "home".to_string(),
            ..ShoppingProduct::default()
        },
        ShoppingProduct {
            id: 18,
            name: "Gel douche 250 ml".to_string(),
            category: "hygiene".to_string(),
            ..ShoppingProduct::default()
        },
    ];
    let lots = vec![
        (
            1,
            1,
            "E.Leclerc",
            1.0,
            6.9,
            "2026-11-28",
            Some("2027-08-31"),
        ),
        (
            2,
            1,
            "Carrefour Market",
            0.0,
            6.7,
            "2026-10-12",
            Some("2027-07-15"),
        ),
        (
            3,
            2,
            "E.Leclerc",
            4.0,
            1.05,
            "2026-12-18",
            Some("2027-01-06"),
        ),
        (
            4,
            2,
            "Carrefour Market",
            2.0,
            1.12,
            "2026-12-15",
            Some("2027-01-08"),
        ),
        (5, 2, "Monoprix", 0.0, 1.3, "2026-11-20", Some("2027-01-02")),
        (
            6,
            3,
            "E.Leclerc",
            2.0,
            1.2,
            "2026-12-04",
            Some("2028-03-31"),
        ),
        (
            7,
            3,
            "Carrefour Market",
            0.0,
            1.15,
            "2026-11-05",
            Some("2028-02-28"),
        ),
        (
            8,
            4,
            "E.Leclerc",
            1.0,
            2.6,
            "2026-12-09",
            Some("2028-09-30"),
        ),
        (
            9,
            4,
            "Carrefour Market",
            0.0,
            2.85,
            "2026-11-10",
            Some("2028-08-31"),
        ),
        (
            10,
            5,
            "Monoprix",
            1.0,
            11.2,
            "2026-11-22",
            Some("2027-12-31"),
        ),
        (
            11,
            5,
            "Carrefour Market",
            0.0,
            9.6,
            "2026-10-20",
            Some("2027-11-30"),
        ),
        (
            12,
            6,
            "E.Leclerc",
            2.0,
            1.05,
            "2026-12-12",
            Some("2028-06-30"),
        ),
        (
            13,
            6,
            "Carrefour Market",
            1.0,
            1.15,
            "2026-11-30",
            Some("2028-05-31"),
        ),
        (
            14,
            7,
            "Carrefour Market",
            1.0,
            2.3,
            "2026-12-17",
            Some("2027-01-12"),
        ),
        (
            15,
            7,
            "E.Leclerc",
            0.0,
            2.45,
            "2026-11-25",
            Some("2027-01-20"),
        ),
        (
            16,
            8,
            "E.Leclerc",
            1.0,
            2.15,
            "2026-12-14",
            Some("2027-01-04"),
        ),
        (
            17,
            8,
            "Carrefour Market",
            0.0,
            2.35,
            "2026-12-03",
            Some("2027-01-02"),
        ),
        (
            18,
            9,
            "E.Leclerc",
            6.0,
            0.42,
            "2026-12-10",
            Some("2027-01-05"),
        ),
        (
            19,
            9,
            "Carrefour Market",
            2.0,
            0.45,
            "2026-12-08",
            Some("2027-01-07"),
        ),
        (
            20,
            10,
            "E.Leclerc",
            3.0,
            2.95,
            "2026-11-18",
            Some("2028-12-31"),
        ),
        (
            21,
            10,
            "Monoprix",
            2.0,
            2.8,
            "2026-10-22",
            Some("2028-11-30"),
        ),
        (22, 11, "E.Leclerc", 1.0, 6.1, "2026-12-02", None),
        (23, 11, "Carrefour Market", 2.0, 5.8, "2026-11-15", None),
        (
            24,
            12,
            "E.Leclerc",
            1.0,
            2.25,
            "2026-12-06",
            Some("2028-04-30"),
        ),
        (
            25,
            12,
            "Carrefour Market",
            0.0,
            2.4,
            "2026-11-01",
            Some("2028-03-31"),
        ),
        (
            26,
            13,
            "E.Leclerc",
            0.0,
            4.1,
            "2026-10-16",
            Some("2028-05-31"),
        ),
        (
            27,
            13,
            "Monoprix",
            0.0,
            3.9,
            "2026-09-28",
            Some("2028-04-30"),
        ),
        (
            28,
            14,
            "E.Leclerc",
            3.0,
            1.35,
            "2026-11-08",
            Some("2029-06-30"),
        ),
        (
            29,
            14,
            "Biocoop",
            2.0,
            1.8,
            "2026-10-25",
            Some("2029-05-31"),
        ),
        (30, 15, "Carrefour Market", 1.0, 14.2, "2026-11-27", None),
        (31, 15, "E.Leclerc", 0.0, 14.6, "2026-10-14", None),
        (32, 16, "E.Leclerc", 1.0, 1.2, "2026-12-01", None),
        (33, 16, "Carrefour Market", 0.0, 1.35, "2026-11-03", None),
        (34, 17, "E.Leclerc", 0.0, 3.6, "2026-10-18", None),
        (35, 17, "Carrefour Market", 0.0, 3.9, "2026-09-30", None),
        (
            36,
            18,
            "E.Leclerc",
            0.0,
            2.6,
            "2026-10-05",
            Some("2028-02-28"),
        ),
        (
            37,
            18,
            "Carrefour Market",
            0.0,
            2.9,
            "2026-09-22",
            Some("2028-01-31"),
        ),
    ]
    .into_iter()
    .map(
        |(id, product_id, store, quantity, unit_price, purchase_date, expiry_date)| {
            let (unit, unit_plural) = demo_product_unit(product_id);
            ShoppingLot {
                id,
                product_id,
                store: store.to_string(),
                brand: String::new(),
                unit: unit.to_string(),
                unit_plural: unit_plural.to_string(),
                quantity,
                net_quantity: 1.0,
                net_unit: unit.to_string(),
                unit_price,
                purchase_date: purchase_date.to_string(),
                expiry_date: expiry_date.map(str::to_string),
                nutrition_id: None,
                portion_quantity: None,
            }
        },
    )
    .collect();
    let recipes = vec![
        Recipe {
            id: 1,
            name: "Pâtes à la tomate".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Un plat de semaine simple, avec des tomates concassées et un filet d’huile d’olive.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 3, quantity: 0.5, unit: demo_product_unit(3).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 6, quantity: 1.0, unit: demo_product_unit(6).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 5, quantity: 0.05, unit: demo_product_unit(5).0.to_string(), ..RecipeIngredient::default() },
            ],
            target_meal_id: None,
            version: 1,
            versions: Vec::new(),
        },
        Recipe {
            id: 2,
            name: "Riz aux tomates".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Un riz crémeux cuit directement avec les tomates et un peu d’huile.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 4, quantity: 0.5, unit: demo_product_unit(4).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 6, quantity: 0.75, unit: demo_product_unit(6).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 5, quantity: 0.05, unit: demo_product_unit(5).0.to_string(), ..RecipeIngredient::default() },
            ],
            target_meal_id: None,
            version: 1,
            versions: Vec::new(),
        },
        Recipe {
            id: 3,
            name: "Œufs brouillés".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Trois œufs et une noix de beurre, prêts en quelques minutes.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 8, quantity: 0.5, unit: demo_product_unit(8).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 7, quantity: 0.3, unit: demo_product_unit(7).0.to_string(), ..RecipeIngredient::default() },
            ],
            target_meal_id: None,
            version: 1,
            versions: Vec::new(),
        },
        Recipe {
            id: 4,
            name: "Gratin de pâtes au lait".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Des pâtes fondantes au lait, avec tomates et beurre pour un dîner réconfortant.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 3, quantity: 0.5, unit: demo_product_unit(3).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 2, quantity: 1.0, unit: demo_product_unit(2).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 7, quantity: 0.3, unit: demo_product_unit(7).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 6, quantity: 0.5, unit: demo_product_unit(6).0.to_string(), ..RecipeIngredient::default() },
            ],
            target_meal_id: None,
            version: 1,
            versions: Vec::new(),
        },
        Recipe {
            id: 5,
            name: "Pâtes au beurre".to_string(),
            kind: "plat".to_string(),
            servings: 2.0,
            description: "Le classique du placard, sans viande et sans détour.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 3, quantity: 0.5, unit: demo_product_unit(3).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 7, quantity: 0.4, unit: demo_product_unit(7).0.to_string(), ..RecipeIngredient::default() },
            ],
            target_meal_id: None,
            version: 1,
            versions: Vec::new(),
        },
        Recipe {
            id: 6,
            name: "Riz au lait".to_string(),
            kind: "dessert".to_string(),
            servings: 2.0,
            description: "Un dessert doux à base de riz, de lait et d’une noix de beurre.".to_string(),
            ingredients: vec![
                RecipeIngredient { product_id: 4, quantity: 0.25, unit: demo_product_unit(4).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 2, quantity: 2.0, unit: demo_product_unit(2).0.to_string(), ..RecipeIngredient::default() },
                RecipeIngredient { product_id: 7, quantity: 0.2, unit: demo_product_unit(7).0.to_string(), ..RecipeIngredient::default() },
            ],
            target_meal_id: None,
            version: 1,
            versions: Vec::new(),
        },
    ];
    let mut menu_slots = Vec::new();
    for (day_index, lunch, dinner) in [
        (0_i64, Some(1_i64), Some(3_i64)),
        (1, Some(2), Some(4)),
        (2, Some(5), Some(3)),
        (3, Some(1), Some(6)),
        (4, None, None),
        (5, Some(4), Some(3)),
        (6, Some(1), Some(5)),
    ] {
        if let Some(recipe_id) = lunch {
            menu_slots.push(MenuSlot {
                week_start: week_start.clone(),
                day_index,
                meal: "lunch".to_string(),
                recipe_id,
                status: "planned".to_string(),
                consumed_at: None,
                portions: None,
                ..MenuSlot::default()
            });
        }
        if let Some(recipe_id) = dinner {
            menu_slots.push(MenuSlot {
                week_start: week_start.clone(),
                day_index,
                meal: "dinner".to_string(),
                recipe_id,
                status: "planned".to_string(),
                consumed_at: None,
                portions: None,
                ..MenuSlot::default()
            });
        }
    }
    let mut shopping = ShoppingState {
        products,
        lots,
        recipes,
        menu_slots,
        monthly_budget: 180.0,
        plan_overrides: Vec::new(),
        order_overrides: Vec::new(),
        order_discounts: Vec::new(),
        orders: Vec::new(),
        stock_events: Vec::new(),
        ..ShoppingState::default()
    };
    seed_initial_stock_events(&mut shopping);
    shopping
}
