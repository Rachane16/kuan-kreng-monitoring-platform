use crate::{ingest::Input, state::State};
use anyhow::Result;

/// Forecast operates on a clone. Never persists future puffs into NOW state.
pub fn frames(now: &State, input: &Input) -> Result<Vec<State>> {
    let last = input
        .winds
        .iter()
        .map(|w| w.frames.last().unwrap().time)
        .max()
        .unwrap_or(now.time);
    let end = (now.time + 72 * 3600).min(last);
    let mut future = now.clone();
    let mut result = vec![future.clone()];
    for hour in 1..=((end - now.time) / 3600) {
        // Forecasts stop honestly on the first temporal coverage gap.
        if future.advance(now.time + hour * 3600, input).is_err() {
            break;
        }
        result.push(future.clone());
    }
    Ok(result)
}
