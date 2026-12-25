#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{path::Path, sync::Mutex};
use tauri::{Manager, State};

struct Store(Mutex<Connection>);

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Draft {
    id: String,
    product: String,
    quantity: u16,
    price: u64,
    version: u64,
    method: Option<String>,
    received: Option<u64>,
}

fn valid_key(value: &str) -> bool {
    (1..=80).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

fn draft_total(draft: &Draft) -> Result<u64, String> {
    if !valid_key(&draft.id)
        || !valid_key(&draft.product)
        || !(1..=999).contains(&draft.quantity)
        || !(1..=100_000_000).contains(&draft.price)
        || !(1..=1_000_000_000).contains(&draft.version)
    {
        return Err("Invalid basket item or quantity.".into());
    }
    let total = u64::from(draft.quantity) * draft.price;
    match (draft.method.as_deref(), draft.received) {
        (None, None) | (Some("unpaid"), Some(0)) => Ok(total),
        (Some("cash"), Some(received)) if (total..=100_000_000_000).contains(&received) => {
            Ok(total)
        }
        _ => Err("Invalid payment amount.".into()),
    }
}

fn open(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open(path)?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS drafts (
          tenant TEXT NOT NULL, account TEXT NOT NULL, register TEXT NOT NULL,
          id TEXT NOT NULL, product TEXT NOT NULL, quantity INTEGER NOT NULL,
          price INTEGER NOT NULL, version INTEGER NOT NULL, method TEXT, received INTEGER,
          PRIMARY KEY (tenant, account, register)
        ) STRICT;
        CREATE TABLE IF NOT EXISTS baskets (
          tenant TEXT NOT NULL, account TEXT NOT NULL, register TEXT NOT NULL, body TEXT NOT NULL,
          PRIMARY KEY (tenant, account, register)
        ) STRICT;",
    )?;
    Ok(db)
}

fn account_scope(tenant: &str, account: &str, register: &str) -> Result<(), String> {
    if [tenant, account, register].into_iter().all(valid_key) {
        Ok(())
    } else {
        Err("Invalid workspace identity.".into())
    }
}

fn load(
    db: &Connection,
    tenant: &str,
    account: &str,
    register: &str,
) -> rusqlite::Result<Option<Draft>> {
    db.query_row(
        "SELECT id, product, quantity, price, version, method, received FROM drafts
         WHERE tenant=?1 AND account=?2 AND register=?3",
        params![tenant, account, register],
        |row| {
            Ok(Draft {
                id: row.get(0)?,
                product: row.get(1)?,
                quantity: row.get(2)?,
                price: row.get(3)?,
                version: row.get(4)?,
                method: row.get(5)?,
                received: row.get(6)?,
            })
        },
    )
    .optional()
}

#[cfg(test)]
fn save(
    db: &Connection,
    tenant: &str,
    account: &str,
    register: &str,
    draft: &Draft,
) -> rusqlite::Result<usize> {
    db.execute(
        "INSERT INTO drafts VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(tenant, account, register) DO UPDATE SET
         id=excluded.id, product=excluded.product, quantity=excluded.quantity, price=excluded.price,
         version=excluded.version, method=excluded.method, received=excluded.received",
        params![
            tenant,
            account,
            register,
            draft.id,
            draft.product,
            draft.quantity,
            draft.price,
            draft.version,
            draft.method,
            draft.received
        ],
    )
}
const STORAGE_ERROR: &str = "Register storage is unavailable.";

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Line {
    product: String,
    quantity: u16,
    price: u64,
    version: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    item_discount: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    item_discount_bps: Option<u64>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Basket {
    id: String,
    lines: Vec<Line>,
    #[serde(skip_serializing_if = "Option::is_none")]
    basket_discount: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    basket_discount_bps: Option<u64>,
    customer: Option<String>,
    customer_id: Option<String>,
    customer_phone: Option<String>,
    channel: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cash: Option<u64>,
    method: Option<String>,
    received: Option<u64>,
}

fn basket_scope(tenant: &str, account: &str, register: &str) -> Result<(), String> {
    let (register, store) = register.split_once('@').unwrap_or((register, "main"));
    account_scope(tenant, account, register)?;
    if !valid_key(store) {
        return Err("Invalid store identity.".into());
    }
    Ok(())
}

#[tauri::command]
fn load_basket(
    store: State<'_, Store>,
    tenant: &str,
    account: &str,
    register: &str,
) -> Result<Option<Basket>, String> {
    basket_scope(tenant, account, register)?;
    let db = store.0.lock().map_err(|_| STORAGE_ERROR)?;
    let data: Option<String> = db
        .query_row(
            "SELECT body FROM baskets WHERE tenant=?1 AND account=?2 AND register=?3",
            params![tenant, account, register],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| STORAGE_ERROR)?;
    if let Some(body) = data {
        return serde_json::from_str(&body)
            .map(Some)
            .map_err(|_| STORAGE_ERROR.into());
    }
    Ok(load(&db, tenant, account, register)
        .map_err(|_| STORAGE_ERROR)?
        .map(|draft| Basket {
            id: draft.id,
            lines: vec![Line {
                product: draft.product,
                quantity: draft.quantity,
                price: draft.price,
                version: draft.version,
                item_discount: None,
                item_discount_bps: None,
            }],
            basket_discount: None,
            basket_discount_bps: None,
            customer: None,
            customer_id: None,
            customer_phone: None,
            channel: None,
            cash: None,
            method: draft.method,
            received: draft.received,
        }))
}

fn after_discount(gross: u64, amount: Option<u64>, rate: Option<u64>) -> Result<u64, String> {
    let discount = match rate {
        Some(rate) if rate <= 10_000 => (gross * rate + 5_000) / 10_000,
        None => amount.unwrap_or(0),
        _ => return Err("Enter a discount between 0% and 100%.".into()),
    };
    gross
        .checked_sub(discount)
        .ok_or_else(|| "Discount exceeds the amount.".into())
}

const MAX_BASKET_LINES: usize = 5;

fn basket_total(basket: &Basket) -> Result<u64, String> {
    if basket.lines.is_empty() || basket.lines.len() > MAX_BASKET_LINES {
        return Err("Invalid basket size.".into());
    }
    let mut seen = std::collections::HashSet::new();
    let mut total = 0;
    for line in &basket.lines {
        if !seen.insert(&line.product) {
            return Err("Duplicate basket item.".into());
        }
        let gross = draft_total(&Draft {
            id: basket.id.clone(),
            product: line.product.clone(),
            quantity: line.quantity,
            price: line.price,
            version: line.version,
            method: None,
            received: None,
        })?;
        total += after_discount(gross, line.item_discount, line.item_discount_bps)?;
    }
    let total = after_discount(total, basket.basket_discount, basket.basket_discount_bps)?;
    if basket
        .customer
        .as_ref()
        .is_some_and(|name| name.encode_utf16().count() > 120)
    {
        return Err("Customer name is too long.".into());
    }
    if basket
        .customer_id
        .as_deref()
        .is_some_and(|id| !valid_key(id))
        || basket
            .customer_phone
            .as_ref()
            .is_some_and(|phone| phone.encode_utf16().count() > 40)
    {
        return Err("Invalid customer details.".into());
    }
    if basket
        .cash
        .is_some_and(|cash| cash == 0 || cash >= total || basket.channel.as_deref() != Some("card"))
    {
        return Err("Invalid payment amount.".into());
    }
    match (basket.method.as_deref(), basket.received) {
        (None, None) | (Some("unpaid"), Some(0)) => Ok(total),
        (Some("cash"), Some(received)) if (total..=100_000_000_000).contains(&received) => {
            Ok(total)
        }
        (Some("deposit"), Some(received)) if received < total && basket.customer_id.is_some() => {
            Ok(total)
        }
        _ => Err("Invalid payment amount.".into()),
    }
}

#[tauri::command]
fn save_basket(
    store: State<'_, Store>,
    tenant: &str,
    account: &str,
    register: &str,
    basket: Option<Basket>,
) -> Result<(), String> {
    basket_scope(tenant, account, register)?;
    let mut db = store.0.lock().map_err(|_| STORAGE_ERROR)?;
    let transaction = db.transaction().map_err(|_| STORAGE_ERROR)?;
    if let Some(basket) = basket {
        basket_total(&basket)?;
        let body = serde_json::to_string(&basket).map_err(|_| STORAGE_ERROR)?;
        transaction
            .execute(
                "INSERT INTO baskets VALUES (?1,?2,?3,?4)
             ON CONFLICT(tenant,account,register) DO UPDATE SET body=excluded.body",
                params![tenant, account, register, body],
            )
            .map_err(|_| STORAGE_ERROR)?;
    } else {
        transaction
            .execute(
                "DELETE FROM baskets WHERE tenant=?1 AND account=?2 AND register=?3",
                params![tenant, account, register],
            )
            .map_err(|_| STORAGE_ERROR)?;
    }
    transaction
        .execute(
            "DELETE FROM drafts WHERE tenant=?1 AND account=?2 AND register=?3",
            params![tenant, account, register],
        )
        .map_err(|_| STORAGE_ERROR)?;
    transaction.commit().map_err(|_| STORAGE_ERROR.into())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Store(Mutex::new(open(&dir.join("register.sqlite3"))?)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_basket, save_basket])
        .run(tauri::generate_context!())
        .expect("failed to start ORDO Register");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn basket_prices_percentages_on_the_current_subtotal() {
        let mut basket: Basket = serde_json::from_str(
            r#"{"id":"key","lines":[{"product":"coffee","quantity":1,"price":11900,"version":1,"itemDiscountBps":1250}],"basketDiscountBps":1000}"#,
        )
        .unwrap();
        assert_eq!(basket_total(&basket).unwrap(), 9371);
        basket.lines[0].quantity = 2;
        assert_eq!(basket_total(&basket).unwrap(), 18742);
        basket.basket_discount_bps = Some(10_001);
        assert!(basket_total(&basket).is_err());
    }

    #[test]
    fn card_payment_keeps_its_cash_part() {
        let basket = |cash: u64, channel: &str| -> Basket {
            serde_json::from_str(&format!(r#"{{"id":"key","lines":[{{"product":"coffee","quantity":1,"price":100,"version":1}}],"channel":"{channel}","cash":{cash},"method":"cash","received":100}}"#)).unwrap()
        };
        assert_eq!(basket_total(&basket(40, "card")).unwrap(), 100);
        assert!(basket_total(&basket(100, "card")).is_err());
        assert!(basket_total(&basket(40, "transfer")).is_err());
    }

    #[test]
    fn basket_accepts_the_line_limit_and_rejects_one_more() {
        let line = |index: usize| format!(
            r#"{{"product":"item{index}","quantity":1,"price":100,"version":1}}"#
        );
        let lines = (0..MAX_BASKET_LINES).map(line).collect::<Vec<_>>().join(",");
        let basket: Basket = serde_json::from_str(&format!(r#"{{"id":"key","lines":[{lines}]}}"#)).unwrap();
        assert_eq!(basket_total(&basket).unwrap(), MAX_BASKET_LINES as u64 * 100);
        let extra = line(MAX_BASKET_LINES);
        let oversized: Basket = serde_json::from_str(&format!(r#"{{"id":"key","lines":[{lines},{extra}]}}"#)).unwrap();
        assert!(basket_total(&oversized).is_err());
    }

    #[test]
    fn draft_survives_reopen_with_pending_checkout_and_isolated_accounts() {
        let file = std::env::temp_dir().join(format!("ordo-test-{}.db", std::process::id()));
        let mut draft = Draft {
            id: "key".into(),
            product: "coffee".into(),
            quantity: 2,
            price: 12500,
            version: 1,
            method: Some("cash".into()),
            received: Some(30000),
        };
        assert_eq!(draft_total(&draft), Ok(25000));
        save(&open(&file).unwrap(), "atlas", "cashier", "01", &draft).unwrap();
        let db = open(&file).unwrap();
        assert_eq!(
            load(&db, "atlas", "cashier", "01").unwrap(),
            Some(draft.clone())
        );
        assert_eq!(load(&db, "other", "cashier", "01").unwrap(), None);
        assert_eq!(load(&db, "atlas", "cashier2", "01").unwrap(), None);
        draft.received = Some(1);
        assert!(draft_total(&draft).is_err());
        drop(db);
        std::fs::remove_file(file).unwrap();
    }
}
