//! Experimental surface-wind trajectories. No concentration or plume geometry is fabricated.
pub mod dispersion;
pub mod export;
pub mod forecast;
pub mod geo;
pub mod ingest;
pub mod interpolation;
pub mod state;
pub mod vertical;

pub const CONFIG: &str =
    "quasi3d-rk2-v4;sealed-idle-ledger;dt300;release600;uniform86400;gaussian-cell-mean-v1;vertical-variance-history";
