use axum_extra::extract::cookie::SameSite;
use base64::{Engine as _, engine::general_purpose};
use std::env;

#[derive(Clone, Debug)]
pub struct GoogleConfig {
    pub client_id: String,
    pub client_secret: String,
    pub picker_api_key: String,
    pub picker_app_id: String,
}

#[derive(Clone, Debug)]
pub struct MicrosoftConfig {
    pub client_id: String,
    pub client_secret: String,
    pub tenant: String,
}

#[derive(Clone, Debug)]
pub struct CookieConfig {
    pub name: String,
    pub domain: Option<String>,
    pub secure: bool,
    pub same_site: SameSite,
}

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub database_url: String,
    pub token_encryption_key: [u8; 32],
    pub public_server_url: String,
    pub frontend_url: String,
    pub cors_allowed_origin: Option<String>,
    pub cookie: CookieConfig,
    pub google: Option<GoogleConfig>,
    pub microsoft: Option<MicrosoftConfig>,
}

impl AppConfig {
    pub fn from_env() -> Result<Self, String> {
        let host = env::var("SERVER_HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
        let port = env::var("SERVER_PORT")
            .or_else(|_| env::var("PORT"))
            .unwrap_or_else(|_| "8080".to_string())
            .parse::<u16>()
            .map_err(|e| format!("Invalid SERVER_PORT/PORT: {e}"))?;

        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://lcc:lcc@localhost:5432/lyric_chord_creator".to_string());

        let raw_key = env::var("APP_TOKEN_ENCRYPTION_KEY")
            .map_err(|_| "APP_TOKEN_ENCRYPTION_KEY must be set (64 hex chars or 32-byte base64)".to_string())?;
        let token_encryption_key = parse_encryption_key(&raw_key)?;

        let public_server_url = env::var("PUBLIC_SERVER_URL")
            .unwrap_or_else(|_| "http://localhost:3000".to_string())
            .trim_end_matches('/')
            .to_string();

        let frontend_url = env::var("FRONTEND_URL")
            .unwrap_or_else(|_| "http://localhost:3000/apps/lyric-chord-creator/".to_string());

        let cors_allowed_origin = env::var("CORS_ALLOWED_ORIGIN")
            .ok()
            .filter(|v| !v.trim().is_empty());

        let cookie_secure = env::var("COOKIE_SECURE")
            .map(|v| matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
            .unwrap_or(false);

        let cookie_domain = env::var("COOKIE_DOMAIN")
            .ok()
            .filter(|v| !v.trim().is_empty());

        let cookie_same_site = match env::var("COOKIE_SAME_SITE")
            .unwrap_or_else(|_| "Lax".to_string())
            .to_ascii_lowercase()
            .as_str()
        {
            "strict" => SameSite::Strict,
            "none" => SameSite::None,
            _ => SameSite::Lax,
        };

        let google = match (
            env::var("GOOGLE_CLIENT_ID").ok().filter(|v| !v.trim().is_empty()),
            env::var("GOOGLE_CLIENT_SECRET").ok().filter(|v| !v.trim().is_empty()),
        ) {
            (Some(client_id), Some(client_secret)) => Some(GoogleConfig {
                client_id,
                client_secret,
                picker_api_key: env::var("GOOGLE_PICKER_API_KEY").unwrap_or_default(),
                picker_app_id: env::var("GOOGLE_PICKER_APP_ID").unwrap_or_default(),
            }),
            _ => None,
        };

        let microsoft = match (
            env::var("MICROSOFT_CLIENT_ID").ok().filter(|v| !v.trim().is_empty()),
            env::var("MICROSOFT_CLIENT_SECRET").ok().filter(|v| !v.trim().is_empty()),
        ) {
            (Some(client_id), Some(client_secret)) => Some(MicrosoftConfig {
                client_id,
                client_secret,
                tenant: env::var("MICROSOFT_TENANT")
                    .ok()
                    .filter(|v| !v.trim().is_empty())
                    .unwrap_or_else(|| "common".to_string()),
            }),
            _ => None,
        };

        Ok(Self {
            host,
            port,
            database_url,
            token_encryption_key,
            public_server_url,
            frontend_url,
            cors_allowed_origin,
            cookie: CookieConfig {
                name: "lcc_session".to_string(),
                domain: cookie_domain,
                secure: cookie_secure,
                same_site: cookie_same_site,
            },
            google,
            microsoft,
        })
    }
}

pub fn parse_encryption_key(raw: &str) -> Result<[u8; 32], String> {
    let trimmed = raw.trim();
    if trimmed.len() == 64 {
        let bytes = hex::decode(trimmed)
            .map_err(|e| format!("Invalid hex APP_TOKEN_ENCRYPTION_KEY: {e}"))?;
        let arr: [u8; 32] = bytes
            .try_into()
            .map_err(|_| "APP_TOKEN_ENCRYPTION_KEY hex must decode to 32 bytes".to_string())?;
        return Ok(arr);
    }

    let bytes = general_purpose::STANDARD
        .decode(trimmed)
        .or_else(|_| general_purpose::URL_SAFE_NO_PAD.decode(trimmed))
        .map_err(|e| format!("Invalid base64 APP_TOKEN_ENCRYPTION_KEY: {e}"))?;
    bytes
        .try_into()
        .map_err(|_| "APP_TOKEN_ENCRYPTION_KEY must be exactly 32 bytes".to_string())
}
