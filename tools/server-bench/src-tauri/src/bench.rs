// Measures an Xtream server as the TV uses it (first written in Node, 2026-12-05): API answer times
// with failures counted, the start and steadiness of French and Belgian channels (a player buffering START_S on the
// stream's PCR clock), a zapping series, a film's download speed. The output keeps the field names grade.mjs reads.
// The provider allows one connection: a stream opens only while the account shows none, one at a time.
use futures_util::StreamExt;
use regex::Regex;
use serde_json::{json, Value};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tokio::time::{sleep, timeout_at};
use unicode_normalization::UnicodeNormalization;

pub struct Account {
    pub server: String,
    pub user: String,
    pub pass: String,
}

const CHANNELS: [&str; 7] = ["TF1", "FRANCE 2", "M6", "BFM TV", "CANAL+", "RTL TVI", "LA UNE"];
// The TV starts playing once this much is buffered, and starts again after a stall once it has it back.
const START_S: f64 = 2.0;
const CHANNEL_S: f64 = 20.0;
const FILM_S: f64 = 15.0;
const ZAP_S: f64 = 4.0;

fn re(cell: &'static OnceLock<Regex>, src: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(src).unwrap())
}
static LEAD: OnceLock<Regex> = OnceLock::new();
static NOT_WORD: OnceLock<Regex> = OnceLock::new();
static FR_BE_CAT: OnceLock<Regex> = OnceLock::new();
static FR_BE_NAME: OnceLock<Regex> = OnceLock::new();
static QUALITY_ONLY: OnceLock<Regex> = OnceLock::new();
static VARIANT: OnceLock<Regex> = OnceLock::new();
static LATEST: OnceLock<Regex> = OnceLock::new();
static UHD: OnceLock<Regex> = OnceLock::new();

// "FR| TF1 HD" -> "TF1 HD", "|BE| La Une" -> "LA UNE": upper case, no accents, no leading country code.
fn plain_name(n: &str) -> String {
    let s: String = n.nfd().filter(|c| !('\u{300}'..='\u{36f}').contains(c)).collect::<String>().to_uppercase();
    let s = re(&LEAD, r"^\s*\|?\s*[A-Z]{2,4}\s*[|:\-★✪◉❖]\s*").replace(&s, "");
    re(&NOT_WORD, r"[^A-Z0-9+]+").replace_all(&s, " ").trim().to_string()
}

fn text(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}
fn number(v: &Value, k: &str) -> f64 {
    text(v, k).trim().parse().unwrap_or(0.0)
}
fn ms(t: Instant) -> u64 {
    t.elapsed().as_millis() as u64
}
fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

struct Answer {
    ms: u64,
    status: u16,
    json: Option<Value>,
}

enum Failure {
    Reset,
    Other,
}

async fn api(c: &reqwest::Client, a: &Account, params: &[(&str, String)]) -> Result<Answer, Failure> {
    let mut q: Vec<(&str, String)> = vec![("username", a.user.clone()), ("password", a.pass.clone())];
    q.extend(params.iter().cloned());
    let limit = if params.is_empty() { 30 } else { 120 };
    let t0 = Instant::now();
    let r = c.get(format!("{}/player_api.php", a.server)).query(&q).timeout(Duration::from_secs(limit)).send().await.map_err(failure)?;
    let status = r.status().as_u16();
    let body = r.bytes().await.map_err(failure)?;
    Ok(Answer { ms: ms(t0), status, json: serde_json::from_slice(&body).ok() })
}

// A reset on every request is a panel that lets only TV boxes in (one did, 2026-12-05).
fn failure(e: reqwest::Error) -> Failure {
    let mut src: Option<&dyn std::error::Error> = Some(&e);
    while let Some(s) = src {
        if let Some(io) = s.downcast_ref::<std::io::Error>() {
            if matches!(io.kind(), std::io::ErrorKind::ConnectionReset | std::io::ErrorKind::ConnectionAborted) {
                return Failure::Reset;
            }
        }
        if s.to_string().contains("10054") {
            return Failure::Reset;
        }
        src = s.source();
    }
    Failure::Other
}

fn list(a: &Result<Answer, Failure>) -> Vec<Value> {
    match a {
        Ok(Answer { json: Some(Value::Array(l)), .. }) => l.clone(),
        _ => Vec::new(),
    }
}

// Milliseconds until the account shows no open connection, or None past `limit`.
async fn wait_idle(c: &reqwest::Client, a: &Account, limit: Duration) -> Option<u64> {
    let t0 = Instant::now();
    loop {
        let busy = match api(c, a, &[]).await {
            Ok(Answer { json: Some(j), .. }) => number(&j["user_info"], "active_cons") > 0.0,
            _ => true,
        };
        if !busy {
            return Some(ms(t0) + 1);
        }
        if t0.elapsed() > limit {
            return None;
        }
        sleep(Duration::from_millis(1500)).await;
    }
}

// The PCR clock of an MPEG-TS stream: media seconds received, whatever the bitrate.
#[derive(Default)]
struct PcrClock {
    rest: Vec<u8>,
    pid: Option<u16>,
    first: Option<f64>,
    last: f64,
    offset: f64,
}
impl PcrClock {
    fn feed(&mut self, chunk: &[u8]) {
        let mut b = std::mem::take(&mut self.rest);
        b.extend_from_slice(chunk);
        let mut i = 0;
        while i < b.len() && b[i] != 0x47 {
            i += 1;
        }
        while i + 188 <= b.len() {
            if b[i] != 0x47 {
                i += 1;
                while i < b.len() && b[i] != 0x47 {
                    i += 1;
                }
                continue;
            }
            let p = &b[i..i + 188];
            i += 188;
            let pid = (((p[1] & 0x1f) as u16) << 8) | p[2] as u16;
            let afc = (p[3] >> 4) & 3;
            if afc & 2 == 0 || p[4] < 7 || p[5] & 0x10 == 0 {
                continue;
            }
            if *self.pid.get_or_insert(pid) != pid {
                continue;
            }
            let base = p[6] as f64 * 33554432.0 + p[7] as f64 * 131072.0 + p[8] as f64 * 512.0 + p[9] as f64 * 2.0 + (p[10] >> 7) as f64;
            let t = base / 90000.0;
            match self.first {
                None => self.first = Some(t),
                // A jump (new segment, wrap) keeps the media time running instead of counting the jump.
                Some(_) if t < self.last || t - self.last > 5.0 => self.offset += self.last - t,
                _ => {}
            }
            self.last = t;
        }
        self.rest = b[i..].to_vec();
    }
    fn media(&self) -> Option<f64> {
        self.first.map(|f| self.last + self.offset - f)
    }
}

// Reads a stream for `secs`: first byte, speed, and for live the stalls a player buffering START_S would show.
async fn stream(c: &reqwest::Client, url: &str, secs: f64, live: bool) -> Value {
    let t0 = Instant::now();
    let deadline = tokio::time::Instant::now() + Duration::from_secs_f64(secs);
    let now = || t0.elapsed().as_secs_f64();
    let (mut status, mut first_ms, mut start_ms): (u16, Option<u64>, Option<u64>) = (0, None, None);
    let (mut stalls, mut frozen, mut reserve_min, mut silence_max) = (0u32, 0.0f64, None::<f64>, 0f64);
    let (mut bytes, mut media) = (0usize, 0.0f64);
    let (mut started, mut playing, mut pos, mut last_t, mut stall_from) = (false, false, 0.0f64, 0.0f64, 0.0f64);
    let mut last_byte: Option<f64> = None;
    let mut error: Option<String> = None;
    let mut clock = PcrClock::default();

    // The player: pos is the media time shown, frozen while stalled.
    let advance = |t: f64, media: f64, start_ms: Option<u64>, playing: &mut bool, pos: &mut f64, last_t: &mut f64, stall_from: &mut f64, stalls: &mut u32, frozen: &mut f64, reserve_min: &mut Option<f64>| {
        if *playing {
            *pos += t - *last_t;
            if *pos > media {
                *playing = false;
                *stalls += 1;
                *stall_from = t - (*pos - media);
                *pos = media;
            }
        }
        if !*playing && media - *pos >= START_S {
            *playing = true;
            *frozen += t - *stall_from;
        }
        if *playing && t > START_S + start_ms.unwrap_or(0) as f64 / 1000.0 {
            let r = media - *pos;
            *reserve_min = Some(reserve_min.map_or(r, |m: f64| m.min(r)));
        }
        *last_t = t;
    };

    match timeout_at(deadline, c.get(url).send()).await {
        Ok(Ok(r)) => {
            status = r.status().as_u16();
            if r.status().is_success() {
                let mut body = r.bytes_stream();
                loop {
                    let chunk = match timeout_at(deadline, body.next()).await {
                        Ok(Some(Ok(b))) => b,
                        Ok(Some(Err(e))) => {
                            error = Some(e.to_string());
                            break;
                        }
                        _ => break,
                    };
                    let t = now();
                    first_ms.get_or_insert((t * 1000.0) as u64);
                    if let Some(lb) = last_byte {
                        silence_max = silence_max.max(t - lb);
                    }
                    last_byte = Some(t);
                    bytes += chunk.len();
                    if live {
                        clock.feed(&chunk);
                        if let Some(m) = clock.media() {
                            media = m;
                        }
                        if !started && media >= START_S {
                            started = true;
                            playing = true;
                            last_t = t;
                            start_ms = Some((t * 1000.0) as u64);
                        } else if started {
                            advance(t, media, start_ms, &mut playing, &mut pos, &mut last_t, &mut stall_from, &mut stalls, &mut frozen, &mut reserve_min);
                        }
                    }
                    if t >= secs {
                        break;
                    }
                }
            }
        }
        Ok(Err(e)) => error = Some(if e.is_connect() { "connexion refusée".into() } else { e.to_string() }),
        Err(_) => {}
    }
    // Stops at `secs` even when the server sends nothing more: that silence is a stall the TV would show.
    let end = now().min(secs);
    if let Some(lb) = last_byte {
        silence_max = silence_max.max(end - lb);
    }
    if started {
        advance(end, media, start_ms, &mut playing, &mut pos, &mut last_t, &mut stall_from, &mut stalls, &mut frozen, &mut reserve_min);
        if !playing {
            frozen += end - stall_from;
        }
    }
    // Live: the channel's own bitrate (picture quality); film: the download speed.
    let span = if live { media } else { end - first_ms.unwrap_or(0) as f64 / 1000.0 };
    let mbps = if span > 0.0 { round1(bytes as f64 * 8.0 / span / 1e6) } else { 0.0 };
    let mut out = json!({
        "dureeS": secs, "statut": status, "premierOctetMs": first_ms, "mbps": mbps, "demarrageMs": start_ms,
        "coupures": stalls, "secondesCoupees": round1(frozen), "reserveMinS": reserve_min.map(round1),
        "silenceMaxMs": (silence_max * 1000.0).round() as u64
    });
    if let Some(e) = error {
        out["erreur"] = json!(e);
    }
    out
}

fn pick_channels(cats: &[Value], streams: &[Value]) -> Vec<Value> {
    let cat_re = re(&FR_BE_CAT, r"(^|[^A-Z])(FR|FRANCE|BE|BELGIQUE|BELGIUM)([^A-Z]|$)");
    let name_re = re(&FR_BE_NAME, r"(?i)^\s*\|?\s*(FR|BE)\s*[|:\-★✪◉❖]");
    let quality = re(&QUALITY_ONLY, r"^( (HD|FHD|UHD|4K|8K|SD|RAW|HEVC|H265|VIP|60FPS|FR|LIVE))*$");
    let variant = re(&VARIANT, r"(^| )(4K|UHD|8K|HEVC|H265|FHD|RAW|60FPS|BACKUP|SD|PLUS 1|\+1)( |$)");
    let ours: std::collections::HashSet<String> =
        cats.iter().filter(|c| cat_re.is_match(&text(c, "category_name").to_uppercase())).map(|c| text(c, "category_id")).collect();
    let fr: Vec<&Value> = streams.iter().filter(|s| ours.contains(&text(s, "category_id")) || name_re.is_match(&text(s, "name"))).collect();
    CHANNELS
        .iter()
        .filter_map(|want| {
            // The channel itself, not « TF1 Séries Films » nor a Canadian « Canal+ » feed: after its name, quality words only.
            let hits: Vec<&&Value> = fr
                .iter()
                .filter(|s| {
                    let n = plain_name(&text(s, "name"));
                    n == *want || (n.starts_with(&format!("{want} ")) && quality.is_match(&n[want.len()..]))
                })
                .collect();
            hits.iter().find(|s| !variant.is_match(&plain_name(&text(s, "name")))).or(hits.first()).map(|s| (**s).clone())
        })
        .collect()
}

// step(phase, i, n) follows the progress: "api", "chaine", "zapping", "film".
pub async fn run(a: &Account, step: impl Fn(&str, usize, usize)) -> Value {
    let c = reqwest::Client::builder()
        .user_agent("BenchServeurs/1.0")
        .connect_timeout(Duration::from_secs(15))
        .build()
        .expect("client http");
    let mut res = json!({ "date": chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true), "api": {}, "chaines": [], "films": [] });

    // A server that sometimes does not answer is a finding, not a stop: failures are counted.
    step("api", 0, 0);
    let mut auth = Vec::new();
    for _ in 0..5 {
        auth.push(api(&c, a, &[]).await);
    }
    let echecs = auth.iter().filter(|r| match r { Err(_) => true, Ok(x) => x.status >= 500 }).count();
    let info = auth.iter().find_map(|r| r.as_ref().ok().and_then(|x| x.json.as_ref()).filter(|j| j.get("user_info").is_some())).cloned();
    res["api"]["echecs"] = json!(echecs);
    let Some(info) = info else {
        let refus = if auth.iter().all(|r| matches!(r, Err(Failure::Reset))) {
            "pc"
        } else if auth.iter().any(|r| matches!(r, Ok(x) if x.status == 401 || x.status == 403)) {
            "identifiants"
        } else {
            "muet"
        };
        res["refus"] = json!(refus);
        return res;
    };
    let ui = &info["user_info"];
    if number(ui, "auth") != 1.0 {
        res["refus"] = json!("identifiants");
        return res;
    }
    let mut oks: Vec<u64> = auth.iter().filter_map(|r| r.as_ref().ok().map(|x| x.ms)).collect();
    oks.sort();
    res["api"]["authentificationMs"] = json!(oks.get(oks.len().saturating_sub(1) / 2));
    let exp = number(ui, "exp_date") as i64;
    res["compte"] = json!({ "statut": text(ui, "status"), "connexionsMax": text(ui, "max_connections"),
        "expire": if exp > 0 { chrono::DateTime::from_timestamp(exp, 0).map(|d| d.format("%Y-%m-%d").to_string()) } else { None } });

    let lc = api(&c, a, &[("action", "get_live_categories".into())]).await;
    let ls = api(&c, a, &[("action", "get_live_streams".into())]).await;
    res["api"]["listeChainesMs"] = json!(ls.as_ref().map(|x| x.ms).unwrap_or(120000));
    let vc = list(&api(&c, a, &[("action", "get_vod_categories".into())]).await);
    let latest = re(&LATEST, r"(?i)NOUVEAU|LATEST|AJOUT|NEW");
    let vcat = vc.iter().find(|x| latest.is_match(&text(x, "category_name"))).or(vc.first());
    let mut films = match vcat {
        Some(v) => list(&api(&c, a, &[("action", "get_vod_streams".into()), ("category_id", text(v, "category_id"))]).await),
        None => Vec::new(),
    };
    let uhd = re(&UHD, r"(?i)4K|UHD|8K");
    films.retain(|f| !uhd.is_match(&text(f, "name")) && matches!(text(f, "container_extension").to_lowercase().as_str(), "mp4" | "mkv"));
    films.sort_by(|x, y| number(y, "added").total_cmp(&number(x, "added")));
    films.truncate(3);
    let mut fiches = Vec::new();
    for f in &films {
        fiches.push(api(&c, a, &[("action", "get_vod_info".into()), ("vod_id", text(f, "stream_id"))]).await.map(|x| x.ms).unwrap_or(120000));
    }
    res["api"]["ficheFilmMs"] = json!(fiches);

    if wait_idle(&c, a, Duration::ZERO).await.is_none() {
        res["refus"] = json!("occupe");
        return res;
    }
    let (u, p) = (enc(&a.user), enc(&a.pass));
    let picked = pick_channels(&list(&lc), &list(&ls));
    if picked.is_empty() {
        res["refus"] = json!("sans-chaines");
    }
    let live_url = |s: &Value| format!("{}/live/{u}/{p}/{}.ts", a.server, text(s, "stream_id"));
    let mut channels = Vec::new();
    for (i, s) in picked.iter().enumerate() {
        step("chaine", i, picked.len());
        let mut m = stream(&c, &live_url(s), CHANNEL_S, true).await;
        m["nom"] = json!(plain_name(&text(s, "name")));
        let freed = wait_idle(&c, a, Duration::from_secs(30)).await;
        m["liberationMs"] = json!(freed);
        channels.push(m);
        if freed.is_none() {
            break;
        }
    }
    // Zapping as with the remote: each channel opened as soon as the previous one closes, without waiting for the
    // account to be free again. The first one only opens the series.
    let zap: Vec<&Value> = picked.iter().zip(&channels).filter(|(_, m)| !m["demarrageMs"].is_null()).map(|(s, _)| s).take(3).collect();
    if zap.len() >= 2 {
        let seq: Vec<&Value> = zap.iter().copied().chain(std::iter::once(zap[0])).collect();
        let mut out = Vec::new();
        for (i, s) in seq.iter().enumerate() {
            step("zapping", i, seq.len());
            let m = stream(&c, &live_url(s), ZAP_S, true).await;
            if i > 0 {
                out.push(json!({ "statut": m["statut"], "demarrageMs": m["demarrageMs"] }));
            }
        }
        res["zapping"] = json!(out);
        wait_idle(&c, a, Duration::from_secs(30)).await;
    }
    res["chaines"] = json!(channels);
    let mut fm = Vec::new();
    let n = films.len().min(2);
    for (i, f) in films.iter().take(2).enumerate() {
        step("film", i, n);
        let url = format!("{}/movie/{u}/{p}/{}.{}", a.server, text(f, "stream_id"), text(f, "container_extension"));
        let mut m = stream(&c, &url, FILM_S, false).await;
        m["nom"] = json!(plain_name(&text(f, "name")).chars().take(30).collect::<String>());
        fm.push(m);
        if wait_idle(&c, a, Duration::from_secs(20)).await.is_none() {
            break;
        }
    }
    res["films"] = json!(fm);
    res
}

fn enc(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect::<String>().replace('+', "%20")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_lose_their_country_code_and_accents() {
        assert_eq!(plain_name("FR| TF1 HD"), "TF1 HD");
        assert_eq!(plain_name("|BE| La Une"), "LA UNE");
        assert_eq!(plain_name("FR ★ Télé-Matin"), "TELE MATIN");
    }

    #[test]
    fn the_channel_itself_is_picked_not_its_spin_offs() {
        let cats = vec![json!({"category_id": "1", "category_name": "FR| GÉNÉRAL"}), json!({"category_id": "2", "category_name": "CA| CANADA"})];
        let streams = vec![
            json!({"name": "FR| TF1 SERIES FILMS", "category_id": "1", "stream_id": 1}),
            json!({"name": "FR| TF1 4K", "category_id": "1", "stream_id": 2}),
            json!({"name": "FR| TF1 HD", "category_id": "1", "stream_id": 3}),
            json!({"name": "CA| CANAL+ HD", "category_id": "2", "stream_id": 4}),
            json!({"name": "BE| RTL TVI", "category_id": "9", "stream_id": 5}),
        ];
        let ids: Vec<String> = pick_channels(&cats, &streams).iter().map(|s| text(s, "stream_id")).collect();
        assert_eq!(ids, ["3", "5"]);
    }

    // A real server, on demand: BENCH_COMPTE names a file of lines serveur=, utilisateur=, mot_de_passe= (outside
    // the repo). cargo test --release -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_server() {
        let text = std::fs::read_to_string(std::env::var("BENCH_COMPTE").expect("BENCH_COMPTE")).unwrap();
        let get = |k: &str| text.lines().find_map(|l| l.trim().strip_prefix(k).map(|v| v.trim().to_string())).unwrap_or_default();
        let s = get("serveur=");
        let server = url::Url::parse(if s.starts_with("http") { s.clone() } else { format!("http://{s}") }.as_str()).unwrap().origin().ascii_serialization();
        let a = Account { server, user: get("utilisateur="), pass: get("mot_de_passe=") };
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let res = rt.block_on(run(&a, |phase, i, n| eprint!("{phase}{} ", if n > 0 { format!("{}/{n}", i + 1) } else { String::new() })));
        let out = serde_json::to_string_pretty(&res).unwrap().replace(&a.user, "«utilisateur»").replace(&a.pass, "«mot-de-passe»");
        println!("{out}");
    }

    #[test]
    fn pcr_clock_counts_media_seconds() {
        // Two TS packets carrying a PCR 1.5 s apart.
        let packet = |t: f64| {
            let base = (t * 90000.0) as u64;
            let mut p = vec![0u8; 188];
            p[0] = 0x47;
            p[1] = 0x01;
            p[2] = 0x00;
            p[3] = 0x20;
            p[4] = 7;
            p[5] = 0x10;
            p[6] = (base >> 25) as u8;
            p[7] = (base >> 17) as u8;
            p[8] = (base >> 9) as u8;
            p[9] = (base >> 1) as u8;
            p[10] = ((base & 1) << 7) as u8;
            p
        };
        let mut c = PcrClock::default();
        let mut b = packet(10.0);
        b.extend(packet(11.5));
        c.feed(&b[..200]);
        c.feed(&b[200..]);
        assert!((c.media().unwrap() - 1.5).abs() < 0.001);
    }
}
