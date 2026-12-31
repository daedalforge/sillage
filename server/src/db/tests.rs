use super::demo::current_week_start;
use super::finance::{insert_transaction, is_cash_kind, transaction_from_input};
use super::migrations::{column_exists, migrate_detach_provisions};
use super::schema::{schema_version, CURRENT_SCHEMA_VERSION};
use super::shopping::{migrate_shopping_payload, validate_shopping, write_shopping};
use super::*;
use chrono::Duration;

fn seeded_connection() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    configure_connection(&conn).unwrap();
    init_database(&mut conn).unwrap();
    conn
}

fn state_of(conn: &Connection) -> AppState {
    load_state(
        conn,
        Path::new("/tmp/sillage-test.db"),
        Path::new("/tmp/sillage-test-backups"),
    )
    .unwrap()
}

fn expense(
    label: &str,
    amount: f64,
    category_id: i64,
    account_id: i64,
    credit_id: Option<i64>,
) -> TransactionInput {
    TransactionInput {
        id: None,
        date: "2026-12-28".to_string(),
        label: label.to_string(),
        amount,
        kind: "expense".to_string(),
        category_id: Some(category_id),
        account_id,
        to_account_id: None,
        to_envelope_id: None,
        credit_id,
        note: String::new(),
        recurring: false,
    }
}

fn recurrence_input(label: &str, next_date: &str) -> RecurrenceInput {
    RecurrenceInput {
        id: None,
        label: label.to_string(),
        amount: 100.0,
        kind: "expense".to_string(),
        category_id: Some(1),
        account_id: 1,
        to_account_id: None,
        to_envelope_id: None,
        credit_id: None,
        note: String::new(),
        frequency: "monthly".to_string(),
        next_date: next_date.to_string(),
        end_date: None,
        active: true,
        fixed: true,
        source_transaction_id: None,
    }
}

fn provision_input(name: &str, value: f64) -> EnvelopeFullInput {
    EnvelopeFullInput {
        id: None,
        name: name.to_string(),
        kind: "provision".to_string(),
        provider: String::new(),
        contributions: value,
        supports: vec![EnvelopeSupportInput {
            name: "Liquidités".to_string(),
            value,
            color: "#c9d8cc".to_string(),
            is_cash: true,
        }],
    }
}

fn import_input(transactions: Vec<ImportTransactionInput>, keep_balance: bool) -> ImportInput {
    ImportInput {
        account_id: 1,
        expense_category_id: 9,
        income_category_id: 14,
        source: "Société Générale (CSV)".to_string(),
        keep_balance,
        transactions,
    }
}

#[test]
fn demo_seed_is_coherent() {
    let conn = seeded_connection();
    let state = state_of(&conn);
    assert_eq!(state.categories.len(), 14);
    assert_eq!(state.accounts.len(), 5);
    assert_eq!(state.transactions.len(), 35);
    assert_eq!(state.credits.len(), 3);
    assert_eq!(state.envelopes.len(), 2);
    assert_eq!(state.budgets.len(), 9);
    assert_eq!(state.snapshots.len(), 12);
    assert!(state.month_plans.iter().all(|plan| !plan.fixed_included));
    assert_eq!(compute_net_worth(&conn).unwrap(), 37510.0);
    assert_eq!(
        state
            .envelopes
            .iter()
            .map(|envelope| envelope
                .supports
                .iter()
                .map(|support| support.value)
                .sum::<f64>())
            .sum::<f64>(),
        36940.0
    );
    for account in &state.accounts {
        if is_cash_kind(&account.kind) {
            let flow: f64 = state
                .transactions
                .iter()
                .map(|transaction| match transaction.kind.as_str() {
                    "income" if transaction.account_id == account.id => transaction.amount,
                    "expense" if transaction.account_id == account.id => -transaction.amount,
                    "transfer" if transaction.account_id == account.id => -transaction.amount,
                    "transfer" if transaction.to_account_id == Some(account.id) => {
                        transaction.amount
                    }
                    _ => 0.0,
                })
                .sum();
            assert!(
                (account.initial_balance + flow - account.balance).abs() < 0.005,
                "le solde initial du compte {} doit expliquer son solde actuel",
                account.name
            );
        } else {
            assert!((account.initial_balance - account.balance).abs() < 0.005);
        }
    }
}

#[test]
fn shopping_demo_seed_contains_stock_recipes_and_menu() {
    let conn = seeded_connection();
    let state = state_of(&conn);
    let shopping = &state.shopping;

    assert_eq!(shopping.products.len(), 18);
    assert_eq!(shopping.lots.len(), 37);
    assert_eq!(shopping.recipes.len(), 6);
    assert_eq!(shopping.menu_slots.len(), 12);
    assert_eq!(shopping.monthly_budget, 180.0);
    assert!(shopping.plan_overrides.is_empty());
    assert!(shopping.order_overrides.is_empty());
    assert!(!shopping.stock_events.is_empty());
    assert!(shopping
        .stock_events
        .iter()
        .all(|event| event.kind == "purchase" && !event.reversed));
    assert!(shopping
        .menu_slots
        .iter()
        .all(|slot| slot.week_start == current_week_start()));
    validate_shopping(shopping).unwrap();
    assert_eq!(state.nutrition.len(), 9);
    let pasta = shopping
        .products
        .iter()
        .find(|product| product.name == "Pâtes complètes 500 g")
        .unwrap();
    assert!(pasta.nutrition_id.is_some());
    let pasta_lot = shopping
        .lots
        .iter()
        .find(|lot| lot.product_id == pasta.id)
        .unwrap();
    assert_eq!(pasta_lot.net_quantity, 500.0);
    assert_eq!(pasta_lot.net_unit, "g");

    let stock_value: f64 = shopping
        .lots
        .iter()
        .map(|lot| lot.quantity * lot.unit_price)
        .sum();
    assert!((stock_value - 98.11).abs() < 0.005);
}

#[test]
fn shopping_state_round_trips_and_is_validated() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    shopping.monthly_budget = 210.0;
    shopping.plan_overrides.push(ShoppingPlanOverride {
        month: "2026-12".to_string(),
        product_id: 1,
        quantity: Some(4.0),
        store: Some("Carrefour Market".to_string()),
        included: false,
    });
    save_shopping(&mut conn, shopping.clone()).unwrap();

    let loaded = state_of(&conn).shopping;
    assert_eq!(loaded.monthly_budget, 210.0);
    let plan_override = loaded.plan_overrides.first().unwrap();
    assert_eq!(plan_override.product_id, 1);
    assert_eq!(plan_override.quantity, Some(4.0));
    assert_eq!(plan_override.store.as_deref(), Some("Carrefour Market"));
    assert!(!plan_override.included);

    let mut invalid = shopping.clone();
    invalid.lots[0].product_id = 999;
    assert!(save_shopping(&mut conn, invalid).is_err());

    let mut non_food_recipe = shopping.clone();
    non_food_recipe.recipes[0].ingredients[0].product_id = 11;
    assert!(save_shopping(&mut conn, non_food_recipe).is_err());

    let mut chat_product = shopping.clone();
    chat_product.products[10].category = "chat".to_string();
    save_shopping(&mut conn, chat_product.clone()).unwrap();
    let mut chat_recipe = chat_product;
    chat_recipe.recipes[0].ingredients[0].product_id = 11;
    assert!(save_shopping(&mut conn, chat_recipe).is_err());

    let mut duplicate_slot = shopping;
    duplicate_slot.menu_slots.push(MenuSlot {
        week_start: current_week_start(),
        day_index: 0,
        meal: "lunch".to_string(),
        recipe_id: 1,
        status: "planned".to_string(),
        consumed_at: None,
        portions: None,
        ..MenuSlot::default()
    });
    assert!(save_shopping(&mut conn, duplicate_slot).is_err());
}

#[test]
fn shopping_order_overrides_round_trip_and_are_validated() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    shopping.order_overrides.push(ShoppingOrderOverride {
        start_date: "2026-12-26".to_string(),
        product_id: 1,
        store: Some("Carrefour Market".to_string()),
        quantity: Some(2.5),
        unit_price: Some(3.4),
        included: false,
    });

    let json = serde_json::to_value(&shopping).unwrap();
    assert_eq!(
        json["orderOverrides"][0]["startDate"].as_str(),
        Some("2026-12-26")
    );
    assert_eq!(json["orderOverrides"][0]["unitPrice"].as_f64(), Some(3.4));

    save_shopping(&mut conn, shopping.clone()).unwrap();
    let loaded = state_of(&conn).shopping;
    let order_override = loaded.order_overrides.first().unwrap();
    assert_eq!(order_override.start_date, "2026-12-26");
    assert_eq!(order_override.product_id, 1);
    assert_eq!(order_override.store.as_deref(), Some("Carrefour Market"));
    assert_eq!(order_override.quantity, Some(2.5));
    assert_eq!(order_override.unit_price, Some(3.4));
    assert!(!order_override.included);

    let mut unknown_product = shopping.clone();
    unknown_product.order_overrides[0].product_id = 999;
    assert!(save_shopping(&mut conn, unknown_product).is_err());

    let mut negative_quantity = shopping.clone();
    negative_quantity.order_overrides[0].quantity = Some(-1.0);
    assert!(save_shopping(&mut conn, negative_quantity).is_err());

    let mut duplicate = shopping;
    duplicate.order_overrides.push(ShoppingOrderOverride {
        start_date: "2026-12-26".to_string(),
        product_id: 1,
        store: None,
        quantity: None,
        unit_price: None,
        included: true,
    });
    assert!(save_shopping(&mut conn, duplicate).is_err());

    let mut with_discount = state_of(&conn).shopping;
    with_discount
        .order_discounts
        .push(ShoppingOrderDiscountOverride {
            start_date: "2026-12-26".to_string(),
            store: "Carrefour Market".to_string(),
            amount: 2.5,
        });
    save_shopping(&mut conn, with_discount.clone()).unwrap();
    let loaded = state_of(&conn).shopping;
    assert_eq!(loaded.order_discounts[0].store, "Carrefour Market");
    assert_eq!(loaded.order_discounts[0].amount, 2.5);

    let mut duplicate_discount = with_discount.clone();
    duplicate_discount
        .order_discounts
        .push(ShoppingOrderDiscountOverride {
            start_date: "2026-12-26".to_string(),
            store: "Carrefour Market".to_string(),
            amount: 1.0,
        });
    assert!(save_shopping(&mut conn, duplicate_discount).is_err());

    let mut negative_discount = with_discount.clone();
    negative_discount.order_discounts[0].amount = -1.0;
    assert!(save_shopping(&mut conn, negative_discount).is_err());

    let mut empty_discount_store = with_discount;
    empty_discount_store.order_discounts[0].store = "  ".to_string();
    assert!(save_shopping(&mut conn, empty_discount_store).is_err());
}

#[test]
fn shopping_orders_round_trip_and_are_validated() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    shopping.orders.push(ShoppingOrder {
        id: 1,
        kind: "purchase".to_string(),
        start_date: "2026-12-26".to_string(),
        created_at: "2026-12-26".to_string(),
        validated_at: None,
        account_id: None,
        lines: vec![ShoppingOrderLine {
            product_id: 1,
            lot_id: None,
            store: Some("Carrefour Market".to_string()),
            brand: String::new(),
            unit: "paquet".to_string(),
            unit_plural: "paquets".to_string(),
            net_quantity: 500.0,
            net_unit: "g".to_string(),
            quantity: 0.125,
            unit_price: Some(3.4),
            added: false,
        }],
        discounts: vec![ShoppingOrderDiscount {
            store: "Carrefour Market".to_string(),
            amount: 2.0,
        }],
    });

    let json = serde_json::to_value(&shopping).unwrap();
    assert_eq!(json["orders"][0]["startDate"].as_str(), Some("2026-12-26"));
    assert_eq!(json["orders"][0]["validatedAt"], serde_json::Value::Null);
    assert_eq!(json["orders"][0]["lines"][0]["productId"].as_i64(), Some(1));
    assert_eq!(
        json["orders"][0]["lines"][0]["quantity"].as_f64(),
        Some(0.125)
    );
    assert_eq!(
        json["orders"][0]["lines"][0]["unitPrice"].as_f64(),
        Some(3.4)
    );
    assert_eq!(
        json["orders"][0]["lines"][0]["added"],
        serde_json::Value::Bool(false)
    );
    assert_eq!(
        json["orders"][0]["discounts"][0]["store"].as_str(),
        Some("Carrefour Market")
    );
    assert_eq!(
        json["orders"][0]["discounts"][0]["amount"].as_f64(),
        Some(2.0)
    );

    save_shopping(&mut conn, shopping.clone()).unwrap();
    let loaded = state_of(&conn).shopping;
    let order = loaded.orders.first().unwrap();
    assert_eq!(order.id, 1);
    assert_eq!(order.start_date, "2026-12-26");
    assert_eq!(order.created_at, "2026-12-26");
    assert_eq!(order.validated_at, None);
    let line = order.lines.first().unwrap();
    assert_eq!(line.product_id, 1);
    assert_eq!(line.store.as_deref(), Some("Carrefour Market"));
    assert_eq!(line.quantity, 0.125);
    assert_eq!(line.unit_price, Some(3.4));
    assert!(!line.added);
    let discount = order.discounts.first().unwrap();
    assert_eq!(discount.store, "Carrefour Market");
    assert_eq!(discount.amount, 2.0);

    let mut unknown_product = shopping.clone();
    unknown_product.orders[0].lines[0].product_id = 999;
    assert!(save_shopping(&mut conn, unknown_product).is_err());

    let mut duplicate_line = shopping.clone();
    duplicate_line.orders[0].lines.push(ShoppingOrderLine {
        product_id: 1,
        lot_id: None,
        store: None,
        brand: String::new(),
        unit: "paquet".to_string(),
        unit_plural: "paquets".to_string(),
        net_quantity: 500.0,
        net_unit: "g".to_string(),
        quantity: 1.0,
        unit_price: None,
        added: true,
    });
    assert!(save_shopping(&mut conn, duplicate_line).is_err());

    let mut zero_quantity = shopping.clone();
    zero_quantity.orders[0].lines[0].quantity = 0.0;
    assert!(save_shopping(&mut conn, zero_quantity).is_err());

    let mut negative_price = shopping.clone();
    negative_price.orders[0].lines[0].unit_price = Some(-1.0);
    assert!(save_shopping(&mut conn, negative_price).is_err());

    let mut empty_store = shopping.clone();
    empty_store.orders[0].lines[0].store = Some("  ".to_string());
    assert!(save_shopping(&mut conn, empty_store).is_err());

    let mut duplicate_discount = shopping.clone();
    duplicate_discount.orders[0]
        .discounts
        .push(ShoppingOrderDiscount {
            store: "Carrefour Market".to_string(),
            amount: 1.0,
        });
    assert!(save_shopping(&mut conn, duplicate_discount).is_err());

    let mut negative_discount = shopping.clone();
    negative_discount.orders[0].discounts[0].amount = -1.0;
    assert!(save_shopping(&mut conn, negative_discount).is_err());

    let mut empty_discount_store = shopping.clone();
    empty_discount_store.orders[0].discounts[0].store = "  ".to_string();
    assert!(save_shopping(&mut conn, empty_discount_store).is_err());

    let mut duplicate_order = shopping.clone();
    duplicate_order.orders.push(ShoppingOrder {
        id: 1,
        kind: "purchase".to_string(),
        start_date: "2026-12-26".to_string(),
        created_at: "2026-12-26".to_string(),
        validated_at: None,
        account_id: None,
        lines: Vec::new(),
        discounts: Vec::new(),
    });
    assert!(save_shopping(&mut conn, duplicate_order).is_err());

    let mut bad_kind = shopping.clone();
    bad_kind.orders[0].kind = "unknown".to_string();
    assert!(save_shopping(&mut conn, bad_kind).is_err());

    let mut bad_date = shopping;
    bad_date.orders[0].start_date = "26/12/2026".to_string();
    assert!(save_shopping(&mut conn, bad_date).is_err());
}

#[test]
fn shopping_order_validation_saves_transactions_and_marks_order() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    shopping.default_order_account_id = Some(1);
    shopping.orders.push(ShoppingOrder {
        id: 1,
        kind: "purchase".to_string(),
        start_date: "2026-12-26".to_string(),
        created_at: "2026-12-26".to_string(),
        validated_at: None,
        account_id: Some(1),
        lines: vec![ShoppingOrderLine {
            product_id: 1,
            lot_id: None,
            store: Some("Carrefour Market".to_string()),
            brand: String::new(),
            unit: "paquet".to_string(),
            unit_plural: "paquets".to_string(),
            net_quantity: 500.0,
            net_unit: "g".to_string(),
            quantity: 2.0,
            unit_price: Some(3.4),
            added: false,
        }],
        discounts: vec![ShoppingOrderDiscount {
            store: "Carrefour Market".to_string(),
            amount: 1.0,
        }],
    });
    save_shopping(&mut conn, shopping.clone()).unwrap();

    let before = state_of(&conn);
    let before_balance = before
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;
    let before_transactions = before.transactions.len();

    let mut validated = state_of(&conn).shopping;
    validated.orders[0].validated_at = Some("2026-12-28".to_string());
    save_shopping_order(
        &mut conn,
        1,
        validated.clone(),
        vec![TransactionInput {
            id: None,
            date: "2026-12-28".to_string(),
            label: "Courses — Carrefour Market (bon #1)".to_string(),
            amount: 5.8,
            kind: "expense".to_string(),
            category_id: Some(7),
            account_id: 1,
            to_account_id: None,
            to_envelope_id: None,
            credit_id: None,
            note: "Bon de commande #1".to_string(),
            recurring: false,
        }],
    )
    .unwrap();

    let after = state_of(&conn);
    assert_eq!(
        after.shopping.orders[0].validated_at.as_deref(),
        Some("2026-12-28")
    );
    assert_eq!(after.shopping.orders[0].account_id, Some(1));
    assert_eq!(after.shopping.default_order_account_id, Some(1));
    assert_eq!(after.transactions.len(), before_transactions + 1);
    let created = after
        .transactions
        .iter()
        .find(|transaction| transaction.label == "Courses — Carrefour Market (bon #1)")
        .unwrap();
    assert_eq!(created.amount, 5.8);
    assert_eq!(created.kind, "expense");
    assert_eq!(created.category_id, Some(7));
    assert_eq!(created.account_id, 1);
    let after_balance = after
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;
    assert_eq!(after_balance, round2(before_balance - 5.8));

    assert!(save_shopping_order(
        &mut conn,
        1,
        validated,
        vec![TransactionInput {
            id: None,
            date: "2026-12-28".to_string(),
            label: "Courses — Carrefour Market (bon #1)".to_string(),
            amount: 5.8,
            kind: "expense".to_string(),
            category_id: Some(7),
            account_id: 1,
            to_account_id: None,
            to_envelope_id: None,
            credit_id: None,
            note: "Bon de commande #1".to_string(),
            recurring: false,
        }],
    )
    .is_err());
    assert_eq!(state_of(&conn).transactions.len(), before_transactions + 1);
}

#[test]
fn shopping_return_order_credits_account_and_accepts_return_event() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    let lot_index = shopping
        .lots
        .iter()
        .position(|lot| lot.product_id == 1 && lot.quantity > 0.0)
        .unwrap();
    let lot_id = shopping.lots[lot_index].id;
    let initial_qty = shopping.lots[lot_index].quantity;
    let returned_qty = (initial_qty / 2.0).min(1.0);
    let unit = shopping.lots[lot_index].unit.clone();
    let unit_plural = shopping.lots[lot_index].unit_plural.clone();
    let net_quantity = shopping.lots[lot_index].net_quantity;
    let net_unit = shopping.lots[lot_index].net_unit.clone();
    let store = shopping.lots[lot_index].store.clone();
    let refund_amount = 4.5;

    shopping.orders.push(ShoppingOrder {
        id: 10,
        kind: "return".to_string(),
        start_date: "2026-12-28".to_string(),
        created_at: "2026-12-28".to_string(),
        validated_at: None,
        account_id: Some(1),
        lines: vec![ShoppingOrderLine {
            product_id: 1,
            lot_id: Some(lot_id),
            store: Some(store.clone()),
            brand: String::new(),
            unit,
            unit_plural,
            net_quantity,
            net_unit,
            quantity: returned_qty,
            unit_price: Some(refund_amount / returned_qty),
            added: true,
        }],
        discounts: Vec::new(),
    });
    save_shopping(&mut conn, shopping).unwrap();

    let before = state_of(&conn);
    let before_balance = before
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;

    let mut validated = state_of(&conn).shopping;
    validated.orders[0].validated_at = Some("2026-12-29".to_string());
    validated.lots[lot_index].quantity -= returned_qty;
    let next_event_id = validated
        .stock_events
        .iter()
        .map(|event| event.id)
        .max()
        .unwrap_or(0)
        + 1;
    validated.stock_events.push(StockEvent {
        id: next_event_id,
        date: "2026-12-29".to_string(),
        kind: "return".to_string(),
        label: "Retour du 28 déc.".to_string(),
        product_id: 1,
        items: vec![StockEventItem {
            lot_id,
            delta: -returned_qty,
        }],
        menu: None,
        order_id: Some(10),
        reversed: false,
        reverses_event_id: None,
    });

    save_shopping_order(
        &mut conn,
        10,
        validated,
        vec![TransactionInput {
            id: None,
            date: "2026-12-29".to_string(),
            label: format!("Remboursement — {store} (retour #10)"),
            amount: refund_amount,
            kind: "income".to_string(),
            category_id: Some(12),
            account_id: 1,
            to_account_id: None,
            to_envelope_id: None,
            credit_id: None,
            note: "Bon de retour #10".to_string(),
            recurring: false,
        }],
    )
    .unwrap();

    let after = state_of(&conn);
    assert_eq!(after.shopping.orders[0].kind, "return");
    assert_eq!(
        after.shopping.orders[0].validated_at.as_deref(),
        Some("2026-12-29")
    );
    let after_balance = after
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;
    assert_eq!(after_balance, round2(before_balance + refund_amount));
    assert!(after
        .shopping
        .stock_events
        .iter()
        .any(|event| event.kind == "return" && event.order_id == Some(10)));
}

#[test]
fn shopping_menu_accepts_breakfast_and_rejects_unknown_meal() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    shopping.menu_slots.push(MenuSlot {
        week_start: current_week_start(),
        day_index: 0,
        meal: "breakfast".to_string(),
        recipe_id: 1,
        status: "planned".to_string(),
        consumed_at: None,
        portions: None,
        ..MenuSlot::default()
    });
    save_shopping(&mut conn, shopping.clone()).unwrap();
    assert_eq!(
        state_of(&conn)
            .shopping
            .menu_slots
            .iter()
            .filter(|slot| slot.meal == "breakfast")
            .count(),
        1
    );

    shopping.menu_slots.push(MenuSlot {
        week_start: current_week_start(),
        day_index: 0,
        meal: "brunch".to_string(),
        recipe_id: 1,
        status: "planned".to_string(),
        consumed_at: None,
        portions: None,
        ..MenuSlot::default()
    });
    assert!(save_shopping(&mut conn, shopping).is_err());
}

#[test]
fn shopping_stock_events_guard_lot_quantity() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    assert!(!shopping.stock_events.is_empty());

    let mut untracked = shopping.clone();
    untracked.lots[0].quantity += 1.0;
    assert!(save_shopping(&mut conn, untracked).is_err());

    let next_lot_id = shopping.lots.iter().map(|lot| lot.id).max().unwrap_or(0) + 1;
    let product_id = shopping.lots[0].product_id;
    shopping.lots.push(ShoppingLot {
        id: next_lot_id,
        product_id,
        store: "Test".to_string(),
        brand: String::new(),
        unit: "paquet".to_string(),
        unit_plural: "paquets".to_string(),
        quantity: 1.0,
        net_quantity: 500.0,
        net_unit: "g".to_string(),
        unit_price: 2.0,
        purchase_date: "2026-12-28".to_string(),
        expiry_date: None,
        nutrition_id: None,
        portion_quantity: None,
    });
    let next_event_id = shopping
        .stock_events
        .iter()
        .map(|event| event.id)
        .max()
        .unwrap_or(0)
        + 1;
    shopping.stock_events.push(StockEvent {
        id: next_event_id,
        date: "2026-12-28".to_string(),
        kind: "purchase".to_string(),
        label: "Achat".to_string(),
        product_id,
        items: vec![StockEventItem {
            lot_id: next_lot_id,
            delta: 1.0,
        }],
        menu: None,
        order_id: Some(7),
        reversed: false,
        reverses_event_id: None,
    });
    save_shopping(&mut conn, shopping.clone()).unwrap();

    let mut bad_reversal = shopping.clone();
    let next_reversal_id = next_event_id + 1;
    bad_reversal.stock_events.push(StockEvent {
        id: next_reversal_id,
        date: "2026-12-29".to_string(),
        kind: "reversal".to_string(),
        label: "Annulation".to_string(),
        product_id,
        items: vec![StockEventItem {
            lot_id: next_lot_id,
            delta: -1.0,
        }],
        menu: None,
        order_id: None,
        reversed: false,
        reverses_event_id: Some(next_event_id),
    });
    assert!(save_shopping(&mut conn, bad_reversal).is_err());

    shopping
        .stock_events
        .iter_mut()
        .find(|event| event.id == next_event_id)
        .unwrap()
        .reversed = true;
    shopping.stock_events.push(StockEvent {
        id: next_reversal_id,
        date: "2026-12-29".to_string(),
        kind: "reversal".to_string(),
        label: "Annulation".to_string(),
        product_id,
        items: vec![StockEventItem {
            lot_id: next_lot_id,
            delta: -1.0,
        }],
        menu: None,
        order_id: None,
        reversed: false,
        reverses_event_id: Some(next_event_id),
    });
    shopping
        .lots
        .iter_mut()
        .find(|lot| lot.id == next_lot_id)
        .unwrap()
        .quantity = 0.0;
    save_shopping(&mut conn, shopping).unwrap();
}

#[test]
fn shopping_stock_events_are_seeded_for_existing_lots() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    shopping.stock_events.clear();
    write_shopping(&conn, &shopping).unwrap();

    init_database(&mut conn).unwrap();
    let migrated = state_of(&conn).shopping;
    let positive_lots = migrated
        .lots
        .iter()
        .filter(|lot| lot.quantity > 1e-9)
        .count();
    assert_eq!(migrated.stock_events.len(), positive_lots);
    assert!(migrated
        .stock_events
        .iter()
        .all(|event| event.kind == "purchase"));
    validate_shopping(&migrated).unwrap();
}

#[test]
fn shopping_state_is_seeded_for_existing_demo_and_cleared_for_blank() {
    let mut conn = seeded_connection();
    conn.execute("DELETE FROM shopping_state", []).unwrap();
    init_database(&mut conn).unwrap();
    assert_eq!(state_of(&conn).shopping.products.len(), 18);

    reset_data(&mut conn, "blank").unwrap();
    let shopping = state_of(&conn).shopping;
    assert!(shopping.products.is_empty());
    assert!(shopping.lots.is_empty());
    assert!(shopping.recipes.is_empty());
    assert!(shopping.menu_slots.is_empty());
    assert_eq!(shopping.monthly_budget, 0.0);

    reset_data(&mut conn, "demo").unwrap();
    assert_eq!(state_of(&conn).shopping.products.len(), 18);
}

#[test]
fn savings_goals_are_saved_and_loaded_with_defaults() {
    let mut conn = seeded_connection();
    let defaults = state_of(&conn).settings;
    assert_eq!(defaults.emergency_savings_months, 6);
    assert_eq!(defaults.emergency_savings_rate, 0.0);
    assert_eq!(defaults.investment_rate, 0.0);

    save_goals(
        &mut conn,
        GoalsInput {
            emergency_savings_months: 9,
            emergency_savings_rate: 12.5,
            investment_rate: 20.0,
        },
    )
    .unwrap();
    let saved = state_of(&conn).settings;
    assert_eq!(saved.emergency_savings_months, 9);
    assert_eq!(saved.emergency_savings_rate, 12.5);
    assert_eq!(saved.investment_rate, 20.0);
}

#[test]
fn savings_goals_reject_out_of_range_values() {
    let mut conn = seeded_connection();
    for input in [
        GoalsInput {
            emergency_savings_months: -1,
            emergency_savings_rate: 10.0,
            investment_rate: 20.0,
        },
        GoalsInput {
            emergency_savings_months: 121,
            emergency_savings_rate: 10.0,
            investment_rate: 20.0,
        },
        GoalsInput {
            emergency_savings_months: 6,
            emergency_savings_rate: 100.1,
            investment_rate: 20.0,
        },
        GoalsInput {
            emergency_savings_months: 6,
            emergency_savings_rate: 10.0,
            investment_rate: -0.1,
        },
    ] {
        assert!(save_goals(&mut conn, input).is_err());
    }
}

#[test]
fn month_goals_can_be_saved_updated_and_cleared() {
    let mut conn = seeded_connection();
    save_month_goals(
        &mut conn,
        MonthGoalsInput {
            month: "2027-01".to_string(),
            savings: Some(150.0),
            investment: Some(0.0),
        },
    )
    .unwrap();
    let saved = state_of(&conn).month_goals;
    assert_eq!(saved.len(), 1);
    assert_eq!(saved[0].month, "2027-01");
    assert_eq!(saved[0].savings, Some(150.0));
    assert_eq!(saved[0].investment, Some(0.0));

    save_month_goals(
        &mut conn,
        MonthGoalsInput {
            month: "2027-01".to_string(),
            savings: None,
            investment: Some(40.0),
        },
    )
    .unwrap();
    let updated = state_of(&conn).month_goals;
    assert_eq!(updated[0].savings, None);
    assert_eq!(updated[0].investment, Some(40.0));

    save_month_goals(
        &mut conn,
        MonthGoalsInput {
            month: "2027-01".to_string(),
            savings: None,
            investment: None,
        },
    )
    .unwrap();
    assert!(state_of(&conn).month_goals.is_empty());
}

#[test]
fn month_goals_reject_negative_values() {
    let mut conn = seeded_connection();
    for input in [
        MonthGoalsInput {
            month: "2027-01".to_string(),
            savings: Some(-1.0),
            investment: None,
        },
        MonthGoalsInput {
            month: "2027-01".to_string(),
            savings: None,
            investment: Some(-0.01),
        },
        MonthGoalsInput {
            month: "2027-01".to_string(),
            savings: Some(f64::NAN),
            investment: None,
        },
    ] {
        assert!(save_month_goals(&mut conn, input).is_err());
    }
}

#[test]
fn changing_an_initial_balance_preserves_the_current_balance_equation() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let checking_before = before
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .clone();
    save_account(
        &mut conn,
        AccountInput {
            id: Some(1),
            name: "Compte courant".to_string(),
            kind: "checking".to_string(),
            provider: "BoursoBank".to_string(),
            initial_balance: 4000.0,
            note: "Compte du quotidien".to_string(),
        },
    )
    .unwrap();
    let after = state_of(&conn);
    let checking_after = after
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap();
    assert_eq!(checking_after.initial_balance, 4000.0);
    assert_eq!(
        checking_after.balance,
        checking_before.balance + (4000.0 - checking_before.initial_balance)
    );
}

#[test]
fn a_new_account_starts_at_its_initial_balance() {
    let mut conn = seeded_connection();
    save_account(
        &mut conn,
        AccountInput {
            id: None,
            name: "Compte test".to_string(),
            kind: "checking".to_string(),
            provider: String::new(),
            initial_balance: 500.0,
            note: String::new(),
        },
    )
    .unwrap();
    let state = state_of(&conn);
    let account = state
        .accounts
        .iter()
        .find(|account| account.name == "Compte test")
        .unwrap();
    assert_eq!(account.initial_balance, 500.0);
    assert_eq!(account.balance, 500.0);
}

#[test]
fn legacy_accounts_receive_initial_balances_on_migration() {
    let mut conn = seeded_connection();
    conn.execute_batch(
        "ALTER TABLE accounts DROP COLUMN initial_balance;
         PRAGMA user_version = 0;",
    )
    .unwrap();
    init_database(&mut conn).unwrap();
    let state = state_of(&conn);
    let checking = state
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap();
    assert!((checking.initial_balance - 3059.96).abs() < 0.005);
    assert_eq!(checking.balance, 3240.0);
}

#[test]
fn legacy_cash_only_other_envelopes_become_provisions() {
    let mut conn = Connection::open_in_memory().unwrap();
    configure_connection(&conn).unwrap();
    conn.execute_batch(
        "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
         INSERT INTO settings(key, value) VALUES ('initialized', '1');
         CREATE TABLE envelopes (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           name TEXT NOT NULL,
           kind TEXT NOT NULL CHECK (kind IN ('pea', 'av', 'cto', 'other')),
           provider TEXT NOT NULL DEFAULT '',
           contributions REAL NOT NULL DEFAULT 0
         );
         CREATE TABLE supports (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           envelope_id INTEGER NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
           name TEXT NOT NULL,
           value REAL NOT NULL DEFAULT 0,
           color TEXT NOT NULL DEFAULT '#5f8771',
           is_cash INTEGER NOT NULL DEFAULT 0
         );
         INSERT INTO envelopes(id, name, kind, provider, contributions) VALUES
           (1, 'Impôt', 'other', '', 300),
           (2, 'Autre placement', 'other', '', 500);
         INSERT INTO supports(envelope_id, name, value, color, is_cash) VALUES
           (1, 'Liquidités', 300, '#c9d8cc', 1),
           (2, 'Actions', 500, '#5f8771', 0);",
    )
    .unwrap();

    init_database(&mut conn).unwrap();
    let envelopes = query_envelopes(&conn).unwrap();
    assert_eq!(envelopes.len(), 2);
    let provision = envelopes.iter().find(|envelope| envelope.id == 1).unwrap();
    assert_eq!(provision.kind, "provision");
    assert_eq!(provision.supports.len(), 1);
    let placement = envelopes.iter().find(|envelope| envelope.id == 2).unwrap();
    assert_eq!(placement.kind, "other");
    let accounts = query_accounts(&conn).unwrap();
    assert!(accounts.is_empty());
    assert_eq!(compute_net_worth(&conn).unwrap(), 500.0);

    let mut check = conn.prepare("PRAGMA foreign_key_check").unwrap();
    assert!(check.query([]).unwrap().next().unwrap().is_none());
}

#[test]
fn provision_transfers_debit_source_accounts_without_changing_net_worth() {
    let mut conn = seeded_connection();
    let net_worth_before = compute_net_worth(&conn).unwrap();
    let before = state_of(&conn);
    let checking_before = before
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;
    let savings_before = before
        .accounts
        .iter()
        .find(|account| account.id == 2)
        .unwrap()
        .balance;

    save_envelope_full(&mut conn, provision_input("Impôt", 300.0)).unwrap();
    let state = state_of(&conn);
    let provision = state
        .envelopes
        .iter()
        .find(|envelope| envelope.kind == "provision")
        .unwrap();
    assert_eq!(
        provision
            .supports
            .iter()
            .map(|support| support.value)
            .sum::<f64>(),
        300.0
    );
    assert_eq!(
        state
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        checking_before
    );
    assert_eq!(compute_net_worth(&conn).unwrap(), net_worth_before);

    let provision_id = provision.id;
    let transfer = |source: i64, amount: f64| TransactionInput {
        id: None,
        date: "2026-12-28".to_string(),
        label: "Provision".to_string(),
        amount,
        kind: "transfer".to_string(),
        category_id: None,
        account_id: source,
        to_account_id: None,
        to_envelope_id: Some(provision_id),
        credit_id: None,
        note: String::new(),
        recurring: false,
    };

    save_transaction(&mut conn, transfer(1, 100.0)).unwrap();
    let state = state_of(&conn);
    assert_eq!(
        state
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        checking_before - 100.0
    );
    let provision = state
        .envelopes
        .iter()
        .find(|envelope| envelope.id == provision_id)
        .unwrap();
    assert_eq!(
        provision
            .supports
            .iter()
            .map(|support| support.value)
            .sum::<f64>(),
        400.0
    );
    assert_eq!(compute_net_worth(&conn).unwrap(), net_worth_before);

    save_transaction(&mut conn, transfer(2, 50.0)).unwrap();
    let state = state_of(&conn);
    assert_eq!(
        state
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        checking_before - 100.0
    );
    assert_eq!(
        state
            .accounts
            .iter()
            .find(|account| account.id == 2)
            .unwrap()
            .balance,
        savings_before - 50.0
    );
    let provision = state
        .envelopes
        .iter()
        .find(|envelope| envelope.id == provision_id)
        .unwrap();
    assert_eq!(
        provision
            .supports
            .iter()
            .map(|support| support.value)
            .sum::<f64>(),
        450.0
    );
    assert_eq!(compute_net_worth(&conn).unwrap(), net_worth_before);
}

#[test]
fn legacy_provision_is_detached_and_holder_balance_corrected() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let checking_before = before
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;

    conn.execute(
        "ALTER TABLE envelopes
         ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO envelopes(id, name, kind, provider, contributions, account_id)
         VALUES (100, 'Impôt', 'provision', '', 300, 1)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO supports(envelope_id, name, value, color, is_cash)
         VALUES (100, 'Liquidités', 300, '#c9d8cc', 1)",
        [],
    )
    .unwrap();
    conn.execute(
        "UPDATE accounts SET balance = ROUND(balance + 300, 2) WHERE id = 1",
        [],
    )
    .unwrap();

    migrate_detach_provisions(&mut conn).unwrap();

    assert!(!column_exists(&conn, "envelopes", "account_id").unwrap());
    let state = state_of(&conn);
    let provision = state
        .envelopes
        .iter()
        .find(|envelope| envelope.id == 100)
        .unwrap();
    assert_eq!(
        provision
            .supports
            .iter()
            .map(|support| support.value)
            .sum::<f64>(),
        300.0
    );
    assert_eq!(
        state
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        checking_before
    );
}

#[test]
fn account_is_not_bound_to_provisions() {
    let mut conn = seeded_connection();
    reset_data(&mut conn, "blank").unwrap();
    save_account(
        &mut conn,
        AccountInput {
            id: None,
            name: "Compte".to_string(),
            kind: "checking".to_string(),
            provider: String::new(),
            initial_balance: 1000.0,
            note: String::new(),
        },
    )
    .unwrap();
    save_envelope_full(&mut conn, provision_input("Impôt", 300.0)).unwrap();
    let state = state_of(&conn);
    let account_id = state.accounts[0].id;
    delete_account(&mut conn, account_id).unwrap();
    let state = state_of(&conn);
    assert!(state.accounts.is_empty());
    assert_eq!(state.envelopes.len(), 1);
}

#[test]
fn expense_moves_balance_and_can_be_edited_and_deleted() {
    let mut conn = seeded_connection();
    let before = compute_net_worth(&conn).unwrap();
    save_transaction(&mut conn, expense("Test", 10.0, 2, 1, None)).unwrap();
    let after = state_of(&conn);
    assert_eq!(
        after
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        3230.0
    );
    assert_eq!(compute_net_worth(&conn).unwrap(), before);
    let id: i64 = conn
        .query_row(
            "SELECT id FROM transactions WHERE label = 'Test'",
            [],
            |row| row.get(0),
        )
        .unwrap();

    let mut update = expense("Test", 20.0, 2, 1, None);
    update.id = Some(id);
    save_transaction(&mut conn, update).unwrap();
    assert_eq!(
        state_of(&conn)
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        3220.0
    );

    delete_transaction(&mut conn, id).unwrap();
    assert_eq!(
        state_of(&conn)
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        3240.0
    );
    assert_eq!(compute_net_worth(&conn).unwrap(), before);
}

#[test]
fn import_transactions_updates_balance_categories_and_deduplicates() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let balance_before = before
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;
    let input = import_input(
        vec![
            ImportTransactionInput {
                date: "2026-10-05".to_string(),
                label: "Salaire".to_string(),
                amount: 1200.0,
                key: "csv-1|salaire".to_string(),
                category_id: None,
            },
            ImportTransactionInput {
                date: "2026-10-06".to_string(),
                label: "Boulangerie".to_string(),
                amount: -8.1,
                key: "csv-1|boulangerie".to_string(),
                category_id: Some(2),
            },
        ],
        false,
    );

    import_transactions(&mut conn, input.clone()).unwrap();
    let after = state_of(&conn);
    let account_after = after
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap();
    assert!((account_after.balance - (balance_before + 1200.0 - 8.1)).abs() < 0.005);
    let imported: Vec<&Transaction> = after
        .transactions
        .iter()
        .filter(|transaction| {
            transaction.import_source.as_deref() == Some("Société Générale (CSV)")
        })
        .collect();
    assert_eq!(imported.len(), 2);
    let salary = imported
        .iter()
        .find(|transaction| transaction.label == "Salaire")
        .unwrap();
    assert_eq!(salary.kind, "income");
    assert_eq!(salary.category_id, Some(14));
    assert_eq!(salary.amount, 1200.0);
    assert_eq!(salary.import_key.as_deref(), Some("csv-1|salaire"));
    let bread = imported
        .iter()
        .find(|transaction| transaction.label == "Boulangerie")
        .unwrap();
    assert_eq!(bread.kind, "expense");
    assert_eq!(bread.category_id, Some(2));
    assert_eq!(bread.amount, 8.1);

    import_transactions(&mut conn, input).unwrap();
    let after_again = state_of(&conn);
    assert_eq!(after_again.transactions.len(), after.transactions.len());
    assert_eq!(
        after_again
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        account_after.balance
    );
}

#[test]
fn importing_can_preserve_the_current_balance() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let account_before = before
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .clone();

    import_transactions(
        &mut conn,
        import_input(
            vec![ImportTransactionInput {
                date: "2026-10-07".to_string(),
                label: "Prime".to_string(),
                amount: 250.0,
                key: "csv-1|prime".to_string(),
                category_id: None,
            }],
            true,
        ),
    )
    .unwrap();

    let after = state_of(&conn);
    let account_after = after
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap();
    assert!((account_after.balance - account_before.balance).abs() < 0.005);
    assert!(
        (account_after.initial_balance - (account_before.initial_balance - 250.0)).abs() < 0.005
    );
}

#[test]
fn import_rejects_a_category_of_the_wrong_kind() {
    let mut conn = seeded_connection();
    let input = ImportInput {
        account_id: 1,
        expense_category_id: 14,
        income_category_id: 9,
        source: "Import CSV".to_string(),
        keep_balance: false,
        transactions: Vec::new(),
    };
    assert!(import_transactions(&mut conn, input).is_err());
}

#[test]
fn import_rejects_a_row_category_of_the_wrong_kind() {
    let mut conn = seeded_connection();
    let input = import_input(
        vec![ImportTransactionInput {
            date: "2026-10-08".to_string(),
            label: "Boulangerie".to_string(),
            amount: -8.1,
            key: "csv-1|boulangerie-category".to_string(),
            category_id: Some(14),
        }],
        false,
    );
    assert!(import_transactions(&mut conn, input).is_err());
}

#[test]
fn transfer_to_envelope_changes_cash_contributions_and_support() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let input = TransactionInput {
        id: None,
        date: "2026-12-28".to_string(),
        label: "Versement test".to_string(),
        amount: 100.0,
        kind: "transfer".to_string(),
        category_id: None,
        account_id: 1,
        to_account_id: None,
        to_envelope_id: Some(1),
        credit_id: None,
        note: String::new(),
        recurring: false,
    };
    save_transaction(&mut conn, input).unwrap();
    let after = state_of(&conn);
    assert_eq!(
        after
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        3140.0
    );
    let pea = after
        .envelopes
        .iter()
        .find(|envelope| envelope.id == 1)
        .unwrap();
    let pea_before = before
        .envelopes
        .iter()
        .find(|envelope| envelope.id == 1)
        .unwrap();
    assert_eq!(pea.contributions, pea_before.contributions + 100.0);
    let cash_after = pea
        .supports
        .iter()
        .find(|support| support.is_cash)
        .unwrap()
        .value;
    let cash_before = pea_before
        .supports
        .iter()
        .find(|support| support.is_cash)
        .unwrap()
        .value;
    assert_eq!(cash_after, cash_before + 100.0);

    let id: i64 = conn
        .query_row(
            "SELECT id FROM transactions WHERE label = 'Versement test'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    delete_transaction(&mut conn, id).unwrap();
    assert_eq!(
        state_of(&conn)
            .accounts
            .iter()
            .find(|account| account.id == 1)
            .unwrap()
            .balance,
        3240.0
    );
}

#[test]
fn credit_payment_reduces_remaining_and_is_reversed_on_delete() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let credit_before = before
        .credits
        .iter()
        .find(|credit| credit.id == 1)
        .unwrap()
        .remaining;
    save_transaction(&mut conn, expense("Échéance test", 212.0, 8, 1, Some(1))).unwrap();
    let after = state_of(&conn);
    let credit_after = after
        .credits
        .iter()
        .find(|credit| credit.id == 1)
        .unwrap()
        .remaining;
    assert!(credit_after < credit_before);
    let id: i64 = conn
        .query_row(
            "SELECT id FROM transactions WHERE label = 'Échéance test'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    delete_transaction(&mut conn, id).unwrap();
    let restored = state_of(&conn);
    assert_eq!(
        restored
            .credits
            .iter()
            .find(|credit| credit.id == 1)
            .unwrap()
            .remaining,
        credit_before
    );
}

#[test]
fn budgets_can_be_saved_for_a_new_month() {
    let mut conn = seeded_connection();
    save_budget(
        &mut conn,
        BudgetInput {
            month: "2027-01".to_string(),
            expected_income: 3300.0,
            lines: vec![
                BudgetLineInput {
                    category_id: 1,
                    amount: 950.0,
                },
                BudgetLineInput {
                    category_id: 2,
                    amount: 500.0,
                },
            ],
        },
    )
    .unwrap();
    let state = state_of(&conn);
    let plan = state
        .month_plans
        .iter()
        .find(|plan| plan.month == "2027-01")
        .unwrap();
    assert_eq!(plan.expected_income, 3300.0);
    assert!(!plan.fixed_included);
    assert_eq!(
        state
            .budgets
            .iter()
            .filter(|line| line.month == "2027-01")
            .count(),
        2
    );
}

#[test]
fn legacy_month_plans_default_to_fixed_included() {
    let mut conn = seeded_connection();
    conn.execute_batch(
        "ALTER TABLE month_plans DROP COLUMN fixed_included;
         PRAGMA user_version = 0;",
    )
    .unwrap();

    init_database(&mut conn).unwrap();
    assert!(column_exists(&conn, "month_plans", "fixed_included").unwrap());
    assert!(state_of(&conn)
        .month_plans
        .iter()
        .all(|plan| plan.fixed_included));
}

#[test]
fn category_used_by_operations_cannot_be_deleted() {
    let mut conn = seeded_connection();
    let error = delete_category(
        &mut conn,
        CategoryDeleteInput {
            id: 2,
            reassign_to: None,
        },
    )
    .unwrap_err()
    .to_string();
    assert!(error.contains("utilisée"));
}

#[test]
fn deleting_a_used_category_reassigns_operations_and_budgets() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let moved_count = before
        .transactions
        .iter()
        .filter(|transaction| transaction.category_id == Some(2))
        .count();
    let target_budget = before
        .budgets
        .iter()
        .find(|budget| budget.month == "2026-12" && budget.category_id == 1)
        .unwrap()
        .amount;
    let moved_budget = before
        .budgets
        .iter()
        .find(|budget| budget.month == "2026-12" && budget.category_id == 2)
        .unwrap()
        .amount;
    let target_transactions = before
        .transactions
        .iter()
        .filter(|transaction| transaction.category_id == Some(1))
        .count();

    delete_category(
        &mut conn,
        CategoryDeleteInput {
            id: 2,
            reassign_to: Some(1),
        },
    )
    .unwrap();
    let after = state_of(&conn);

    assert!(!after.categories.iter().any(|category| category.id == 2));
    assert_eq!(
        after
            .transactions
            .iter()
            .filter(|transaction| transaction.category_id == Some(1))
            .count(),
        target_transactions + moved_count
    );
    assert_eq!(
        after
            .budgets
            .iter()
            .find(|budget| budget.month == "2026-12" && budget.category_id == 1)
            .unwrap()
            .amount,
        target_budget + moved_budget
    );
    assert!(!after.budgets.iter().any(|budget| budget.category_id == 2));
}

#[test]
fn category_reassignment_requires_the_same_kind() {
    let mut conn = seeded_connection();
    let error = delete_category(
        &mut conn,
        CategoryDeleteInput {
            id: 2,
            reassign_to: Some(10),
        },
    )
    .unwrap_err()
    .to_string();
    assert!(error.contains("même type"));
}

#[test]
fn category_withholding_flag_is_saved_only_for_expenses() {
    let mut conn = seeded_connection();
    save_category(
        &mut conn,
        CategoryInput {
            id: None,
            name: "Prélèvements test".to_string(),
            kind: "expense".to_string(),
            color: "#c06a55".to_string(),
            withholding: true,
        },
    )
    .unwrap();
    let created = state_of(&conn)
        .categories
        .into_iter()
        .find(|category| category.name == "Prélèvements test")
        .unwrap();
    assert!(created.withholding);

    save_category(
        &mut conn,
        CategoryInput {
            id: Some(created.id),
            name: "Prélèvements test".to_string(),
            kind: "income".to_string(),
            color: "#c06a55".to_string(),
            withholding: true,
        },
    )
    .unwrap();
    let retyped = state_of(&conn)
        .categories
        .into_iter()
        .find(|category| category.name == "Prélèvements test")
        .unwrap();
    assert!(!retyped.withholding);
}

#[test]
fn legacy_social_contribution_categories_become_withholding() {
    let mut conn = seeded_connection();
    conn.execute(
        "UPDATE categories SET name = 'Social contributions' WHERE id = 2",
        [],
    )
    .unwrap();
    conn.execute_batch(
        "ALTER TABLE categories DROP COLUMN withholding;
         PRAGMA user_version = 0;",
    )
    .unwrap();

    init_database(&mut conn).unwrap();

    let categories = state_of(&conn).categories;
    assert!(
        categories
            .iter()
            .find(|category| category.id == 2)
            .unwrap()
            .withholding
    );
    assert!(
        !categories
            .iter()
            .find(|category| category.id == 1)
            .unwrap()
            .withholding
    );
}

#[test]
fn backup_creates_a_readable_sqlite_file() {
    let conn = seeded_connection();
    let directory =
        std::env::temp_dir().join(format!("sillage-backup-test-{}", std::process::id()));
    let path = export_backup(&conn, &directory).unwrap();
    let backup = Connection::open(&path).unwrap();
    let count: i64 = backup
        .query_row("SELECT COUNT(*) FROM categories", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 14);
    let _ = fs::remove_dir_all(directory);
}

#[test]
fn posting_a_recurrence_records_the_operation_and_advances_the_date() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let checking_before = before
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;
    save_recurrence(&mut conn, recurrence_input("Loyer test", "2026-12-28")).unwrap();
    let recurrence = state_of(&conn)
        .recurrences
        .into_iter()
        .find(|recurrence| recurrence.label == "Loyer test")
        .unwrap();

    post_recurrence(&mut conn, recurrence.id).unwrap();
    let after = state_of(&conn);
    let checking_after = after
        .accounts
        .iter()
        .find(|account| account.id == 1)
        .unwrap()
        .balance;
    assert_eq!(checking_after, checking_before - 100.0);
    assert_eq!(after.transactions.len(), before.transactions.len() + 1);
    let generated = after
        .transactions
        .iter()
        .find(|transaction| transaction.recurrence_id == Some(recurrence.id))
        .unwrap();
    assert_eq!(generated.date, "2026-12-28");
    assert_eq!(generated.amount, 100.0);
    assert!(generated.recurring);
    let advanced = after
        .recurrences
        .iter()
        .find(|item| item.id == recurrence.id)
        .unwrap();
    assert_eq!(advanced.next_date, "2027-01-28");
    assert!(advanced.active);
}

#[test]
fn recurrence_created_from_an_operation_links_it_without_duplicating() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let source = before
        .transactions
        .iter()
        .find(|transaction| transaction.kind == "expense" && transaction.recurrence_id.is_none())
        .unwrap()
        .clone();
    let mut input = recurrence_input("Depuis une opération", "2027-01-28");
    input.amount = source.amount;
    input.kind = source.kind.clone();
    input.category_id = source.category_id;
    input.account_id = source.account_id;
    input.note = source.note.clone();
    input.source_transaction_id = Some(source.id);

    save_recurrence(&mut conn, input).unwrap();

    let after = state_of(&conn);
    assert_eq!(after.recurrences.len(), before.recurrences.len() + 1);
    assert_eq!(after.transactions.len(), before.transactions.len());
    let recurrence = after
        .recurrences
        .iter()
        .find(|recurrence| recurrence.label == "Depuis une opération")
        .unwrap();
    let linked = after
        .transactions
        .iter()
        .find(|transaction| transaction.id == source.id)
        .unwrap();
    assert_eq!(linked.recurrence_id, Some(recurrence.id));
    assert!(linked.recurring);
}

#[test]
fn recorded_operation_is_linked_to_its_pending_recurrence() {
    let mut conn = seeded_connection();
    let mut recurrence = recurrence_input("Assurance test", "2027-02-15");
    recurrence.amount = 123.45;
    save_recurrence(&mut conn, recurrence).unwrap();

    let mut operation = expense("Assurance test", 123.45, 1, 1, None);
    operation.date = "2027-02-15".to_string();
    save_transaction(&mut conn, operation).unwrap();

    let after = state_of(&conn);
    let stored = after
        .recurrences
        .iter()
        .find(|recurrence| recurrence.label == "Assurance test")
        .unwrap();
    let linked = after
        .transactions
        .iter()
        .find(|transaction| transaction.label == "Assurance test")
        .unwrap();
    assert_eq!(linked.recurrence_id, Some(stored.id));
    assert!(linked.recurring);
    assert_eq!(stored.next_date, "2027-03-15");
}

#[test]
fn a_new_recurrence_adopts_an_operation_already_recorded_on_its_due_date() {
    let mut conn = seeded_connection();
    let mut operation = expense("Échéance déjà saisie", 88.0, 1, 1, None);
    operation.date = "2027-01-20".to_string();
    save_transaction(&mut conn, operation).unwrap();
    let transaction_id = state_of(&conn)
        .transactions
        .iter()
        .find(|transaction| transaction.label == "Échéance déjà saisie")
        .unwrap()
        .id;

    let mut recurrence = recurrence_input("Échéance déjà saisie", "2027-01-20");
    recurrence.amount = 88.0;
    save_recurrence(&mut conn, recurrence).unwrap();

    let after = state_of(&conn);
    let stored = after
        .recurrences
        .iter()
        .find(|recurrence| recurrence.label == "Échéance déjà saisie")
        .unwrap();
    let linked = after
        .transactions
        .iter()
        .find(|transaction| transaction.id == transaction_id)
        .unwrap();
    assert_eq!(linked.recurrence_id, Some(stored.id));
    assert!(linked.recurring);
    assert_eq!(stored.next_date, "2027-02-20");
}

#[test]
fn startup_links_operations_already_recorded_for_several_due_dates() {
    let mut conn = seeded_connection();
    let mut recurrence = recurrence_input("Loyer rapproché", "2027-03-10");
    recurrence.amount = 99.9;
    save_recurrence(&mut conn, recurrence).unwrap();

    for date in ["2027-03-10", "2027-04-10"] {
        let input = TransactionInput {
            id: None,
            date: date.to_string(),
            label: "Loyer rapproché".to_string(),
            amount: 99.9,
            kind: "expense".to_string(),
            category_id: Some(1),
            account_id: 1,
            to_account_id: None,
            to_envelope_id: None,
            credit_id: None,
            note: String::new(),
            recurring: false,
        };
        let transaction = transaction_from_input(0, &input);
        insert_transaction(&conn, &transaction).unwrap();
    }
    init_database(&mut conn).unwrap();

    let after = state_of(&conn);
    let stored = after
        .recurrences
        .iter()
        .find(|recurrence| recurrence.label == "Loyer rapproché")
        .unwrap();
    assert_eq!(stored.next_date, "2027-05-10");
    let linked: Vec<_> = after
        .transactions
        .iter()
        .filter(|transaction| transaction.label == "Loyer rapproché")
        .collect();
    assert_eq!(linked.len(), 2);
    assert!(linked
        .iter()
        .all(|transaction| transaction.recurrence_id == Some(stored.id) && transaction.recurring));
}

#[test]
fn reconciliation_ignores_operations_that_do_not_match_the_recurrence() {
    let mut conn = seeded_connection();
    let recurrence = recurrence_input("Abonnement test", "2027-02-15");
    save_recurrence(&mut conn, recurrence).unwrap();

    let mut operation = expense("Abonnement test", 90.0, 1, 1, None);
    operation.date = "2027-02-15".to_string();
    save_transaction(&mut conn, operation).unwrap();

    let after = state_of(&conn);
    let stored = after
        .recurrences
        .iter()
        .find(|recurrence| recurrence.label == "Abonnement test")
        .unwrap();
    assert_eq!(stored.next_date, "2027-02-15");
    let unlinked = after
        .transactions
        .iter()
        .find(|transaction| transaction.label == "Abonnement test")
        .unwrap();
    assert_eq!(unlinked.recurrence_id, None);
}

#[test]
fn recurrence_from_an_operation_requires_a_later_due_date() {
    let mut conn = seeded_connection();
    let source = state_of(&conn)
        .transactions
        .into_iter()
        .find(|transaction| transaction.kind == "expense" && transaction.recurrence_id.is_none())
        .unwrap();
    let mut input = recurrence_input("Échéance trop tôt", &source.date);
    input.amount = source.amount;
    input.kind = source.kind.clone();
    input.category_id = source.category_id;
    input.account_id = source.account_id;
    input.source_transaction_id = Some(source.id);

    let error = save_recurrence(&mut conn, input).unwrap_err().to_string();
    assert!(error.contains("postérieure"));
}

#[test]
fn posting_due_recurrences_skips_paused_ones() {
    let mut conn = seeded_connection();
    let before = state_of(&conn);
    let today = Local::now().date_naive();
    let due_date = (today - Duration::days(2)).format("%Y-%m-%d").to_string();

    save_recurrence(&mut conn, recurrence_input("Échéance due", &due_date)).unwrap();
    let mut paused = recurrence_input("Échéance en pause", &due_date);
    paused.active = false;
    save_recurrence(&mut conn, paused).unwrap();

    post_due_recurrences(&mut conn).unwrap();
    let after = state_of(&conn);
    assert_eq!(after.transactions.len(), before.transactions.len() + 1);
    assert!(after
        .transactions
        .iter()
        .any(|transaction| transaction.label == "Échéance due"));
    assert!(!after
        .transactions
        .iter()
        .any(|transaction| transaction.label == "Échéance en pause"));
    let paused_after = after
        .recurrences
        .iter()
        .find(|recurrence| recurrence.label == "Échéance en pause")
        .unwrap();
    assert_eq!(paused_after.next_date, due_date);
    let due_after = after
        .recurrences
        .iter()
        .find(|recurrence| recurrence.label == "Échéance due")
        .unwrap();
    assert!(due_after.next_date > today.format("%Y-%m-%d").to_string());
}

#[test]
fn recurrence_classification_is_saved_and_legacy_rows_default_to_fixed() {
    let mut conn = seeded_connection();
    let mut variable = recurrence_input("Courses variables", "2026-12-28");
    variable.fixed = false;
    save_recurrence(&mut conn, variable).unwrap();
    let stored = state_of(&conn)
        .recurrences
        .into_iter()
        .find(|recurrence| recurrence.label == "Courses variables")
        .unwrap();
    assert!(!stored.fixed);

    let mut credit = recurrence_input("Échéance crédit", "2026-12-28");
    credit.credit_id = Some(1);
    credit.fixed = false;
    save_recurrence(&mut conn, credit).unwrap();
    let credit_recurrence = state_of(&conn)
        .recurrences
        .into_iter()
        .find(|recurrence| recurrence.label == "Échéance crédit")
        .unwrap();
    assert!(credit_recurrence.fixed);

    conn.execute_batch(
        "ALTER TABLE recurrences DROP COLUMN fixed;
         PRAGMA user_version = 0;",
    )
    .unwrap();
    init_database(&mut conn).unwrap();
    assert!(column_exists(&conn, "recurrences", "fixed").unwrap());
    assert!(state_of(&conn)
        .recurrences
        .iter()
        .all(|recurrence| recurrence.fixed));
}

#[test]
fn a_paused_recurrence_cannot_be_posted() {
    let mut conn = seeded_connection();
    let mut input = recurrence_input("En pause", "2026-12-28");
    input.active = false;
    save_recurrence(&mut conn, input).unwrap();
    let recurrence = state_of(&conn)
        .recurrences
        .into_iter()
        .find(|recurrence| recurrence.label == "En pause")
        .unwrap();
    let error = post_recurrence(&mut conn, recurrence.id)
        .unwrap_err()
        .to_string();
    assert!(error.contains("pause"));
}

#[test]
fn deleting_a_recurrence_keeps_its_operations() {
    let mut conn = seeded_connection();
    save_recurrence(&mut conn, recurrence_input("À supprimer", "2026-12-28")).unwrap();
    let recurrence = state_of(&conn)
        .recurrences
        .into_iter()
        .find(|recurrence| recurrence.label == "À supprimer")
        .unwrap();
    post_recurrence(&mut conn, recurrence.id).unwrap();
    let count_before = state_of(&conn).transactions.len();

    delete_recurrence(&mut conn, recurrence.id).unwrap();
    let after = state_of(&conn);
    assert_eq!(after.transactions.len(), count_before);
    let operation = after
        .transactions
        .iter()
        .find(|transaction| transaction.label == "À supprimer")
        .unwrap();
    assert_eq!(operation.recurrence_id, None);
    assert!(operation.recurring);
}

#[test]
fn legacy_recurring_operations_are_migrated() {
    let mut conn = seeded_connection();
    conn.execute_batch(
        "UPDATE transactions SET recurrence_id = NULL;
         DELETE FROM recurrences;
         DELETE FROM settings WHERE key = 'recurrences_migrated';",
    )
    .unwrap();
    init_database(&mut conn).unwrap();
    let state = state_of(&conn);
    assert!(!state.recurrences.is_empty());
    assert!(state
        .transactions
        .iter()
        .filter(|transaction| transaction.recurring)
        .all(|transaction| transaction.recurrence_id.is_some()));
}

#[test]
fn a_database_without_recurrences_gets_the_schema_on_open() {
    let mut conn = seeded_connection();
    conn.execute_batch(
        "DROP INDEX IF EXISTS idx_transactions_recurrence;
         ALTER TABLE transactions DROP COLUMN recurrence_id;
         DROP TABLE recurrences;
         DELETE FROM settings WHERE key = 'recurrences_migrated';
         PRAGMA user_version = 0;",
    )
    .unwrap();

    init_database(&mut conn).unwrap();
    let state = state_of(&conn);
    assert!(!state.recurrences.is_empty());
    assert!(column_exists(&conn, "transactions", "recurrence_id").unwrap());
}

#[test]
fn legacy_transactions_receive_import_columns() {
    let mut conn = seeded_connection();
    conn.execute_batch(
        "DROP INDEX IF EXISTS idx_transactions_import_key;
         ALTER TABLE transactions DROP COLUMN import_source;
         ALTER TABLE transactions DROP COLUMN import_key;
         PRAGMA user_version = 0;",
    )
    .unwrap();

    init_database(&mut conn).unwrap();
    assert!(column_exists(&conn, "transactions", "import_source").unwrap());
    assert!(column_exists(&conn, "transactions", "import_key").unwrap());
    let index_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master
             WHERE type = 'index' AND name = 'idx_transactions_import_key'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(index_count, 1);
}

#[test]
fn legacy_nutrition_table_receives_micronutrient_columns() {
    let mut conn = seeded_connection();
    conn.execute_batch(
        "ALTER TABLE nutrition_entries DROP COLUMN calcium_mg;
         ALTER TABLE nutrition_entries DROP COLUMN iron_mg;
         ALTER TABLE nutrition_entries DROP COLUMN magnesium_mg;
         ALTER TABLE nutrition_entries DROP COLUMN potassium_mg;
         ALTER TABLE nutrition_entries DROP COLUMN vitamin_c_mg;
         ALTER TABLE nutrition_entries DROP COLUMN vitamin_e_mg;
         ALTER TABLE nutrition_entries DROP COLUMN vitamin_d_ug;
         PRAGMA user_version = 0;",
    )
    .unwrap();

    init_database(&mut conn).unwrap();
    for column in [
        "calcium_mg",
        "iron_mg",
        "magnesium_mg",
        "potassium_mg",
        "vitamin_c_mg",
        "vitamin_e_mg",
        "vitamin_d_ug",
    ] {
        assert!(column_exists(&conn, "nutrition_entries", column).unwrap());
    }
}

#[test]
fn une_base_existante_reimporte_les_micronutriments() {
    let mut conn = seeded_connection();
    conn.execute(
        "UPDATE settings SET value = '2025-11-03' WHERE key = 'ciqual_version'",
        [],
    )
    .unwrap();
    conn.execute(
        "UPDATE nutrition_entries
         SET calcium_mg = NULL, vitamin_c_mg = NULL
         WHERE source = 'ciqual' AND source_id = '20023'",
        [],
    )
    .unwrap();

    init_database(&mut conn).unwrap();
    let calcium: Option<f64> = conn
        .query_row(
            "SELECT calcium_mg FROM nutrition_entries
             WHERE source = 'ciqual' AND source_id = '20023'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(calcium, Some(46.0));
}

#[test]
fn default_account_is_saved_checked_and_cleared() {
    let mut conn = seeded_connection();
    assert_eq!(state_of(&conn).settings.default_account_id, None);

    set_default_account(&mut conn, Some(1)).unwrap();
    assert_eq!(state_of(&conn).settings.default_account_id, Some(1));

    // Un bien ne peut pas recevoir d’opérations : il ne peut pas être le compte par défaut.
    assert!(set_default_account(&mut conn, Some(5)).is_err());

    save_account(
        &mut conn,
        AccountInput {
            id: None,
            name: "Compte temporaire".to_string(),
            kind: "checking".to_string(),
            provider: String::new(),
            initial_balance: 100.0,
            note: String::new(),
        },
    )
    .unwrap();
    let temporary_id = state_of(&conn)
        .accounts
        .iter()
        .find(|account| account.name == "Compte temporaire")
        .unwrap()
        .id;
    set_default_account(&mut conn, Some(temporary_id)).unwrap();
    assert_eq!(
        state_of(&conn).settings.default_account_id,
        Some(temporary_id)
    );

    delete_account(&mut conn, temporary_id).unwrap();
    assert_eq!(state_of(&conn).settings.default_account_id, None);

    set_default_account(&mut conn, None).unwrap();
    assert_eq!(state_of(&conn).settings.default_account_id, None);
}

#[test]
fn legacy_shopping_payload_is_migrated_to_packaging_on_lots() {
    let legacy = r#"{
      "products": [{
        "id": 1,
        "name": "Pâtes",
        "category": "food",
        "unit": "paquet",
        "unitPlural": "paquets",
        "nutritionId": null,
        "netQuantity": 500.0,
        "netUnit": "g"
      }],
      "lots": [{
        "id": 1,
        "productId": 1,
        "store": "E.Leclerc",
        "quantity": 2.0,
        "unitPrice": 1.5,
        "purchaseDate": "2026-01-01",
        "expiryDate": null
      }],
      "recipes": [{
        "id": 1,
        "name": "Recette",
        "kind": "plat",
        "servings": 2.0,
        "description": "",
        "ingredients": [{ "productId": 1, "quantity": 0.5 }]
      }],
      "menuSlots": [],
      "monthlyBudget": 0.0,
      "planOverrides": [{
        "month": "2026-01",
        "productId": 1,
        "quantity": 4.0,
        "store": null,
        "included": true
      }],
      "orderOverrides": [],
      "orderDiscounts": [],
      "orders": [{
        "id": 1,
        "startDate": "2026-01-01",
        "createdAt": "2026-01-01",
        "validatedAt": null,
        "lines": [{
          "productId": 1,
          "store": "E.Leclerc",
          "quantity": 1.0,
          "unitPrice": 1.5,
          "added": false
        }],
        "discounts": []
      }],
      "stockEvents": [{
        "id": 1,
        "date": "2026-01-01",
        "kind": "purchase",
        "label": "Achat",
        "productId": 1,
        "items": [{ "lotId": 1, "delta": 2.0 }],
        "menu": null,
        "orderId": null,
        "reversed": false,
        "reversesEventId": null
      }]
    }"#;
    let state = migrate_shopping_payload(legacy).unwrap();
    assert_eq!(state.category_configs.len(), 4);
    assert!(state.category_used_in_recipes("food"));
    assert!(!state.category_used_in_menus("chat"));
    let product = state.products.first().unwrap();
    assert_eq!(product.description, "");
    let lot = state.lots.first().unwrap();
    assert_eq!(lot.unit, "paquet");
    assert_eq!(lot.unit_plural, "paquets");
    assert_eq!(lot.net_quantity, 500.0);
    assert_eq!(lot.net_unit, "g");
    let ingredient = state.recipes[0].ingredients.first().unwrap();
    assert_eq!(ingredient.unit, "g");
    assert_eq!(ingredient.quantity, 250.0);
    assert_eq!(state.plan_overrides[0].quantity, Some(2000.0));
    let line = state.orders[0].lines.first().unwrap();
    assert_eq!(line.unit, "paquet");
    assert_eq!(line.net_unit, "g");
    assert_eq!(line.net_quantity, 500.0);
    assert_eq!(line.quantity, 1.0);
    validate_shopping(&state).unwrap();
}

#[test]
fn shopping_category_configs_are_seeded_and_validated() {
    let mut conn = seeded_connection();
    let shopping = state_of(&conn).shopping;
    assert_eq!(shopping.category_configs.len(), 4);
    assert!(shopping.category_used_in_recipes("food"));
    assert!(!shopping.category_used_in_menus("chat"));

    let mut custom = shopping.clone();
    custom
        .category_configs
        .push(crate::models::ShoppingCategoryConfig {
            id: "custom".to_string(),
            name: "Custom".to_string(),
            color: "#123456".to_string(),
            used_in_recipes: true,
            used_in_menus: false,
        });
    save_shopping(&mut conn, custom).unwrap();
    let loaded = state_of(&conn).shopping;
    assert!(loaded.category_used_in_recipes("custom"));
    assert!(!loaded.category_used_in_menus("custom"));

    let mut no_recipes = shopping.clone();
    no_recipes
        .category_configs
        .iter_mut()
        .find(|category| category.id == "food")
        .unwrap()
        .used_in_recipes = false;
    assert!(save_shopping(&mut conn, no_recipes).is_err());

    let mut no_menus = shopping;
    no_menus
        .category_configs
        .iter_mut()
        .find(|category| category.id == "food")
        .unwrap()
        .used_in_menus = false;
    assert!(save_shopping(&mut conn, no_menus).is_err());
}

#[test]
fn schema_version_is_stamped_on_init() {
    let conn = seeded_connection();
    assert_eq!(schema_version(&conn).unwrap(), CURRENT_SCHEMA_VERSION);
}

#[test]
fn init_rejects_database_from_newer_schema_version() {
    let mut conn = seeded_connection();
    let future_version = CURRENT_SCHEMA_VERSION + 1;
    conn.execute_batch(&format!("PRAGMA user_version = {future_version};"))
        .unwrap();
    let error = init_database(&mut conn).unwrap_err().to_string();
    assert!(error.contains("version plus récente"));
}

#[test]
fn restore_backup_replaces_database_and_creates_safety_copy() {
    let dir = std::env::temp_dir().join(format!("sillage-restore-ok-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);

    let mut original = seeded_connection();
    save_settings(
        &mut original,
        SettingsInput {
            profile_name: "Sauvegarde Claire".to_string(),
        },
    )
    .unwrap();
    let backup_path = export_backup(&original, &dir).unwrap();
    let backup_bytes = fs::read(&backup_path).unwrap();

    let mut current = seeded_connection();
    save_settings(
        &mut current,
        SettingsInput {
            profile_name: "Base Actuelle".to_string(),
        },
    )
    .unwrap();

    let safety_path = restore_backup(&mut current, &backup_bytes, &dir).unwrap();
    assert_eq!(
        state_of(&current).settings.profile_name,
        "Sauvegarde Claire"
    );

    let safety_conn = Connection::open(&safety_path).unwrap();
    assert_eq!(
        state_of(&safety_conn).settings.profile_name,
        "Base Actuelle"
    );

    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn restore_backup_rejects_non_sqlite_and_foreign_databases() {
    let dir = std::env::temp_dir().join(format!("sillage-restore-bad-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);

    let mut current = seeded_connection();
    assert!(restore_backup(&mut current, b"pas une base sqlite", &dir).is_err());

    let foreign_path = dir.join("foreign.db");
    fs::create_dir_all(&dir).unwrap();
    {
        let foreign = Connection::open(&foreign_path).unwrap();
        foreign
            .execute("CREATE TABLE other (id INTEGER PRIMARY KEY)", [])
            .unwrap();
    }
    let foreign_bytes = fs::read(&foreign_path).unwrap();
    let err = restore_backup(&mut current, &foreign_bytes, &dir)
        .unwrap_err()
        .to_string();
    assert!(err.contains("sauvegarde Sillage valide"));

    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn restore_backup_migrates_legacy_backup_on_restore() {
    let dir = std::env::temp_dir().join(format!("sillage-restore-legacy-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);

    let mut legacy = seeded_connection();
    save_settings(
        &mut legacy,
        SettingsInput {
            profile_name: "Ancienne Sauvegarde".to_string(),
        },
    )
    .unwrap();
    legacy
        .execute_batch(
            "ALTER TABLE accounts DROP COLUMN initial_balance;
             PRAGMA user_version = 0;",
        )
        .unwrap();
    let backup_path = export_backup(&legacy, &dir).unwrap();
    let backup_bytes = fs::read(&backup_path).unwrap();

    let mut current = seeded_connection();
    restore_backup(&mut current, &backup_bytes, &dir).unwrap();
    assert_eq!(
        state_of(&current).settings.profile_name,
        "Ancienne Sauvegarde"
    );
    assert!(column_exists(&current, "accounts", "initial_balance").unwrap());
    assert_eq!(schema_version(&current).unwrap(), CURRENT_SCHEMA_VERSION);

    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn shopping_supports_compatible_units_multi_item_menus_and_nutrition_goals() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;

    // Les œufs de la démo ont un poids unitaire de 55 g/pièce : une recette peut les utiliser en grammes !
    let egg = shopping
        .products
        .iter()
        .find(|product| product.name.contains("Œufs"))
        .unwrap()
        .clone();
    assert_eq!(egg.unit_weight_g, Some(55.0));

    shopping.recipes.push(Recipe {
        id: 99,
        name: "Omelette pesée".to_string(),
        kind: "plat".to_string(),
        servings: 2.0,
        description: String::new(),
        ingredients: vec![RecipeIngredient {
            product_id: egg.id,
            quantity: 110.0,
            unit: "g".to_string(),
            cooking_method: Some("scrambled".to_string()),
            weight_basis: Some("raw".to_string()),
            yield_factor: Some(0.95),
            nutrition_id: None,
        }],
        target_meal_id: None,
        version: 1,
        versions: Vec::new(),
    });

    shopping.menu_slots.push(MenuSlot {
        week_start: current_week_start(),
        day_index: 4,
        meal: "snack".to_string(),
        recipe_id: 0,
        planned_portions: None,
        items: vec![
            MenuSlotItem {
                id: 1,
                kind: "recipe".to_string(),
                recipe_id: Some(99),
                planned_portions: Some(1.0),
                ..MenuSlotItem::default()
            },
            MenuSlotItem {
                id: 2,
                kind: "product".to_string(),
                product_id: Some(egg.id),
                quantity: Some(2.0),
                unit: Some("pièce".to_string()),
                cooking_method: Some("soft_boiled".to_string()),
                ..MenuSlotItem::default()
            },
        ],
        status: "planned".to_string(),
        consumed_at: None,
        portions: None,
        ..MenuSlot::default()
    });

    shopping.nutrition_goals = Some(NutritionGoals {
        energy_kcal: Some(2100.0),
        protein_g: Some(110.0),
        carbohydrate_g: Some(230.0),
        fat_g: Some(70.0),
        fiber_g: Some(30.0),
        salt_g: Some(5.0),
        meal_targets: None,
    });
    shopping.show_snacks = true;

    save_shopping(&mut conn, shopping).unwrap();
    let reloaded = state_of(&conn).shopping;
    assert!(reloaded.show_snacks);
    assert_eq!(
        reloaded
            .nutrition_goals
            .as_ref()
            .and_then(|g| g.energy_kcal),
        Some(2100.0)
    );
    let snack_slot = reloaded
        .menu_slots
        .iter()
        .find(|slot| slot.meal == "snack" && slot.day_index == 4)
        .unwrap();
    assert_eq!(snack_slot.items.len(), 2);
}

#[test]
fn shopping_supports_per_person_menus_with_shared_stock_and_legacy_migration() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;

    assert_eq!(shopping.menu_people.len(), 1);
    assert_eq!(shopping.menu_people[0].id, DEFAULT_MENU_PERSON_ID);

    shopping.menu_people.push(MenuPerson {
        id: "wife".to_string(),
        name: "Ma femme".to_string(),
        color: "#a25e85".to_string(),
        nutrition_goals: Some(NutritionGoals {
            energy_kcal: Some(1850.0),
            protein_g: Some(95.0),
            ..NutritionGoals::default()
        }),
    });

    // Même créneau (lundi midi) que la personne par défaut, mais pour « wife » : valide !
    shopping.menu_slots.push(MenuSlot {
        week_start: current_week_start(),
        day_index: 0,
        meal: "lunch".to_string(),
        person_id: "wife".to_string(),
        recipe_id: 2,
        status: "planned".to_string(),
        ..MenuSlot::default()
    });
    save_shopping(&mut conn, shopping.clone()).unwrap();

    let reloaded = state_of(&conn).shopping;
    assert_eq!(reloaded.menu_people.len(), 2);
    let monday_lunches: Vec<&MenuSlot> = reloaded
        .menu_slots
        .iter()
        .filter(|slot| slot.day_index == 0 && slot.meal == "lunch")
        .collect();
    assert_eq!(monday_lunches.len(), 2);

    // Doublon sur le même créneau pour la MÊME personne (« wife ») : rejeté
    let mut duplicate_same_person = reloaded.clone();
    duplicate_same_person.menu_slots.push(MenuSlot {
        week_start: current_week_start(),
        day_index: 0,
        meal: "lunch".to_string(),
        person_id: "wife".to_string(),
        recipe_id: 3,
        ..MenuSlot::default()
    });
    assert!(save_shopping(&mut conn, duplicate_same_person).is_err());

    // Créneau référençant une personne inconnue : rejeté
    let mut unknown_person = reloaded.clone();
    unknown_person.menu_slots.push(MenuSlot {
        week_start: current_week_start(),
        day_index: 4,
        meal: "lunch".to_string(),
        person_id: "ghost".to_string(),
        recipe_id: 1,
        ..MenuSlot::default()
    });
    assert!(save_shopping(&mut conn, unknown_person).is_err());

    // Deux personnes portant le même nom : rejeté
    let mut duplicate_person_name = reloaded;
    duplicate_person_name.menu_people[1].name = "moi".to_string();
    assert!(save_shopping(&mut conn, duplicate_person_name).is_err());
}

#[test]
fn shopping_lot_portion_quantity_is_saved_and_validated() {
    let mut conn = seeded_connection();
    let mut shopping = state_of(&conn).shopping;
    shopping.lots[0].portion_quantity = Some(125.0);
    save_shopping(&mut conn, shopping.clone()).unwrap();

    let reloaded = state_of(&conn).shopping;
    assert_eq!(reloaded.lots[0].portion_quantity, Some(125.0));

    let mut zero_portion = reloaded.clone();
    zero_portion.lots[0].portion_quantity = Some(0.0);
    assert!(save_shopping(&mut conn, zero_portion).is_err());

    let mut negative_portion = reloaded;
    negative_portion.lots[0].portion_quantity = Some(-25.0);
    assert!(save_shopping(&mut conn, negative_portion).is_err());
}
