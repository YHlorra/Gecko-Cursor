//! A small offscreen GL host. The geometry, camera, lights and animation all
//! live in src/gecko. Keep the existing click-through layered window presenter.
use crate::runtime::Program;
use tiny_skia::Pixmap;
use winit::window::Window;

#[cfg(any(windows, target_os = "macos"))]
pub use native::Gpu;

#[cfg(any(windows, target_os = "macos"))]
mod native {
    use super::*;
    use glow::{HasContext, NativeUniformLocation};
    use glutin::{
        config::ConfigTemplateBuilder,
        context::{
            ContextApi, ContextAttributesBuilder, GlProfile, PossiblyCurrentContext, Version,
        },
        display::{Display, DisplayApiPreference, GlDisplay},
        prelude::PossiblyCurrentGlContext,
    };
    #[cfg(windows)]
    use glutin::{
        prelude::NotCurrentGlContext,
        surface::{Surface, SurfaceAttributesBuilder, WindowSurface},
    };
    use std::ffi::CString;
    use winit::raw_window_handle::{HasDisplayHandle, HasWindowHandle};

    pub struct Gpu {
        gl: glow::Context,
        context: PossiblyCurrentContext,
        #[cfg(windows)]
        _surface: Surface<WindowSurface>,
        bindings: Vec<(NativeUniformLocation, usize, std::ops::Range<usize>)>,
        size: (u32, u32),
        pixels: Vec<u8>,
        #[cfg(test)]
        pub device: String,
    }

    fn err(e: impl std::fmt::Display) -> String {
        e.to_string()
    }

    // WebGL2 and desktop GL 3.2 have the same shader operations. Change only
    // the language prologue. The visible scene is never translated or redrawn.
    fn desktop_source(source: &str) -> Result<String, String> {
        let body = source
            .trim_start()
            .strip_prefix("#version 300 es")
            .and_then(|rest| rest.trim_start().strip_prefix("precision highp float;"))
            .ok_or("Unknown shared shader prologue")?;
        Ok(format!("#version 150 core\n{body}"))
    }

    impl Gpu {
        pub fn new(window: &Window, source: Program) -> Result<Self, String> {
            let screen = window.display_handle().map_err(err)?.as_raw();
            let native = window.window_handle().map_err(err)?.as_raw();
            #[cfg(windows)]
            let preference = DisplayApiPreference::Wgl(Some(native));
            #[cfg(target_os = "macos")]
            let preference = DisplayApiPreference::Cgl;
            // SAFETY: the window is valid, owned by the event loop, and is
            // retained until the context has been released on the same thread.
            let display = unsafe { Display::new(screen, preference) }
                .map_err(|e| format!("GL display: {e}"))?;
            let template = ConfigTemplateBuilder::new()
                .compatible_with_native_window(native)
                .with_alpha_size(8)
                .with_depth_size(0)
                .with_stencil_size(0)
                .build();
            let config = unsafe { display.find_configs(template) }
                .map_err(|e| format!("GL pixel format: {e}"))?
                .next()
                .ok_or("No GL pixel format")?;
            let attrs = ContextAttributesBuilder::new()
                .with_profile(GlProfile::Core)
                .with_context_api(ContextApi::OpenGl(Some(Version::new(3, 2))))
                .build(Some(native));
            let ctx = unsafe { display.create_context(&config, &attrs) }
                .map_err(|e| format!("GL context: {e}"))?;
            // Some Intel WGL drivers reject a null device context even for
            // FBO-only rendering. Bind the window DC, but never swap it.
            #[cfg(windows)]
            let (context, surface) = {
                let one = std::num::NonZeroU32::MIN;
                let surface_attrs =
                    SurfaceAttributesBuilder::<WindowSurface>::new().build(native, one, one);
                let surface = unsafe { display.create_window_surface(&config, &surface_attrs) }
                    .map_err(|e| format!("WGL surface: {e}"))?;
                let context = ctx
                    .make_current(&surface)
                    .map_err(|e| format!("WGL binding: {e}"))?;
                (context, surface)
            };
            #[cfg(target_os = "macos")]
            let context = match ctx {
                glutin::context::NotCurrentContext::Cgl(c) => {
                    PossiblyCurrentContext::Cgl(c.make_current_surfaceless().map_err(err)?)
                }
                #[allow(unreachable_patterns)]
                _ => return Err("No native offscreen GL context".into()),
            };
            // SAFETY: a current, unshared context owns every GL object below.
            // Destruction of the context frees all objects, including on error.
            unsafe {
                let gl = glow::Context::from_loader_function(|s| {
                    display.get_proc_address(&CString::new(s).expect("GL symbol"))
                });
                let device = gl.get_parameter_string(glow::RENDERER);
                if gl.version().major < 3
                    || matches!(
                        device.as_str(),
                        "GDI Generic" | "Microsoft Basic Render Driver"
                    )
                {
                    return Err(format!("No hardware GL renderer: {device}"));
                }
                let program = gl.create_program()?;
                let compile = |kind, src: &str| -> Result<_, String> {
                    let shader = gl.create_shader(kind)?;
                    gl.shader_source(shader, &desktop_source(src)?);
                    gl.compile_shader(shader);
                    gl.attach_shader(program, shader);
                    Ok(shader)
                };
                let shaders = [
                    compile(glow::VERTEX_SHADER, &source.vertex)?,
                    compile(glow::FRAGMENT_SHADER, &source.fragment)?,
                ];
                // Submit both stages and link before waiting for either. A
                // failed link still reports the individual compiler errors.
                gl.link_program(program);
                let linked = gl.get_program_link_status(program);
                for shader in shaders {
                    if !linked && !gl.get_shader_compile_status(shader) {
                        return Err(gl.get_shader_info_log(shader));
                    }
                    gl.delete_shader(shader);
                }
                if !linked {
                    return Err(gl.get_program_info_log(program));
                }
                gl.use_program(Some(program));
                let bindings = source
                    .fields
                    .into_iter()
                    .filter_map(|f| {
                        let location = gl.get_uniform_location(program, &f.name).or_else(|| {
                            gl.get_uniform_location(program, &format!("{}[0]", f.name))
                        })?;
                        Some((location, f.width, f.offset..f.offset + f.length))
                    })
                    .collect();
                let vao = gl.create_vertex_array()?;
                gl.bind_vertex_array(Some(vao));
                gl.disable(glow::DITHER);
                gl.disable(glow::BLEND);
                gl.disable(glow::DEPTH_TEST);
                gl.clear_color(0., 0., 0., 0.);
                let framebuffer = gl.create_framebuffer()?;
                let color = gl.create_renderbuffer()?;
                gl.bind_framebuffer(glow::FRAMEBUFFER, Some(framebuffer));
                gl.bind_renderbuffer(glow::RENDERBUFFER, Some(color));
                gl.framebuffer_renderbuffer(
                    glow::FRAMEBUFFER,
                    glow::COLOR_ATTACHMENT0,
                    glow::RENDERBUFFER,
                    Some(color),
                );
                if gl.get_error() != glow::NO_ERROR {
                    return Err("GL setup failed".into());
                }
                Ok(Self {
                    gl,
                    context,
                    #[cfg(windows)]
                    _surface: surface,
                    bindings,
                    size: (0, 0),
                    pixels: vec![],
                    #[cfg(test)]
                    device,
                })
            }
        }

        pub fn render(&mut self, out: &mut Pixmap, values: &[f32]) -> Result<(), String> {
            if !self.context.is_current() {
                return Err("GL context no longer current".into());
            }
            let (w, h) = (out.width(), out.height());
            let gl = &self.gl;
            // SAFETY: the RGBA8 target and readback buffer have the same size.
            // GL state is isolated from the transparent OS window and its DC.
            unsafe {
                if self.size != (w, h) {
                    gl.renderbuffer_storage(glow::RENDERBUFFER, glow::RGBA8, w as i32, h as i32);
                    if gl.check_framebuffer_status(glow::FRAMEBUFFER) != glow::FRAMEBUFFER_COMPLETE
                    {
                        return Err("Incomplete RGBA target".into());
                    }
                    gl.viewport(0, 0, w as i32, h as i32);
                    self.pixels.resize(out.data().len(), 0);
                    self.size = (w, h);
                }
                gl.clear(glow::COLOR_BUFFER_BIT);
                for (loc, width, range) in &self.bindings {
                    let v = values.get(range.clone()).ok_or("Invalid uniform frame")?;
                    match width {
                        1 => gl.uniform_1_f32_slice(Some(loc), v),
                        2 => gl.uniform_2_f32_slice(Some(loc), v),
                        3 => gl.uniform_3_f32_slice(Some(loc), v),
                        4 => gl.uniform_4_f32_slice(Some(loc), v),
                        9 => gl.uniform_matrix_3_f32_slice(Some(loc), false, v),
                        _ => return Err("Unknown uniform type".into()),
                    }
                }
                gl.draw_arrays(glow::TRIANGLE_STRIP, 0, 4);
                gl.read_pixels(
                    0,
                    0,
                    w as i32,
                    h as i32,
                    glow::RGBA,
                    glow::UNSIGNED_BYTE,
                    glow::PixelPackData::Slice(Some(&mut self.pixels)),
                );
                let code = gl.get_error();
                if code != glow::NO_ERROR {
                    return Err(format!("GL frame error: {code:x}"));
                }
            }
            // GL has its origin at the bottom left. Both desktop presenters
            // require top-down, premultiplied RGBA. Do not premultiply twice.
            let stride = w as usize * 4;
            for (row, src) in out
                .data_mut()
                .chunks_exact_mut(stride)
                .zip(self.pixels.rchunks_exact(stride))
            {
                for (to, from) in row
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                    .zip(src.as_chunks::<4>().0)
                {
                    let [r, g, b, a] = *from;
                    let scale = |c: u8| ((c as u16 * a as u16 + 127) / 255) as u8;
                    *to = match a {
                        0 => [0; 4],
                        255 => *from,
                        _ => [scale(r), scale(g), scale(b), a],
                    };
                }
            }
            Ok(())
        }
    }
    impl Drop for Gpu {
        fn drop(&mut self) {
            let _ = self.context.make_not_current_in_place();
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub struct Gpu;
#[cfg(not(any(windows, target_os = "macos")))]
impl Gpu {
    pub fn new(_: &Window, _: Program) -> Result<Self, String> {
        Err("3D unavailable on this platform".into())
    }
    pub fn render(&mut self, _: &mut Pixmap, _: &[f32]) -> Result<(), String> {
        Err("No GL backend".into())
    }
}
