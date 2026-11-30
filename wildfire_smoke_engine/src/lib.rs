//! Experimental surface-wind trajectories. No concentration or plume geometry is fabricated.
pub mod export;
pub mod forecast;
pub mod geo;
pub mod ingest;
pub mod interpolation;
pub mod state;

pub const CONFIG: &str =
    "surface-rk2-v2;sealed-idle-ledger;dt300;release600;uniform86400;no-deposition;geographic-WGS84;no-concentration";
