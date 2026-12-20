fn main() {
    unsafe {
        let hr = windows::Win32::System::Com::CoInitializeEx(
            None,
            windows::Win32::System::Com::COINIT_MULTITHREADED,
        );
        eprintln!("CoInitializeEx(MTA): {hr:?}");
    }
    for language in ["en", "ar"] {
        let ok = captr_lib::ocr::winocr::create(language).is_some();
        eprintln!("create({language}) = {ok}");
    }
    // Deeper probe: recreate create()'s steps with errors shown.
    use windows::core::{HSTRING, Interface};
    use windows::Globalization::Language;
    use windows::Media::Ocr::OcrEngine;
    let lang = Language::CreateLanguage(&HSTRING::from("en-US"));
    eprintln!("CreateLanguage(en-US): {lang:?}");
    if let Ok(lang) = &lang {
        eprintln!(" tag: {:?}", lang.LanguageTag().map(|t| t.to_string_lossy()));
        eprintln!(" supported: {:?}", OcrEngine::IsLanguageSupported(lang));
        eprintln!(" available: {:?}", OcrEngine::AvailableRecognizerLanguages().map(|v| {
            (0..v.Size().unwrap_or(0))
                .filter_map(|i| v.GetAt(i).ok())
                .filter_map(|l| l.LanguageTag().ok())
                .map(|t| t.to_string_lossy())
                .collect::<Vec<_>>()
        }));
        eprintln!(" try_create: {:?}", OcrEngine::TryCreateFromLanguage(lang).map(|_| ()));
    }
}
