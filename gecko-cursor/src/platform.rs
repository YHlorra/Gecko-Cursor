use std::time::{Duration, Instant};

use winit::dpi::PhysicalPosition;
use winit::window::Window;

/// Keep a second copy from competing for the six system cursor slots.
#[cfg(windows)]
pub fn single_instance() -> Option<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    use windows_sys::Win32::{
        Foundation::{GetLastError, ERROR_ALREADY_EXISTS},
        System::Threading::CreateMutexW,
    };
    let name: Vec<_> = "Local\\GeckoCursor.Desktop.v1\0".encode_utf16().collect();
    unsafe {
        let raw = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
        if raw.is_null() {
            return None;
        }
        let existing = GetLastError() == ERROR_ALREADY_EXISTS;
        let handle = OwnedHandle::from_raw_handle(raw);
        (!existing).then_some(handle)
    }
}

/// High-level OS cursor intent detected from the active system cursor shape.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CursorIntent {
    Default,
    Pointer,
    #[cfg_attr(not(windows), allow(dead_code))] // Native text cursor detection is Windows-only.
    Text,
    Wait,
    Grab,
}

// The normal exit path must leave the OS alone when this process never replaced a cursor.
use std::sync::atomic::{AtomicBool, Ordering};
static REPLACED: AtomicBool = AtomicBool::new(false);

pub fn restore_cursor_scheme() {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_SETCURSORS};
        let ok = SystemParametersInfoW(SPI_SETCURSORS, 0, std::ptr::null_mut(), 0);
        if ok != 0 {
            REPLACED.store(false, Ordering::Release);
        }
    }
}

pub fn restore_system_cursors_safe() {
    if REPLACED.load(Ordering::Acquire) {
        restore_cursor_scheme();
    }
}

#[derive(Default)]
pub struct SystemCursorGuard {
    enabled: bool,
}

impl SystemCursorGuard {
    pub fn set_enabled(&mut self, enable: bool) -> bool {
        if self.enabled == enable {
            return true;
        }
        if !enable {
            self.restore();
            return true;
        }
        #[cfg(windows)]
        if !apply_windows_pinpoint_cursors() {
            // A partially installed scheme is worse than keeping the original pointer.
            restore_system_cursors_safe();
            return false;
        }
        self.enabled = true;
        true
    }
    pub fn restore(&mut self) {
        self.enabled = false;
        restore_system_cursors_safe();
    }
}

impl Drop for SystemCursorGuard {
    fn drop(&mut self) {
        self.restore();
    }
}

#[cfg(target_os = "windows")]
fn apply_windows_pinpoint_cursors() -> bool {
    use std::ffi::c_void;
    use windows_sys::Win32::Graphics::Gdi::{CreateBitmap, DeleteObject};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CopyIcon, CreateIconIndirect, DestroyIcon, SetSystemCursor, ICONINFO, OCR_APPSTARTING,
        OCR_HAND, OCR_IBEAM, OCR_NORMAL, OCR_SIZEALL, OCR_WAIT,
    };

    use crate::params::{HOTSPOT_COLOR_RGBA, HOTSPOT_DOT_PX, HOTSPOT_HALO_PX, HOTSPOT_HALO_RGBA};

    const SIZE: usize = 32;
    const CENTER: f32 = 16.0;
    let dot_r = HOTSPOT_DOT_PX as f32 * 0.5;
    let halo_r = dot_r + HOTSPOT_HALO_PX as f32;

    // Build 32x32 BGRA color bitmap + monochrome AND mask (0 = opaque pixel, 1 = transparent).
    let mut bgra = [0u8; SIZE * SIZE * 4];
    let mut and_mask = [0xFFu8; (SIZE / 8) * SIZE];

    for y in 0..SIZE {
        for x in 0..SIZE {
            let dx = (x as f32 + 0.5) - CENTER;
            let dy = (y as f32 + 0.5) - CENTER;
            let dist = (dx * dx + dy * dy).sqrt();
            let px_idx = (y * SIZE + x) * 4;

            if dist <= dot_r + 0.35 {
                // Warm amber center (BGRA)
                bgra[px_idx] = HOTSPOT_COLOR_RGBA[2];
                bgra[px_idx + 1] = HOTSPOT_COLOR_RGBA[1];
                bgra[px_idx + 2] = HOTSPOT_COLOR_RGBA[0];
                bgra[px_idx + 3] = HOTSPOT_COLOR_RGBA[3];
                and_mask[y * (SIZE / 8) + (x / 8)] &= !(1 << (7 - (x % 8)));
            } else if dist <= halo_r + 0.35 {
                // 1px ivory halo (BGRA)
                bgra[px_idx] = HOTSPOT_HALO_RGBA[2];
                bgra[px_idx + 1] = HOTSPOT_HALO_RGBA[1];
                bgra[px_idx + 2] = HOTSPOT_HALO_RGBA[0];
                bgra[px_idx + 3] = HOTSPOT_HALO_RGBA[3];
                and_mask[y * (SIZE / 8) + (x / 8)] &= !(1 << (7 - (x % 8)));
            }
        }
    }

    unsafe {
        let hbm_color = CreateBitmap(
            SIZE as i32,
            SIZE as i32,
            1,
            32,
            bgra.as_ptr() as *const c_void,
        );
        let hbm_mask = CreateBitmap(
            SIZE as i32,
            SIZE as i32,
            1,
            1,
            and_mask.as_ptr() as *const c_void,
        );
        if hbm_color.is_null() || hbm_mask.is_null() {
            if !hbm_color.is_null() {
                DeleteObject(hbm_color);
            }
            if !hbm_mask.is_null() {
                DeleteObject(hbm_mask);
            }
            return false;
        }

        let icon_info = ICONINFO {
            fIcon: 0, // FALSE -> cursor with hotspot
            xHotspot: 16,
            yHotspot: 16,
            hbmMask: hbm_mask,
            hbmColor: hbm_color,
        };
        let template_cursor = CreateIconIndirect(&icon_info);
        DeleteObject(hbm_color);
        DeleteObject(hbm_mask);

        if template_cursor.is_null() {
            return false;
        }

        let targets = [
            OCR_NORMAL,
            OCR_IBEAM,
            OCR_WAIT,
            OCR_HAND,
            OCR_APPSTARTING,
            OCR_SIZEALL,
        ];

        let mut applied = 0;
        for id in targets {
            // SetSystemCursor consumes/destroys the handle it receives, so clone per cursor slot.
            let cloned = CopyIcon(template_cursor);
            if !cloned.is_null() && SetSystemCursor(cloned, id) != 0 {
                applied += 1;
                REPLACED.store(true, Ordering::Release);
            }
        }
        DestroyIcon(template_cursor);
        applied == targets.len()
    }
}

/// Polls the OS cursor handle at a gentle cadence (~12 Hz) to detect semantic intents
/// (hand link, text I-beam, wait spinner, grab/move) across every desktop application.
pub struct OsCursorPoller {
    last_poll: Option<Instant>,
    cached_intent: CursorIntent,
    #[cfg(target_os = "windows")]
    handles_dirty: bool,
    #[cfg(target_os = "windows")]
    h_hand: isize,
    #[cfg(target_os = "windows")]
    h_ibeam: isize,
    #[cfg(target_os = "windows")]
    h_wait: isize,
    #[cfg(target_os = "windows")]
    h_appstarting: isize,
    #[cfg(target_os = "windows")]
    h_sizeall: isize,
}

impl Default for OsCursorPoller {
    fn default() -> Self {
        Self {
            last_poll: None,
            cached_intent: CursorIntent::Default,
            #[cfg(target_os = "windows")]
            handles_dirty: true,
            #[cfg(target_os = "windows")]
            h_hand: 0,
            #[cfg(target_os = "windows")]
            h_ibeam: 0,
            #[cfg(target_os = "windows")]
            h_wait: 0,
            #[cfg(target_os = "windows")]
            h_appstarting: 0,
            #[cfg(target_os = "windows")]
            h_sizeall: 0,
        }
    }
}

impl OsCursorPoller {
    const POLL_INTERVAL: Duration = Duration::from_millis(85);

    pub fn invalidate(&mut self) {
        #[cfg(target_os = "windows")]
        {
            self.handles_dirty = true;
        }
    }

    pub fn poll(&mut self, now: Instant) -> CursorIntent {
        if let Some(last) = self.last_poll {
            if now.duration_since(last) < Self::POLL_INTERVAL {
                return self.cached_intent;
            }
        }
        self.last_poll = Some(now);

        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::Foundation::POINT;
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetCursorInfo, LoadCursorW, CURSORINFO, CURSOR_SHOWING, IDC_APPSTARTING, IDC_HAND,
                IDC_IBEAM, IDC_SIZEALL, IDC_WAIT,
            };

            unsafe {
                if self.handles_dirty {
                    self.h_hand = LoadCursorW(std::ptr::null_mut(), IDC_HAND) as isize;
                    self.h_ibeam = LoadCursorW(std::ptr::null_mut(), IDC_IBEAM) as isize;
                    self.h_wait = LoadCursorW(std::ptr::null_mut(), IDC_WAIT) as isize;
                    self.h_appstarting =
                        LoadCursorW(std::ptr::null_mut(), IDC_APPSTARTING) as isize;
                    self.h_sizeall = LoadCursorW(std::ptr::null_mut(), IDC_SIZEALL) as isize;
                    self.handles_dirty = false;
                }

                let mut info = CURSORINFO {
                    cbSize: std::mem::size_of::<CURSORINFO>() as u32,
                    flags: 0,
                    hCursor: std::ptr::null_mut(),
                    ptScreenPos: POINT { x: 0, y: 0 },
                };

                if GetCursorInfo(&mut info) != 0 && (info.flags & CURSOR_SHOWING) != 0 {
                    let cur = info.hCursor as isize;
                    self.cached_intent = if cur != 0 && cur == self.h_hand {
                        CursorIntent::Pointer
                    } else if cur != 0 && cur == self.h_ibeam {
                        CursorIntent::Text
                    } else if cur != 0 && (cur == self.h_wait || cur == self.h_appstarting) {
                        CursorIntent::Wait
                    } else if cur != 0 && cur == self.h_sizeall {
                        CursorIntent::Grab
                    } else {
                        CursorIntent::Default
                    };
                }
            }
        }

        self.cached_intent
    }
}

/// rdev reports physical desktop coordinates on Windows. Do not rescale display
/// origins or clamp the overlay: both displace the hotspot at monitor boundaries.
pub fn overlay_position(
    x: f64,
    y: f64,
    size: winit::dpi::PhysicalSize<u32>,
    scale: f64,
) -> PhysicalPosition<i32> {
    PhysicalPosition::new(
        (x * scale).round() as i32 - (size.width / 2) as i32,
        (y * scale).round() as i32 - (size.height / 2) as i32,
    )
}

pub fn input_scale(window: &Window) -> f64 {
    if cfg!(target_os = "macos") {
        window.scale_factor()
    } else {
        1.0
    }
}

/// Applies OS-level click-through and non-activating overlay flags.
pub fn configure_click_through(window: &Window) -> bool {
    if window.set_cursor_hittest(false).is_err() {
        return false;
    }
    window.set_window_level(winit::window::WindowLevel::AlwaysOnTop);

    #[cfg(target_os = "windows")]
    {
        use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
        if let Ok(handle) = window.window_handle() {
            if let RawWindowHandle::Win32(win32) = handle.as_raw() {
                unsafe {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_APPWINDOW,
                        WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
                    };
                    let hwnd = win32.hwnd.get() as windows_sys::Win32::Foundation::HWND;
                    let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                    let flags =
                        (WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)
                            as isize;
                    let mask = WS_EX_APPWINDOW as isize;
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, (ex_style & !mask) | flags);
                    return GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & (flags | mask) == flags;
                }
            }
        }
    }
    !cfg!(windows)
}

pub fn show_overlay(window: &Window) -> bool {
    window.set_visible(true);
    // Showing a winit window recomputes Windows extended styles. Apply the
    // non-activating tool window bits after that transition as well.
    #[cfg(windows)]
    return configure_click_through(window);
    #[cfg(not(windows))]
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    #[ignore = "Only on a disposable GitHub-hosted Windows runner. Changes the VM's system cursors."]
    fn hosted_cursor_round_trip() {
        use windows_sys::Win32::Graphics::Gdi::DeleteObject;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetIconInfo, LoadCursorW, ICONINFO, IDC_ARROW,
        };
        assert_eq!(
            std::env::var("RUNNER_ENVIRONMENT").as_deref(),
            Ok("github-hosted")
        );
        assert_eq!(std::env::var("GITHUB_ACTIONS").as_deref(), Ok("true"));
        assert_eq!(
            std::env::var("GECKO_TEST_DISPOSABLE_VM").as_deref(),
            Ok("1")
        );
        fn hotspot() -> (u32, u32) {
            // The shared cursor handle can stay the same when its contents change.
            // GetIconInfo returns caller-owned copies of the bitmaps.
            unsafe {
                let arrow = LoadCursorW(std::ptr::null_mut(), IDC_ARROW);
                assert!(!arrow.is_null());
                let mut info: ICONINFO = std::mem::zeroed();
                assert_ne!(GetIconInfo(arrow, &mut info), 0);
                DeleteObject(info.hbmMask);
                if !info.hbmColor.is_null() {
                    DeleteObject(info.hbmColor);
                }
                (info.xHotspot, info.yHotspot)
            }
        }
        let original = hotspot();
        let mut guard = SystemCursorGuard::default();
        assert!(guard.set_enabled(false));
        assert_eq!(hotspot(), original);
        assert!(
            guard.set_enabled(true),
            "Failed to apply system pointer set"
        );
        let replaced = hotspot();
        guard.restore();
        let restored = hotspot();
        eprintln!("Windows cursor hotspots: {original:?} -> {replaced:?} -> {restored:?}");
        assert_eq!(replaced, (16, 16));
        assert_ne!(replaced, original);
        assert_eq!(restored, original);
        assert!(!REPLACED.load(Ordering::Acquire));
    }

    #[test]
    fn handles_negative_screen_origins_and_retina_points() {
        let size = winit::dpi::PhysicalSize::new(192, 192);
        assert_eq!(
            overlay_position(-1900., 10., size, 1.),
            PhysicalPosition::new(-1996, -86)
        );
        assert_eq!(
            overlay_position(140., 90., size, 2.),
            PhysicalPosition::new(184, 84)
        );
    }
}
