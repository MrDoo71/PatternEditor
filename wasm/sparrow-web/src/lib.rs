// Browser (WebAssembly) entry point for the sparrow nesting heuristic.
//
// Adapted from sparrow studio's web/wasm/src/lib.rs (https://github.com/JeroenGar/sparrow-studio),
// MIT License, Copyright (c) 2026 Jeroen Gardeyn. See NOTICE.md.
//
// Single threaded: run this from a Web Worker. To stop early, terminate the worker.

use jagua_rs::Instant;
use jagua_rs::io::import::Importer;
use jagua_rs::probs::spp::entities::SPSolution;
use jagua_rs::probs::spp::io::{export, ext_repr::ExtSPInstance, import_instance};
use rand::{SeedableRng, rngs::Xoshiro256PlusPlus};
use serde_json::json;
use sparrow::config::{DEFAULT_SPARROW_CONFIG, ShrinkDecayStrategy};
use sparrow::consts::{DEFAULT_FAIL_DECAY_RATIO_CMPR, DEFAULT_MAX_CONSEQ_FAILS_EXPL};
use sparrow::optimizer::optimize;
use sparrow::util::listener::{OptimizationPhase, ReportType, SolutionListener};
use sparrow::util::terminator::BasicTerminator;
use std::time::Duration;
use wasm_bindgen::prelude::*;

/// Sends each message to the JS callback as a JSON string.
struct Listener {
    callback: js_sys::Function,
    started_at: Instant,
    epoch: Instant,
}

impl Listener {
    fn send(&self, value: serde_json::Value) {
        let _ = self.callback.call1(&JsValue::NULL, &JsValue::from_str(&value.to_string()));
    }
}

impl SolutionListener for Listener {
    fn report_phase(&mut self, phase: OptimizationPhase) {
        self.send(json!({ "type": "phase", "phase": format!("{phase:?}") }));
    }

    fn report(&mut self, report: ReportType, solution: &SPSolution) {
        // Only feasible (non-overlapping) solutions are of use to the page.
        if !matches!(report, ReportType::ExplFeas | ReportType::CmprFeas | ReportType::Final) {
            return;
        }
        self.send(json!({
            "type": "solution",
            "report": format!("{report:?}"),
            "elapsedMs": self.started_at.elapsed().as_secs_f64() * 1000.0,
            "solution": export(solution, self.epoch)
        }));
    }
}

/// Nest the items of a jagua-rs 1.0 strip packing instance (JSON).
/// seconds: total time limit; 80% exploring, 20% compressing (as sparrow's CLI). The search may finish sooner.
/// callback: receives JSON strings of type "phase", "solution" and finally "finished".
#[wasm_bindgen]
pub fn run(input: &str, seconds: u32, seed: u32, callback: js_sys::Function) -> Result<(), JsValue> {
    console_error_panic_hook::set_once();
    let started_at = Instant::now();

    if seconds == 0 || seconds > 3600 {
        return Err(JsValue::from_str("Time limit must be 1-3600 seconds"));
    }

    let external: ExtSPInstance = serde_json::from_str(input)
        .map_err(|e| JsValue::from_str(&format!("Invalid nesting instance: {e}")))?;

    let mut config = DEFAULT_SPARROW_CONFIG;
    // Stop early once the search stops improving, rather than always using the full time limit.
    config.expl_cfg.max_conseq_failed_attempts = Some(DEFAULT_MAX_CONSEQ_FAILS_EXPL);
    config.cmpr_cfg.shrink_decay = ShrinkDecayStrategy::FailureBased(DEFAULT_FAIL_DECAY_RATIO_CMPR);
    config.expl_cfg.time_limit = Duration::from_secs_f64(seconds as f64 * 0.8);
    config.cmpr_cfg.time_limit = Duration::from_secs_f64(seconds as f64 * 0.2);

    let importer = Importer::new(config.cde_config, config.poly_simpl_tolerance, config.narrow_concavity_cutoff_ratio);
    let instance = import_instance(&importer, &external)
        .map_err(|e| JsValue::from_str(&format!("Invalid nesting instance: {e}")))?;

    let mut listener = Listener { callback, started_at, epoch: started_at };
    let mut terminator = BasicTerminator::new();

    optimize(instance, Xoshiro256PlusPlus::seed_from_u64(seed as u64), &mut listener, &mut terminator,
             &config.expl_cfg, &config.cmpr_cfg, None)
        .map_err(|e| JsValue::from_str(&format!("No valid placement could be found: {e}. Check the piece sizes against the material width.")))?;

    listener.send(json!({ "type": "finished", "elapsedMs": started_at.elapsed().as_secs_f64() * 1000.0 }));
    Ok(())
}
