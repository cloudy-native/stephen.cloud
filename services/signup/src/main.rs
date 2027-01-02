//! Cognito asks this Lambda before it makes any account (docs/design/accounts.md, Sign in with Google): one email address
//! has one account, and nothing links accounts silently. An error refuses the account, and Cognito passes its text on
//! to the sign-in screen, which knows the refusals below by their words (web/src/auth/google.ts).
use aws_sdk_cognitoidentityprovider::{Client, types::UserStatusType};
use lambda_runtime::{Error, LambdaEvent, service_fn};
use serde_json::Value;

const EXISTS: &str = "You already have an account with this email. Sign in the way you did before.";
const CLOSED: &str = "New accounts are closed.";
const UNVERIFIED: &str = "This email address isn't verified.";
const CAPITALS: &str = "Write the email address in small letters.";

/// A user in the pool.
#[derive(Clone, Debug, PartialEq)]
struct Account {
    username: String,
    kind: Kind,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    /// Signs in with a password or passkey, or was invited to.
    Local,
    /// Signed up by email and never entered the code: nobody has shown that the address is theirs.
    Unconfirmed,
    /// Signs in with a provider such as Google.
    Provider,
}

#[async_trait::async_trait]
trait Pool: Send + Sync {
    async fn with_email(&self, email: &str) -> Result<Vec<Account>, Error>;
    async fn delete(&self, username: &str) -> Result<(), Error>;
}

struct Cognito {
    client: Client,
    id: String,
}

#[async_trait::async_trait]
impl Pool for Cognito {
    async fn with_email(&self, email: &str) -> Result<Vec<Account>, Error> {
        let mut found = Vec::new();
        let mut users = self
            .client
            .list_users()
            .user_pool_id(&self.id)
            .filter(filter(email)?)
            .into_paginator()
            .items()
            .send();
        while let Some(user) = users.next().await {
            let user = user?;
            found.push(Account {
                username: user.username().ok_or("a user without a name")?.into(),
                kind: match user.user_status() {
                    Some(UserStatusType::Unconfirmed) => Kind::Unconfirmed,
                    Some(UserStatusType::ExternalProvider) => Kind::Provider,
                    _ => Kind::Local,
                },
            });
        }
        Ok(found)
    }

    async fn delete(&self, username: &str) -> Result<(), Error> {
        self.client
            .admin_delete_user()
            .user_pool_id(&self.id)
            .username(username)
            .send()
            .await?;
        Ok(())
    }
}

/// Quotes or backslashes could change what the filter asks, and no address people use has them.
fn filter(email: &str) -> Result<String, Error> {
    if email.contains(['"', '\\']) {
        return Err(UNVERIFIED.into());
    }
    Ok(format!("email = \"{email}\""))
}

/// Whether the account in the event may be made. An error says why not.
async fn check(event: &Value, pool: &dyn Pool, open: bool) -> Result<(), Error> {
    let attributes = &event["request"]["userAttributes"];
    let email = attributes["email"].as_str().unwrap_or_default().trim();
    if email.is_empty() {
        return Err(UNVERIFIED.into());
    }
    let small = email.to_lowercase();

    if event["triggerSource"] != "PreSignUp_ExternalProvider" {
        // By email, or by invitation. Cognito itself refuses a second one of these, but treats Ann@ and ann@ as two.
        if small != email {
            return Err(CAPITALS.into());
        }
        let found = pool.with_email(email).await?;
        return match found.iter().any(|a| a.kind == Kind::Provider) {
            true => Err(EXISTS.into()),
            false => Ok(()),
        };
    }

    // Mapped from what the provider says. Anything but a clear yes is a no.
    let verified = &attributes["email_verified"];
    if verified != "true" && verified != true {
        return Err(UNVERIFIED.into());
    }
    let mut found = pool.with_email(email).await?;
    if small != email {
        found.extend(pool.with_email(&small).await?);
    }
    if found.iter().any(|a| a.kind != Kind::Unconfirmed) {
        return Err(EXISTS.into());
    }
    // Cognito's own switch is documented for email sign-up only.
    if !open {
        return Err(CLOSED.into());
    }
    // Otherwise anyone could keep people out by starting a sign-up with their address. It was never signed in to.
    for a in found {
        pool.delete(&a.username).await?;
    }
    Ok(())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Error> {
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .with_target(false)
        .without_time()
        .init();
    // Anything but "open" is closed.
    let open = std::env::var("SIGNUPS").is_ok_and(|s| s == "open");
    let client = Client::new(&aws_config::load_from_env().await);
    lambda_runtime::run(service_fn(|event: LambdaEvent<Value>| {
        let client = client.clone();
        async move {
            let event = event.payload;
            let id = event["userPoolId"].as_str().ok_or("no user pool")?.into();
            let source = event["triggerSource"].as_str().unwrap_or_default();
            // Never the address: logs outlive accounts.
            match check(&event, &Cognito { client, id }, open).await {
                Ok(()) => tracing::info!(source, "account allowed"),
                Err(e) => {
                    tracing::warn!(source, error = ?e, "account refused");
                    return Err(e);
                }
            }
            Ok::<Value, Error>(event)
        }
    }))
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Mutex;

    #[derive(Default)]
    struct Fake {
        users: Vec<(&'static str, Kind)>,
        deleted: Mutex<Vec<String>>,
    }

    #[async_trait::async_trait]
    impl Pool for Fake {
        async fn with_email(&self, email: &str) -> Result<Vec<Account>, Error> {
            let of = self.users.iter().filter(|(e, _)| *e == email);
            Ok(of
                .map(|(e, kind)| Account {
                    username: format!("{kind:?} {e}"),
                    kind: *kind,
                })
                .collect())
        }
        async fn delete(&self, username: &str) -> Result<(), Error> {
            self.deleted.lock().unwrap().push(username.into());
            Ok(())
        }
    }

    fn pool(users: &[(&'static str, Kind)]) -> Fake {
        Fake {
            users: users.to_vec(),
            ..Default::default()
        }
    }

    fn event(source: &str, email: &str, verified: Value) -> Value {
        json!({
            "triggerSource": source,
            "request": { "userAttributes": { "email": email, "email_verified": verified } },
        })
    }

    async fn google(email: &str, pool: &Fake, open: bool) -> Result<(), String> {
        let e = event("PreSignUp_ExternalProvider", email, json!("true"));
        check(&e, pool, open).await.map_err(|e| e.to_string())
    }

    #[tokio::test]
    async fn a_new_person_gets_an_account_only_while_sign_ups_are_open() {
        assert_eq!(google("ann@example.com", &pool(&[]), true).await, Ok(()));
        let r = google("ann@example.com", &pool(&[]), false).await;
        assert_eq!(r, Err(CLOSED.into()));
    }

    #[tokio::test]
    async fn an_address_with_an_account_is_refused_whatever_its_capitals() {
        for kind in [Kind::Local, Kind::Provider] {
            let pool = pool(&[("ann@example.com", kind)]);
            for email in ["ann@example.com", "Ann@Example.com"] {
                // Also while closed: they have a way in, and should hear of it.
                for open in [true, false] {
                    assert_eq!(google(email, &pool, open).await, Err(EXISTS.into()));
                }
            }
            assert!(pool.deleted.lock().unwrap().is_empty());
        }
    }

    #[tokio::test]
    async fn only_a_verified_address_counts() {
        for verified in [json!("false"), json!(false), json!(""), Value::Null] {
            let e = event("PreSignUp_ExternalProvider", "ann@example.com", verified);
            let r = check(&e, &pool(&[]), true).await;
            assert_eq!(r.unwrap_err().to_string(), UNVERIFIED);
        }
        assert_eq!(google("", &pool(&[]), true).await, Err(UNVERIFIED.into()));
    }

    #[tokio::test]
    async fn an_unfinished_sign_up_gives_way_to_whoever_owns_the_address() {
        let waiting = [("ann@example.com", Kind::Unconfirmed)];
        let closed = pool(&waiting);
        assert!(google("ann@example.com", &closed, false).await.is_err());
        assert!(closed.deleted.lock().unwrap().is_empty());
        let open = pool(&waiting);
        assert_eq!(google("ann@example.com", &open, true).await, Ok(()));
        assert_eq!(
            *open.deleted.lock().unwrap(),
            ["Unconfirmed ann@example.com"]
        );
    }

    #[tokio::test]
    async fn sign_up_by_email_and_invitations_respect_a_google_account() {
        for source in ["PreSignUp_SignUp", "PreSignUp_AdminCreateUser"] {
            let ask = |email: &str| event(source, email, Value::Null);
            let google = pool(&[("ann@example.com", Kind::Provider)]);
            let r = check(&ask("ann@example.com"), &google, true).await;
            assert_eq!(r.unwrap_err().to_string(), EXISTS);
            // Cognito decides about its own, so that an invitation can be sent again.
            let own = pool(&[("ann@example.com", Kind::Local)]);
            assert!(check(&ask("ann@example.com"), &own, true).await.is_ok());
            let r = check(&ask("Ann@example.com"), &pool(&[]), true).await;
            assert_eq!(r.unwrap_err().to_string(), CAPITALS);
        }
    }

    #[test]
    fn an_address_cannot_change_the_question() {
        assert_eq!(filter("a@b.c").unwrap(), r#"email = "a@b.c""#);
        assert!(filter(r#"a" or "@b.c"#).is_err());
    }
}
