use anyhow::{bail, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::Utc;
use ring::signature::{UnparsedPublicKey, ED25519};
use serde::{Deserialize, Serialize};

use crate::crypto::sha256_hex;

pub const SSO_COOKIE_NAME: &str = "daedalforge_sso";

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuthUser {
    /// Identifiant de stockage dérivé de `sub` (32 caractères hex) pour nommer le fichier SQLite.
    pub storage_id: String,
    /// Identifiant Google immuable (`sub`).
    pub sub: String,
    pub email: String,
    pub display_name: String,
    pub picture: String,
}

#[derive(Deserialize)]
struct JwtHeader {
    alg: String,
}

#[derive(Deserialize)]
struct JwtClaims {
    iss: String,
    sub: String,
    email: String,
    email_verified: bool,
    name: String,
    #[serde(default)]
    picture: String,
    iat: i64,
    exp: i64,
}

/// Vérificateur stateless des jetons SSO Ed25519 émis par `auth.daedalforge.fr`.
#[derive(Clone)]
pub struct SsoVerifier {
    public_key_bytes: Option<[u8; 32]>,
    expected_issuer: Option<String>,
    dev_bypass_user: Option<AuthUser>,
}

impl SsoVerifier {
    pub fn new(
        public_key_raw: Option<&str>,
        expected_issuer: Option<String>,
        dev_bypass_email: Option<&str>,
        is_production: bool,
    ) -> Result<Self> {
        let public_key_bytes = match public_key_raw.map(str::trim).filter(|s| !s.is_empty()) {
            Some(raw) => Some(Self::decode_ed25519_public_key(raw)?),
            None => {
                if is_production {
                    bail!("AUTH_PUBLIC_KEY est obligatoire en production.");
                }
                None
            }
        };

        let dev_bypass_user = if !is_production {
            dev_bypass_email
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|email| {
                    let clean = email.to_lowercase();
                    let sub = format!("dev-{}", &sha256_hex(clean.as_bytes())[..24]);
                    let storage_id = sha256_hex(sub.as_bytes())[..32].to_string();
                    let display_name = clean.split('@').next().unwrap_or("Développeur").to_string();
                    AuthUser {
                        storage_id,
                        sub,
                        email: clean,
                        display_name,
                        picture: String::new(),
                    }
                })
        } else {
            None
        };

        Ok(Self {
            public_key_bytes,
            expected_issuer: expected_issuer
                .map(|s| s.trim().trim_end_matches('/').to_string())
                .filter(|s| !s.is_empty()),
            dev_bypass_user,
        })
    }

    pub fn decode_ed25519_public_key(raw: &str) -> Result<[u8; 32]> {
        let trimmed = raw.trim();
        let decoded = if trimmed.len() == 64 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
            hex::decode(trimmed)?
        } else {
            URL_SAFE_NO_PAD.decode(trimmed)?
        };
        if decoded.len() != 32 {
            bail!("AUTH_PUBLIC_KEY invalide : 32 octets Ed25519 attendus.");
        }
        let mut arr = [0u8; 32];
        arr.copy_from_slice(&decoded);
        Ok(arr)
    }

    pub fn verify_token(&self, token: Option<&str>, now_sec: Option<i64>) -> Option<AuthUser> {
        if let Some(raw_token) = token.map(str::trim).filter(|t| !t.is_empty()) {
            if let Some(user) = self.verify_ed25519_jwt(raw_token, now_sec) {
                return Some(user);
            }
        }
        self.dev_bypass_user.clone()
    }

    fn verify_ed25519_jwt(&self, token: &str, now_override: Option<i64>) -> Option<AuthUser> {
        let pub_bytes = self.public_key_bytes?;
        if token.len() > 4096 {
            return None;
        }
        let mut parts = token.split('.');
        let header_b64 = parts.next()?;
        let payload_b64 = parts.next()?;
        let sig_b64 = parts.next()?;
        if parts.next().is_some() {
            return None;
        }

        let header_bytes = URL_SAFE_NO_PAD.decode(header_b64).ok()?;
        let header: JwtHeader = serde_json::from_slice(&header_bytes).ok()?;
        if header.alg != "EdDSA" {
            return None;
        }

        let sig_bytes = URL_SAFE_NO_PAD.decode(sig_b64).ok()?;
        if sig_bytes.len() != 64 {
            return None;
        }

        let signing_input = format!("{header_b64}.{payload_b64}");
        let verifier = UnparsedPublicKey::new(&ED25519, pub_bytes);
        verifier.verify(signing_input.as_bytes(), &sig_bytes).ok()?;

        let payload_bytes = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
        let claims: JwtClaims = serde_json::from_slice(&payload_bytes).ok()?;

        let now = now_override.unwrap_or_else(|| Utc::now().timestamp());
        if !claims.email_verified
            || claims.sub.trim().is_empty()
            || claims.email.trim().is_empty()
            || now >= claims.exp
            || claims.iat > now + 60
        {
            return None;
        }

        if let Some(expected_iss) = &self.expected_issuer {
            if claims.iss.trim_end_matches('/') != expected_iss {
                return None;
            }
        }

        let sub = claims.sub.trim().to_string();
        let email = claims.email.trim().to_lowercase();
        let display_name = {
            let trimmed = claims.name.trim();
            if trimmed.is_empty() {
                email.clone()
            } else {
                trimmed.chars().take(60).collect()
            }
        };
        let storage_id = sha256_hex(sub.as_bytes())[..32].to_string();

        Some(AuthUser {
            storage_id,
            sub,
            email,
            display_name,
            picture: claims.picture,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::{
        rand::SystemRandom,
        signature::{Ed25519KeyPair, KeyPair},
    };

    fn sign_test_jwt(key_pair: &Ed25519KeyPair, claims: serde_json::Value) -> String {
        let header = URL_SAFE_NO_PAD.encode(r#"{"alg":"EdDSA","typ":"JWT"}"#);
        let payload = URL_SAFE_NO_PAD.encode(claims.to_string());
        let signing_input = format!("{header}.{payload}");
        let sig = key_pair.sign(signing_input.as_bytes());
        format!("{signing_input}.{}", URL_SAFE_NO_PAD.encode(sig.as_ref()))
    }

    #[test]
    fn verifies_valid_ed25519_jwt_and_rejects_tampered_or_expired() {
        let rng = SystemRandom::new();
        let pkcs8 = Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        let kp = Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();
        let pub_b64 = URL_SAFE_NO_PAD.encode(kp.public_key().as_ref());

        let verifier = SsoVerifier::new(
            Some(&pub_b64),
            Some("https://auth.daedalforge.fr".to_string()),
            None,
            true,
        )
        .unwrap();

        let valid = sign_test_jwt(
            &kp,
            serde_json::json!({
                "iss": "https://auth.daedalforge.fr",
                "sub": "10987654321",
                "email": "Stephane@Example.com",
                "email_verified": true,
                "name": "Stéphane",
                "picture": "",
                "iat": 1000,
                "exp": 2000
            }),
        );

        let user = verifier.verify_token(Some(&valid), Some(1500)).unwrap();
        assert_eq!(user.sub, "10987654321");
        assert_eq!(user.email, "stephane@example.com");
        assert_eq!(user.display_name, "Stéphane");
        assert_eq!(user.storage_id.len(), 32);

        // Expiré
        assert!(verifier.verify_token(Some(&valid), Some(2500)).is_none());

        // Falsifié
        let tampered = format!("{valid}a");
        assert!(verifier.verify_token(Some(&tampered), Some(1500)).is_none());
    }
}
