#[cfg(windows)]
use std::{env, fs, path::PathBuf};

fn main() {
    tauri_build::build();

    println!("cargo:rerun-if-env-changed=CAPTR_ORT_DLL");
    #[cfg(windows)]
    copy_ort_dylibs();
}

#[cfg(windows)]
fn copy_ort_dylibs() {
    let Some(target_dir) = PathBuf::from(env::var_os("OUT_DIR").unwrap())
        .ancestors()
        .nth(4)
        .map(PathBuf::from)
    else {
        return;
    };
    let Some(source) = ort_dylib_dir() else {
        panic!("ONNX Runtime DLL not found; set CAPTR_ORT_DLL");
    };
    for name in ["onnxruntime.dll", "onnxruntime_providers_shared.dll"] {
        let file = source.join(name);
        if !file.is_file() {
            continue;
        }
        for directory in [&target_dir, &target_dir.join("deps")] {
            let _ = fs::create_dir_all(directory);
            let _ = fs::copy(&file, directory.join(name));
        }
    }
}

#[cfg(windows)]
fn ort_dylib_dir() -> Option<PathBuf> {
    if let Some(path) = env::var_os("CAPTR_ORT_DLL") {
        let path = PathBuf::from(path);
        return if path.is_dir() { Some(path) } else { None };
    }
    // Staged by scripts/stage-resources.ps1 before every release build;
    // checked before the ort-sys download cache, which is absent on a fresh
    // CI runner when the cargo target cache hits (ort-sys then never re-runs
    // its download build script).
    if let Some(manifest) = env::var_os("CARGO_MANIFEST_DIR") {
        let resources = PathBuf::from(manifest).join("resources");
        if resources.join("onnxruntime.dll").is_file() {
            return Some(resources);
        }
    }
    let base = PathBuf::from(env::var_os("LOCALAPPDATA")?)
        .join("ort.pyke.io")
        .join("dfbin")
        .join("x86_64-pc-windows-msvc");
    fs::read_dir(base)
        .ok()?
        .filter_map(Result::ok)
        .map(|entry| entry.path().join("onnxruntime").join("lib"))
        .find(|directory| directory.join("onnxruntime.dll").is_file())
}
