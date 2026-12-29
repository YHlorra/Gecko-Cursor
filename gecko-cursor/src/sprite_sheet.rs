use std::collections::HashMap;
use std::fs;
use std::path::Path;

use serde::Deserialize;
use tiny_skia::{Pixmap, PixmapPaint, Transform};

#[derive(Debug, Deserialize)]
pub struct SpriteAnimationSpec {
    pub row: u32,
    pub frames: u32,
    pub fps: f32,
}

#[derive(Debug, Deserialize)]
pub struct SpriteManifest {
    pub frame_width: u32,
    pub frame_height: u32,
    pub animations: HashMap<String, SpriteAnimationSpec>,
}

struct CachedAnimation {
    fps: f32,
    frames: Vec<Pixmap>,
}

/// Optional external Sprite Sheet renderer.
/// Pre-multiplies alpha and caches every animation frame once on load (zero per-frame heap allocation!).
pub struct SpriteSheet {
    frame_width: u32,
    frame_height: u32,
    animations: HashMap<String, CachedAnimation>,
}

impl SpriteSheet {
    pub fn try_load(dir: &Path) -> Option<Self> {
        let json_path = dir.join("gecko_sheet.json");
        let png_path = dir.join("gecko_sheet.png");
        if !json_path.exists() || !png_path.exists() {
            return None;
        }

        if fs::metadata(&json_path).ok()?.len() > 64 * 1024 {
            return None;
        }
        let raw_json = fs::read_to_string(&json_path).ok()?;
        let manifest: SpriteManifest = serde_json::from_str(&raw_json).ok()?;
        let mut reader = image::ImageReader::open(&png_path).ok()?;
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(8192);
        limits.max_image_height = Some(8192);
        limits.max_alloc = Some(64 * 1024 * 1024);
        reader.limits(limits);
        let decoder = reader.into_decoder().ok()?;
        let (width, height) = image::ImageDecoder::dimensions(&decoder);
        if width.checked_mul(height)? > 16 * 1024 * 1024 {
            return None;
        }
        let atlas = image::DynamicImage::from_decoder(decoder)
            .ok()?
            .into_rgba8();

        let fw = manifest.frame_width;
        let fh = manifest.frame_height;
        if fw == 0 || fh == 0 {
            return None;
        }
        let mut remaining_pixels = 16 * 1024 * 1024u32;
        let mut animations = HashMap::new();

        for (key, spec) in manifest.animations {
            if spec.frames == 0
                || spec.frames > atlas.width() / fw
                || spec.row >= atlas.height() / fh
                || !spec.fps.is_finite()
                || spec.fps <= 0.0
            {
                return None;
            }
            remaining_pixels =
                remaining_pixels.checked_sub(fw.checked_mul(fh)?.checked_mul(spec.frames)?)?;
            let mut frames = Vec::with_capacity(spec.frames as usize);
            for f in 0..spec.frames {
                let src_x = f * fw;
                let src_y = spec.row * fh;
                if src_x + fw > atlas.width() || src_y + fh > atlas.height() {
                    break;
                }
                let Some(mut pix) = Pixmap::new(fw, fh) else {
                    break;
                };
                let dst = pix.data_mut();
                for y in 0..fh {
                    for x in 0..fw {
                        let p = atlas.get_pixel(src_x + x, src_y + y).0;
                        let a = p[3] as u16;
                        let idx = ((y * fw + x) * 4) as usize;
                        dst[idx] = ((p[0] as u16 * a) / 255) as u8;
                        dst[idx + 1] = ((p[1] as u16 * a) / 255) as u8;
                        dst[idx + 2] = ((p[2] as u16 * a) / 255) as u8;
                        dst[idx + 3] = p[3];
                    }
                }
                frames.push(pix);
            }
            if !frames.is_empty() {
                animations.insert(
                    key,
                    CachedAnimation {
                        fps: spec.fps.max(1.0),
                        frames,
                    },
                );
            }
        }

        if animations.is_empty() {
            return None;
        }
        Some(Self {
            frame_width: fw,
            frame_height: fh,
            animations,
        })
    }

    pub fn draw(
        &self,
        pixmap: &mut Pixmap,
        behavior: &str,
        elapsed: f32,
        rotation_rad: f32,
        size: f32,
    ) -> bool {
        let Some(anim) = self
            .animations
            .get(behavior)
            .or_else(|| self.animations.get("idle"))
        else {
            return false;
        };

        let frame_idx = ((elapsed * anim.fps) as usize) % anim.frames.len();
        let frame_pix = &anim.frames[frame_idx];

        let cw = pixmap.width() as f32;
        let ch = pixmap.height() as f32;
        let fw = self.frame_width as f32;
        let fh = self.frame_height as f32;
        let scale = size / fw.max(fh);
        let rotation_rad = if matches!(behavior, "climb_up" | "climb_down" | "sleep" | "dizzy") {
            0.
        } else {
            rotation_rad
        };

        let transform = Transform::from_translate(-fw * 0.5, -fh * 0.5)
            .post_rotate(rotation_rad.to_degrees())
            .post_scale(scale, scale)
            .post_translate(cw * 0.5, ch * 0.5);

        pixmap.draw_pixmap(
            0,
            0,
            frame_pix.as_ref(),
            &PixmapPaint::default(),
            transform,
            None,
        );
        true
    }
}
