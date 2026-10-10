//! Токен сессии Duoleaf Link: секрет, кодируемый в QR.
//!
//! 128 случайных бит → 22 символа base64url (без паддинга) — достаточно энтропии
//! против перебора на LAN и компактно для QR. Сравнение предъявленного токена —
//! только constant-time: сверка `==`/`memcmp` уязвима к timing-атаке по
//! совпавшему префиксу.

use rand::RngCore;
use sha2::{Digest, Sha256};

/// Длина секрета в байтах (128 бит).
const TOKEN_BYTES: usize = 16;

/// Алфавит base64url (RFC 4648 §5, без паддинга).
const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Алфавит кода сопряжения телевизора: Crockford Base32 без `I`, `L`, `O`, `U`.
const TV_CODE_ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// Разделитель в отображаемом коде (`ABCD-EFGH`): не меняет 40 бит секрета.
const TV_CODE_GROUP: usize = 4;

/// Секрет сессии Duoleaf Link.
#[derive(Debug, Clone)]
pub struct SessionToken {
    value: String,
}

impl SessionToken {
    /// Генерирует новый случайный токен.
    #[must_use]
    pub fn generate() -> Self {
        let mut bytes = [0u8; TOKEN_BYTES];
        rand::rng().fill_bytes(&mut bytes);
        Self {
            value: encode_base64url(&bytes),
        }
    }

    /// Строковое представление (для QR/URL).
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.value
    }

    /// Проверяет предъявленный токен в constant-time.
    #[must_use]
    pub fn verify(&self, presented: &str) -> bool {
        constant_time_eq(self.value.as_bytes(), presented.as_bytes())
    }

    /// Короткий код сопряжения для телевизора.
    ///
    /// Код — не замена 128-битному токену, а удобная доставка того же секрета
    /// через интерфейс без камеры/QR. Он выведен доменно-отделённым хешем из
    /// токена и несёт только 40 бит; сервер обязан дополнять
    /// его rate-limit-ом (см. `/api/tv/pair`).
    #[must_use]
    pub fn tv_pairing_code(&self) -> String {
        const DOMAIN: &[u8] = b"duoleaf-link-tv-pairing-v1";
        let mut hasher = Sha256::new();
        hasher.update(DOMAIN);
        hasher.update(self.value.as_bytes());
        // 5 байт = ровно 40 бит = 8 символов Crockford Base32.
        let digest = hasher.finalize();
        let mut bits = 0_u32;
        let mut bit_count = 0_u32;
        let mut chars: Vec<char> = Vec::with_capacity(8);
        for byte in digest.iter().take(5) {
            bits = (bits << 8) | u32::from(*byte);
            bit_count += 8;
            while bit_count >= 5 {
                let index = ((bits >> (bit_count - 5)) & 0x1f) as usize;
                chars.push(TV_CODE_ALPHABET[index] as char);
                bit_count -= 5;
            }
        }
        let value: String = chars.into_iter().collect();
        let (head, tail) = value.split_at(TV_CODE_GROUP);
        format!("{head}-{tail}")
    }

    /// Проверяет нормализованный код сопряжения в constant-time.
    #[must_use]
    pub fn verify_tv_code(&self, presented: &str) -> bool {
        constant_time_eq(
            self.tv_pairing_code().as_bytes(),
            normalize_tv_code(presented).as_bytes(),
        )
    }
}

/// Нормализует введённый пользователем код: регистр и разделитель не значимы.
#[must_use]
pub fn normalize_tv_code(presented: &str) -> String {
    presented
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_uppercase())
        .collect::<Vec<_>>()
        .chunks(TV_CODE_GROUP)
        .map(|chunk| chunk.iter().collect::<String>())
        .collect::<Vec<_>>()
        .join("-")
}

impl PartialEq for SessionToken {
    fn eq(&self, other: &Self) -> bool {
        constant_time_eq(self.value.as_bytes(), other.value.as_bytes())
    }
}

impl Eq for SessionToken {}

/// Constant-time сравнение байтовых строк.
///
/// Разница длин возвращается сразу: длины не секретны (длина токена фиксирована),
/// а «длина-зависимый» выход не даёт атакующему информации о содержимом.
#[must_use]
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Кодирует байты в base64url без паддинга.
#[must_use]
pub fn encode_base64url(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(ALPHABET[(n >> 18) as usize & 0x3f] as char);
        out.push(ALPHABET[(n >> 12) as usize & 0x3f] as char);
        if chunk.len() > 1 {
            out.push(ALPHABET[(n >> 6) as usize & 0x3f] as char);
        }
        if chunk.len() > 2 {
            out.push(ALPHABET[n as usize & 0x3f] as char);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_token_has_fixed_length_and_alphabet() {
        for _ in 0..32 {
            let t = SessionToken::generate();
            let s = t.as_str();
            assert_eq!(s.len(), 22, "128 бит → 22 символа base64url: {s}");
            assert!(
                s.bytes().all(|b| ALPHABET.contains(&b)),
                "токен вне алфавита base64url: {s}"
            );
        }
    }

    #[test]
    fn generated_tokens_are_unique() {
        let a = SessionToken::generate();
        let b = SessionToken::generate();
        assert_ne!(a, b);
        assert!(!a.verify(b.as_str()));
    }

    #[test]
    fn verify_accepts_same_token() {
        let t = SessionToken::generate();
        assert!(t.verify(t.as_str()));
    }

    #[test]
    fn verify_rejects_wrong_and_malformed() {
        let t = SessionToken::generate();
        assert!(!t.verify(""));
        assert!(!t.verify("x"));
        assert!(!t.verify(&format!("{}x", t.as_str())));
        assert!(!t.verify(&t.as_str()[..21]));
        // Символ вне алфавита base64url на фиксированной позиции: длина та же,
        // содержимое гарантированно отличается (детерминированно, без `replace`,
        // который мог бы быть no-op для случайного токена).
        let tampered = format!("!{}", &t.as_str()[1..]);
        assert_ne!(tampered, t.as_str());
        assert!(!t.verify(&tampered));
    }

    #[test]
    fn constant_time_eq_basics() {
        assert!(constant_time_eq(b"abc", b"abc"));
        assert!(!constant_time_eq(b"abc", b"abd"));
        assert!(!constant_time_eq(b"abc", b"ab"));
        assert!(constant_time_eq(b"", b""));
    }

    #[test]
    fn base64url_encoding_known_vectors() {
        // RFC 4648 §10 (тестовые векторы base64; «+/» заменены на «-_»).
        assert_eq!(encode_base64url(b""), "");
        assert_eq!(encode_base64url(b"f"), "Zg");
        assert_eq!(encode_base64url(b"fo"), "Zm8");
        assert_eq!(encode_base64url(b"foo"), "Zm9v");
        assert_eq!(encode_base64url(&[0xff, 0xef, 0xff]), "_-__");
    }

    #[test]
    fn tv_pairing_code_is_stable_grouped_and_normalized() {
        let token = SessionToken::generate();
        let code = token.tv_pairing_code();
        let compact: String = code.chars().filter(|c| *c != '-').collect();

        assert_eq!(code.len(), 9);
        assert_eq!(code.chars().nth(4), Some('-'));
        assert_eq!(compact.len(), 8);
        assert!(
            compact.bytes().all(|b| TV_CODE_ALPHABET.contains(&b)),
            "код вне алфавита Crockford Base32: {code}"
        );
        assert!(token.verify_tv_code(&code));
        assert!(token.verify_tv_code(&code.to_lowercase()));
        assert!(token.verify_tv_code(&compact));
        assert!(token.verify_tv_code(&format!(" {} ", compact)));
        assert!(normalize_tv_code(&code.to_lowercase()) == code);
        assert!(!token.verify_tv_code("0000-0000"));
    }

    #[test]
    fn tv_pairing_code_differs_between_sessions() {
        let a = SessionToken::generate().tv_pairing_code();
        let b = SessionToken::generate().tv_pairing_code();
        assert_ne!(a, b);
    }
}
