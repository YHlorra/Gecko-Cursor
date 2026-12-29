use super::*;
use state::GeckoBehavior;
use tiny_skia::{PixmapPaint, Transform};

#[test]
fn renders_eight_morphs_with_transparent_edges() {
    let mut sheet = Pixmap::new(4 * 192, 2 * 192).unwrap();
    let mut brain = GeckoBrain::new(300., 300.);
    let mut rig = GeckoMotionRig::default();
    brain.heading = 0.45;
    brain.snap_to_hotspot();
    let pose = rig.solve(&brain, 0.016);
    let mut frame = Pixmap::new(192, 192).unwrap();
    for (idx, morph) in MorphId::ALL.iter().enumerate() {
        render_tangerine_gecko(
            &mut frame,
            &pose,
            GeckoBehavior::Idle,
            0.,
            *morph,
            RimStyle::Soft,
            7345,
        );
        assert!(frame.pixels().iter().any(|p| p.alpha() == 255));
        assert!(frame.pixels().iter().any(|p| (1..255).contains(&p.alpha())));
        assert_eq!(frame.pixel(0, 0).unwrap().alpha(), 0);
        sheet.draw_pixmap(
            192 * (idx % 4) as i32,
            192 * (idx / 4) as i32,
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
        let image = image::load_from_memory(bytes).unwrap();
        assert_eq!((image.width(), image.height()), (16, 16));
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
        let mut brain = GeckoBrain::new(300., 300.);
        let mut rig = GeckoMotionRig::default();
        for n in [96, 128, 168, 252] {
            let mut frame = Pixmap::new(n, n).unwrap();
            let mut timings = vec![];
            for i in 0..65 {
                let start = Instant::now();
                brain.handle_input(
                    MouseInputEvent::Move {
                        x: 200. + i as f64,
                        y: 200.,
                    },
                    start,
                );
                brain.update(0.016);
                let pose = rig.solve(&brain, 0.016);
                render_tangerine_gecko(
                    &mut frame,
                    &pose,
                    brain.behavior,
                    brain.total_time,
                    MorphId::Tangerine,
                    RimStyle::Soft,
                    1024,
                );
                let pos = PhysicalPosition::new(50 + i, 60);
                assert!(
                    presenter.present(&window, pos, &frame, if i % 2 == 0 { 1. } else { 0.3 }),
                    "{}",
                    std::io::Error::last_os_error()
                );
                if i >= 5 {
                    timings.push(start.elapsed().as_micros());
                }
            }
            timings.sort_unstable();
            eprintln!(
                "{n}px (60 frames): p50={}us p95={}us",
                timings[29], timings[56]
            );
        }
    })
    .join();
    unsafe {
        CloseDesktop(desk);
    }
    result.unwrap();
}
