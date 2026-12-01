# Smoke model — Phase 2C

## Quantities and scientific scope

`trajectory_only`, `horizontal_gaussian_puff` and `quasi_3d_gaussian_puff` remain separate modes. Quasi-3D adds an age-dependent vertical Gaussian at a fixed AGL injection height to horizontal RK2 transport. It is not a full 3-D atmospheric model: there is no resolved vertical velocity, buoyant plume rise, chemistry or dynamic entrainment. Published concentrations describe **only the modelled fire sources**, not total ambient PM2.5, AQI or personal exposure. They are never automatically added to CAMS, MAIAC or AirThai.

The production reference is explicitly an **uncalibrated experimental sensitivity scenario**: H=30 m AGL, initial sigma-z=10 m, Kz=1 m²/s, receptor=2 m AGL, surface 10 m wind transport, ground reflection, dry/wet removal off. These are transparent assumptions, not measured peat-fire injection heights or a calibrated stability class. A grid-total emission does not identify the separate burning times or injection heights of its fuels; the reference is labelled `unallocated_grid_reference_H30_Kz1`. Original emission factors, fuel loading, combustion factors, peat depth, full-grid assumption, grid-day ledger and uniform 24-hour release are unchanged.

## Equations and numerical support

For puff i with mass M in kg and horizontal dimensions in m:

`L_i(x,y) = M_i/(2*pi*sigma_x*sigma_y) * exp(-0.5*((x-x_i)^2/sigma_x^2 + (y-y_i)^2/sigma_y^2))`.

Multiply by 10^6 for kg/km². Each horizontal raster cell uses the exact Gaussian CDF area integral, divided by cell area, rather than a point sample. Every active puff contributes; the 128-trajectory display limit does not limit the raster calculation.

`sigma_x² = sigma_x0² + 2*Kx*age`, likewise y; `sigma_z² = sigma_z0² + 2*integral(Kz dt)`.

For z>=0, `G_i(z) = [exp(-(z-H_i)^2/(2*sigma_zi²)) + exp(-(z+H_i)^2/(2*sigma_zi²))]/(sqrt(2*pi)*sigma_zi)` in m^-1. It integrates to one on the positive half-space and has zero derivative at the ground. Surface output is `C_cell(2m) = sum_i L_i_cell[kg/km²] * 1000 * G_i(2m)` in µg/m³. **Each puff** receives its own vertical weight before summation; neither total L nor total mass is divided by BLH. G is treated as spatially uniform within a puff/cell, which is a stated approximation.

Horizontal initial sigma=1000/sqrt(12) m and Kx=Ky=25 m²/s are inherited experimental assumptions. Transport uses WGS84 RK2 with bilinear U/V and temporal interpolation within one GFS model run. Default integration=300 s (verified alternatives 150/60), release spacing=600 s, release duration=86400 s; steps respect release boundaries and actual partial-release ages. Horizontal diffusion uses fixed projected x/y axes, not a rotating alongwind covariance. Output is spherical LAEA (100 E, 8 N, R=6371008.8 m), normally 1 km; requested 500 m is allowed but a disclosed 2 km fallback applies to the soft cell budget. The hard budget is 1.5 million cells. Projection and resolution do not imply weather observations at that spacing.

## Mixing height and height-dependent transport

Actual same-run GFS HPBL is sampled at puff centres in space/time and reported with min/max and the mass above HPBL. **HPBL is diagnostic in the published ground-reflected baseline**: it does not confine or redistribute the Gaussian. Constant reflecting-lid kernels have normalization tests, but changing-lid mass transfer and entrainment remain gated. No automatic well-mixed or stability-derived Kz is published.

Optional sensitivity transport interpolates U and V separately between 10 m, 100 m and geometric AGL heights derived from HGT925/850 minus surface HGT. Pressure levels below the local surface and non-monotonic heights are discarded. AGL heights <=10 m explicitly use 10 m winds. Heights beyond valid profile coverage are unavailable, not extrapolated or replaced by current/surface weather. H stays fixed AGL; terrain-following motion is an approximation. The real H30 profile experiment passed; H500 encountered missing profile coverage and was correctly blocked.

## Removal and mass accounting

Dry removal is optional `kd=vd*G(0)` in s^-1. Wet removal uses optional instantaneous PRATE converted from kg m^-2 s^-1 to mm/h, `kw=8e-5*P^0.79` s^-1. This HYSPLIT-style empirical sensitivity coefficient is not a locally calibrated scavenging law. PRATE is held over its documented forecast interval; averaged/accumulated precipitation messages are not silently interpreted as instantaneous. Missing rain blocks wet-enabled operation. With simultaneous removal, loss=`M*(-expm1(-(kd+kw)*dt))`; partition loss in proportion to the two rates. This avoids order-dependent double removal.

`released = airborne + exported + dry_deposited + wet_removed + residual`. Pending/unresolved emission is reported separately. Exiting the finite weather domain is exported mass, not deposition. Four-sigma Gaussian cutoff and output crop are **raster approximation diagnostics**, not physical removal. The surface integral has units µg/m³·km² and is never called kg. No default age-pruning invents a puff lifetime.

## Primary references

- [NOAA HYSPLIT concentration equations](https://hysplit2.arl.noaa.gov/documents/Tutorial/html/conc_eqns.html) and [vertical mixing options](https://www.ready.noaa.gov/hysplitusersguide/S625.htm).
- [NOAA wet deposition tutorial](https://www.ready.noaa.gov/documents/Tutorial_2023/html/chem_wetp.html), for the empirical sensitivity relationship; implementation remains separately tested.
- [NCEP GRIB2 surface fields](https://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_doc/grib2_table4-2-0-3.shtml): HPBL local parameter 196 is metres; HGT parameter 5 is geopotential height.
- [EPA vertical allocation](https://www.epa.gov/sites/default/files/2017-11/documents/vertical_allocation.pdf) and [USFS wildland fire smoke](https://www.fs.usda.gov/rm/pubs/rmrs_gtr042_5.pdf), supporting the need to treat injection as an uncertain fire-dependent process, not endorsing the numeric reference scenario.
