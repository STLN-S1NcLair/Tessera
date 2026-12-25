#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{fs, sync::Mutex};
use tauri::Manager;

static SYNC_WRITE: Mutex<()> = Mutex::new(());

#[tauri::command]
fn publish_palette_sync(app: tauri::AppHandle, snapshot: String) -> Result<String, String> {
    if snapshot.len() > 2_097_152 { return Err("Palette snapshot too large".into()); }
    let _guard = SYNC_WRITE.lock().map_err(|e| e.to_string())?;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("aseprite-live.json");
    let tmp = dir.join(format!("aseprite-live.{}.tmp", std::process::id()));
    fs::write(&tmp, snapshot).map_err(|e| e.to_string())?;
    if let Err(err) = fs::rename(&tmp, &path) {
        let _ = fs::remove_file(&tmp);
        return Err(err.to_string());
    }
    Ok(path.to_string_lossy().into_owned())
}
use std::path::PathBuf;
fn bridge_dir(app: &tauri::AppHandle) -> Result<PathBuf,String> {
    Ok(app.path().app_local_data_dir().map_err(|e|e.to_string())?.join("aseprite-clients"))
}
fn valid_client(id: &str) -> bool {
    !id.is_empty() && id.len()<=80 && id.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-')
}
#[tauri::command]
fn list_bridge_clients(app: tauri::AppHandle) -> Result<Vec<String>,String> {
    let dir=bridge_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
    let mut out=Vec::new();
    for entry in fs::read_dir(dir).map_err(|e|e.to_string())?.flatten().take(256) {
        let name=entry.file_name();
        let Some(name)=name.to_str() else {continue};
        let Some(id)=name.strip_prefix("client-").and_then(|x|x.strip_suffix(".json")) else {continue};
        if !valid_client(id) || !entry.file_type().map(|x|x.is_file()).unwrap_or(false) {continue}
        if entry.metadata().map(|x|x.len()).unwrap_or(u64::MAX)>2_097_152 {continue}
        if let Ok(raw)=fs::read_to_string(entry.path()){out.push(raw)}
    }
    Ok(out)
}
#[tauri::command]
fn read_bridge_sheet(app:tauri::AppHandle, client_id:String) -> Result<Vec<u8>,String> {
    if !valid_client(&client_id){return Err("Invalid client ID".into())}
    let path=bridge_dir(&app)?.join(format!("client-{}.png",client_id));
    let m=fs::symlink_metadata(&path).map_err(|e|e.to_string())?;
    if !m.file_type().is_file()||m.len()>20_000_000 {return Err("Invalid sheet image".into())}
    fs::read(path).map_err(|e|e.to_string())
}

#[tauri::command]
fn read_bridge_import(app:tauri::AppHandle, client_id:String, import_id:String) -> Result<Vec<u8>,String> {
    if !valid_client(&client_id)||!valid_client(&import_id){return Err("Invalid import ID".into())}
    let path=bridge_dir(&app)?.join(format!("client-{}-import-{}.png",client_id,import_id));
    let m=fs::symlink_metadata(&path).map_err(|e|e.to_string())?;
    if !m.file_type().is_file()||m.len()>20_000_000{return Err("Invalid import image".into())}
    fs::read(path).map_err(|e|e.to_string())
}


static PROJECT_SAVE_SERIAL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
const PROJECT_MAX_BYTES: usize = 32 * 1024 * 1024;

#[derive(Clone)]
struct ProjectBinding {
    path: PathBuf,
    fingerprint: u64,
}
struct ProjectFiles {
    current: Option<ProjectBinding>,
    pending_open: Option<(String, ProjectBinding)>,
}
static PROJECT_FILES: Mutex<ProjectFiles> = Mutex::new(ProjectFiles { current: None, pending_open: None });
fn project_fingerprint(data: &[u8]) -> u64 {
    use std::hash::{Hash,Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    data.hash(&mut h);
    h.finish()
}
fn read_project_bytes(path: &std::path::Path) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let file = fs::File::open(path).map_err(|e|e.to_string())?;
    let meta = file.metadata().map_err(|e|e.to_string())?;
    if !meta.is_file() || meta.len() > PROJECT_MAX_BYTES as u64 {return Err("Invalid project file or project exceeds 32 MiB".into());}
    let mut bytes=Vec::new();
    file.take(PROJECT_MAX_BYTES as u64+1).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
    if bytes.len()>PROJECT_MAX_BYTES {return Err("Project exceeds 32 MiB".into());}
    Ok(bytes)
}
fn overwrite_project(binding: &mut ProjectBinding, data: &[u8]) -> Result<(), String> {
    let previous = read_project_bytes(&binding.path)
        .map_err(|_| "元のファイルを確認できません。Ctrl+Shift+S で保存先を指定してください。".to_string())?;
    if project_fingerprint(&previous)!=binding.fingerprint {
        return Err("ファイルが外部で変更されています。Ctrl+Shift+S で別名保存するか、開き直してください。".into());
    }
    write_project_file(&binding.path,data)?;
    binding.fingerprint=project_fingerprint(data);
    Ok(())
}

#[cfg(windows)]
#[tauri::command]
async fn save_project(window: tauri::WebviewWindow, snapshot: String, force_dialog: bool, previous_path: Option<String>) -> Result<Option<String>, String> {
    if snapshot.len() > PROJECT_MAX_BYTES { return Err("Project exceeds 32 MiB".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        // Direct save never accepts a destination path from the webview. The binding
        // is established only by an earlier successful native open or save dialog.
        if !force_dialog {
            let mut state=PROJECT_FILES.lock().map_err(|e|e.to_string())?;
            if let Some(binding)=state.current.as_mut(){
                overwrite_project(binding,snapshot.as_bytes())?;
                return Ok(Some(binding.path.to_string_lossy().into_owned()));
            }
        }
        let mut dialog = rfd::FileDialog::new()
            .set_parent(&window)
            .set_title("Tessera - Save project")
            .add_filter("Tessera project", &["json"])
            .set_file_name("Tessera-project.json");
        let current=PROJECT_FILES.lock().map_err(|e|e.to_string())?.current.as_ref().map(|b|b.path.clone());
        if let Some(path)=current.or_else(||previous_path.map(PathBuf::from)){
            if let Some(name)=path.file_name().and_then(|s|s.to_str()){dialog=dialog.set_file_name(name);}
            if let Some(parent)=path.parent().filter(|p|p.is_dir()){dialog=dialog.set_directory(parent);}
        } else if let Ok(downloads)=window.app_handle().path().download_dir(){dialog=dialog.set_directory(downloads);}
        let Some(path)=dialog.save_file() else {return Ok(None);};
        write_project_file(&path,snapshot.as_bytes())?;
        PROJECT_FILES.lock().map_err(|e|e.to_string())?.current=Some(ProjectBinding{path:path.clone(),fingerprint:project_fingerprint(snapshot.as_bytes())});
        Ok(Some(path.to_string_lossy().into_owned()))
    }).await.map_err(|e|e.to_string())?
}

#[cfg(windows)]
#[tauri::command]
async fn open_project_dialog(window: tauri::WebviewWindow, previous_path: Option<String>) -> Result<Option<(String,String,String)>,String>{
    tauri::async_runtime::spawn_blocking(move ||{
        PROJECT_FILES.lock().map_err(|e|e.to_string())?.pending_open=None;
        let mut dialog=rfd::FileDialog::new().set_parent(&window).set_title("Tessera - Open project").add_filter("Tessera project",&["json"]);
        if let Some(parent)=previous_path.as_ref().map(PathBuf::from).as_ref().and_then(|p|p.parent()).filter(|p|p.is_dir()){dialog=dialog.set_directory(parent);}
        else if let Ok(downloads)=window.app_handle().path().download_dir(){dialog=dialog.set_directory(downloads);}
        let Some(path)=dialog.pick_file() else {return Ok(None);};
        let bytes=read_project_bytes(&path)?;
        let fingerprint=project_fingerprint(&bytes);
        let contents=String::from_utf8(bytes).map_err(|_|"Project is not UTF-8".to_string())?;
        let token=PROJECT_SAVE_SERIAL.fetch_add(1,std::sync::atomic::Ordering::Relaxed).to_string();
        let display=path.to_string_lossy().into_owned();
        PROJECT_FILES.lock().map_err(|e|e.to_string())?.pending_open=Some((token.clone(),ProjectBinding{path,fingerprint}));
        Ok(Some((token,display,contents)))
    }).await.map_err(|e|e.to_string())?
}
#[cfg(not(windows))]
#[tauri::command]
async fn save_project(_window: tauri::WebviewWindow, _snapshot: String, _force_dialog: bool, _previous_path: Option<String>) -> Result<Option<String>,String>{Err("Native project save is currently available on Windows".into())}
#[cfg(not(windows))]
#[tauri::command]
async fn open_project_dialog(_window: tauri::WebviewWindow, _previous_path: Option<String>) -> Result<Option<(String,String,String)>,String>{Err("Native project open is currently available on Windows".into())}

#[tauri::command]
fn accept_open_project(token:String)->Result<(),String>{
    let mut state=PROJECT_FILES.lock().map_err(|e|e.to_string())?;
    if state.pending_open.as_ref().map(|(t,_)|t.as_str())!=Some(token.as_str()){return Err("Opened project is no longer pending".into());}
    state.current=state.pending_open.take().map(|(_,binding)|binding);
    Ok(())
}
#[tauri::command]
fn clear_project_file()->Result<(),String>{
    let mut state=PROJECT_FILES.lock().map_err(|e|e.to_string())?;
    state.current=None;
    state.pending_open=None;
    Ok(())
}

fn write_project_file(path: &std::path::Path, data: &[u8]) -> Result<(), String> {
    use std::io::Write;
    use std::sync::atomic::Ordering;
    let parent=path.parent().ok_or("Missing destination directory")?;
    let name=path.file_name().ok_or("Missing destination filename")?;
    let (temp, mut file)=loop {
        let serial=PROJECT_SAVE_SERIAL.fetch_add(1,Ordering::Relaxed);
        let mut temp_name=std::ffi::OsString::from(".");
        temp_name.push(name);
        temp_name.push(format!(".{}.{}.tmp",std::process::id(),serial));
        let temp=parent.join(temp_name);
        match fs::OpenOptions::new().write(true).create_new(true).open(&temp) {
            Ok(file)=>break (temp,file),
            Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists => continue,
            Err(e)=>return Err(e.to_string()),
        }
    };
    let result=file.write_all(data).and_then(|_|file.sync_all());
    drop(file);
    let result=result.and_then(|_|fs::rename(&temp,path));
    if let Err(e)=result {let _=fs::remove_file(&temp);return Err(e.to_string());}
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![publish_palette_sync,list_bridge_clients,read_bridge_sheet,read_bridge_import,save_project,open_project_dialog,accept_open_project,clear_project_file])
        .run(tauri::generate_context!())
        .expect("error while running Tessera");
}

#[cfg(test)]
mod project_tests {
    use super::*;
    #[test]
    fn selected_project_is_replaced_and_external_changes_are_preserved() {
        let dir=std::env::temp_dir().join(format!("tessera-project-test-{}-{}",std::process::id(),PROJECT_SAVE_SERIAL.fetch_add(1,std::sync::atomic::Ordering::Relaxed)));
        fs::create_dir(&dir).unwrap();
        let path=dir.join("example.json");
        write_project_file(&path,b"first").unwrap();
        let mut binding=ProjectBinding{path:path.clone(),fingerprint:project_fingerprint(b"first")};
        overwrite_project(&mut binding,b"second").unwrap();
        assert_eq!(fs::read(&path).unwrap(),b"second");
        overwrite_project(&mut binding,b"third").unwrap();
        fs::write(&path,b"external edit").unwrap();
        assert!(overwrite_project(&mut binding,b"must not replace").is_err());
        assert_eq!(fs::read(&path).unwrap(),b"external edit");
        fs::remove_file(&path).unwrap();
        fs::remove_dir(&dir).unwrap();
    }
}
