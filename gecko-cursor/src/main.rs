#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod gpu;
mod input;
mod params;
mod platform;
mod presenter;
mod runtime;
mod sprite_sheet;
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

use crate::gpu::Gpu;
use crate::params::RimStyle;
use crate::platform::{
    configure_click_through, restore_system_cursors_safe, OsCursorPoller, SystemCursorGuard,
};
use crate::runtime::{MouseInputEvent, Pet, View};
use crate::sprite_sheet::SpriteSheet;
use crate::tray::{GeckoTray, TrayAction, TrayIds};

#[derive(Debug, Clone, Copy)]
enum AppWake {
    MouseInput,
    ListenerFailed,
    TrayAction(TrayAction),
}

// Leave room for the tail, shadow and floating reactions at all DPIs.
fn window_size(pet_size: u32) -> LogicalSize<u32> {
    let extent = (pet_size * 5).div_ceil(8) * 2;
    LogicalSize::new(extent, extent)
}

struct GeckoApp {
    // The offscreen GL context must be destroyed before its native window.
    gpu: Option<Gpu>,
    window: Option<Rc<Window>>,
    surface: Option<Presenter>,
    pixmap: Option<Pixmap>,
    tray: GeckoTray,
    input: Arc<Mutex<InputQueue>>,
    pet: Pet,
    cursor_mode: bool,
    frame_ms: u64,
    cursor_guard: SystemCursorGuard,
    cursor_poller: OsCursorPoller,
    rim_style: RimStyle,
    sprite_sheet: Option<SpriteSheet>,
    use_sprite_sheet: bool,
    visible: bool,
    logical_size: u32,
    last_frame: Instant,
    next_wakeup: Instant,
}

impl GeckoApp {
    fn new(input: Arc<Mutex<InputQueue>>, proxy: EventLoopProxy<AppWake>) -> Self {
        let sprite_dir = sprite_directory();
        let pet = Pet::new().expect("Load bundled Gecko Cursor renderer");
        if let Some(code) = adoption_from_startup() {
            let _ = pet.adopt(&code);
        }
        let sprite_sheet = SpriteSheet::try_load(&sprite_dir);
        let tray = GeckoTray::new(
            sprite_sheet.is_some(),
            &pet.morphs().expect("Load shared morphs"),
        )
        .expect("Cannot create the tray exit control");
        spawn_tray_wake_listener(tray.ids(), proxy);
        let now = Instant::now();

        Self {
            gpu: None,
            window: None,
            surface: None,
            pixmap: None,
            tray,
            input,
            pet,
            cursor_mode: true,
            frame_ms: 16,
            cursor_guard: SystemCursorGuard::default(),
            cursor_poller: OsCursorPoller::default(),
            rim_style: RimStyle::Soft,
            sprite_sheet,
            use_sprite_sheet: false,
            visible: true,
            logical_size: 128,
            last_frame: now,
            next_wakeup: now,
        }
    }

    fn sync_tray_tooltip(&self) {
        self.tray.update_tooltip(
            &self.pet.title().unwrap_or_default(),
            if self.cursor_mode {
                "守宫光标"
            } else {
                "伴随模式"
            },
            self.rim_style.display_name(),
        );
    }

    fn process_inputs(&mut self) -> Result<(), String> {
        // Do not hold the OS hook queue lock while running animation code.
        let events: Vec<_> = self.input.lock().unwrap().drain().collect();
        for (event, at) in events {
            self.pet.input(event, at)?;
        }
        // A freshly opened or unhidden pet must also appear for a stationary
        // mouse. This reads only the current position, never moves the pointer.
        #[cfg(windows)]
        if !self.pet.positioned() {
            use windows_sys::Win32::{Foundation::POINT, UI::WindowsAndMessaging::GetCursorPos};
            let mut point = POINT { x: 0, y: 0 };
            if unsafe { GetCursorPos(&mut point) } != 0 {
                self.pet.input(
                    MouseInputEvent::Move {
                        x: point.x as f64,
                        y: point.y as f64,
                    },
                    Instant::now(),
                )?;
            }
        }
        Ok(())
    }

    fn apply_tray_action(&mut self, action: TrayAction, event_loop: &ActiveEventLoop) {
        self.next_wakeup = Instant::now();
        match action {
            TrayAction::ToggleCursorMode => {
                self.cursor_mode = !self.cursor_mode;
                self.cursor_guard.restore();
                self.cursor_poller.invalidate();
                self.sync_tray_tooltip();
            }
            TrayAction::ToggleVisible if self.window.is_none() => {
                self.visible = true;
                self.resumed(event_loop);
            }
            TrayAction::ToggleVisible => {
                self.visible = !self.visible;
                self.input.lock().unwrap().set_hidden(!self.visible);
                self.pet.reset();
                self.cursor_guard.restore();
                self.cursor_poller.invalidate();
                if let Some(w) = &self.window {
                    w.set_visible(false);
                    if self.visible {
                        let now = Instant::now();
                        self.last_frame = now;
                        self.next_wakeup = now;
                    }
                }
            }
            TrayAction::CycleMorph | TrayAction::SelectMorph(_) | TrayAction::React(_) => {
                // Consume the click that selected the menu item before playing the requested action.
                let result = self.process_inputs().and_then(|()| match action {
                    TrayAction::SelectMorph(index) => self.pet.select(index),
                    TrayAction::React(name) => self.pet.action(name),
                    _ => self.pet.cycle(),
                });
                if result.is_err() {
                    self.cursor_guard.restore();
                    event_loop.exit();
                    return;
                }
                self.use_sprite_sheet = false;
                self.sync_tray_tooltip();
            }
            TrayAction::CycleRimStyle => {
                self.rim_style = self.rim_style.next();
                self.sync_tray_tooltip();
            }
            TrayAction::SetSize(new_size) => {
                self.logical_size = new_size;
                if let Some(w) = &self.window {
                    let _ = w.request_inner_size(window_size(new_size));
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

        let ratio = platform::input_scale(window);
        let diameter = self.logical_size as f64 * window.scale_factor();
        let view = View {
            width: size.width,
            height: size.height,
            size: diameter / ratio,
            pixel_ratio: ratio,
            cursor: self.cursor_mode,
            intent: self.cursor_poller.poll(Instant::now()),
            rim: self.rim_style,
        };
        let frame = match self.pet.frame(dt as f64, view) {
            Ok(f) => f,
            Err(err) => {
                eprintln!("Gecko Cursor frame: {err}");
                return false;
            }
        };
        self.frame_ms = 1000 / frame.fps.clamp(1, 60) as u64;
        let mut sprite = false;
        if self.use_sprite_sheet {
            if let Some(sheet) = self.sprite_sheet.as_ref() {
                pixmap.fill(tiny_skia::Color::TRANSPARENT);
                sprite = sheet.draw(
                    pixmap,
                    &frame.behavior,
                    frame.elapsed,
                    frame.rotation,
                    diameter as f32,
                );
            }
        }
        if !sprite {
            if let Err(err) = paint_frame(&mut self.gpu, &frame, pixmap) {
                eprintln!("Gecko Cursor paint: {err}");
                return false;
            }
        }
        let pos = platform::overlay_position(frame.x, frame.y, size, platform::input_scale(window));
        if !surface.present(window, pos, pixmap, frame.opacity) {
            return false;
        }
        if window.is_visible() == Some(false) {
            return platform::show_overlay(window);
        }
        true
    }
}

// Fail closed: neither show a replacement pet nor take over the system
// pointer unless a complete 3D frame was actually rendered and presented.
fn paint_frame(
    gpu: &mut Option<Gpu>,
    frame: &runtime::Frame,
    pixmap: &mut Pixmap,
) -> Result<(), String> {
    let Some(device) = gpu else {
        pixmap.fill(tiny_skia::Color::TRANSPARENT);
        return Err("3D unavailable".into());
    };
    if let Err(e) = device.render(pixmap, &frame.uniforms) {
        pixmap.fill(tiny_skia::Color::TRANSPARENT);
        return Err(e);
    }
    Ok(())
}

impl ApplicationHandler<AppWake> for GeckoApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }

        let attrs = Window::default_attributes()
            .with_title("Gecko Cursor")
            .with_inner_size(window_size(self.logical_size))
            .with_visible(false)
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
        self.gpu = match self.pet.shaders().and_then(|src| Gpu::new(&window, src)) {
            Ok(device) => Some(device),
            Err(e) => {
                eprintln!("Gecko Cursor 3D unavailable: {e}");
                self.cursor_guard.restore();
                self.input.lock().unwrap().set_hidden(true);
                self.tray
                    .update_tooltip("3D 暂不可用", "保留系统鼠标", "点「显示守宫」重试");
                return;
            }
        };
        self.window = Some(window);
        self.surface = Some(surface);
        self.input.lock().unwrap().set_hidden(!self.visible);
        self.sync_tray_tooltip();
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
        self.pet.reset();
        self.input.lock().unwrap().set_hidden(true);
        self.gpu = None;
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
            if self.process_inputs().is_err() {
                self.cursor_guard.restore();
                event_loop.exit();
                return;
            }
            if !self.pet.positioned() {
                event_loop.set_control_flow(ControlFlow::Wait);
                return;
            }
            let dt = now
                .saturating_duration_since(self.last_frame)
                .as_secs_f32()
                .clamp(0.001, 0.25);
            self.last_frame = now;
            if !self.render_frame(dt) {
                self.cursor_guard.restore();
                if let Some(window) = &self.window {
                    window.set_visible(false);
                }
                self.input.lock().unwrap().set_hidden(true);
                self.surface = None;
                self.gpu = None;
                self.window = None;
                self.tray
                    .update_tooltip("3D 暂不可用", "保留系统鼠标", "点「显示守宫」重试");
                event_loop.set_control_flow(ControlFlow::Wait);
                return;
            }
            // Never replace system cursors before a working tray, listener and first presentation.
            self.cursor_guard.set_enabled(self.cursor_mode);
            self.next_wakeup = now + Duration::from_millis(self.frame_ms);
        }
        event_loop.set_control_flow(ControlFlow::WaitUntil(self.next_wakeup));
    }
}

fn adoption_from_startup() -> Option<String> {
    if let Some(code) = std::env::args().skip_while(|arg| arg != "--adopt").nth(1) {
        return (code.len() <= 64).then_some(code);
    }
    let file = std::env::current_exe().ok()?.with_file_name("adoption.txt");
    let meta = std::fs::metadata(&file).ok()?;
    if !meta.is_file() || meta.len() > 64 {
        return None;
    }
    let data = std::fs::read_to_string(file).ok()?;
    Some(data.trim_start_matches('\u{feff}').trim().to_owned())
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
    let keep_arrow =
        std::env::current_exe().is_ok_and(|p| p.with_file_name("follow.txt").is_file());
    if std::env::args_os().any(|arg| arg == "--follow") || keep_arrow {
        app.cursor_mode = false;
    }
    app.sync_tray_tooltip();
    let _ = event_loop.run_app(&mut app);
    // Final explicit restore on normal loop exit.
    restore_system_cursors_safe();
}
