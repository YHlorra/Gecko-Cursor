//! Centralized locked visual & interaction parameters for Gecko Cursor.
//! Mirrors `src/gecko/geckoParams.ts` so visual tuning stays consistent and regression-free.

use crate::state::GeckoBehavior;

/// Parameterized 3px precision pinpoint dot that replaces the default OS arrow on Windows.
#[cfg(windows)]
pub const HOTSPOT_DOT_PX: u32 = 3;
#[cfg(windows)]
pub const HOTSPOT_HALO_PX: u32 = 1;
/// Warm amber center (#D95B0E) + crisp warm ivory halo (#FCFBF8).
#[cfg(windows)]
pub const HOTSPOT_COLOR_RGBA: [u8; 4] = [217, 91, 14, 255];
#[cfg(windows)]
pub const HOTSPOT_HALO_RGBA: [u8; 4] = [252, 251, 248, 235];

/// Selectable silhouette border style (adjustable from system tray).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RimStyle {
    None,
    Soft,
    Sticker,
}

impl RimStyle {
    pub fn next(self) -> Self {
        match self {
            RimStyle::None => RimStyle::Soft,
            RimStyle::Soft => RimStyle::Sticker,
            RimStyle::Sticker => RimStyle::None,
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            RimStyle::None => "无边",
            RimStyle::Soft => "柔边",
            RimStyle::Sticker => "贴纸边",
        }
    }
}

/// Eye-comfort motion & typing fade constants.
pub const TYPING_FADE_DELAY_SECS: f32 = 1.5;
pub const TYPING_MIN_OPACITY: f32 = 0.28;
pub const SLEEP_AFTER_SECS: f32 = 6.5;

/// Guarded dizzy eye phase: strictly returns 0.0 for every non-dizzy behavior
/// so spiral/spinning eyes can never leak into Idle/Crawl/Hover/Typing.
pub fn resolve_dizzy_eye_phase(behavior: GeckoBehavior, state_elapsed: f32) -> f32 {
    if behavior == GeckoBehavior::Dizzy {
        state_elapsed
    } else {
        0.0
    }
}
