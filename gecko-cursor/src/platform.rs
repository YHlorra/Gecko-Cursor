use std::time::{Duration, Instant};

use winit::dpi::PhysicalPosition;
use winit::window::Window;

/// High-level OS cursor intent detected from the active system cursor shape.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CursorIntent {
    Default,
    Pointer,
    Text,
    Wait,
    Grab,
}

/// Restores default OS system cursors unconditionally (safe to call from panic hooks & Drop).
pub fn restore_system_cursors_safe() {
    #[cfg(target_os = "windows")]
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_SETCURSORS};
        let _ = SystemParametersInfoW(SPI_SETCURSORS, 0, std::ptr::null_mut(), 0);
    }
}

/// RAII guard for safe OS system cursor replacement.
/// On Windows, replaces standard system cursors with a subtle 3px amber pinpoint dot so the gecko's
/// snout acts as the cursor directly, and ALWAYS restores native cursors on disable, exit, or panic.
pub struct SystemCursorGuard {
    replaced: bool,
}

impl Default for SystemCursorGuard {
    fn default() -> Self {
        Self { replaced: false }
    }
}

impl SystemCursorGuard {
    pub fn set_enabled(&mut self, enable: bool) {
        if enable == self.replaced {
            return;
        }
        if enable {
            #[cfg(target_os = "windows")]
            {
                if apply_windows_pinpoint_cursors() {
                    self.replaced = true;
                }
            }
            #[cfg(not(target_os = "windows"))]
            {
                // macOS & Linux keep the native OS arrow visible for OS security compliance
                self.replaced = false;
            }
        } else {
            self.restore();
        }
    }

    pub fn restore(&mut self) {
        if self.replaced {
            restore_system_cursors_safe();
            self.replaced = false;
        }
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
    let mut bgra = vec![0u8; SIZE * SIZE * 4];
    let mut and_mask = vec![0xFFu8; (SIZE / 8) * SIZE];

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
                DeleteObject(hbm_color as *mut c_void);
            }
            if !hbm_mask.is_null() {
                DeleteObject(hbm_mask as *mut c_void);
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
        DeleteObject(hbm_color as *mut c_void);
        DeleteObject(hbm_mask as *mut c_void);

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

        let mut applied_any = false;
        for id in targets {
            // SetSystemCursor consumes/destroys the handle it receives, so clone per cursor slot.
            let cloned = CopyIcon(template_cursor);
            if !cloned.is_null() && SetSystemCursor(cloned, id) != 0 {
                applied_any = true;
            }
        }
        DestroyIcon(template_cursor);
        applied_any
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

#[derive(Debug, Clone, Copy)]
struct CachedMonitor {
    phys_x: i32,
    phys_y: i32,
    phys_w: u32,
    phys_h: u32,
    scale: f64,
    logical_x: f64,
    logical_y: f64,
    logical_w: f64,
    logical_h: f64,
}

/// Caches OS monitor geometry so we never re-enumerate Win32/Cocoa displays at 60Hz.
/// Automatically refreshes on `invalidate()` (e.g. `ScaleFactorChanged`) or lazily every 5 seconds.
pub struct MonitorCache {
    monitors: Vec<CachedMonitor>,
    last_refresh: Option<Instant>,
}

impl Default for MonitorCache {
    fn default() -> Self {
        Self {
            monitors: Vec::new(),
            last_refresh: None,
        }
    }
}

impl MonitorCache {
    const REFRESH_INTERVAL: Duration = Duration::from_secs(5);

    pub fn invalidate(&mut self) {
        self.last_refresh = None;
    }

    fn ensure_fresh(&mut self, window: &Window) {
        let now = Instant::now();
        let stale = match self.last_refresh {
            None => true,
            Some(ts) => now.duration_since(ts) >= Self::REFRESH_INTERVAL,
        };
        if !stale && !self.monitors.is_empty() {
            return;
        }

        self.monitors.clear();
        for m in window.available_monitors() {
            let pos = m.position();
            let size = m.size();
            let scale = m.scale_factor().max(0.5);
            self.monitors.push(CachedMonitor {
                phys_x: pos.x,
                phys_y: pos.y,
                phys_w: size.width,
                phys_h: size.height,
                scale,
                logical_x: pos.x as f64 / scale,
                logical_y: pos.y as f64 / scale,
                logical_w: size.width as f64 / scale,
                logical_h: size.height as f64 / scale,
            });
        }
        self.last_refresh = Some(now);
    }

    /// Multi-monitor & per-monitor HiDPI safe window positioning using cached monitor rects.
    pub fn position_overlay_for_cursor(
        &mut self,
        window: &Window,
        pet_logical_x: f64,
        pet_logical_y: f64,
        logical_size: u32,
    ) {
        self.ensure_fresh(window);

        let active_monitor = self.monitors.iter().find(|m| {
            pet_logical_x >= m.logical_x
                && pet_logical_x <= m.logical_x + m.logical_w
                && pet_logical_y >= m.logical_y
                && pet_logical_y <= m.logical_y + m.logical_h
        });

        let scale = active_monitor
            .map(|m| m.scale)
            .unwrap_or_else(|| window.scale_factor());

        let phys_size = (logical_size as f64 * scale).round() as i32;
        let mut phys_x = (pet_logical_x * scale).round() as i32 - phys_size / 2;
        let mut phys_y = (pet_logical_y * scale).round() as i32 - phys_size / 2;

        if let Some(mon) = active_monitor {
            let min_x = mon.phys_x;
            let min_y = mon.phys_y;
            let max_x = mon.phys_x + (mon.phys_w as i32) - phys_size;
            let max_y = mon.phys_y + (mon.phys_h as i32) - phys_size;
            phys_x = phys_x.clamp(min_x, max_x.max(min_x));
            phys_y = phys_y.clamp(min_y, max_y.max(min_y));
        }

        window.set_outer_position(PhysicalPosition::new(phys_x, phys_y));
    }
}

/// Applies OS-level click-through and non-activating overlay flags.
pub fn configure_click_through(window: &Window) {
    let _ = window.set_cursor_hittest(false);
    window.set_window_level(winit::window::WindowLevel::AlwaysOnTop);

    #[cfg(target_os = "windows")]
    {
        use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
        if let Ok(handle) = window.window_handle() {
            if let RawWindowHandle::Win32(win32) = handle.as_raw() {
                unsafe {
                    use windows_sys::Win32::UI::WindowsAndMessaging::{
                        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_LAYERED,
                        WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
                    };
                    let hwnd = win32.hwnd.get() as windows_sys::Win32::Foundation::HWND;
                    let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                    let flags = (WS_EX_LAYERED
                        | WS_EX_TRANSPARENT
                        | WS_EX_TOOLWINDOW
                        | WS_EX_NOACTIVATE) as isize;
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | flags);
                }
            }
        }
    }
}
