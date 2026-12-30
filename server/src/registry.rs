use anyhow::{bail, Context, Result};
use chrono::{Duration, Utc};
use ring::rand::{SecureRandom, SystemRandom};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;

use crate::auth::AuthUser;
use crate::crypto::{sha256_hex, MasterKey};
use crate::db::open_encrypted_database;

const INVITE_TTL_DAYS: i64 = 7;
pub const OWNER_MENU_PERSON_ID: &str = "default";

const REGISTRY_SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS users (
  sub TEXT PRIMARY KEY,
  storage_id TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  picture TEXT NOT NULL DEFAULT '',
  space_storage_id TEXT NOT NULL,
  space_owner_sub TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_registry_users_space ON users(space_storage_id);
CREATE INDEX IF NOT EXISTS idx_registry_users_email ON users(email);

CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  space_storage_id TEXT NOT NULL,
  space_owner_sub TEXT NOT NULL,
  invited_by_sub TEXT NOT NULL,
  invited_by_name TEXT NOT NULL,
  invited_by_email TEXT NOT NULL,
  invited_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'revoked', 'declined')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  responded_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_registry_invites_space ON invitations(space_storage_id, status);
CREATE INDEX IF NOT EXISTS idx_registry_invites_email ON invitations(invited_email, status);
"#;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UserSpace {
    pub storage_id: String,
    pub owner_sub: String,
    pub menu_person_id: String,
    pub is_owner: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpaceMember {
    pub sub: String,
    pub storage_id: String,
    pub email: String,
    pub display_name: String,
    pub picture: String,
    pub menu_person_id: String,
    pub is_owner: bool,
    pub is_me: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OutgoingInvite {
    pub id: i64,
    pub invited_email: String,
    pub invited_by_name: String,
    pub created_at: String,
    pub expires_at: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IncomingInvite {
    pub id: i64,
    pub space_storage_id: String,
    pub invited_by_name: String,
    pub invited_by_email: String,
    pub invited_email: String,
    pub created_at: String,
    pub expires_at: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpaceInfo {
    pub space_storage_id: String,
    pub is_owner: bool,
    pub is_shared: bool,
    pub owner_email: String,
    pub my_menu_person_id: String,
    pub members: Vec<SpaceMember>,
    pub outgoing_invites: Vec<OutgoingInvite>,
    pub incoming_invites: Vec<IncomingInvite>,
}

pub struct AcceptInviteOutcome {
    pub new_space: UserSpace,
    pub old_space_storage_id: String,
    pub old_space_is_orphaned: bool,
}

pub struct RemoveMemberOutcome {
    pub removed_sub: String,
    pub removed_email: String,
}

pub struct Registry {
    conn: Mutex<Connection>,
}

impl Registry {
    pub fn open(data_dir: &Path, master_key: &MasterKey) -> Result<Self> {
        let path = data_dir.join("registry.db");
        let hex_key = master_key.derive_db_hex_key("sillage-registry-v1");
        let conn = open_encrypted_database(&path, &hex_key)
            .context("ouverture du registre des comptes impossible")?;
        conn.execute_batch(REGISTRY_SCHEMA)
            .context("initialisation du schéma du registre impossible")?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn menu_person_id_for(user_sub: &str, user_storage_id: &str, space_owner_sub: &str) -> String {
        if user_sub == space_owner_sub {
            OWNER_MENU_PERSON_ID.to_string()
        } else {
            user_storage_id.to_string()
        }
    }

    pub fn ensure_user_space(&self, user: &AuthUser) -> Result<UserSpace> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| anyhow::anyhow!("Registre des comptes indisponible."))?;
        let now = Utc::now().to_rfc3339();
        let email = user.email.trim().to_lowercase();

        let existing: Option<(String, String)> = conn
            .query_row(
                "SELECT space_storage_id, space_owner_sub FROM users WHERE sub = ?1",
                params![&user.sub],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;

        let (space_storage_id, space_owner_sub) = match existing {
            Some((space_id, owner_sub)) => {
                conn.execute(
                    "UPDATE users
                     SET storage_id = ?2, email = ?3, display_name = ?4, picture = ?5, updated_at = ?6
                     WHERE sub = ?1",
                    params![
                        &user.sub,
                        &user.storage_id,
                        &email,
                        &user.display_name,
                        &user.picture,
                        &now
                    ],
                )?;
                (space_id, owner_sub)
            }
            None => {
                conn.execute(
                    "INSERT INTO users (
                        sub, storage_id, email, display_name, picture,
                        space_storage_id, space_owner_sub, joined_at, updated_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
                    params![
                        &user.sub,
                        &user.storage_id,
                        &email,
                        &user.display_name,
                        &user.picture,
                        &user.storage_id,
                        &user.sub,
                        &now
                    ],
                )?;
                (user.storage_id.clone(), user.sub.clone())
            }
        };

        let is_owner = user.sub == space_owner_sub;
        let menu_person_id =
            Self::menu_person_id_for(&user.sub, &user.storage_id, &space_owner_sub);
        Ok(UserSpace {
            storage_id: space_storage_id,
            owner_sub: space_owner_sub,
            menu_person_id,
            is_owner,
        })
    }

    pub fn space_info(&self, user: &AuthUser) -> Result<SpaceInfo> {
        let space = self.ensure_user_space(user)?;
        let conn = self
            .conn
            .lock()
            .map_err(|_| anyhow::anyhow!("Registre des comptes indisponible."))?;
        let now = Utc::now().to_rfc3339();
        let email = user.email.trim().to_lowercase();

        let members: Vec<SpaceMember> = {
            let mut stmt = conn.prepare(
                "SELECT sub, storage_id, email, display_name, picture
                 FROM users
                 WHERE space_storage_id = ?1
                 ORDER BY CASE WHEN sub = ?2 THEN 0 ELSE 1 END, joined_at ASC",
            )?;
            let rows = stmt.query_map(params![&space.storage_id, &space.owner_sub], |row| {
                let sub: String = row.get(0)?;
                let storage_id: String = row.get(1)?;
                let is_owner = sub == space.owner_sub;
                let is_me = sub == user.sub;
                let menu_person_id = Self::menu_person_id_for(&sub, &storage_id, &space.owner_sub);
                Ok(SpaceMember {
                    sub,
                    storage_id,
                    email: row.get(2)?,
                    display_name: row.get(3)?,
                    picture: row.get(4)?,
                    menu_person_id,
                    is_owner,
                    is_me,
                })
            })?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row?);
            }
            out
        };

        let owner_email = members
            .iter()
            .find(|m| m.is_owner)
            .map(|m| m.email.clone())
            .unwrap_or_else(|| email.clone());

        let outgoing_invites: Vec<OutgoingInvite> = {
            let mut stmt = conn.prepare(
                "SELECT id, invited_email, invited_by_name, created_at, expires_at
                 FROM invitations
                 WHERE space_storage_id = ?1 AND status = 'pending' AND expires_at > ?2
                 ORDER BY created_at DESC",
            )?;
            let rows = stmt.query_map(params![&space.storage_id, &now], |row| {
                Ok(OutgoingInvite {
                    id: row.get(0)?,
                    invited_email: row.get(1)?,
                    invited_by_name: row.get(2)?,
                    created_at: row.get(3)?,
                    expires_at: row.get(4)?,
                })
            })?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row?);
            }
            out
        };

        let incoming_invites: Vec<IncomingInvite> = {
            let mut stmt = conn.prepare(
                "SELECT id, space_storage_id, invited_by_name, invited_by_email, invited_email, created_at, expires_at
                 FROM invitations
                 WHERE invited_email = ?1 AND status = 'pending' AND expires_at > ?2 AND space_storage_id <> ?3
                 ORDER BY created_at DESC",
            )?;
            let rows = stmt.query_map(params![&email, &now, &space.storage_id], |row| {
                Ok(IncomingInvite {
                    id: row.get(0)?,
                    space_storage_id: row.get(1)?,
                    invited_by_name: row.get(2)?,
                    invited_by_email: row.get(3)?,
                    invited_email: row.get(4)?,
                    created_at: row.get(5)?,
                    expires_at: row.get(6)?,
                })
            })?;
            let mut out = Vec::new();
            for row in rows {
                out.push(row?);
            }
            out
        };

        Ok(SpaceInfo {
            space_storage_id: space.storage_id,
            is_owner: space.is_owner,
            is_shared: members.len() > 1,
            owner_email,
            my_menu_person_id: space.menu_person_id,
            members,
            outgoing_invites,
            incoming_invites,
        })
    }

    pub fn create_invite(&self, user: &AuthUser, target_email: &str) -> Result<OutgoingInvite> {
        let space = self.ensure_user_space(user)?;
        if !space.is_owner {
            bail!("Seul le propriétaire de l’espace peut inviter un autre compte.");
        }
        let clean_email = target_email.trim().to_lowercase();
        if clean_email.is_empty() || !clean_email.contains('@') || !clean_email.contains('.') {
            bail!("Indiquez une adresse e-mail Google valide.");
        }
        if clean_email.len() > 254 {
            bail!("Adresse e-mail trop longue.");
        }
        if clean_email == user.email.trim().to_lowercase() {
            bail!("Vous ne pouvez pas vous inviter vous-même.");
        }

        let mut conn = self
            .conn
            .lock()
            .map_err(|_| anyhow::anyhow!("Registre des comptes indisponible."))?;
        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let expires_at = (now_dt + Duration::days(INVITE_TTL_DAYS)).to_rfc3339();

        let already_member: i64 = conn.query_row(
            "SELECT COUNT(*) FROM users WHERE space_storage_id = ?1 AND email = ?2",
            params![&space.storage_id, &clean_email],
            |row| row.get(0),
        )?;
        if already_member > 0 {
            bail!("Ce compte est déjà relié à cette base de données.");
        }

        let tx = conn.transaction()?;
        // Remplace une éventuelle invitation en attente déjà émise vers ce même email
        tx.execute(
            "UPDATE invitations
             SET status = 'revoked', responded_at = ?3
             WHERE space_storage_id = ?1 AND invited_email = ?2 AND status = 'pending'",
            params![&space.storage_id, &clean_email, &now],
        )?;

        let rng = SystemRandom::new();
        let mut raw_token = [0u8; 32];
        rng.fill(&mut raw_token)
            .map_err(|_| anyhow::anyhow!("Génération du jeton d’invitation impossible."))?;
        let token_hash = sha256_hex(&raw_token);

        tx.execute(
            "INSERT INTO invitations (
                token_hash, space_storage_id, space_owner_sub,
                invited_by_sub, invited_by_name, invited_by_email,
                invited_email, status, created_at, expires_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8, ?9)",
            params![
                &token_hash,
                &space.storage_id,
                &space.owner_sub,
                &user.sub,
                &user.display_name,
                &user.email.trim().to_lowercase(),
                &clean_email,
                &now,
                &expires_at
            ],
        )?;
        let id = tx.last_insert_rowid();
        tx.commit()?;

        Ok(OutgoingInvite {
            id,
            invited_email: clean_email,
            invited_by_name: user.display_name.clone(),
            created_at: now,
            expires_at,
        })
    }

    pub fn revoke_invite(&self, user: &AuthUser, invite_id: i64) -> Result<()> {
        let space = self.ensure_user_space(user)?;
        if !space.is_owner {
            bail!("Seul le propriétaire de l’espace peut annuler une invitation.");
        }
        let conn = self
            .conn
            .lock()
            .map_err(|_| anyhow::anyhow!("Registre des comptes indisponible."))?;
        let now = Utc::now().to_rfc3339();
        let changed = conn.execute(
            "UPDATE invitations
             SET status = 'revoked', responded_at = ?3
             WHERE id = ?1 AND space_storage_id = ?2 AND status = 'pending'",
            params![invite_id, &space.storage_id, &now],
        )?;
        if changed == 0 {
            bail!("Invitation introuvable ou déjà traitée.");
        }
        Ok(())
    }

    pub fn decline_invite(&self, user: &AuthUser, invite_id: i64) -> Result<()> {
        let _ = self.ensure_user_space(user)?;
        let conn = self
            .conn
            .lock()
            .map_err(|_| anyhow::anyhow!("Registre des comptes indisponible."))?;
        let now = Utc::now().to_rfc3339();
        let email = user.email.trim().to_lowercase();
        let changed = conn.execute(
            "UPDATE invitations
             SET status = 'declined', responded_at = ?3
             WHERE id = ?1 AND invited_email = ?2 AND status = 'pending'",
            params![invite_id, &email, &now],
        )?;
        if changed == 0 {
            bail!("Invitation introuvable ou déjà traitée.");
        }
        Ok(())
    }

    pub fn accept_invite(&self, user: &AuthUser, invite_id: i64) -> Result<AcceptInviteOutcome> {
        let old_space = self.ensure_user_space(user)?;
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| anyhow::anyhow!("Registre des comptes indisponible."))?;
        let now = Utc::now().to_rfc3339();
        let email = user.email.trim().to_lowercase();

        let tx = conn.transaction()?;
        let row: Option<(String, String, String)> = tx
            .query_row(
                "SELECT space_storage_id, space_owner_sub, expires_at
                 FROM invitations
                 WHERE id = ?1 AND invited_email = ?2 AND status = 'pending'",
                params![invite_id, &email],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;

        let Some((target_space_id, target_owner_sub, expires_at)) = row else {
            bail!("Invitation introuvable ou déjà traitée.");
        };

        if expires_at <= now {
            tx.execute(
                "UPDATE invitations SET status = 'revoked', responded_at = ?2 WHERE id = ?1",
                params![invite_id, &now],
            )?;
            tx.commit()?;
            bail!("Cette invitation a expiré.");
        }

        // Vérifie que le propriétaire cible existe toujours dans ce même espace
        let owner_active: i64 = tx.query_row(
            "SELECT COUNT(*) FROM users WHERE sub = ?1 AND space_storage_id = ?2",
            params![&target_owner_sub, &target_space_id],
            |row| row.get(0),
        )?;
        if owner_active == 0 {
            bail!("L’espace partagé cible n’est plus actif.");
        }

        // Rattache uniquement l'utilisateur à la base cible
        tx.execute(
            "UPDATE users
             SET space_storage_id = ?2, space_owner_sub = ?3, joined_at = ?4, updated_at = ?4
             WHERE sub = ?1",
            params![&user.sub, &target_space_id, &target_owner_sub, &now],
        )?;

        tx.execute(
            "UPDATE invitations SET status = 'accepted', responded_at = ?2 WHERE id = ?1",
            params![invite_id, &now],
        )?;

        // Les autres invitations en attente vers l'ancien email dans le même espace cible sont clôturées
        tx.execute(
            "UPDATE invitations
             SET status = 'revoked', responded_at = ?3
             WHERE invited_email = ?1 AND space_storage_id = ?2 AND status = 'pending'",
            params![&email, &target_space_id, &now],
        )?;

        let old_remaining: i64 = tx.query_row(
            "SELECT COUNT(*) FROM users WHERE space_storage_id = ?1",
            params![&old_space.storage_id],
            |row| row.get(0),
        )?;

        let old_space_is_orphaned = old_space.storage_id != target_space_id && old_remaining == 0;

        tx.commit()?;

        let is_owner = user.sub == target_owner_sub;
        let menu_person_id =
            Self::menu_person_id_for(&user.sub, &user.storage_id, &target_owner_sub);

        Ok(AcceptInviteOutcome {
            new_space: UserSpace {
                storage_id: target_space_id,
                owner_sub: target_owner_sub,
                menu_person_id,
                is_owner,
            },
            old_space_storage_id: old_space.storage_id,
            old_space_is_orphaned,
        })
    }

    pub fn remove_member(&self, user: &AuthUser, target_sub: &str) -> Result<RemoveMemberOutcome> {
        let space = self.ensure_user_space(user)?;
        if !space.is_owner {
            bail!("Seul le propriétaire de l’espace peut retirer un compte relié.");
        }
        if target_sub == space.owner_sub {
            bail!("Le propriétaire initial ne peut pas être retiré.");
        }

        let conn = self
            .conn
            .lock()
            .map_err(|_| anyhow::anyhow!("Registre des comptes indisponible."))?;
        let now = Utc::now().to_rfc3339();

        let target: Option<(String, String)> = conn
            .query_row(
                "SELECT storage_id, email FROM users WHERE sub = ?1 AND space_storage_id = ?2",
                params![target_sub, &space.storage_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((target_storage_id, target_email)) = target else {
            bail!("Compte introuvable dans cet espace.");
        };

        // Le compte retiré retrouve son propre espace isolé (ne lit plus la base partagée)
        conn.execute(
            "UPDATE users
             SET space_storage_id = ?2, space_owner_sub = ?3, joined_at = ?4, updated_at = ?4
             WHERE sub = ?1",
            params![target_sub, &target_storage_id, target_sub, &now],
        )?;

        Ok(RemoveMemberOutcome {
            removed_sub: target_sub.to_string(),
            removed_email: target_email,
        })
    }
}
