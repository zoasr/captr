# Third-party notices

Captr bundles the following third-party components. Full license texts are
vendored next to this file (fetched by `scripts/fetch_licenses.py`).

| Component | Use | License | Text |
|---|---|---|---|
| Tauri 2 (tauri, tauri-build, tauri-plugin-global-shortcut) | Desktop shell | MIT / Apache-2.0 | `tauri-MIT.txt`, `tauri-APACHE.txt` |
| XCap | Screen capture | Apache-2.0 | `xcap-APACHE.txt` |
| ppocr-rs | OCR inference (Rust) | Apache-2.0 | `ppocr-rs-APACHE.txt` |
| PP-OCRv6 / PP-OCRv5 ONNX models (PaddlePaddle) | OCR models (`models/ocr`) | Apache-2.0 | `paddleocr-APACHE.txt` |
| ONNX Runtime 1.20.0 | OCR inference runtime (`onnxruntime.dll`) | MIT | `onnxruntime-MIT.txt`¹ |
| ct2rs | Rust CTranslate2 bindings | MIT | `ct2rs-MIT.txt` |
| CTranslate2 | Translation inference engine | MIT | `ctranslate2-MIT.txt` |
| ruy | CPU GEMM kernels (available ct2rs backend) | Apache-2.0 | `ruy-APACHE.txt` |
| oneDNN | CPU int8/float GEMM (ct2rs `dnnl` backend) | MIT | `oneDNN-MIT.txt` |
| Intel oneMKL (static) | CPU GEMM (ct2rs `mkl` backend) | Intel Simplified Software License | text at intel.com oneMKL EULA² |
| SentencePiece | Tokenizer (ct2rs + Argos models) | Apache-2.0 | `sentencepiece-APACHE.txt` |
| Noto Sans variable fonts (@fontsource) | UI fonts | SIL OFL 1.1 | `noto-OFL.txt` |
| Argos Translate packages (user-downloaded at runtime, not bundled) | Translation models | per-package (see each package's `metadata.json`) | — |

¹ The upstream `microsoft/onnxruntime` repository was made private in Nov 2026;
`onnxruntime-MIT.txt` is the standard Microsoft MIT text for the project
(upstream tag v1.21.1 LICENSE). Re-verify against the shipped binary's notices
when the repository is public again.

² Intel oneMKL is redistributed as static libraries via the
`intelmkl.static.win-x64` NuGet package under the Intel Simplified Software
License (https://www.intel.com/content/www/us/en/developer/articles/license/intel-oneapi-mkl-eula.html);
no text is vendored in-tree — redistribution terms were accepted at build time
via the package. Re-verify before commercial distribution.

Transitive Rust dependencies (hundreds) are under their respective open-source
licenses as declared in their crate metadata; direct dependencies are listed
above.
