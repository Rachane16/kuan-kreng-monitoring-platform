use anyhow::{ensure, Result};
use clap::Parser;
use std::{fs, path::PathBuf};
use wildfire_smoke_engine::{export, ingest::Input, state::State};

#[derive(Parser)]
struct Args {
    #[arg(long)]
    input: PathBuf,
    #[arg(long)]
    state: PathBuf,
    #[arg(long)]
    output: PathBuf,
    #[arg(long)]
    mock: bool,
}
fn main() -> Result<()> {
    let a = Args::parse();
    let raw = fs::read(&a.input)?;
    let input: Input = serde_json::from_slice(&raw)?;
    input.validate()?;
    ensure!(input.mock == a.mock, "mock input/flag mismatch");
    if a.mock {
        ensure!(
            a.output.to_string_lossy().contains("mock")
                && a.state.to_string_lossy().contains("mock"),
            "mock must use isolated paths"
        );
    }
    let start = std::time::Instant::now();
    let origin = input
        .winds
        .iter()
        .map(|w| w.frames[0].time)
        .min()
        .unwrap()
        .min(input.reference);
    let mut now = if a.state.exists() {
        export::restore(&a.state)?
    } else {
        State::new(origin, input.mock)
    };
    let replayed = now.reconcile(&input)?;
    now.advance(input.reference, &input)?;
    now.seal_idle();
    let mut identity = raw.clone();
    identity.extend(bincode::serialize(&now)?);
    let run = format!("{}-{}", input.reference, &export::hash(&identity)[..12]);
    let count = export::publish(&a.output, &run, &now, &input, replayed)?;
    // Publish only a validated NOW checkpoint, after every forecast output succeeds.
    export::save(&a.state, &now)?;
    println!(
        "{}",
        serde_json::json!({"run_id":run,"frames":count,"sources":now.ledger.len(),"active_puffs":now.puffs.len(),"restored_now_time":now.time,"elapsed_seconds":start.elapsed().as_secs_f64(),"mass_balance":now.balance()})
    );
    Ok(())
}
