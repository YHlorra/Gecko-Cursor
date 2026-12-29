#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod input;
mod kinematics;
mod morphs;
mod params;
mod platform;
mod presenter;
mod renderer;
mod sprite_sheet;
mod state;
mod tray;
#[cfg(test)]
mod verification;

use std::path::PathBuf;
use std::rc::Rc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use input::InputQueue;
use presenter::Presenter;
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
    configure_click_through, restore_system_cursors_safe, OsCursorPoller, SystemCursorGuard,
};
use crate::renderer::render_tangerine_gecko;
use crate::sprite_sheet::SpriteSheet;
use crate::state::{CursorMode, GeckoBrain, MouseInputEvent};
use crate::tray::{GeckoTray, TrayAction, TrayIds};

#[derive(Debug, Clone, Copy)]
enum AppWake {
    MouseInput,
    ListenerFailed,
    TrayAction(TrayAction),
}

struct GeckoApp {
    window: Option<Rc<Window>>,
    surface: Option<Presenter>,
    pixmap: Option<Pixmap>,
    tray: GeckoTray,
    input: Arc<Mutex<InputQueue>>,
    brain: GeckoBrain,
    rig: GeckoMotionRig,
    cursor_guard: SystemCursorGuard,
    cursor_poller: OsCursorPoller,
    morph: MorphId,
    seed: u16,
    rim_style: RimStyle,
    sprite_sheet: Option<SpriteSheet>,
    use_sprite_sheet: bool,
    visible: bool,
    positioned: bool,
    logical_size: u32,
    last_frame: Instant,
    next_wakeup: Instant,
}

impl GeckoApp {
    fn new(input: Arc<Mutex<InputQueue>>, proxy: EventLoopProxy<AppWake>) -> Self {
        let sprite_dir = sprite_directory();
        let (morph, seed) = adoption_from_startup().unwrap_or((MorphId::Tangerine, 1024));
        let sprite_sheet = SpriteSheet::try_load(&sprite_dir);
        let use_sprite_sheet = sprite_sheet.is_some();
        let tray = GeckoTray::new(use_sprite_sheet).expect("Cannot create the tray exit control");
        spawn_tray_wake_listener(tray.ids(), proxy);
        let now = Instant::now();

        Self {
            window: None,
            surface: None,
            pixmap: None,
            tray,
            input,
            brain: GeckoBrain::new(400.0, 300.0),
            rig: GeckoMotionRig::default(),
            cursor_guard: SystemCursorGuard::default(),
            cursor_poller: OsCursorPoller::default(),
            morph,
            seed,
            rim_style: RimStyle::Soft,
            sprite_sheet,
            use_sprite_sheet,
            visible: true,
            positioned: false,
            logical_size: 128,
            last_frame: now,
            next_wakeup: now,
        }
    }

    fn sync_tray_tooltip(&self) {
        self.tray.update_tooltip(
            self.morph.display_name(),
            if self.brain.cursor_mode == CursorMode::Cursor {
                "守宫光标"
            } else {
                "伴随模式"
            },
            self.rim_style.display_name(),
            &morphs::adoption_code(self.morph, self.seed),
        );
    }

    fn process_inputs(&mut self) {
        let mut queue = self.input.lock().unwrap();
        for (event, at) in queue.drain() {
            if matches!(event, MouseInputEvent::Move { .. }) && !self.positioned {
                self.brain.handle_input(event, at);
                self.brain.snap_to_hotspot();
                self.positioned = true;
            } else {
                self.brain.handle_input(event, at);
            }
        }
    }

    fn apply_tray_action(&mut self, action: TrayAction, event_loop: &ActiveEventLoop) {
        self.next_wakeup = Instant::now();
        match action {
            TrayAction::ToggleCursorMode => {
                self.brain.cursor_mode = match self.brain.cursor_mode {
                    CursorMode::Cursor => CursorMode::Follow,
                    CursorMode::Follow => CursorMode::Cursor,
                };
                self.brain.snap_to_hotspot();
                self.cursor_guard.restore();
                self.cursor_poller.invalidate();
                self.sync_tray_tooltip();
            }
            TrayAction::ToggleVisible => {
                self.visible = !self.visible;
                self.input.lock().unwrap().set_hidden(!self.visible);
                self.brain.release_inputs();
                self.positioned = false;
                self.cursor_guard.restore();
                self.cursor_poller.invalidate();
                if let Some(w) = &self.window {
                    w.set_visible(self.visible);
                    if self.visible {
                        let now = Instant::now();
                        self.last_frame = now;
                        self.next_wakeup = now;
                    }
                }
            }
            TrayAction::CycleMorph => {
                self.morph = self.morph.next();
                self.sync_tray_tooltip();
            }
            TrayAction::CycleRimStyle => {
                self.rim_style = self.rim_style.next();
                self.sync_tray_tooltip();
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
                }
            }
            TrayAction::Quit => {
                self.cursor_guard.restore();
                event_loop.exit();
            }
        }
    }

    fn render_frame(&mut self, dt: f32) -> bool {
        let (Some(window), Some(surface)) = (self.window.as_ref(), self.surface.as_mut()) else {
            return false;
        };
        let size = window.inner_size();
        if size.width == 0 || size.height == 0 {
            return false;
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
            return false;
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
                self.seed,
            );
        }

        let pos = platform::overlay_position(
            self.brain.pet_x,
            self.brain.pet_y,
            size,
            platform::input_scale(window),
        );
        surface.present(window, pos, pixmap, self.brain.typing_opacity)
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
        if !configure_click_through(&window) {
            event_loop.exit();
            return;
        }
        let Some(surface) = Presenter::new(&window) else {
            event_loop.exit();
            return;
        };
        self.window = Some(window);
        self.surface = Some(surface);
        self.input.lock().unwrap().set_hidden(!self.visible);
        self.next_wakeup = Instant::now();
    }

    fn user_event(&mut self, event_loop: &ActiveEventLoop, event: AppWake) {
        match event {
            AppWake::TrayAction(action) => self.apply_tray_action(action, event_loop),
            AppWake::MouseInput if self.visible => {
                self.next_wakeup = self
                    .next_wakeup
                    .min(self.last_frame + Duration::from_millis(16));
            }
            AppWake::MouseInput => {}
            AppWake::ListenerFailed => {
                self.cursor_guard.restore();
                event_loop.exit();
            }
        }
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        match event {
            WindowEvent::CloseRequested => {
                self.cursor_guard.restore();
                event_loop.exit();
            }
            WindowEvent::ScaleFactorChanged { .. } | WindowEvent::Resized(_) => {
                self.next_wakeup = Instant::now();
            }
            WindowEvent::RedrawRequested if self.visible => {
                // Schedule a single state update even when the OS requests a repaint.
                self.next_wakeup = self
                    .next_wakeup
                    .min(self.last_frame + Duration::from_millis(16));
            }
            _ => {}
        }
    }

    fn suspended(&mut self, _: &ActiveEventLoop) {
        self.cursor_guard.restore();
        self.positioned = false;
        self.input.lock().unwrap().set_hidden(true);
        self.brain.release_inputs();
        self.surface = None;
        self.window = None;
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        if event_loop.exiting() || !self.visible || self.window.is_none() {
            event_loop.set_control_flow(ControlFlow::Wait);
            return;
        }
        let now = Instant::now();
        if now >= self.next_wakeup {
            self.process_inputs();
            let dt = now
                .saturating_duration_since(self.last_frame)
                .as_secs_f32()
                .clamp(0.001, 0.25);
            self.last_frame = now;
            if let Some(w) = &self.window {
                self.brain.pet_size_px = w.inner_size().width as f64 / platform::input_scale(w);
            }
            self.brain.set_cursor_intent(self.cursor_poller.poll(now));
            self.brain.update(dt);
            if !self.render_frame(dt) {
                self.cursor_guard.restore();
                event_loop.exit();
                return;
            }
            // Never replace system cursors before a working tray, listener and first presentation.
            self.cursor_guard
                .set_enabled(self.positioned && self.brain.cursor_mode == CursorMode::Cursor);
            let delay = self.brain.behavior.frame_interval_ms(false).unwrap_or(166);
            self.next_wakeup = now + Duration::from_millis(delay);
        }
        event_loop.set_control_flow(ControlFlow::WaitUntil(self.next_wakeup));
    }
}

fn adoption_from_startup() -> Option<(MorphId, u16)> {
    if let Some(code) = std::env::args().skip_while(|arg| arg != "--adopt").nth(1) {
        return morphs::adoption(&code);
    }
    let file = std::env::current_exe().ok()?.with_file_name("adoption.txt");
    let meta = std::fs::metadata(&file).ok()?;
    if !meta.is_file() || meta.len() > 64 {
        return None;
    }
    let data = std::fs::read_to_string(file).ok()?;
    morphs::adoption(data.trim_start_matches('\u{feff}'))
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
fn spawn_global_input_listener(proxy: EventLoopProxy<AppWake>) -> Arc<Mutex<InputQueue>> {
    let queue = Arc::new(Mutex::new(InputQueue::default()));
    let input = Arc::clone(&queue);
    let failure = proxy.clone();
    thread::spawn(move || {
        let mut ctrl_down = false;
        let mut shift_down = false;
        let mut toggle_down = false;
        let push = move |msg| {
            let wake = input.lock().unwrap().push(msg, Instant::now());
            if wake {
                let _ = proxy.send_event(AppWake::MouseInput);
            }
        };
        let proxy = failure.clone();

        let res = rdev::listen(move |event| {
            match event.event_type {
                rdev::EventType::KeyPress(key) => {
                    match key {
                        rdev::Key::ControlLeft | rdev::Key::ControlRight => ctrl_down = true,
                        rdev::Key::ShiftLeft | rdev::Key::ShiftRight => shift_down = true,
                        rdev::Key::KeyG if ctrl_down && shift_down => {
                            if toggle_down {
                                return;
                            }
                            toggle_down = true;
                            let _ =
                                proxy.send_event(AppWake::TrayAction(TrayAction::ToggleCursorMode));
                            return;
                        }
                        _ => {}
                    }
                    if !ctrl_down {
                        let is_backspace = matches!(key, rdev::Key::Backspace | rdev::Key::Delete);
                        push(MouseInputEvent::KeyPress { is_backspace });
                    }
                    return;
                }
                rdev::EventType::KeyRelease(key) => {
                    match key {
                        rdev::Key::ControlLeft | rdev::Key::ControlRight => ctrl_down = false,
                        rdev::Key::KeyG => toggle_down = false,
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
                push(msg);
            }
        });

        let _ = failure.send_event(AppWake::ListenerFailed);
        if let Err(err) = res {
            eprintln!(
                "[gecko-cursor] Global input hook unavailable ({err:?}). On macOS, enable Accessibility / Input Monitoring in System Settings."
            );
        }
    });
    queue
}

fn main() {
    // A hard kill bypasses panic hooks and destructors. Offer an explicit recovery command.
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--restore-cursor")) {
        platform::restore_cursor_scheme();
        return;
    }
    #[cfg(windows)]
    let Some(_instance) = platform::single_instance() else {
        return;
    };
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
    if std::env::args_os().any(|arg| arg == "--follow") {
        app.brain.cursor_mode = CursorMode::Follow;
    }
    app.sync_tray_tooltip();
    let _ = event_loop.run_app(&mut app);
    // Final explicit restore on normal loop exit.
    restore_system_cursors_safe();
}
