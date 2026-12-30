use anyhow::{bail, Context, Result};
use ring::{
    digest::{digest, SHA256},
    hkdf::{KeyType, Salt, HKDF_SHA256},
    rand::{SecureRandom, SystemRandom},
};
use std::fs;
use std::io::Write;
use std::path::Path;

struct Hkdf32;

impl KeyType for Hkdf32 {
    fn len(&self) -> usize {
        32
    }
}

/// Clé maître de 256 bits servant à dériver les clés SQLCipher isolées par compte Google.
#[derive(Clone, Copy)]
pub struct MasterKey([u8; 32]);

impl MasterKey {
    pub fn from_env_or_dir(data_dir: &Path, is_production: bool) -> Result<Self> {
        if let Ok(raw) = std::env::var("SILLAGE_MASTER_KEY") {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                if trimmed.len() < 32 {
                    bail!("SILLAGE_MASTER_KEY doit contenir au moins 32 caractères.");
                }
                let hashed = digest(&SHA256, trimmed.as_bytes());
                let mut bytes = [0u8; 32];
                bytes.copy_from_slice(hashed.as_ref());
                return Ok(Self(bytes));
            }
        }

        if is_production {
            bail!(
                "SILLAGE_MASTER_KEY est obligatoire en production (définissez-la via `fly secrets set`)."
            );
        }

        Self::load_or_generate_dev_key(data_dir)
    }

    pub fn from_bytes(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    fn load_or_generate_dev_key(data_dir: &Path) -> Result<Self> {
        let key_path = data_dir.join(".master.key");
        if key_path.exists() {
            let content = fs::read_to_string(&key_path)
                .context("lecture du fichier .master.key impossible")?;
            let decoded = hex::decode(content.trim())
                .context("décodage hexadécimal du fichier .master.key impossible")?;
            if decoded.len() != 32 {
                bail!("Le fichier .master.key doit représenter exactement 32 octets.");
            }
            let mut bytes = [0u8; 32];
            bytes.copy_from_slice(&decoded);
            return Ok(Self(bytes));
        }

        fs::create_dir_all(data_dir)
            .with_context(|| format!("création du dossier {} impossible", data_dir.display()))?;
        let rng = SystemRandom::new();
        let mut bytes = [0u8; 32];
        rng.fill(&mut bytes)
            .map_err(|_| anyhow::anyhow!("génération aléatoire de la clé maître impossible"))?;
        let encoded = hex::encode(bytes);

        let mut file =
            fs::File::create(&key_path).context("création du fichier .master.key impossible")?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            file.set_permissions(fs::Permissions::from_mode(0o600))
                .context("restriction des permissions de .master.key impossible")?;
        }
        file.write_all(encoded.as_bytes())
            .context("écriture du fichier .master.key impossible")?;
        Ok(Self(bytes))
    }

    /// Dérive une clé SQLCipher hexadécimale de 64 caractères via HKDF-SHA256.
    pub fn derive_db_hex_key(&self, context: &str) -> String {
        let salt = Salt::new(HKDF_SHA256, b"sillage-sqlcipher-kdf-v1");
        let prk = salt.extract(&self.0);
        let info = [context.as_bytes()];
        let okm = prk
            .expand(&info, Hkdf32)
            .expect("HKDF-SHA256 à 32 octets toujours valide");
        let mut out = [0u8; 32];
        okm.fill(&mut out)
            .expect("remplissage HKDF à 32 octets toujours valide");
        hex::encode(out)
    }

    pub fn user_db_hex_key(&self, google_sub: &str) -> String {
        self.derive_db_hex_key(&format!("google-sub-db:{google_sub}"))
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    hex::encode(digest(&SHA256, bytes).as_ref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derive_db_hex_key_is_deterministic_and_isolated_per_user() {
        let key = MasterKey::from_bytes([7u8; 32]);
        let u1 = key.user_db_hex_key("google-111");
        let u2 = key.user_db_hex_key("google-222");
        assert_eq!(u1.len(), 64);
        assert_ne!(u1, u2);
        assert_eq!(u1, key.user_db_hex_key("google-111"));
    }
}
