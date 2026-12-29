//! The native side translates OS input and transports the shared renderer's
//! output. Only the bundled program runs. There is no loader, file or network API.
use crate::params::RimStyle;
use crate::platform::CursorIntent;
use rquickjs::{CatchResultExt, Context, Function, Object, Runtime, TypedArray};
use serde::Deserialize;
use std::time::Instant;

const SCRIPT: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gecko.js"));

#[derive(Debug, Clone, Copy)]
pub enum MouseInputEvent {
    Move { x: f64, y: f64 },
    LeftDown,
    LeftUp,
    RightDown,
    MiddleDown,
    MiddleUp,
    Scroll { delta_y: f64 },
    KeyPress { is_backspace: bool },
}

#[derive(Deserialize)]
pub struct Field {
    pub name: String,
    pub width: usize,
    pub offset: usize,
    pub length: usize,
}

#[derive(Deserialize)]
pub struct Program {
    pub vertex: String,
    pub fragment: String,
    pub fields: Vec<Field>,
}

pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub behavior: String,
    pub elapsed: f32,
    pub rotation: f32,
    pub opacity: f32,
    pub fps: u32,
    pub uniforms: Vec<f32>,
}

#[derive(Clone, Copy)]
pub struct View {
    pub width: u32,
    pub height: u32,
    /// Diameter and coordinates are in OS input units. Only Mac uses points.
    pub size: f64,
    pub pixel_ratio: f64,
    pub cursor: bool,
    pub intent: CursorIntent,
    pub rim: RimStyle,
}

pub struct Pet {
    ctx: Context,
    epoch: Instant,
    positioned: bool,
}

#[cfg(test)]
impl View {
    pub fn test(size: u32) -> Self {
        Self {
            width: size,
            height: size,
            size: size as f64,
            pixel_ratio: 1.,
            cursor: true,
            intent: CursorIntent::Default,
            rim: RimStyle::Soft,
        }
    }
}

impl Pet {
    pub fn new() -> Result<Self, String> {
        let runtime = Runtime::new().map_err(|e| e.to_string())?;
        runtime.set_memory_limit(12 * 1024 * 1024);
        runtime.set_max_stack_size(512 * 1024);
        let ctx = Context::full(&runtime).map_err(|e| e.to_string())?;
        ctx.with(|js| {
            js.eval::<(), _>(SCRIPT)
                .catch(&js)
                .map_err(|e| e.to_string())
        })?;
        Ok(Self {
            ctx,
            epoch: Instant::now(),
            positioned: false,
        })
    }

    fn run<T>(
        &self,
        call: impl for<'js> FnOnce(Object<'js>) -> rquickjs::Result<T>,
    ) -> Result<T, String> {
        self.ctx.with(|ctx| {
            ctx.globals()
                .get::<_, Object>("gecko")
                .and_then(call)
                .catch(&ctx)
                .map_err(|e| e.to_string())
        })
    }

    pub fn shaders(&self) -> Result<Program, String> {
        let raw: String = self.run(|api| api.get::<_, Function>("shaders")?.call(()))?;
        serde_json::from_str(&raw).map_err(|e| e.to_string())
    }

    pub fn title(&self) -> Result<String, String> {
        self.run(|api| api.get::<_, Function>("title")?.call(()))
    }

    pub fn morphs(&self) -> Result<Vec<String>, String> {
        self.run(|api| api.get::<_, Function>("morphs")?.call(()))
    }
    pub fn select(&self, index: usize) -> Result<(), String> {
        self.run(|api| api.get::<_, Function>("select")?.call((index,)))
    }
    pub fn action(&self, name: &str) -> Result<(), String> {
        self.run(|api| api.get::<_, Function>("action")?.call((name,)))
    }

    pub fn adopt(&self, code: &str) -> Result<bool, String> {
        self.run(|api| api.get::<_, Function>("adopt")?.call((code,)))
    }

    pub fn cycle(&self) -> Result<(), String> {
        self.run(|api| api.get::<_, Function>("cycle")?.call(()))
    }

    pub fn positioned(&self) -> bool {
        self.positioned
    }
    pub fn reset(&mut self) {
        self.positioned = false;
    }

    pub fn input(&mut self, event: MouseInputEvent, at: Instant) -> Result<(), String> {
        use MouseInputEvent::*;
        let (kind, x, y) = match event {
            Move { x, y } if !self.positioned => {
                self.positioned = true;
                ("position", x, y)
            }
            Move { x, y } => ("move", x, y),
            LeftDown => ("down", 0., 0.),
            LeftUp => ("up", 0., 0.),
            RightDown => ("right", 0., 0.),
            MiddleDown => ("crouch", 0., 0.),
            MiddleUp => ("release", 0., 0.),
            Scroll { delta_y } => ("wheel", 0., delta_y),
            KeyPress { is_backspace } => ("key", if is_backspace { 1. } else { 0. }, 0.),
        };
        let millis = 1. + at.saturating_duration_since(self.epoch).as_secs_f64() * 1000.;
        self.run(|api| api.get::<_, Function>("input")?.call((kind, x, y, millis)))
    }

    pub fn frame(&self, dt: f64, view: View) -> Result<Frame, String> {
        let intent = match view.intent {
            CursorIntent::Default => "default",
            CursorIntent::Pointer => "pointer",
            CursorIntent::Text => "text",
            CursorIntent::Grab => "grab",
            CursorIntent::Wait => "wait",
        };
        let rim = match view.rim {
            RimStyle::None => "none",
            RimStyle::Soft => "soft",
            RimStyle::Sticker => "sticker",
        };
        self.run(|api| {
            let mut args = rquickjs::function::Args::new(api.ctx().clone(), 8);
            args.push_arg(dt)?;
            args.push_arg(view.width)?;
            args.push_arg(view.height)?;
            args.push_arg(view.size)?;
            args.push_arg(view.pixel_ratio)?;
            args.push_arg(view.cursor)?;
            args.push_arg(intent)?;
            args.push_arg(rim)?;
            let f: Object = api.get::<_, Function>("frame")?.call_arg(args)?;
            let data: TypedArray<f32> = f.get("uniforms")?;
            // SAFETY: synchronous, immutable copy before the next JS call. The
            // JS buffer never crosses a thread or outlives this closure.
            let bytes = unsafe { data.as_bytes() }
                .ok_or(rquickjs::Error::new_from_js("detached buffer", "frame"))?;
            let uniforms = bytes
                .as_chunks::<4>()
                .0
                .iter()
                .map(|b| f32::from_ne_bytes(*b))
                .collect();
            Ok(Frame {
                x: f.get("x")?,
                y: f.get("y")?,
                behavior: f.get("behavior")?,
                rotation: f.get("rotation")?,
                elapsed: f.get("elapsed")?,
                opacity: f.get("opacity")?,
                fps: f.get("fps")?,
                uniforms,
            })
        })
    }
}
