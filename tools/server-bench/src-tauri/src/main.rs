// « Bench serveurs »: compares Xtream servers before subscribing (the owner's request, 2026-12-05). The measures run
// here (bench.rs), the page grades and shows them (ui/). Tests and the accounts to test again live in
// ~/.kubeplayer/bench/, outside the repo, as the first page version kept them.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bench;

use serde::Deserialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::ipc::Channel;
use tauri::Manager;

#[derive(Default)]
struct Busy(AtomicBool);

fn dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let d = app.path().home_dir().map_err(|e| e.to_string())?.join(".kubeplayer").join("bench");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}
fn read(p: &PathBuf, def: Value) -> Value {
    std::fs::read(p).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(def)
}
fn write(p: &PathBuf, v: &Value) -> Result<(), String> {
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, p).map_err(|e| e.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Form {
    id: Option<String>,
    nom: Option<String>,
    serveur: Option<String>,
    utilisateur: Option<String>,
    mot_de_passe: Option<String>,
}

// The panel's address only: a pasted M3U or API link carries a path and the credentials.
fn origin(server: &str) -> Option<String> {
    let s = server.trim();
    let s = if s.to_lowercase().starts_with("http://") || s.to_lowercase().starts_with("https://") { s.to_string() } else { format!("http://{s}") };
    let u = url::Url::parse(&s).ok()?;
    u.host_str()?;
    Some(u.origin().ascii_serialization())
}

#[tauri::command]
fn history(app: tauri::AppHandle) -> Result<Value, String> {
    Ok(read(&dir(&app)?.join("historique.json"), json!([])))
}

#[tauri::command]
fn remove(app: tauri::AppHandle, id: String, date: String) -> Result<(), String> {
    let d = dir(&app)?;
    let h = read(&d.join("historique.json"), json!([]));
    let left: Vec<Value> = h.as_array().cloned().unwrap_or_default().into_iter().filter(|e| !(e["id"] == id.as_str() && e["date"] == date.as_str())).collect();
    write(&d.join("historique.json"), &json!(left))?;
    if !left.iter().any(|e| e["id"] == id.as_str()) {
        let mut saved = read(&d.join("comptes.json"), json!({}));
        if let Some(m) = saved.as_object_mut() {
            m.remove(&id);
        }
        write(&d.join("comptes.json"), &saved)?;
    }
    Ok(())
}

#[tauri::command]
async fn run_bench(app: tauri::AppHandle, busy: tauri::State<'_, Busy>, form: Form, on_step: Channel<Value>) -> Result<Value, String> {
    let d = dir(&app)?;
    let mut saved = read(&d.join("comptes.json"), json!({}));
    let known = form.id.as_ref().and_then(|id| saved.get(id).cloned());
    let (id, nom, acc) = match known {
        Some(k) => (form.id.clone().unwrap(), k["nom"].as_str().unwrap_or("").to_string(), k["acc"].clone()),
        None => {
            let server = form.serveur.as_deref().and_then(origin).ok_or("L’adresse du serveur est illisible.")?;
            let (user, pass) = (form.utilisateur.unwrap_or_default().trim().to_string(), form.mot_de_passe.unwrap_or_default().trim().to_string());
            if user.is_empty() || pass.is_empty() {
                return Err("Il manque l’utilisateur ou le mot de passe.".into());
            }
            (uuid::Uuid::new_v4().to_string(), String::new(), json!({ "server": server, "user": user, "pass": pass }))
        }
    };
    let account = bench::Account {
        server: acc["server"].as_str().unwrap_or("").to_string(),
        user: acc["user"].as_str().unwrap_or("").to_string(),
        pass: acc["pass"].as_str().unwrap_or("").to_string(),
    };
    let host = url::Url::parse(&account.server).ok().and_then(|u| u.host_str().map(String::from)).unwrap_or_default();
    let nom = form.nom.map(|n| n.trim().chars().take(40).collect::<String>()).filter(|n| !n.is_empty()).or(Some(nom).filter(|n| !n.is_empty())).unwrap_or_else(|| host.clone());

    if busy.0.swap(true, Ordering::SeqCst) {
        return Err("Un test est déjà en cours.".into());
    }
    let mesure = bench::run(&account, |phase, i, n| {
        let _ = on_step.send(json!({ "phase": phase, "i": i, "n": n }));
    })
    .await;
    busy.0.store(false, Ordering::SeqCst);

    // The account stays on this PC to test again at another hour, never in the history the page reads.
    saved[&id] = json!({ "nom": nom, "acc": acc });
    write(&d.join("comptes.json"), &saved)?;
    let entry = json!({ "id": id, "nom": nom, "hote": host, "date": mesure["date"], "mesure": mesure });
    let mut h = read(&d.join("historique.json"), json!([])).as_array().cloned().unwrap_or_default();
    h.insert(0, entry.clone());
    write(&d.join("historique.json"), &json!(h))?;
    Ok(entry)
}

fn main() {
    tauri::Builder::default()
        .manage(Busy::default())
        .invoke_handler(tauri::generate_handler![history, remove, run_bench])
        .run(tauri::generate_context!())
        .expect("lancement de Bench serveurs");
}
