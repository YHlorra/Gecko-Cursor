//! tiny-skia already premultiplies RGBA. Only opacity and channel order change here.
use std::rc::Rc;
use tiny_skia::Pixmap;
use winit::{dpi::PhysicalPosition, window::Window};

#[cfg(windows)]
pub use win::Presenter;

#[cfg(windows)]
mod win {
    use super::*;
    use std::ptr::null_mut;
    use windows_sys::Win32::{
        Foundation::{POINT, SIZE},
        Graphics::Gdi::*,
        UI::WindowsAndMessaging::{UpdateLayeredWindow, ULW_ALPHA},
    };
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};

    // The DC and its selected DIB never leave the event-loop thread.
    pub struct Presenter {
        dc: HDC,
        bitmap: HBITMAP,
        original: HGDIOBJ,
        bits: *mut u8,
        size: (u32, u32),
    }

    impl Presenter {
        pub fn new(_: &Rc<Window>) -> Option<Self> {
            let dc = unsafe { CreateCompatibleDC(null_mut()) };
            (!dc.is_null()).then_some(Self {
                dc,
                bitmap: null_mut(),
                original: null_mut(),
                bits: null_mut(),
                size: (0, 0),
            })
        }

        fn resize(&mut self, w: u32, h: u32) -> bool {
            if self.size == (w, h) {
                return true;
            }
            // A top-down, 32-bit DIB has exactly width * 4 bytes per row.
            unsafe {
                let mut info: BITMAPINFO = std::mem::zeroed();
                info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                info.bmiHeader.biWidth = w as i32;
                info.bmiHeader.biHeight = -(h as i32);
                info.bmiHeader.biPlanes = 1;
                info.bmiHeader.biBitCount = 32;
                info.bmiHeader.biCompression = BI_RGB;
                let mut bits = null_mut();
                let bitmap =
                    CreateDIBSection(self.dc, &info, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
                if bitmap.is_null() {
                    return false;
                }
                let previous = SelectObject(self.dc, bitmap);
                if previous.is_null() {
                    DeleteObject(bitmap);
                    return false;
                }
                if self.bitmap.is_null() {
                    self.original = previous;
                } else {
                    DeleteObject(self.bitmap);
                }
                self.bitmap = bitmap;
                self.bits = bits.cast();
                self.size = (w, h);
            }
            true
        }

        pub fn present(
            &mut self,
            window: &Window,
            pos: PhysicalPosition<i32>,
            image: &Pixmap,
            opacity: f32,
        ) -> bool {
            let Ok(handle) = window.window_handle() else {
                return false;
            };
            let RawWindowHandle::Win32(win) = handle.as_raw() else {
                return false;
            };
            let (w, h) = (image.width(), image.height());
            if !self.resize(w, h) {
                return false;
            }
            let size = SIZE {
                cx: w as i32,
                cy: h as i32,
            };
            let dst = POINT { x: pos.x, y: pos.y };
            let origin = POINT { x: 0, y: 0 };
            let blend = BLENDFUNCTION {
                BlendOp: AC_SRC_OVER as u8,
                BlendFlags: 0,
                SourceConstantAlpha: (opacity.clamp(0., 1.) * 255.).round() as u8,
                AlphaFormat: AC_SRC_ALPHA as u8,
            };
            // Synchronize GDI before writing the shared bitmap memory. The DIB
            // matches the non-empty Pixmap and stays selected until present returns.
            unsafe {
                GdiFlush();
                let pixels = std::slice::from_raw_parts_mut(self.bits, image.data().len());
                for (to, from) in pixels
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                    .zip(image.data().as_chunks::<4>().0)
                {
                    *to = [from[2], from[1], from[0], from[3]];
                }
                UpdateLayeredWindow(
                    win.hwnd.get() as _,
                    null_mut(),
                    &dst,
                    &size,
                    self.dc,
                    &origin,
                    0,
                    &blend,
                    ULW_ALPHA,
                ) != 0
            }
        }
    }

    impl Drop for Presenter {
        fn drop(&mut self) {
            unsafe {
                if !self.bitmap.is_null() {
                    SelectObject(self.dc, self.original);
                    DeleteObject(self.bitmap);
                }
                if !self.dc.is_null() {
                    DeleteDC(self.dc);
                }
            }
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub struct Presenter {
    surface: softbuffer::Surface<Rc<Window>, Rc<Window>>,
    size: (u32, u32),
    position: Option<PhysicalPosition<i32>>,
}

#[cfg(not(any(windows, target_os = "macos")))]
impl Presenter {
    pub fn new(window: &Rc<Window>) -> Option<Self> {
        let context = softbuffer::Context::new(window.clone()).ok()?;
        let surface = softbuffer::Surface::new(&context, window.clone()).ok()?;
        Some(Self {
            surface,
            size: (0, 0),
            position: None,
        })
    }

    pub fn present(
        &mut self,
        window: &Window,
        pos: PhysicalPosition<i32>,
        image: &Pixmap,
        opacity: f32,
    ) -> bool {
        if self.position != Some(pos) {
            window.set_outer_position(pos);
            self.position = Some(pos);
        }
        let size = (image.width(), image.height());
        if size != self.size {
            if self
                .surface
                .resize(size.0.try_into().unwrap(), size.1.try_into().unwrap())
                .is_err()
            {
                return false;
            }
            self.size = size;
        }
        let Ok(mut buffer) = self.surface.buffer_mut() else {
            return false;
        };
        for (dst, src) in buffer.iter_mut().zip(image.data().chunks_exact(4)) {
            let fade = |c: u8| (c as f32 * opacity) as u8;
            *dst = u32::from_le_bytes([fade(src[2]), fade(src[1]), fade(src[0]), 0]);
        }
        buffer.present().is_ok()
    }
}

#[cfg(target_os = "macos")]
pub use mac::Presenter;

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use objc2::rc::Retained;
    use objc2_app_kit::NSView;
    use objc2_core_foundation::{CFData, CFRetained};
    use objc2_core_graphics::{
        CGBitmapInfo, CGColorRenderingIntent, CGColorSpace, CGDataProvider, CGImage,
        CGImageAlphaInfo, CGImageByteOrderInfo,
    };
    use objc2_quartz_core::{CALayer, CATransaction};
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};

    pub struct Presenter {
        layer: Retained<CALayer>,
        color: CFRetained<CGColorSpace>,
        position: Option<PhysicalPosition<i32>>,
    }

    impl Presenter {
        pub fn new(window: &Rc<Window>) -> Option<Self> {
            let RawWindowHandle::AppKit(handle) = window.window_handle().ok()?.as_raw() else {
                return None;
            };
            // winit owns this NSView. The event loop calls us on the main thread.
            let view = unsafe { handle.ns_view.cast::<NSView>().as_ref() };
            view.setWantsLayer(true);
            let layer = view.layer()?;
            layer.setOpaque(false);
            Some(Self {
                layer,
                color: CGColorSpace::new_device_rgb()?,
                position: None,
            })
        }

        pub fn present(
            &mut self,
            window: &Window,
            pos: PhysicalPosition<i32>,
            image: &Pixmap,
            opacity: f32,
        ) -> bool {
            if self.position != Some(pos) {
                window.set_outer_position(pos);
                self.position = Some(pos);
            }
            // CFData owns its bytes after the pixmap is reused on the next frame.
            let bytes = CFData::from_bytes(image.data());
            let Some(provider) = CGDataProvider::with_cf_data(Some(&bytes)) else {
                return false;
            };
            let info = CGBitmapInfo(
                CGImageAlphaInfo::PremultipliedLast.0 | CGImageByteOrderInfo::Order32Big.0,
            );
            let width = image.width() as usize;
            let Some(frame) = (unsafe {
                CGImage::new(
                    width,
                    image.height() as usize,
                    8,
                    32,
                    width * 4,
                    Some(&self.color),
                    info,
                    Some(&provider),
                    std::ptr::null(),
                    false,
                    CGColorRenderingIntent::RenderingIntentDefault,
                )
            }) else {
                return false;
            };
            CATransaction::begin();
            CATransaction::setDisableActions(true);
            self.layer.setOpacity(opacity);
            unsafe { self.layer.setContents(Some(frame.as_ref())) };
            CATransaction::commit();
            true
        }
    }
}
