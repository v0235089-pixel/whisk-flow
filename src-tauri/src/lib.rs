use cpal::traits::{DeviceTrait, HostTrait};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

struct WhisperState {
    active_model: Mutex<String>,
    is_streaming: Mutex<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppPathsInfo {
    app_data_dir: String,
    models_dir: String,
    recordings_dir: String,
    bin_dir: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalModelInfo {
    id: String,
    exists_on_disk: bool,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeAudioDevice {
    device_id: String,
    label: String,
}

fn ensure_app_dirs(app: &AppHandle) -> Result<(PathBuf, PathBuf, PathBuf, PathBuf), String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Failed to resolve local app data directory: {}", e))?;
    let models = base.join("models");
    let recordings = base.join("recordings");
    let data = base.join("data");
    let bin = base.join("bin");

    for dir in [&base, &models, &recordings, &data, &bin] {
        fs::create_dir_all(dir)
            .map_err(|e| format!("Failed to create directory {}: {}", dir.display(), e))?;
    }

    Ok((base, models, recordings, bin))
}

fn sanitize_key(input: &str) -> Result<String, String> {
    let clean: String = input
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean.is_empty() {
        return Err("Invalid storage key".to_string());
    }
    Ok(clean)
}

fn resolve_ggml_model_path(
    app: &AppHandle,
    model_id: &str,
    custom_models_dir: Option<&str>,
) -> Option<PathBuf> {
    let clean_id = sanitize_key(model_id).ok()?;
    let filename = format!("{}.bin", clean_id);

    if let Some(dir) = custom_models_dir {
        let candidate = PathBuf::from(dir).join(&filename);
        if candidate.exists() {
            return Some(candidate);
        }
    }

    if let Ok((_, models_dir, _, _)) = ensure_app_dirs(app) {
        let candidate = models_dir.join(&filename);
        if candidate.exists() {
            return Some(candidate);
        }
    }

    None
}

fn write_pcm16k_wav(path: &Path, pcm: &[f32]) -> Result<(), String> {
    let sample_rate: u32 = 16_000;
    let num_channels: u16 = 1;
    let bits_per_sample: u16 = 16;
    let data_len = (pcm.len() * 2) as u32;
    let byte_rate = sample_rate * u32::from(num_channels) * u32::from(bits_per_sample / 8);
    let block_align = num_channels * (bits_per_sample / 8);

    let mut bytes = Vec::with_capacity(44 + pcm.len() * 2);
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
    bytes.extend_from_slice(b"WAVE");
    bytes.extend_from_slice(b"fmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&num_channels.to_le_bytes());
    bytes.extend_from_slice(&sample_rate.to_le_bytes());
    bytes.extend_from_slice(&byte_rate.to_le_bytes());
    bytes.extend_from_slice(&block_align.to_le_bytes());
    bytes.extend_from_slice(&bits_per_sample.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data_len.to_le_bytes());

    for &sample in pcm {
        let clamped = sample.clamp(-1.0, 1.0);
        let i16_sample = (clamped * 32767.0) as i16;
        bytes.extend_from_slice(&i16_sample.to_le_bytes());
    }

    fs::write(path, bytes).map_err(|e| format!("Failed to write temporary WAV file: {}", e))
}

#[cfg(feature = "native-whisper")]
fn transcribe_with_whisper_rs(
    model_path: &Path,
    pcm: &[f32],
    language: &str,
    threads: i32,
) -> Result<String, String> {
    use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

    let ctx = WhisperContext::new_with_params(
        &model_path.to_string_lossy(),
        WhisperContextParameters::default(),
    )
    .map_err(|e| format!("Failed to load GGML Whisper model: {:?}", e))?;

    let mut state = ctx
        .create_state()
        .map_err(|e| format!("Failed to create Whisper state: {:?}", e))?;

    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_n_threads(threads.max(1));
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);

    match language {
        "en" => params.set_language(Some("en")),
        "hi" => params.set_language(Some("hi")),
        _ => params.set_language(None),
    }

    state
        .full(params, pcm)
        .map_err(|e| format!("Whisper.cpp inference error: {:?}", e))?;

    let num_segments = state
        .full_n_segments()
        .map_err(|e| format!("Failed to read Whisper segments: {:?}", e))?;

    let mut out = String::new();
    for i in 0..num_segments {
        if let Ok(seg) = state.full_get_segment_text(i) {
            if !out.is_empty() {
                out.push(' ');
            }
            out.push_str(seg.trim());
        }
    }

    Ok(out.trim().to_string())
}

fn find_whisper_cli_binary(app: &AppHandle) -> Option<PathBuf> {
    let exe_names = if cfg!(target_os = "windows") {
        ["whisper-cli.exe", "main.exe", "whisper.exe"]
    } else {
        ["whisper-cli", "main", "whisper"]
    };

    if let Ok((_, _, _, bin_dir)) = ensure_app_dirs(app) {
        for name in exe_names {
            let candidate = bin_dir.join(name);
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            for name in exe_names {
                let candidate = parent.join(name);
                if candidate.exists() {
                    return Some(candidate);
                }
            }
        }
    }

    None
}

#[tauri::command]
fn get_app_paths(app: AppHandle) -> Result<AppPathsInfo, String> {
    let (base, models, recordings, bin) = ensure_app_dirs(&app)?;
    Ok(AppPathsInfo {
        app_data_dir: base.to_string_lossy().to_string(),
        models_dir: models.to_string_lossy().to_string(),
        recordings_dir: recordings.to_string_lossy().to_string(),
        bin_dir: bin.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn save_local_data(app: AppHandle, key: String, json_value: String) -> Result<(), String> {
    let safe_key = sanitize_key(&key)?;
    let (base, _, _, _) = ensure_app_dirs(&app)?;
    let file_path = base.join("data").join(format!("{}.json", safe_key));
    fs::write(&file_path, json_value)
        .map_err(|e| format!("Failed to persist {}: {}", file_path.display(), e))
}

#[tauri::command]
fn load_local_data(app: AppHandle, key: String) -> Result<Option<String>, String> {
    let safe_key = sanitize_key(&key)?;
    let (base, _, _, _) = ensure_app_dirs(&app)?;
    let file_path = base.join("data").join(format!("{}.json", safe_key));
    if !file_path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&file_path)
        .map_err(|e| format!("Failed to read {}: {}", file_path.display(), e))?;
    Ok(Some(content))
}

#[tauri::command]
fn save_recording_wav(app: AppHandle, clip_id: String, wav_bytes: Vec<u8>) -> Result<String, String> {
    let safe_id = sanitize_key(&clip_id)?;
    let (_, _, recordings_dir, _) = ensure_app_dirs(&app)?;
    let target = recordings_dir.join(format!("{}.wav", safe_id));
    fs::write(&target, wav_bytes)
        .map_err(|e| format!("Failed to save WAV recording: {}", e))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn list_audio_input_devices() -> Vec<NativeAudioDevice> {
    let host = cpal::default_host();
    let mut devices = Vec::new();
    if let Ok(iter) = host.input_devices() {
        for (idx, dev) in iter.enumerate() {
            let name = dev
                .name()
                .unwrap_or_else(|_| format!("Microphone Device {}", idx + 1));
            devices.push(NativeAudioDevice {
                device_id: format!("native-{}", idx),
                label: name,
            });
        }
    }
    devices
}

#[tauri::command]
fn start_whisper_stream(
    language: String,
    model_id: String,
    state: State<'_, WhisperState>,
) -> Result<(), String> {
    let mut active = state.active_model.lock().map_err(|e| e.to_string())?;
    *active = model_id;
    let mut streaming = state.is_streaming.lock().map_err(|e| e.to_string())?;
    *streaming = true;
    println!("[whisper.cpp] started local stream in language={}", language);
    Ok(())
}

#[tauri::command]
fn stop_whisper_stream(state: State<'_, WhisperState>) -> Result<(), String> {
    let mut streaming = state.is_streaming.lock().map_err(|e| e.to_string())?;
    *streaming = false;
    Ok(())
}

#[tauri::command]
fn transcribe_pcm_buffer(
    app: AppHandle,
    pcm: Vec<f32>,
    language: String,
    model_id: String,
    threads: Option<i32>,
    models_dir: Option<String>,
) -> Result<String, String> {
    if pcm.len() < 1600 {
        return Err("Recording is too short for whisper.cpp transcription.".to_string());
    }

    let model_path = resolve_ggml_model_path(&app, &model_id, models_dir.as_deref())
        .ok_or_else(|| "NATIVE_WHISPER_UNAVAILABLE: GGML .bin model not found on disk.".to_string())?;

    #[cfg(feature = "native-whisper")]
    {
        return transcribe_with_whisper_rs(&model_path, &pcm, &language, threads.unwrap_or(6));
    }

    #[cfg(not(feature = "native-whisper"))]
    {
        let _ = threads;
        let cli_path = find_whisper_cli_binary(&app).ok_or_else(|| {
            "NATIVE_WHISPER_UNAVAILABLE: whisper-cli executable not found in local bin directory."
                .to_string()
        })?;

        let temp_wav = std::env::temp_dir().join(format!(
            "whisk_flow_{}.wav",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ));
        write_pcm16k_wav(&temp_wav, &pcm)?;

        let mut cmd = Command::new(&cli_path);
        cmd.arg("-m")
            .arg(&model_path)
            .arg("-f")
            .arg(&temp_wav)
            .arg("-nt")
            .arg("-np");

        match language.as_str() {
            "en" => {
                cmd.arg("-l").arg("en");
            }
            "hi" => {
                cmd.arg("-l").arg("hi");
            }
            _ => {
                cmd.arg("-l").arg("auto");
            }
        }

        let output = cmd.output();
        let _ = fs::remove_file(&temp_wav);

        let res = output.map_err(|e| format!("Failed to execute whisper-cli: {}", e))?;
        if !res.status.success() {
            let err_text = String::from_utf8_lossy(&res.stderr);
            return Err(format!("whisper-cli exited with error: {}", err_text.trim()));
        }

        let stdout = String::from_utf8_lossy(&res.stdout).trim().to_string();
        Ok(stdout)
    }
}

#[tauri::command]
fn list_local_models(app: AppHandle, models_dir: Option<String>) -> Vec<LocalModelInfo> {
    let base = models_dir
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .or_else(|| ensure_app_dirs(&app).ok().map(|(_, m, _, _)| m))
        .unwrap_or_else(|| PathBuf::from("."));

    let ids = [
        "ggml-tiny.en",
        "ggml-base",
        "ggml-small",
        "ggml-medium",
        "ggml-large-v3-turbo",
    ];

    ids.iter()
        .map(|id| {
            let file_path = base.join(format!("{}.bin", id));
            LocalModelInfo {
                id: (*id).to_string(),
                exists_on_disk: file_path.exists(),
                path: file_path.to_string_lossy().to_string(),
            }
        })
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(WhisperState {
            active_model: Mutex::new("ggml-base".to_string()),
            is_streaming: Mutex::new(false),
        })
        .setup(|app| {
            let _ = ensure_app_dirs(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_paths,
            save_local_data,
            load_local_data,
            save_recording_wav,
            list_audio_input_devices,
            start_whisper_stream,
            stop_whisper_stream,
            transcribe_pcm_buffer,
            list_local_models
        ])
        .run(tauri::generate_context!())
        .expect("error while running WHISK FLOW");
}
