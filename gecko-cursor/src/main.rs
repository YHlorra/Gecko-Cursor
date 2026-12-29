#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod kinematics;
mod morphs;
mod params;
mod platform;
mod renderer;
mod sprite_sheet;
mod state;
mod tray;

use std::num::NonZeroU32;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

use softbuffer::{Context, Surface};
use tiny_skia::Pixmap;
use tray_icon::menu::MenuEvent;
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::WindowEvent;
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy};
use winit::window::{Window, WindowId};

use crate::kinematics::GeckoMotionRig;
use crate::morphs::MorphId;
use crate::params::RimStyle;
use crate::platform::{
    configure_click_through, restore_system_cursors_safe, MonitorCache, OsCursorPoller,
    SystemCursorGuard,
};
use crate::renderer::render_tangerine_gecko;
use crate::sprite_sheet::SpriteSheet;
use crate::state::{CursorMode, GeckoBrain, MouseInputEvent};
use crate::tray::{GeckoTray, TrayAction, TrayIds};

#[derive(Debug, Clone, Copy)]
enum AppWake {
    MouseInput,
    TrayAction(TrayAction),
}

struct GeckoApp {
    window: Option<Rc<Window>>,
    surface: Option<Surface<Rc<Window>, Rc<Window>>>,
    pixmap: Option<Pixmap>,
    tray: Option<GeckoTray>,
    input_rx: Receiver<MouseInputEvent>,
    brain: GeckoBrain,
    rig: GeckoMotionRig,
    monitors: MonitorCache,
    cursor_guard: SystemCursorGuard,
    cursor_poller: OsCursorPoller,
    morph: MorphId,
    rim_style: RimStyle,
    sprite_sheet: Option<SpriteSheet>,
    use_sprite_sheet: bool,
    visible: bool,
    logical_size: u32,
    last_frame: Instant,
    next_wakeup: Instant,
}

impl GeckoApp {
    fn new(input_rx: Receiver<MouseInputEvent>, proxy: EventLoopProxy<AppWake>) -> Self {
        let sprite_dir = sprite_directory();
        let sprite_sheet = SpriteSheet::try_load(&sprite_dir);
        let use_sprite_sheet = sprite_sheet.is_some();
        let tray = GeckoTray::new(use_sprite_sheet).ok();

        if let Some(t) = &tray {
            spawn_tray_wake_listener(t.ids(), proxy);
        }

        let now = Instant::now();
        let mut cursor_guard = SystemCursorGuard::default();
        // Start directly in Cursor=Gecko mode (Windows safely swaps arrow -> 3px amber dot).
        cursor_guard.set_enabled(true);

        Self {
            window: None,
            surface: None,
            pixmap: None,
            tray,
            input_rx,
            brain: GeckoBrain::new(400.0, 300.0),
            rig: GeckoMotionRig::default(),
            monitors: MonitorCache::default(),
            cursor_guard,
            cursor_poller: OsCursorPoller::default(),
            morph: MorphId::Tangerine,
            rim_style: RimStyle::Soft,
            sprite_sheet,
            use_sprite_sheet,
            visible: true,
            logical_size: 128,
            last_frame: now,
            next_wakeup: now,
        }
    }

    fn sync_cursor_replacement(&mut self) {
        let should_replace = self.visible && self.brain.cursor_mode == CursorMode::Cursor;
        self.cursor_guard.set_enabled(should_replace);
        self.cursor_poller.invalidate();
    }

    fn sync_tray_tooltip(&self) {
        if let Some(tray) = &self.tray {
            let mode_label = match self.brain.cursor_mode {
                CursorMode::Cursor => "守宫光标",
                CursorMode::Follow => "伴随模式",
            };
            tray.update_tooltip(
                self.morph.display_name(),
                mode_label,
                self.rim_style.display_name(),
            );
        }
    }

    fn process_inputs(&mut self) {
        let now = Instant::now();
        while let Ok(evt) = self.input_rx.try_recv() {
            if self.visible {
                self.brain.handle_input(evt, now);
            }
        }
    }

    fn apply_tray_action(&mut self, action: TrayAction, event_loop: &ActiveEventLoop) {
        match action {
            TrayAction::ToggleCursorMode => {
                self.brain.cursor_mode = match self.brain.cursor_mode {
                    CursorMode::Cursor => CursorMode::Follow,
                    CursorMode::Follow => CursorMode::Cursor,
                };
                self.brain.snap_to_hotspot();
                self.sync_cursor_replacement();
                self.sync_tray_tooltip();
                if let Some(w) = &self.window {
                    w.request_redraw();
                }
            }
            TrayAction::ToggleVisible => {
                self.visible = !self.visible;
                self.sync_cursor_replacement();
                if let Some(w) = &self.window {
                    w.set_visible(self.visible);
                    if self.visible {
                        let now = Instant::now();
                        self.last_frame = now;
                        self.next_wakeup = now;
                        w.request_redraw();
                    }
                }
            }
            TrayAction::CycleMorph => {
                self.morph = self.morph.next();
                self.sync_tray_tooltip();
                if let Some(w) = &self.window {
                    w.request_redraw();
                }
            }
            TrayAction::CycleRimStyle => {
                self.rim_style = self.rim_style.next();
                self.sync_tray_tooltip();
                if let Some(w) = &self.window {
                    w.request_redraw();
                }
            }
            TrayAction::SetSize(new_size) => {
                self.logical_size = new_size;
                self.brain.pet_size_px = new_size as f64;
                if let Some(w) = &self.window {
                    let _ = w.request_inner_size(LogicalSize::new(new_size, new_size));
                }
            }
            TrayAction::ToggleSpriteMode => {
                if self.sprite_sheet.is_none() {
                    self.sprite_sheet = SpriteSheet::try_load(&sprite_directory());
                }
                if self.sprite_sheet.is_some() {
                    self.use_sprite_sheet = !self.use_sprite_sheet;
                    if let Some(w) = &self.window {
                        w.request_redraw();
                    }
                }
            }
            TrayAction::Quit => {
                self.cursor_guard.restore();
                event_loop.exit();
            }
        }
    }

    fn render_frame(&mut self, dt: f32) {
        let (Some(window), Some(surface)) = (self.window.as_ref(), self.surface.as_mut()) else {
            return;
        };

        let size = window.inner_size();
        if size.width == 0 || size.height == 0 {
            return;
        }

        let needs_alloc = self
            .pixmap
            .as_ref()
            .map(|p| p.width() != size.width || p.height() != size.height)
            .unwrap_or(true);
        if needs_alloc {
            self.pixmap = Pixmap::new(size.width, size.height);
        }

        let Some(pixmap) = self.pixmap.as_mut() else {
            return;
        };

        let pose = self.rig.solve(&self.brain, dt);

        // External Sprite Sheet slot (pre-multiplied frame cache) with procedural fallback
        let drew_sprite = if self.use_sprite_sheet {
            if let Some(sheet) = &self.sprite_sheet {
                pixmap.fill(tiny_skia::Color::TRANSPARENT);
                sheet.draw(
                    pixmap,
                    self.brain.behavior,
                    self.brain.state_elapsed,
                    pose.global_rotation,
                )
            } else {
                false
            }
        } else {
            false
        };

        if !drew_sprite {
            render_tangerine_gecko(
                pixmap,
                &pose,
                self.brain.behavior,
                self.brain.total_time,
                self.morph,
                self.rim_style,
            );
        }

        let opacity = self.brain.typing_opacity.clamp(0.2, 1.0);
        if let (Some(w), Some(h)) = (NonZeroU32::new(size.width), NonZeroU32::new(size.height)) {
            let _ = surface.resize(w, h);
            if let Ok(mut buffer) = surface.buffer_mut() {
                // Convert tiny-skia premultiplied RGBA -> softbuffer ARGB u32 with typing auto-fade
                let src = pixmap.data();
                if opacity >= 0.99 {
                    for (dst_px, chunk) in buffer.iter_mut().zip(src.chunks_exact(4)) {
                        let r = chunk[0] as u32;
                        let g = chunk[1] as u32;
                        let b = chunk[2] as u32;
                        let a = chunk[3] as u32;
                        *dst_px = (a << 24) | (r << 16) | (g << 8) | b;
                    }
                } else {
                    for (dst_px, chunk) in buffer.iter_mut().zip(src.chunks_exact(4)) {
                        let r = (chunk[0] as f32 * opacity) as u32;
                        let g = (chunk[1] as f32 * opacity) as u32;
                        let b = (chunk[2] as f32 * opacity) as u32;
                        let a = (chunk[3] as f32 * opacity) as u32;
                        *dst_px = (a << 24) | (r << 16) | (g << 8) | b;
                    }
                }
                let _ = buffer.present();
            }
        }
    }
}

impl ApplicationHandler<AppWake> for GeckoApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }

        let attrs = Window::default_attributes()
            .with_title("Gecko Cursor")
            .with_inner_size(LogicalSize::new(self.logical_size, self.logical_size))
            .with_decorations(false)
            .with_transparent(true)
            .with_resizable(false)
            .with_active(false);

        let window = Rc::new(
            event_loop
                .create_window(attrs)
                .expect("Failed to create transparent overlay window"),
        );
        configure_click_through(&window);

        let context = Context::new(window.clone()).expect("Failed to create softbuffer context");
        let surface = Surface::new(&context, window.clone()).expect("Failed to create surface");

        self.window = Some(window);
        self.surface = Some(surface);
    }

    fn user_event(&mut self, event_loop: &ActiveEventLoop, event: AppWake) {
        match event {
            AppWake::TrayAction(action) => self.apply_tray_action(action, event_loop),
            AppWake::MouseInput => {
                // Handled in about_to_wait when visible
            }
        }
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        match event {
            WindowEvent::CloseRequested => {
                self.cursor_guard.restore();
                event_loop.exit();
            }
            WindowEvent::ScaleFactorChanged { .. } => {
                self.monitors.invalidate();
            }
            WindowEvent::RedrawRequested => {
                if self.visible {
                    self.render_frame(1.0 / 60.0);
                }
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        self.process_inputs();

        // TRUE 0-wakeup sleep when hidden: EventLoopProxy wakes instantly on tray click!
        if !self.visible {
            event_loop.set_control_flow(ControlFlow::Wait);
            return;
        }

        let now = Instant::now();

        // Adaptive frame pacing:
        // Hidden -> 0 Hz (ControlFlow::Wait), Sleep -> 6 FPS, Idle -> 20 FPS, Active -> 60 FPS
        let Some(interval_ms) = self.brain.behavior.frame_interval_ms(false) else {
            event_loop.set_control_flow(ControlFlow::Wait);
            return;
        };

        if now >= self.next_wakeup {
            let dt = now.duration_since(self.last_frame).as_secs_f32();
            self.last_frame = now;

            let intent = self.cursor_poller.poll(now);
            self.brain.set_cursor_intent(intent);
            self.brain.update(dt);

            if let Some(window) = &self.window {
                self.monitors.position_overlay_for_cursor(
                    window,
                    self.brain.pet_x,
                    self.brain.pet_y,
                    self.logical_size,
                );
            }
            self.render_frame(dt);

            self.next_wakeup = now + Duration::from_millis(interval_ms);
        }

        event_loop.set_control_flow(ControlFlow::WaitUntil(self.next_wakeup));
    }
}

fn sprite_directory() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("sprites")))
        .filter(|p| p.exists())
        .unwrap_or_else(|| PathBuf::from("sprites"))
}

/// Blocks on OS tray menu events with zero polling overhead and wakes the event loop immediately.
fn spawn_tray_wake_listener(ids: TrayIds, proxy: EventLoopProxy<AppWake>) {
    thread::spawn(move || {
        let rx = MenuEvent::receiver();
        while let Ok(event) = rx.recv() {
            if let Some(action) = ids.resolve(&event) {
                if proxy.send_event(AppWake::TrayAction(action)).is_err() {
                    break;
                }
            }
        }
    });
}

/// Spawns a non-blocking global mouse & keyboard observer thread.
/// Listens for Ctrl+Shift+G to toggle OS cursor replacement at any time, plus keystrokes for typing rhythm.
fn spawn_global_input_listener(proxy: EventLoopProxy<AppWake>) -> Receiver<MouseInputEvent> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut ctrl_down = false;
        let mut shift_down = false;

        let res = rdev::listen(move |event| {
            match event.event_type {
                rdev::EventType::KeyPress(key) => {
                    match key {
                        rdev::Key::ControlLeft | rdev::Key::ControlRight => ctrl_down = true,
                        rdev::Key::ShiftLeft | rdev::Key::ShiftRight => shift_down = true,
                        rdev::Key::KeyG if ctrl_down && shift_down => {
                            let _ = proxy.send_event(AppWake::TrayAction(
                                TrayAction::ToggleCursorMode,
                            ));
                            return;
                        }
                        _ => {}
                    }
                    if !ctrl_down {
                        let is_backspace = matches!(key, rdev::Key::Backspace | rdev::Key::Delete);
                        let _ = tx.send(MouseInputEvent::KeyPress { is_backspace });
                        let _ = proxy.send_event(AppWake::MouseInput);
                    }
                    return;
                }
                rdev::EventType::KeyRelease(key) => {
                    match key {
                        rdev::Key::ControlLeft | rdev::Key::ControlRight => ctrl_down = false,
                        rdev::Key::ShiftLeft | rdev::Key::ShiftRight => shift_down = false,
                        _ => {}
                    }
                    return;
                }
                _ => {}
            }

            let mapped = match event.event_type {
                rdev::EventType::MouseMove { x, y } => Some(MouseInputEvent::Move { x, y }),
                rdev::EventType::ButtonPress(rdev::Button::Left) => Some(MouseInputEvent::LeftDown),
                rdev::EventType::ButtonRelease(rdev::Button::Left) => Some(MouseInputEvent::LeftUp),
                rdev::EventType::ButtonPress(rdev::Button::Right) => {
                    Some(MouseInputEvent::RightDown)
                }
                rdev::EventType::ButtonPress(rdev::Button::Middle) => {
                    Some(MouseInputEvent::MiddleDown)
                }
                rdev::EventType::ButtonRelease(rdev::Button::Middle) => {
                    Some(MouseInputEvent::MiddleUp)
                }
                rdev::EventType::Wheel { delta_y, .. } => Some(MouseInputEvent::Scroll {
                    delta_y: delta_y as f64,
                }),
                _ => None,
            };
            if let Some(msg) = mapped {
                let _ = tx.send(msg);
                let _ = proxy.send_event(AppWake::MouseInput);
            }
        });

        if let Err(err) = res {
            eprintln!(
                "[gecko-cursor] Global input hook unavailable ({err:?}). On macOS, enable Accessibility / Input Monitoring in System Settings."
            );
        }
    });
    rx
}

fn main() {
    // Guarantee OS system cursors are always restored even if the process panics.
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        restore_system_cursors_safe();
        default_hook(info);
    }));

    let event_loop = EventLoop::<AppWake>::with_user_event()
        .build()
        .expect("Failed to initialize event loop");
    let proxy = event_loop.create_proxy();
    let input_rx = spawn_global_input_listener(proxy.clone());
    let mut app = GeckoApp::new(input_rx, proxy);
    let _ = event_loop.run_app(&mut app);
    // Final explicit restore on normal loop exit.
    restore_system_cursors_safe();
}
