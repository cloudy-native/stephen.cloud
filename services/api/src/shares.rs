//! Share links (docs/design/sharing.md): the owner makes and removes them, and whoever has one reads one project under
//! `/api/shared/`, without an account. API Gateway lets only GET through there without a sign-in, so nothing here writes.
use super::*;
use ::live::Share;
use aws_lc_rs::digest::{SHA256, digest};
use axum::{http::HeaderMap, middleware::Next};
use db::pivot::{self, ShareLink};
use std::time::{Duration, Instant};

pub fn routes() -> Router<App> {
    let shared = Router::new()
        .route("/api/shared/history/{id}", get(history))
        .route("/api/shared/project", get(project).layer(crate::zipped()))
        .route("/api/shared/ticket", get(ticket))
        .route("/api/shared/version", get(version))
        .layer(middleware::from_fn(private));
    Router::new()
        .route("/api/projects/{id}/shares", get(list).post(create))
        .route("/api/shares/{id}", axum::routing::delete(remove))
        .merge(shared)
}

// ---------- The owner ----------

async fn list(
    State(app): State<App>,
    Caller(ctx): Caller,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    Ok(Json(pivot::list_shares(&app.db, ctx, id).await?))
}

async fn create(
    State(app): State<App>,
    Caller(ctx): Caller,
    Path(id): Path<Uuid>,
    Json(body): Json<Value>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    Ok((
        StatusCode::CREATED,
        Json(pivot::create_share(&app.db, ctx, id, &body).await?),
    ))
}

async fn remove(
    State(app): State<App>,
    Caller(ctx): Caller,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    // Live updates first: if that fails the link is still listed, and can be removed again.
    if let Some(live) = &app.live {
        pivot::own_share(&app.db, ctx, id).await?;
        live.unshare(ctx.ws, id).await.map_err(live::failed)?;
    }
    pivot::delete_share(&app.db, ctx, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------- Whoever has the link ----------

/// Not for caches or search engines.
async fn private(req: axum::extract::Request, next: Next) -> Response {
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert("x-robots-tag", HeaderValue::from_static("noindex"));
    res
}

fn token(headers: &HeaderMap) -> Option<&str> {
    let t = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let t = t.strip_prefix("Bearer ")?;
    let rest = t.strip_prefix(pivot::SHARE_PREFIX)?;
    // Nothing that can't be a link's token reaches the database, so junk can't keep it awake.
    (rest.len() == 64 && rest.bytes().all(|b| b.is_ascii_hexdigit())).then_some(t)
}

/// A link that works, found without the database if it was used lately.
struct Viewer(Share);

impl FromRequestParts<App> for Viewer {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &App) -> Result<Self, ApiError> {
        let token = token(&parts.headers).ok_or(Error::NotFound)?;
        let hash: String = digest(&SHA256, token.as_bytes())
            .as_ref()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        if let Some(live) = &app.live {
            match live.share(&hash).await {
                Ok(Some(share)) => return Ok(Viewer(share)),
                Ok(None) => {}
                Err(e) => tracing::warn!(error = %e, "share link not looked up"),
            }
        }
        let link = pivot::share_link(&app.db, token)
            .await?
            .ok_or(Error::NotFound)?;
        let share = Share {
            ws: link.ws,
            link: link.id,
            expires: link.expires.unwrap_or(u64::MAX),
        };
        if let Some(live) = &app.live
            && let Err(e) = live.remember_share(&hash, share).await
        {
            tracing::warn!(error = %e, "share link not remembered");
        }
        Ok(Viewer(share))
    }
}

/// What a link showed at a version of its workspace, so that a popular link doesn't cost a query for each viewer.
pub type Seen = Arc<Mutex<HashMap<Uuid, (u64, Instant, Value)>>>;
const SEEN: Duration = Duration::from_secs(60);

async fn project(State(app): State<App>, Viewer(share): Viewer) -> ApiResult<Json<Value>> {
    // Read before the data, as in `snapshot`.
    let version = match &app.live {
        Some(live) => live.version(share.ws).await.ok(),
        None => None,
    };
    if let Some(v) = version
        && let Some((at, when, seen)) = app.seen.lock().unwrap().get(&share.link)
        && *at == v
        && when.elapsed() < SEEN
    {
        return Ok(Json(seen.clone()));
    }
    let link = ShareLink {
        id: share.link,
        ws: share.ws,
        expires: None,
    };
    let mut found = pivot::shared_project(&app.db, link).await?;
    found["version"] = json!(version);
    if let Some(v) = version {
        let mut seen = app.seen.lock().unwrap();
        seen.retain(|_, (_, when, _)| when.elapsed() < SEEN);
        seen.insert(share.link, (v, Instant::now(), found.clone()));
    }
    Ok(Json(found))
}

/// As `POST /api/live`, for a viewer. A GET, because that is all a link may do.
async fn ticket(State(app): State<App>, Viewer(share): Viewer) -> ApiResult<Json<Value>> {
    let Some(live) = &app.live else {
        return Ok(Json(json!({})));
    };
    Ok(Json(json!({
        "url": &*live.url,
        "ticket": live.share_ticket(share).await.map_err(live::failed)?,
        "version": live.version(share.ws).await.map_err(live::failed)?,
    })))
}

async fn version(State(app): State<App>, Viewer(share): Viewer) -> ApiResult<Json<Value>> {
    let v = match &app.live {
        Some(live) => Some(live.version(share.ws).await.map_err(live::failed)?),
        None => None,
    };
    Ok(Json(json!({ "version": v })))
}

async fn history(
    State(app): State<App>,
    Viewer(share): Viewer,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    let link = ShareLink {
        id: share.link,
        ws: share.ws,
        expires: None,
    };
    Ok(Json(pivot::shared_history(&app.db, link, id).await?))
}
