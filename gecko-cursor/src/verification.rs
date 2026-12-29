use super::*;
#[cfg(windows)]
use std::path::PathBuf;
use std::time::Instant;
#[cfg(windows)]
use tiny_skia::{PixmapPaint, Transform};

fn positioned() -> Pet {
    let mut pet = Pet::new().unwrap();
    pet.input(MouseInputEvent::Move { x: 384., y: 256. }, Instant::now())
        .unwrap();
    pet
}

#[test]
fn adoption_matches_the_web_contract() {
    let pet = positioned();
    for i in 1..=8 {
        let code = format!("{i}-7345");
        assert!(pet.adopt(&code).unwrap());
        assert!(pet.title().unwrap().starts_with(&code));
    }
    for code in ["9-1000", "0-1234", "1-0000", "1-+111", "1-1", "6-99999"] {
        assert!(!pet.adopt(code).unwrap());
    }
    assert!(pet.adopt("5-1024").unwrap());
    assert_eq!(pet.title().unwrap(), "5-1024 · 超级雪花");
    let mut names = std::collections::HashSet::new();
    for _ in 0..8 {
        assert!(names.insert(pet.title().unwrap()));
        pet.cycle().unwrap();
    }
    assert_eq!(pet.title().unwrap(), "5-1024 · 超级雪花");
    let choices = pet.morphs().unwrap();
    assert_eq!(choices.len(), 8);
    for (i, label) in choices.iter().enumerate() {
        pet.select(i).unwrap();
        assert!(pet.title().unwrap().ends_with(label));
    }
    for name in ["happy", "dizzy", "sleep"] {
        pet.action(name).unwrap();
        assert_eq!(pet.frame(0.016, View::test(128)).unwrap().behavior, name);
    }
}

#[test]
fn shared_motion_and_no_simplified_fallback() {
    let mut pet = positioned();
    let program = pet.shaders().unwrap();
    assert!(program.fragment.contains("mapHead3D"));
    let expected: usize = program.fields.iter().map(|f| f.length).sum();
    let mut pixmap = Pixmap::new(160, 160).unwrap();
    for i in 1..=8 {
        pet.adopt(&format!("{i}-7345")).unwrap();
        let frame = pet.frame(0.016, View::test(160)).unwrap();
        assert_eq!(frame.uniforms.len(), expected);
        assert!(frame.uniforms.iter().all(|v| v.is_finite()));
        pixmap.fill(tiny_skia::Color::WHITE);
        assert!(paint_frame(&mut None, &frame, &mut pixmap).is_err());
        assert!(pixmap.data().iter().all(|byte| *byte == 0));
    }
    for (event, behavior) in [
        (MouseInputEvent::RightDown, "head_tilt"),
        (MouseInputEvent::LeftDown, "paw_tap"),
        (MouseInputEvent::LeftUp, "paw_tap"),
        (MouseInputEvent::LeftDown, "tongue_lick"),
        (MouseInputEvent::MiddleDown, "crouch"),
        (MouseInputEvent::MiddleUp, "crouch"),
        (MouseInputEvent::Scroll { delta_y: 1. }, "climb_up"),
        (MouseInputEvent::Scroll { delta_y: -1. }, "climb_down"),
        (
            MouseInputEvent::KeyPress {
                is_backspace: false,
            },
            "typing",
        ),
    ] {
        pet.input(event, Instant::now()).unwrap();
        let frame = pet.frame(0.016, View::test(160)).unwrap();
        assert_eq!(frame.behavior, behavior);
        pixmap.fill(tiny_skia::Color::WHITE);
        assert!(paint_frame(&mut None, &frame, &mut pixmap).is_err());
        assert!(pixmap.data().iter().all(|byte| *byte == 0));
    }
}

#[cfg(windows)]
fn check_alpha(frame: &Pixmap) {
    assert!(frame.pixels().iter().any(|p| p.alpha() == 255));
    assert!(frame.pixels().iter().any(|p| (1..255).contains(&p.alpha())));
    assert_eq!(frame.pixel(0, 0).unwrap().alpha(), 0);
    assert!(frame
        .data()
        .as_chunks::<4>()
        .0
        .iter()
        .all(|p| p[0] <= p[3] && p[1] <= p[3] && p[2] <= p[3]));
}

#[cfg(windows)]
#[test]
#[ignore = "Hidden GPU check. Never shows a window, installs a hook, or changes any cursor."]
fn hidden_gpu() {
    use winit::platform::windows::EventLoopBuilderExtWindows;
    let event_loop = EventLoop::builder().with_any_thread(true).build().unwrap();
    #[allow(deprecated)]
    let window = event_loop
        .create_window(
            Window::default_attributes()
                .with_visible(false)
                .with_active(false)
                .with_decorations(false)
                .with_transparent(true)
                .with_inner_size(winit::dpi::PhysicalSize::new(192, 192)),
        )
        .unwrap();
    assert_eq!(window.is_visible(), Some(false));
    use winit::dpi::PhysicalPosition;
    let window = Rc::new(window);
    assert!(configure_click_through(&window));
    let mut presenter = Presenter::new(&window).unwrap();
    let t0 = Instant::now();
    let mut pet = positioned();
    let mut gpu = Some(
        Gpu::new(&window, pet.shaders().unwrap())
            .expect("Hardware test requires an actual GL device"),
    );
    eprintln!(
        "Native GL: {} initialized in {:?}",
        gpu.as_ref().unwrap().device,
        t0.elapsed()
    );
    let mut sheet = Pixmap::new(4 * 192, 2 * 192).unwrap();
    let mut frame = Pixmap::new(192, 192).unwrap();
    let mut view = View::test(192);
    view.size = 168.;
    for i in 0..8 {
        pet.adopt(&format!("{}-1024", i + 1)).unwrap();
        let f = pet.frame(0.016, view).unwrap();
        paint_frame(&mut gpu, &f, &mut frame).unwrap();
        assert!(gpu.is_some());
        check_alpha(&frame);
        sheet.draw_pixmap(
            192 * (i % 4),
            192 * (i / 4),
            frame.as_ref(),
            &PixmapPaint::default(),
            Transform::identity(),
            None,
        );
    }
    if let Some(out) = std::env::var_os("GECKO_QA_OUT") {
        sheet
            .save_png(PathBuf::from(out).join("native-morphs.png"))
            .unwrap();
    }
    eprintln!("first eight frames incl. startup: {:?}", t0.elapsed());
    if let Some(out) = std::env::var_os("GECKO_QA_OUT") {
        capture_poses(&mut gpu, &PathBuf::from(out));
    }
    pet.adopt("1-1024").unwrap();
    for size in [96, 128, 168, 252] {
        let n = window_size(size).width;
        let mut frame = Pixmap::new(n, n).unwrap();
        let mut view = View::test(n);
        view.size = size as f64;
        let mut timings = vec![];
        let start = Instant::now();
        for i in 0..65 {
            let now = Instant::now();
            pet.input(
                MouseInputEvent::Move {
                    x: 384. + i as f64 * 3.,
                    y: 256.,
                },
                start + Duration::from_millis(i as u64 * 16),
            )
            .unwrap();
            let f = pet.frame(0.016, view).unwrap();
            paint_frame(&mut gpu, &f, &mut frame).unwrap();
            assert!(gpu.is_some());
            assert!(
                presenter.present(
                    &window,
                    PhysicalPosition::new(50 + i, 60),
                    &frame,
                    if i % 2 == 0 { 1. } else { 0.3 }
                ),
                "{}",
                std::io::Error::last_os_error()
            );
            if i >= 5 {
                timings.push(now.elapsed().as_micros());
            }
        }
        check_alpha(&frame);
        timings.sort_unstable();
        eprintln!(
            "{size}px (60 frames): p50={}us p95={}us",
            timings[29], timings[56]
        );
    }
    assert_eq!(window.is_visible(), Some(false));
}

#[cfg(windows)]
fn capture_poses(gpu: &mut Option<Gpu>, out: &std::path::Path) {
    use crate::platform::CursorIntent;
    use MouseInputEvent::*;
    #[derive(serde::Deserialize)]
    struct Case {
        behavior: String,
        events: Vec<String>,
        ticks: usize,
    }
    let cases: Vec<Case> =
        serde_json::from_str(include_str!("../../scripts/poseCases.json")).unwrap();
    let mut pet = positioned();
    let mut frame = Pixmap::new(192, 192).unwrap();
    for case in cases {
        let mut row = Pixmap::new(192 * 8, 192).unwrap();
        for m in 1..=8 {
            let origin = Instant::now();
            pet.reset();
            pet.input(Move { x: 384., y: 256. }, origin).unwrap();
            let code = format!("{m}-1024");
            assert!(pet.adopt(&code).unwrap());
            let mut view = View::test(192);
            view.size = 168.;
            pet.frame(0.016, view).unwrap();
            view.intent = match case.behavior.as_str() {
                "hover_pointer" => CursorIntent::Pointer,
                "tail_chase" => CursorIntent::Wait,
                _ => CursorIntent::Default,
            };
            for event in &case.events {
                let mut send = |event, i: u64| {
                    pet.input(event, origin + Duration::from_millis(16 * i))
                        .unwrap()
                };
                match event.as_str() {
                    "left" => {
                        send(LeftDown, 1);
                        send(LeftUp, 2);
                    }
                    "right" => send(RightDown, 1),
                    "middle" => send(MiddleDown, 1),
                    "wheel_up" => send(Scroll { delta_y: 1. }, 1),
                    "wheel_down" => send(Scroll { delta_y: -1. }, 1),
                    "key" => send(
                        KeyPress {
                            is_backspace: false,
                        },
                        1,
                    ),
                    "move" => send(Move { x: 391., y: 258. }, 1),
                    "drag" => {
                        send(LeftDown, 1);
                        send(Move { x: 407., y: 261. }, 2);
                    }
                    "gentle" | "shake" => {
                        let distance = if event == "gentle" { 8. } else { 60. };
                        for i in 1..=6 {
                            send(
                                Move {
                                    x: 384. + if i % 2 == 0 { 0. } else { distance },
                                    y: 256.,
                                },
                                i,
                            );
                        }
                    }
                    _ => panic!("unknown event {event}"),
                }
            }
            let dt = if case.behavior == "sleep" {
                0.25
            } else {
                0.016
            };
            for _ in 1..case.ticks {
                pet.frame(dt, view).unwrap();
            }
            let f = pet.frame(dt, view).unwrap();
            assert_eq!(f.behavior, case.behavior);
            paint_frame(gpu, &f, &mut frame).unwrap();
            check_alpha(&frame);
            row.draw_pixmap(
                192 * (m - 1),
                0,
                frame.as_ref(),
                &PixmapPaint::default(),
                Transform::identity(),
                None,
            );
        }
        row.save_png(out.join(format!("native-{}.png", case.behavior)))
            .unwrap();
    }
}

#[test]
fn validates_tray_art() {
    let svg = kubai_icons::line::cursor_arrow()
        .look(kubai_icons::line::Variant::Outline, 2.)
        .svg(&kubai_icons::line::paint([0xc9, 0x52, 0x0b]));
    assert!(svg.contains("<path"));
    for bytes in [
        &include_bytes!("../brand/cursor.png")[..],
        include_bytes!("../brand/dice.png"),
        include_bytes!("../brand/eye.png"),
        include_bytes!("../brand/sticker.png"),
    ] {
        let (rgba, width, height) = tray::decode_icon(bytes).unwrap();
        assert_eq!((width, height), (16, 16));
        assert_eq!(rgba.len(), 16 * 16 * 4);
    }
}

#[cfg(windows)]
#[test]
#[ignore = "Run explicitly on Windows in an isolated desktop. Does not install hooks or replace cursors."]
fn private_layered_window() {
    use std::ptr::null;
    use windows_sys::Win32::System::{StationsAndDesktops::*, Threading::GetCurrentThreadId};
    use winit::dpi::{PhysicalPosition, PhysicalSize};
    use winit::platform::windows::EventLoopBuilderExtWindows;
    let name = format!(
        "gc-qa-{}-{}\0",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let name: Vec<u16> = name.encode_utf16().collect();
    let desk = unsafe {
        CreateDesktopW(
            name.as_ptr(),
            null(),
            null(),
            0,
            DESKTOP_CREATEWINDOW | DESKTOP_CREATEMENU | DESKTOP_READOBJECTS | DESKTOP_WRITEOBJECTS,
            null(),
        )
    };
    assert!(!desk.is_null(), "{}", std::io::Error::last_os_error());
    // Never call SwitchDesktop or interact with the current input desktop.
    let handle = desk as usize;
    let result = thread::spawn(move || {
        let desk = handle as HDESK;
        unsafe {
            assert_ne!(SetThreadDesktop(desk), 0);
            assert_eq!(GetThreadDesktop(GetCurrentThreadId()), desk);
        }
        let mut builder = EventLoop::builder();
        builder.with_any_thread(true);
        let event_loop = builder.build().unwrap();
        let attrs = Window::default_attributes()
            .with_visible(false)
            .with_active(false)
            .with_decorations(false)
            .with_transparent(true)
            .with_inner_size(PhysicalSize::new(128, 128));
        #[allow(deprecated)]
        let window = Rc::new(event_loop.create_window(attrs).unwrap());
        assert!(configure_click_through(&window));
        let mut presenter = Presenter::new(&window).unwrap();
        // Windows private desktops may lack access to a hardware ICD.
        // Verify the click-through layered presenter here independently.
        // The hidden_gpu test verifies the same presenter with real GPU output.
        for size in [96, 128, 168, 252] {
            let mut blank = Pixmap::new(size, size).unwrap();
            let f = positioned().frame(0.016, View::test(size)).unwrap();
            assert!(paint_frame(&mut None, &f, &mut blank).is_err());
            assert!(blank.data().iter().all(|v| *v == 0));
            assert!(presenter.present(&window, PhysicalPosition::new(50, 60), &blank, 1.));
            assert_eq!(window.is_visible(), Some(false));
            // Show the empty buffer only on the isolated desktop. Check
            // native styles after each transition, independently of winit.
            assert!(platform::show_overlay(&window));
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetWindowLongPtrW, GWL_EXSTYLE, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
                WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
            };
            use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
            let RawWindowHandle::Win32(handle) = window.window_handle().unwrap().as_raw() else {
                panic!("Expected Win32")
            };
            let style = unsafe { GetWindowLongPtrW(handle.hwnd.get() as _, GWL_EXSTYLE) } as u32;
            let expected = WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_TRANSPARENT;
            assert_eq!(style & (expected | WS_EX_APPWINDOW), expected);
            window.set_visible(false);
        }
    })
    .join();
    unsafe {
        CloseDesktop(desk);
    }
    result.unwrap();
}
