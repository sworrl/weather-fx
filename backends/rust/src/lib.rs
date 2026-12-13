// SPDX-License-Identifier: AGPL-3.0-only

pub mod http;
pub mod manager;
pub mod policy;

pub use http::build_router;
pub use manager::{
    extract_holidays_tar_gz, is_valid_holiday_file, is_valid_holiday_id, sha256_hex,
    verify_webhook_signature, ManagerConfig, State, WeatherFxManager,
};
pub use policy::{
    classify_semver_bump, evaluate_decision, is_trigger_permitted, is_valid_holiday_display,
    is_within_maintenance_window, normalize_policy, Decision, MaintenanceWindow, Manifest,
    Policy,
};
