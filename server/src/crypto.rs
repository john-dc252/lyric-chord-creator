use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit},
};
use rand::RngCore;
use sha2::{Digest, Sha256};

const VERSION_PREFIX: u8 = 1;
const NONCE_LEN: usize = 12;

#[derive(Clone)]
pub struct TokenVault {
    cipher: Aes256Gcm,
}

#[derive(Debug, thiserror::Error)]
pub enum CryptoError {
    #[error("Failed to encrypt token")]
    Encrypt,
    #[error("Failed to decrypt token")]
    Decrypt,
    #[error("Unsupported ciphertext format")]
    InvalidFormat,
}

impl TokenVault {
    pub fn new(key: &[u8; 32]) -> Self {
        Self {
            cipher: Aes256Gcm::new(key.into()),
        }
    }

    pub fn encrypt(&self, plaintext: &str) -> Result<Vec<u8>, CryptoError> {
        let mut nonce_bytes = [0u8; NONCE_LEN];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);

        let ciphertext = self
            .cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|_| CryptoError::Encrypt)?;

        let mut out = Vec::with_capacity(1 + NONCE_LEN + ciphertext.len());
        out.push(VERSION_PREFIX);
        out.extend_from_slice(&nonce_bytes);
        out.extend_from_slice(&ciphertext);
        Ok(out)
    }

    pub fn decrypt(&self, blob: &[u8]) -> Result<String, CryptoError> {
        if blob.len() < 1 + NONCE_LEN + 16 || blob[0] != VERSION_PREFIX {
            return Err(CryptoError::InvalidFormat);
        }

        let nonce = Nonce::from_slice(&blob[1..1 + NONCE_LEN]);
        let ciphertext = &blob[1 + NONCE_LEN..];

        let plaintext = self
            .cipher
            .decrypt(nonce, ciphertext)
            .map_err(|_| CryptoError::Decrypt)?;

        String::from_utf8(plaintext).map_err(|_| CryptoError::Decrypt)
    }
}

pub fn hash_session_token(raw_token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(raw_token.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn generate_random_token(byte_len: usize) -> String {
    use base64::{Engine as _, engine::general_purpose};
    let mut buf = vec![0u8; byte_len];
    rand::thread_rng().fill_bytes(&mut buf);
    general_purpose::URL_SAFE_NO_PAD.encode(buf)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_encryption_and_tamper_detection() {
        let key = [42u8; 32];
        let vault = TokenVault::new(&key);
        let secret = "ya29.a0AfB_test_refresh_token_12345";

        let encrypted = vault.encrypt(secret).expect("encrypt should succeed");
        assert_ne!(encrypted, secret.as_bytes());

        let decrypted = vault.decrypt(&encrypted).expect("decrypt should succeed");
        assert_eq!(decrypted, secret);

        // Tamper with ciphertext
        let mut tampered = encrypted.clone();
        let last = tampered.len() - 1;
        tampered[last] ^= 0xff;
        assert!(vault.decrypt(&tampered).is_err());

        // Wrong key must fail
        let other_vault = TokenVault::new(&[99u8; 32]);
        assert!(other_vault.decrypt(&encrypted).is_err());
    }
}
