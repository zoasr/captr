//! Python executable resolution for Python worker child processes.
//!
//! `SCREEN_TRANSLATOR_PYTHON` wins; else repo-root `.venv` (`Scripts/python.exe`
//! on Windows, `bin/python` elsewhere); else `"python"`. AGENTS.md suggests setting
//! `SCREEN_TRANSLATOR_PYTHON` before `pnpm tauri dev` when `python` isn't the uv env.

/// Resolve Python for spawning `translation_worker.py` and `install_argos_package.py`.
pub fn python_executable() -> String {
	if let Ok(python) = std::env::var("SCREEN_TRANSLATOR_PYTHON") {
		return python;
	}
	let venv_python = if cfg!(windows) {
		".venv/Scripts/python.exe"
	} else {
		".venv/bin/python"
	};
	let candidate = super::paths::repo_root().join(venv_python);
	if candidate.is_file() {
		return candidate.to_string_lossy().into_owned();
	}
	"python".to_string()
}
