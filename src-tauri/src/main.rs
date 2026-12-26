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

// Exports always ask the user for an output path; they never rebind Ctrl+S.
fn generated_extension(filename: &str) -> Result<&str, String> {
    if filename.is_empty() || filename.len() > 240 || filename.chars().any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c)) {
        return Err("Invalid suggested filename".into());
    }
    let ext = std::path::Path::new(filename).extension().and_then(|s| s.to_str()).ok_or("Missing extension")?;
    match ext { "png" | "gpl" | "json" => Ok(ext), _ => Err("Unsupported export type".into()) }
}
#[cfg(windows)]
static LAST_EXPORT_DIR: Mutex<Option<PathBuf>> = Mutex::new(None);
#[cfg(windows)]
#[tauri::command]
async fn save_generated_file(window: tauri::WebviewWindow, filename: String, data: Vec<u8>) -> Result<Option<String>, String> {
    if data.is_empty() || data.len() > PROJECT_MAX_BYTES { return Err("Invalid export size (maximum 32 MiB)".into()); }
    let ext = generated_extension(&filename)?.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let label = match ext.as_str() { "png" => "PNG image", "gpl" => "GIMP palette", _ => "JSON file" };
        let mut dialog = rfd::FileDialog::new().set_parent(&window).set_title("Tessera - Export").add_filter(label, &[ext.as_str()]).set_file_name(&filename);
        let prior = LAST_EXPORT_DIR.lock().map_err(|e|e.to_string())?.clone();
        if let Some(dir) = prior.filter(|d|d.is_dir()) { dialog=dialog.set_directory(dir); }
        else if let Ok(downloads)=window.app_handle().path().download_dir(){dialog=dialog.set_directory(downloads);}
        let Some(path) = dialog.save_file() else { return Ok(None); };
        // The native dialog handles existing-file confirmation and extension completion.
        if path.extension().and_then(|s|s.to_str()).map(|x|x.eq_ignore_ascii_case(&ext)) != Some(true) {
            return Err(format!("Select a .{} filename", ext));
        }
        write_project_file(&path, &data)?;
        *LAST_EXPORT_DIR.lock().map_err(|e|e.to_string())? = path.parent().map(|p|p.to_path_buf());
        Ok(Some(path.to_string_lossy().into_owned()))
    }).await.map_err(|e|e.to_string())?
}
#[cfg(not(windows))]
#[tauri::command]
async fn save_generated_file(_window: tauri::WebviewWindow, _filename: String, _data: Vec<u8>) -> Result<Option<String>, String> {
    Err("Native export is currently available on Windows".into())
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


// Local, opt-in editor mailbox. No listening socket and no caller-supplied file paths.
struct EditorSession { id:String, last_heartbeat:u64 }
static EDITOR_SESSION: Mutex<Option<EditorSession>> = Mutex::new(None);
const EDITOR_LIMIT:usize=32*1024*1024;
fn editor_now()->u64{std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64}
fn editor_uuid(s:&str)->bool{s.len()==36&&s.bytes().enumerate().all(|(i,c)|if [8,13,18,23].contains(&i){c==b'-'}else{c.is_ascii_hexdigit()})}
fn editor_root(app:&tauri::AppHandle)->Result<PathBuf,String>{
    let dir=app.path().app_local_data_dir().map_err(|e|e.to_string())?.join("editor-api");
    fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
    if !fs::symlink_metadata(&dir).map_err(|e|e.to_string())?.file_type().is_dir(){return Err("Invalid editor directory".into())}
    Ok(dir)
}
fn editor_marker(root:&std::path::Path,session:&str)->Result<(),String>{
    let json=format!("{{\"protocol\":1,\"session\":\"{}\",\"pid\":{},\"updatedAt\":{}}}",session,std::process::id(),editor_now());
    write_project_file(&root.join("session.json"),json.as_bytes())
}
fn editor_marker_matches(root:&std::path::Path,session:&str)->bool{
    let p=root.join("session.json");
    let Ok(meta)=fs::symlink_metadata(&p) else{return false};
    if !meta.file_type().is_file()||meta.len()>1024{return false}
    fs::read_to_string(p).map(|s|s.contains(&format!("\"session\":\"{}\"",session))).unwrap_or(false)
}
fn editor_session_dir(root:&std::path::Path,session:&str)->Result<PathBuf,String>{
    if !editor_uuid(session){return Err("Invalid editor session".into())}
    let dir=root.join(session);
    if !fs::symlink_metadata(&dir).map_err(|e|e.to_string())?.file_type().is_dir(){return Err("Invalid editor session directory".into())}
    Ok(dir)
}
#[tauri::command]
fn editor_startup_requested()->bool{std::env::args().any(|arg|arg=="--ai")}
#[tauri::command]
fn editor_start(app:tauri::AppHandle,session:String)->Result<(),String>{
    if !editor_uuid(&session){return Err("Invalid editor session".into())}
    let mut state=EDITOR_SESSION.lock().map_err(|e|e.to_string())?;
    if state.is_some(){return Err("Editor API already enabled".into())}
    let root=editor_root(&app)?;
    let marker=root.join("session.json");
    if let Ok(meta)=fs::symlink_metadata(&marker){
        if meta.file_type().is_file()&&meta.modified().ok().and_then(|t|t.elapsed().ok()).map(|age|age.as_secs()<5).unwrap_or(false){return Err("Another Tessera editor session is active; wait or disable it".into())}
    }
    fs::create_dir(root.join(&session)).map_err(|e|e.to_string())?;
    editor_marker(&root,&session)?;
    *state=Some(EditorSession{id:session,last_heartbeat:editor_now()});
    Ok(())
}
#[tauri::command]
fn editor_poll(app:tauri::AppHandle,session:String)->Result<Option<(String,String)>,String>{
    let mut state=EDITOR_SESSION.lock().map_err(|e|e.to_string())?;
    let s=state.as_mut().filter(|s|s.id==session).ok_or("Editor API is disabled")?;
    let root=editor_root(&app)?;
    if !editor_marker_matches(&root,&session){return Err("Editor session was replaced".into())}
    let dir=editor_session_dir(&root,&session)?;
    if editor_now().saturating_sub(s.last_heartbeat)>=1000{editor_marker(&root,&session)?;s.last_heartbeat=editor_now();}
    for entry in fs::read_dir(&dir).map_err(|e|e.to_string())?.flatten().take(512){
        let name=entry.file_name();let Some(name)=name.to_str()else{continue};
        let Some(id)=name.strip_prefix("request-").and_then(|n|n.strip_suffix(".json"))else{
            // Abandoned responses have no effect; eventually remove only our response files.
            if name.strip_prefix("response-").and_then(|n|n.strip_suffix(".json")).map(editor_uuid).unwrap_or(false)&&entry.metadata().ok().and_then(|m|m.modified().ok()).and_then(|t|t.elapsed().ok()).map(|age|age.as_secs()>90).unwrap_or(false){let _=fs::remove_file(entry.path());}
            continue
        };
        if !editor_uuid(id){continue}
        let path=entry.path();
        let Ok(meta)=fs::symlink_metadata(&path)else{continue};
        if !meta.file_type().is_file(){continue}
        let claimed=dir.join(format!("claimed-{}.json",id));
        if fs::rename(&path,&claimed).is_err(){continue}
        let result=if meta.len()>EDITOR_LIMIT as u64{Err("Editor request exceeds size limit".to_string())}else{read_project_bytes(&claimed).and_then(|v|String::from_utf8(v).map_err(|_|"Invalid UTF-8".to_string()))};
        let _=fs::remove_file(&claimed);
        match result {Ok(raw)=>return Ok(Some((id.to_string(),raw))),Err(_)=>return Ok(Some((id.to_string(),"{}".into())))}
    }
    Ok(None)
}
#[tauri::command]
fn editor_respond(app:tauri::AppHandle,session:String,id:String,response:String)->Result<(),String>{
    if !editor_uuid(&id)||response.len()>EDITOR_LIMIT{return Err("Invalid editor response".into())}
    let state=EDITOR_SESSION.lock().map_err(|e|e.to_string())?;
    if !state.as_ref().map(|s|s.id==session).unwrap_or(false){return Err("Editor API is disabled".into())}
    let root=editor_root(&app)?;
    let dir=editor_session_dir(&root,&session)?;
    write_project_file(&dir.join(format!("response-{}.json",id)),response.as_bytes())
}
#[tauri::command]
fn editor_stop(app:tauri::AppHandle,session:String)->Result<(),String>{
    let mut state=EDITOR_SESSION.lock().map_err(|e|e.to_string())?;
    if !state.as_ref().map(|s|s.id==session).unwrap_or(false){return Ok(())}
    let root=editor_root(&app)?;
    if editor_marker_matches(&root,&session){let _=fs::remove_file(root.join("session.json"));}
    *state=None;
    // Remove only this session\u0027s known generated files. Other sessions and user files are untouched.
    if let Ok(dir)=editor_session_dir(&root,&session){
        if let Ok(entries)=fs::read_dir(&dir){for entry in entries.flatten(){let name=entry.file_name();let Some(name)=name.to_str() else{continue};let stem=name.strip_suffix(".json.tmp").or_else(||name.strip_suffix(".json"));if let Some(stem)=stem{if ["request-","claimed-","response-"].iter().any(|p|stem.strip_prefix(p).map(editor_uuid).unwrap_or(false))&&entry.file_type().map(|t|t.is_file()).unwrap_or(false){let _=fs::remove_file(entry.path());}}}}
        let _=fs::remove_dir(&dir);
    }
    Ok(())
}


fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![publish_palette_sync,list_bridge_clients,read_bridge_sheet,read_bridge_import,save_project,save_generated_file,open_project_dialog,accept_open_project,clear_project_file,editor_startup_requested,editor_start,editor_poll,editor_respond,editor_stop])
        .run(tauri::generate_context!())
        .expect("error while running Tessera");
}

#[cfg(test)]
mod project_tests {
    use super::*;
    #[test]
    fn generated_export_names_are_basenames_with_known_formats() {
        assert_eq!(generated_extension("Hidan.png").unwrap(), "png");
        assert_eq!(generated_extension("palette.gpl").unwrap(), "gpl");
        assert_eq!(generated_extension("palette.json").unwrap(), "json");
        assert!(generated_extension("../other.png").is_err());
        assert!(generated_extension("C:/other.png").is_err());
        assert!(generated_extension("run.exe").is_err());
        assert!(generated_extension("no-extension").is_err());
    }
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
