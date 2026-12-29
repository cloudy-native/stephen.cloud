//! Making the secrets agents carry, and telling a made-up one from ours without a query.
//!
//! A token is its prefix and 64 hex digits. With a key (a hosted stack), the last 32 are an HMAC of everything before
//! them, so only this stack can make one that passes. Without a key all 64 are random, and only their shape is checked.

use aws_lc_rs::hmac;
use uuid::Uuid;

const HALF: usize = 32;

#[derive(Clone, Default)]
pub struct TokenKey(Option<hmac::Key>);

impl TokenKey {
    pub fn new(secret: &str) -> Self {
        Self(Some(hmac::Key::new(hmac::HMAC_SHA256, secret.as_bytes())))
    }

    pub(crate) fn make(&self, prefix: &str) -> String {
        let start = format!("{prefix}{}", Uuid::new_v4().simple());
        let end = match &self.0 {
            Some(key) => check(key, &start),
            None => Uuid::new_v4().simple().to_string(),
        };
        start + &end
    }

    /// Whether `token` could be one of ours of this kind. False needs no lookup: it can't be in the database.
    pub fn may_be_ours(&self, prefix: &str, token: &str) -> bool {
        let shaped = token
            .strip_prefix(prefix)
            .is_some_and(|r| r.len() == 2 * HALF && r.bytes().all(|b| b.is_ascii_hexdigit()));
        if !shaped {
            return false;
        }
        let Some(key) = &self.0 else { return true };
        let (start, end) = token.split_at(prefix.len() + HALF);
        // Compares every byte, so the time taken says nothing about where a guess went wrong.
        check(key, start)
            .bytes()
            .zip(end.bytes())
            .fold(0, |d, (a, b)| d | (a ^ b))
            == 0
    }
}

/// The first 128 bits of the HMAC, in hex.
fn check(key: &hmac::Key, start: &str) -> String {
    let tag = hmac::sign(key, start.as_bytes());
    tag.as_ref()[..HALF / 2]
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn with_a_key_only_its_own_tokens_pass() {
        let key = TokenKey::new("one");
        let t = key.make("pvt_");
        assert_eq!(t.len(), 68);
        assert!(key.may_be_ours("pvt_", &t));
        assert!(!TokenKey::new("two").may_be_ours("pvt_", &t));
        // Another kind of token, also when relabelled.
        assert!(!key.may_be_ours("pvto_", &t));
        assert!(!key.may_be_ours("pvto_", &t.replace("pvt_", "pvto_")));
        // Any digit changed, in either half.
        for i in 4..t.len() {
            let mut bad = t.clone().into_bytes();
            bad[i] = if bad[i] == b'0' { b'1' } else { b'0' };
            assert!(!key.may_be_ours("pvt_", std::str::from_utf8(&bad).unwrap()));
        }
        assert!(!key.may_be_ours("pvt_", &TokenKey::default().make("pvt_")));
    }

    #[test]
    fn without_a_key_the_shape_decides() {
        let none = TokenKey::default();
        assert!(none.may_be_ours("pvt_", &none.make("pvt_")));
        assert!(none.may_be_ours("pvt_", &TokenKey::new("one").make("pvt_")));
        for bad in [
            "",
            "pvt_",
            "pvt_12",
            &format!("pvt_{}", "g".repeat(64)),
            &format!("pvt_{}", "é".repeat(32)),
        ] {
            assert!(!none.may_be_ours("pvt_", bad), "{bad}");
        }
    }
}
