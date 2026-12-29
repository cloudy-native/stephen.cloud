//! Deleting your account (docs/design/accounts.md, Deleting an account): the workspace, what it has in the live-updates
//! table, and the sign-in. Its files follow with the nightly sweep. Only a signed-in person can ask; there is no agent tool.
use super::*;
use aws_sdk_cognitoidentityprovider::{Client, error::DisplayErrorContext};
use axum::http::HeaderMap;

/// Where people's sign-ins are kept.
#[async_trait::async_trait]
pub trait SignIns: Send + Sync {
    /// Delete one. Fine if it is gone already.
    async fn delete(&self, username: &str) -> Result<(), Error>;
}

pub struct Cognito {
    pub client: Client,
    pub pool: String,
}

#[async_trait::async_trait]
impl SignIns for Cognito {
    async fn delete(&self, username: &str) -> Result<(), Error> {
        let r = self
            .client
            .admin_delete_user()
            .user_pool_id(&self.pool)
            .username(username)
            .send()
            .await;
        match r {
            Ok(_) => Ok(()),
            Err(e)
                if e.as_service_error()
                    .is_some_and(|e| e.is_user_not_found_exception()) =>
            {
                Ok(())
            }
            Err(e) => Err(Error::Other(format!("Cognito: {}", DisplayErrorContext(e)))),
        }
    }
}

pub fn routes() -> Router<App> {
    Router::new().route("/api/account", axum::routing::delete(delete))
}

/// For an account that was just deleted. Its ID token still works for up to an hour, and mustn't make a new workspace.
pub(crate) fn gone() -> Response {
    let body = json!({ "error": "account_deleted", "message": "this account was deleted" });
    (StatusCode::GONE, Json(body)).into_response()
}

pub(crate) async fn is_gone(app: &App, sub: &str) -> Result<bool, Error> {
    match &app.live {
        Some(live) => live.is_closed(sub).await.map_err(other),
        None => Ok(false),
    }
}

fn other(e: ::live::Error) -> Error {
    Error::Other(format!("account: {e}"))
}

#[derive(Deserialize)]
struct Confirm {
    /// The account's email address, typed.
    confirm: String,
}

async fn delete(
    State(app): State<App>,
    ext: Extensions,
    headers: HeaderMap,
    Json(body): Json<Confirm>,
) -> Result<StatusCode, Response> {
    let who = identity(&ext).ok_or_else(|| StatusCode::UNAUTHORIZED.into_response())?;
    let refuse = |m: &str| ApiError(Error::BadRequest(m.into())).into_response();
    if who.email.is_empty() || !body.confirm.trim().eq_ignore_ascii_case(&who.email) {
        return Err(refuse("type your account's email address to delete it"));
    }
    let Some(sign_ins) = &app.sign_ins else {
        return Err(refuse("accounts can't be deleted on this server"));
    };
    let fail = |e: Error| ApiError(e).into_response();
    // First, so that no open tab makes a new workspace while this one goes.
    if let Some(live) = &app.live {
        live.close_account(&who.sub)
            .await
            .map_err(|e| fail(other(e)))?;
    }
    let username = claim(&ext, "cognito:username").unwrap_or_else(|| who.sub.clone());
    let tab = headers.get("x-pivot-tab").and_then(|v| v.to_str().ok());
    let r = erase(&app, &**sign_ins, &who.sub, &username, tab).await;
    if let Err(e) = r {
        // The sign-in still works, so it can be tried again.
        if let Some(live) = &app.live
            && let Err(e) = live.reopen_account(&who.sub).await
        {
            tracing::warn!(error = %e, "account not reopened");
        }
        return Err(fail(e));
    }
    tracing::info!("account deleted");
    Ok(StatusCode::NO_CONTENT)
}

/// Each step can be done twice. The sign-in goes last, because without it nobody could ask again.
async fn erase(
    app: &App,
    sign_ins: &dyn SignIns,
    sub: &str,
    username: &str,
    tab: Option<&str>,
) -> Result<(), Error> {
    if let Some(had) = db::account::holds(&app.db, sub).await? {
        // While the rows that name them are there.
        if let Some(live) = &app.live {
            if let Some(hook) = had.hook {
                let pk = format!("g#{hook}");
                live.store.take(&pk, "h").await.map_err(other)?;
            }
            for hash in &had.shares {
                live.forget_share(hash).await.map_err(other)?;
            }
        }
        db::account::delete(&app.db, sub).await?;
        app.ctx_cache.lock().unwrap().remove(sub);
        if let Some(live) = &app.live {
            live.close_workspace(had.ws, tab).await.map_err(other)?;
        }
    }
    if let Some(live) = &app.live {
        live.forget_account(sub).await.map_err(other)?;
    }
    sign_ins.delete(username).await
}
