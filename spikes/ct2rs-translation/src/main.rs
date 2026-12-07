//! Phase 0 spike (throwaway): load an extracted .argosmodel via ct2rs and
//! translate the same fixtures as the Python baseline. See docs/PACKAGING_PLAN.md.
//!
//! Usage: captr-ct2rs-spike <package-dir> <fixtures.json>
//!   package-dir: extracted en_es/ (contains model/, sentencepiece.model)
//!   fixtures.json: {"fixtures": [...], "results": [{"py": "..."}]}
//! Env SPIKE_HOLD_SECS: after translating, sleep N secs so RSS can be sampled externally.

use ct2rs::tokenizers::sentencepiece::Tokenizer;
use ct2rs::{Config, Translator};
use std::time::Instant;

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let pkg = std::path::PathBuf::from(&args[1]);
    let fixtures_path = std::path::PathBuf::from(&args[2]);
    let model_dir = pkg.join("model");
    let spm = pkg.join("sentencepiece.model"); // Argos ships ONE shared SPM for src+tgt

    let doc: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&fixtures_path)?)?;
    let fixtures: Vec<String> = doc["fixtures"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_owned())
        .collect();
    let py: Vec<String> = doc["results"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["py"].as_str().unwrap().to_owned())
        .collect();

    let t0 = Instant::now();
    let tokenizer = Tokenizer::from_file(&spm, &spm)?;
    let translator = Translator::with_tokenizer(&model_dir, tokenizer, &Config::default())?;
    println!("load secs: {:.3}", t0.elapsed().as_secs_f64());

    let beam: usize = std::env::var("SPIKE_BEAM").ok().and_then(|v| v.parse().ok()).unwrap_or(2);
    let options = ct2rs::TranslationOptions { beam_size: beam, ..Default::default() };
    println!("beam_size: {beam}");
    let mut exact = 0;
    for (i, text) in fixtures.iter().enumerate() {
        let t = Instant::now();
        let out = translator.translate_batch(&[text], &options, None)?;
        let got = &out[0].0;
        let secs = t.elapsed().as_secs_f64();
        let same = *got == py[i];
        exact += same as usize;
        println!("[{secs:.3}s exact={same}] {text:?}\n  rust: {got:?}\n  py:   {:?}", py[i]);
    }
    println!("exact matches: {exact}/{}", fixtures.len());

    let t = Instant::now();
    let out = translator.translate_batch(&fixtures, &options, None)?;
    println!(
        "batch all {} in {:.3}s ({:.3}s/sentence)",
        fixtures.len(),
        t.elapsed().as_secs_f64(),
        t.elapsed().as_secs_f64() / fixtures.len() as f64
    );
    for (i, r) in out.iter().enumerate() {
        println!("  batch[{i}] exact={} {r:?}", r.0 == py[i]);
    }

    if let Ok(secs) = std::env::var("SPIKE_HOLD_SECS") {
        if let Ok(secs) = secs.parse::<u64>() {
            println!("holding {secs}s for RSS sampling (pid {})", std::process::id());
            std::thread::sleep(std::time::Duration::from_secs(secs));
        }
    }
    Ok(())
}
