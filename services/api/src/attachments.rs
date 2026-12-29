//! Files on a task (docs/design/attachments.md). The bytes go between the browser and S3 directly, with addresses signed
//! here that work for a few minutes; a Lambda never holds them. Each file is looked up under the caller's workspace first.
use super::*;
use aws_sdk_s3::{Client, error::DisplayErrorContext, presigning::PresigningConfig};
use db::pivot;
use std::time::Duration;

#[derive(Clone)]
pub struct Files {
    pub s3: Client,
    pub bucket: Arc<str>,
}

/// To start an upload, or a download.
const WORKS_FOR: Duration = Duration::from_secs(15 * 60);

/// What a browser may show in place. Not SVG, which can hold script; anything else downloads.
const PICTURES: &[&str] = &[
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
];

pub fn routes() -> Router<App> {
    Router::new()
        .route("/api/issues/{id}/files", post(create))
        .route("/api/files/{id}", get(open).patch(move_to))
}

fn signing<E: std::error::Error>(e: E) -> Error {
    Error::Other(format!("signing: {}", DisplayErrorContext(e)))
}

impl Files {
    /// `{url, headers}` for a PUT of exactly this file: S3 refuses another size or type.
    async fn upload(&self, key: &str, file: &Value) -> db::Result<Value> {
        let config = PresigningConfig::expires_in(WORKS_FOR).map_err(signing)?;
        let kind = file["type"].as_str().unwrap_or_default();
        let req = self
            .s3
            .put_object()
            .bucket(&*self.bucket)
            .key(key)
            .content_type(kind)
            .content_length(file["size"].as_i64().unwrap_or_default())
            .presigned(config)
            .await
            .map_err(signing)?;
        // The browser sends the length itself, and lets nobody else set it.
        Ok(json!({ "url": req.uri(), "headers": { "content-type": kind } }))
    }

    async fn download(&self, key: &str, file: &Value) -> db::Result<String> {
        let config = PresigningConfig::expires_in(WORKS_FOR).map_err(signing)?;
        let kind = file["type"].as_str().unwrap_or_default();
        let how = match PICTURES.contains(&kind) {
            true => "inline",
            false => "attachment",
        };
        let name = file["name"].as_str().unwrap_or_default();
        let req = self
            .s3
            .get_object()
            .bucket(&*self.bucket)
            .key(key)
            .response_content_disposition(format!("{how}; filename*=UTF-8''{}", percent(name)))
            .presigned(config)
            .await
            .map_err(signing)?;
        Ok(req.uri().to_owned())
    }
}

/// RFC 5987, for a file name in a header.
fn percent(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'.' | b'_' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn files(app: &App) -> db::Result<&Files> {
    app.files
        .as_ref()
        .ok_or_else(|| Error::BadRequest("files aren't set up here".into()))
}

fn id_of(file: &Value) -> db::Result<Uuid> {
    file["id"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .ok_or(Error::NotFound)
}

/// Make room for a file and say where to send it: `{file, upload}`.
pub async fn begin(app: &App, ctx: repo::Ctx, issue: Uuid, body: &Value) -> db::Result<Value> {
    let to = files(app)?;
    let file = pivot::create_attachment(&app.db, ctx, issue, body).await?;
    let key = pivot::attachment_key(ctx.ws, id_of(&file)?);
    let upload = to.upload(&key, &file).await?;
    Ok(json!({ "file": file, "upload": upload }))
}

/// A file with a `url` to read it at for the next minutes.
pub async fn opened(app: &App, ctx: repo::Ctx, id: Uuid) -> db::Result<Value> {
    let from = files(app)?;
    let mut file = pivot::attachment(&app.db, ctx, id).await?;
    let url = from
        .download(&pivot::attachment_key(ctx.ws, id), &file)
        .await?;
    file["url"] = json!(url);
    Ok(file)
}

async fn create(
    State(app): State<App>,
    Caller(ctx): Caller,
    Path(issue): Path<Uuid>,
    Json(body): Json<Value>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let made = begin(&app, ctx, issue, &body).await?;
    Ok((StatusCode::CREATED, Json(made)))
}

async fn open(
    State(app): State<App>,
    Caller(ctx): Caller,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    let file = opened(&app, ctx, id).await?;
    Ok(Json(json!({ "url": file["url"] })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Move {
    comment_id: Option<Uuid>,
}

/// Off its note (null), or back on it (undo).
async fn move_to(
    State(app): State<App>,
    Caller(ctx): Caller,
    Path(id): Path<Uuid>,
    Json(to): Json<Move>,
) -> ApiResult<Json<Value>> {
    Ok(Json(
        pivot::move_attachment(&app.db, ctx, id, to.comment_id).await?,
    ))
}
