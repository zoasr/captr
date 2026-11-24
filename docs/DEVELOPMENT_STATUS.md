# Development Status

This repository is a Sprint 1 prototype and a starting point for implementation, not a release-ready application.

## Implemented in the current source

- Tauri 2 desktop shell with React/TypeScript UI
- Primary-monitor screenshot capture through XCap
- Rectangle selection in the screenshot preview
- Python PaddleOCR worker using JSON stdin/stdout
- Python Argos Translate worker using JSON stdin/stdout
- Translation preview composited over the captured screenshot
- System tray Open/Quit menu and close-to-hide behavior

## Not implemented yet

- Rust-native OCR / ONNX Runtime integration
- Real transparent overlay above other applications
- Global keyboard shortcut
- Multi-monitor selection and robust DPI coordinate mapping
- Continuous region monitoring
- Production sidecar packaging and signed installers
- Model/package manager and checksum verification

## Verification status

The source scaffold was generated and Python syntax/configuration checks were performed during initial preparation. A full Rust/Tauri build and end-to-end Windows execution have not been verified in this environment. Treat the first local run as a baseline validation task and report compiler/runtime errors before proceeding with the OCR migration.
