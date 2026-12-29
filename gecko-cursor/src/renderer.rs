use tiny_skia::{
    Color, FillRule, GradientStop, LineCap, LineJoin, LinearGradient, Paint, Path, PathBuilder,
    Pixmap, Point, Shader, SpreadMode, Stroke, Transform,
};

use crate::kinematics::{GeckoPose, Vec2};
use crate::morphs::{mix_color, MorphId, MorphPalette};
use crate::params::RimStyle;
use crate::state::GeckoBehavior;

/// Renders an anatomically faithful, cute Leopard Gecko in any of the 8 authentic morphs
/// using SIMD-accelerated pure-Rust `tiny-skia` vector paths.
pub fn render_tangerine_gecko(
    pixmap: &mut Pixmap,
    pose: &GeckoPose,
    behavior: GeckoBehavior,
    time: f32,
    morph: MorphId,
    rim_style: RimStyle,
    seed: u16,
) {
    pixmap.fill(Color::TRANSPARENT);

    let pal = morph.palette();
    let w = pixmap.width() as f32;
    let h = pixmap.height() as f32;
    let unit = w.min(h) / 124.0;

    let base_tf = Transform::from_rotate(pose.global_rotation.to_degrees())
        .post_scale(unit, unit)
        .post_translate(w * 0.5, h * 0.5);

    draw_body(pixmap, pose, &pal, rim_style, base_tf, seed);
    draw_head_and_face(pixmap, pose, behavior, &pal, base_tf);
    draw_overlays(pixmap, behavior, time, w, h, unit);
}

fn fill_circle(pixmap: &mut Pixmap, x: f32, y: f32, r: f32, color: Color, tf: Transform) {
    if let Some(path) = PathBuilder::from_circle(x, y, r) {
        let mut paint = Paint::default();
        paint.set_color(color);
        paint.anti_alias = true;
        pixmap.fill_path(&path, &paint, FillRule::Winding, tf, None);
    }
}

fn fill_ellipse(
    pixmap: &mut Pixmap,
    cx: f32,
    cy: f32,
    radii: (f32, f32),
    rot_deg: f32,
    color: Color,
    tf: Transform,
) {
    let mut pb = PathBuilder::new();
    let (rx, ry) = radii;
    let k = 0.5522848;
    pb.move_to(0.0, -ry);
    pb.cubic_to(rx * k, -ry, rx, -ry * k, rx, 0.0);
    pb.cubic_to(rx, ry * k, rx * k, ry, 0.0, ry);
    pb.cubic_to(-rx * k, ry, -rx, ry * k, -rx, 0.0);
    pb.cubic_to(-rx, -ry * k, -rx * k, -ry, 0.0, -ry);
    pb.close();

    if let Some(path) = pb.finish() {
        let local = Transform::from_rotate(rot_deg).post_translate(cx, cy);
        let mut paint = Paint::default();
        paint.set_color(color);
        paint.anti_alias = true;
        pixmap.fill_path(
            &path,
            &paint,
            FillRule::Winding,
            local.post_concat(tf),
            None,
        );
    }
}

// Join the spine and tail along their tangents. A single silhouette keeps
// the body smooth at small tray sizes and across sharp changes of heading.
fn body_path(pose: &GeckoPose) -> Option<Path> {
    let mut joints = [Vec2::default(); 10];
    joints[..5].copy_from_slice(&pose.spine);
    joints[5..].copy_from_slice(&pose.tail[1..]);
    let mut radius = [4.65, 7.25, 7.95, 6.85, 4.95, 5.65, 6.3, 5.8, 4.3, 2.25];
    for r in &mut radius[..5] {
        *r *= pose.body_width_scale;
    }
    let mut edge = [[Vec2::default(); 10]; 2];
    for (i, p) in joints.iter().enumerate() {
        let prev = joints[i.saturating_sub(1)];
        let next = joints[(i + 1).min(9)];
        let (dx, dy) = (next.x - prev.x, next.y - prev.y);
        let k = radius[i] / (dx * dx + dy * dy).sqrt().max(0.001);
        edge[0][i] = Vec2 {
            x: p.x - dy * k,
            y: p.y + dx * k,
        };
        edge[1][9 - i] = Vec2 {
            x: p.x + dy * k,
            y: p.y - dx * k,
        };
    }
    let mut pb = PathBuilder::new();
    pb.move_to(edge[0][0].x, edge[0][0].y);
    for side in 0..2 {
        let points = &edge[side];
        for pair in points[1..].windows(2) {
            let (a, b) = (pair[0], pair[1]);
            pb.quad_to(a.x, a.y, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
        }
        let (a, b) = (points[9], edge[1 - side][0]);
        pb.line_to(a.x, a.y);
        let (dx, dy) = ((a.y - b.y) * 0.66, (b.x - a.x) * 0.66);
        pb.cubic_to(a.x + dx, a.y + dy, b.x + dx, b.y + dy, b.x, b.y);
    }
    pb.close();
    pb.finish()
}

fn draw_body(
    pixmap: &mut Pixmap,
    pose: &GeckoPose,
    pal: &MorphPalette,
    rim: RimStyle,
    tf: Transform,
    seed: u16,
) {
    let Some(body) = body_path(pose) else { return };
    let mut paint = Paint::default();
    paint.set_color(Color::from_rgba8(94, 45, 19, 34));
    pixmap.fill_path(
        &body,
        &paint,
        FillRule::Winding,
        tf.post_translate(0., 2.),
        None,
    );

    let (color, border) = match rim {
        RimStyle::Soft => (Color::from_rgba8(255, 249, 236, 220), 1.3),
        RimStyle::Sticker => (Color::from_rgba8(255, 253, 248, 255), 2.4),
        RimStyle::None => (Color::TRANSPARENT, 0.),
    };
    if border > 0. {
        paint.set_color(color);
        let stroke = Stroke {
            width: border * 2.,
            line_join: LineJoin::Round,
            ..Stroke::default()
        };
        pixmap.stroke_path(&body, &paint, &stroke, tf, None);
        fill_ellipse(
            pixmap,
            pose.head_pos.x,
            pose.head_pos.y,
            (10.2 + border, 9.1 + border),
            -pose.global_rotation.to_degrees(),
            color,
            tf,
        );
    }
    draw_gecko_limbs(pixmap, pose, pal, tf);
    let skin = |c| mix_color(c, pal.belly, pose.belly_roll * 0.9);
    let front = pose.spine[0];
    let end = pose.tail[5];
    let stops = vec![
        GradientStop::new(0., skin(pal.torso_start)),
        GradientStop::new(0.45, skin(pal.torso_end)),
        GradientStop::new(0.59, skin(pal.tail_base)),
        GradientStop::new(0.76, skin(pal.tail_mid)),
        GradientStop::new(1., skin(pal.tail_tip)),
    ];
    paint.shader = LinearGradient::new(
        Point::from_xy(front.x, front.y),
        Point::from_xy(end.x, end.y),
        stops,
        SpreadMode::Pad,
        Transform::identity(),
    )
    .unwrap_or(Shader::SolidColor(skin(pal.torso_end)));
    pixmap.fill_path(&body, &paint, FillRule::Winding, tf, None);
    if pose.belly_roll < 0.5 {
        for i in 0..(pal.spot_density * 22.) as usize {
            let joint = i % 8 + 1;
            let p = if joint < 5 {
                pose.spine[joint]
            } else {
                pose.tail[joint - 4]
            };
            let phase = seed as f32 * 0.13 + joint as f32 * 2.4 + (i / 8) as f32 * 2.09;
            fill_circle(
                pixmap,
                p.x + phase.sin() * 1.65,
                p.y + phase.cos() * 2.55,
                0.52 + (i % 3) as f32 * 0.21,
                mix_color(pal.spot, pal.torso_end, 0.24),
                tf,
            );
        }
    }
}

fn draw_gecko_limbs(pixmap: &mut Pixmap, pose: &GeckoPose, pal: &MorphPalette, tf: Transform) {
    let limb_color = mix_color(pal.limb, pal.belly, pose.belly_roll * 0.65);
    let toe_tip = mix_color(pal.limb, pal.belly, 0.45);
    let outline = Color::from_rgba(
        pal.outline.red(),
        pal.outline.green(),
        pal.outline.blue(),
        0.82,
    )
    .unwrap_or(pal.outline);

    let anchors = [
        (
            pose.spine[1],
            -1.0_f32,
            pose.leg_swing[0],
            pose.leg_lift[0],
            true,
        ),
        (
            pose.spine[1],
            1.0_f32,
            pose.leg_swing[1],
            pose.leg_lift[1],
            false,
        ),
        (
            pose.spine[3],
            -1.0_f32,
            pose.leg_swing[2],
            pose.leg_lift[2],
            false,
        ),
        (
            pose.spine[3],
            1.0_f32,
            pose.leg_swing[3],
            pose.leg_lift[3],
            false,
        ),
    ];

    for (idx, (anchor, side, swing, lift, is_tap_paw)) in anchors.iter().enumerate() {
        let is_front = idx < 2;
        let reach_forward = if *is_tap_paw {
            pose.paw_tap_reach * 10.2
        } else {
            0.0
        };
        let belly_splay = pose.belly_roll * 2.1;

        let (shoulder, elbow, foot) = if is_front {
            let sh = Vec2 {
                x: anchor.x + 1.0,
                y: anchor.y + side * 5.0 * pose.body_width_scale,
            };
            let el = Vec2 {
                x: sh.x - 1.5 + swing * 3.1 + reach_forward * 0.38,
                y: sh.y + side * (4.3 + belly_splay + lift * 0.65),
            };
            let ft = Vec2 {
                x: el.x + 5.7 + swing * 3.5 + reach_forward * 0.68,
                y: el.y + side * (2.5 - reach_forward * 0.15 + belly_splay * 0.48),
            };
            (sh, el, ft)
        } else {
            let sh = Vec2 {
                x: anchor.x - 1.0,
                y: anchor.y + side * 4.9 * pose.body_width_scale,
            };
            let el = Vec2 {
                x: sh.x + 1.6 + swing * 2.9,
                y: sh.y + side * (4.6 + belly_splay + lift * 0.65),
            };
            let ft = Vec2 {
                x: el.x - 4.9 + swing * 3.4,
                y: el.y + side * (2.7 + belly_splay * 0.48),
            };
            (sh, el, ft)
        };

        let mut pb = PathBuilder::new();
        pb.move_to(shoulder.x, shoulder.y);
        pb.line_to(elbow.x, elbow.y);
        pb.line_to(foot.x, foot.y);
        if let Some(path) = pb.finish() {
            let mut stroke = Stroke {
                width: 4.9,
                line_cap: LineCap::Round,
                line_join: LineJoin::Round,
                ..Stroke::default()
            };
            let mut p_out = Paint::default();
            p_out.set_color(outline);
            p_out.anti_alias = true;
            pixmap.stroke_path(&path, &p_out, &stroke, tf, None);

            stroke.width = 3.7;
            let mut p_fill = Paint::default();
            p_fill.set_color(limb_color);
            p_fill.anti_alias = true;
            pixmap.stroke_path(&path, &p_fill, &stroke, tf, None);
        }

        let base_ang = (foot.y - elbow.y).atan2(foot.x - elbow.x);
        for t_i in -2_i32..=2 {
            let ang = base_ang + (t_i as f32) * 0.42;
            let len = if t_i == 0 {
                2.72
            } else if t_i.abs() == 1 {
                2.42
            } else {
                1.92
            };
            let tx = foot.x + ang.cos() * len;
            let ty = foot.y + ang.sin() * len;
            let mut tb = PathBuilder::new();
            tb.move_to(foot.x, foot.y);
            tb.line_to(tx, ty);
            if let Some(tpath) = tb.finish() {
                let mut tpaint = Paint::default();
                tpaint.set_color(toe_tip);
                tpaint.anti_alias = true;
                let tstroke = Stroke {
                    width: 1.45,
                    line_cap: LineCap::Round,
                    ..Stroke::default()
                };
                pixmap.stroke_path(&tpath, &tpaint, &tstroke, tf, None);
            }
        }
    }
}

fn stroke_curve(
    image: &mut Pixmap,
    tf: Transform,
    a: (f32, f32),
    control: (f32, f32),
    b: (f32, f32),
    color: Color,
    width: f32,
) {
    let mut pb = PathBuilder::new();
    pb.move_to(a.0, a.1);
    pb.quad_to(control.0, control.1, b.0, b.1);
    if let Some(path) = pb.finish() {
        let stroke = Stroke {
            width,
            line_cap: LineCap::Round,
            ..Stroke::default()
        };
        let mut paint = Paint::default();
        paint.set_color(color);
        image.stroke_path(&path, &paint, &stroke, tf, None);
    }
}

fn draw_head_and_face(
    pixmap: &mut Pixmap,
    pose: &GeckoPose,
    behavior: GeckoBehavior,
    pal: &MorphPalette,
    tf: Transform,
) {
    // Keep the head attached to the moving neck, with a slight turn towards the viewer.
    let face = Transform::from_rotate((pose.head_tilt * 0.8 - pose.global_rotation).to_degrees())
        .post_translate(pose.head_pos.x, pose.head_pos.y)
        .post_concat(tf);
    let side = pose.global_rotation.cos();
    let nose = side * 4.5;
    let base = mix_color(pal.head, pal.belly, pose.belly_roll * 0.88);
    let smile = Color::from_rgba8(97, 47, 23, 225);
    let cheek = mix_color(base, pal.blush, 0.38 + pose.happy_amount * 0.42);
    fill_ellipse(pixmap, 0., 0., (10.2, 9.1), 0., base, face);
    fill_ellipse(pixmap, nose * 0.24, 5.1, (7.4, 3.6), 0., pal.belly, face);
    for sign in [-1.0_f32, 1.] {
        let x = nose * 0.42 + sign * 5.6;
        let y = -0.9 - side * sign * 0.7;
        let radius = 2.95 - (sign * side).max(0.) * 1.10
            + if behavior == GeckoBehavior::RightClickTilt {
                0.3
            } else {
                0.
            };
        fill_ellipse(pixmap, x, y + 3., (radius * 0.86, 1.08), 0., cheek, face);
        if pose.sleeping || pose.happy_amount > 0.2 || pose.blink_closed > 0.75 {
            let lift = if pose.happy_amount > 0.2 { -2.25 } else { 1.65 };
            stroke_curve(
                pixmap,
                face,
                (x - radius * 0.87, y),
                (x, y + lift),
                (x + radius * 0.87, y),
                smile,
                1.15,
            );
        } else {
            let open = 1. - pose.blink_closed;
            let spin = pose.dizzy_phase * 12. * sign;
            let offset = if pose.dizzy_phase > 0. { 0.78 } else { 0. };
            let px = x + pose.eye_look.x * 0.16 + spin.cos() * offset;
            let py = y + (pose.eye_look.y * 0.12 + spin.sin() * offset) * open;
            fill_ellipse(
                pixmap,
                x,
                y,
                (radius, radius * open),
                0.,
                mix_color(pal.iris, pal.pupil, 0.56),
                face,
            );
            fill_ellipse(
                pixmap,
                px,
                py,
                (radius * 0.84, radius * 0.84 * open),
                0.,
                pal.pupil,
                face,
            );
            fill_ellipse(
                pixmap,
                px - radius * 0.23,
                py - radius * 0.32 * open,
                (radius * 0.29, radius * 0.29 * open),
                0.,
                Color::WHITE,
                face,
            );
        }
        fill_circle(pixmap, nose + sign * 1.05, 1.75, 0.32, pal.outline, face);
    }
    stroke_curve(
        pixmap,
        face,
        (nose - 3.3, 3.6),
        (nose, 5.9),
        (nose + 3.1, 3.45),
        smile,
        0.78,
    );
    if pose.tongue_out > 0.04 {
        stroke_curve(
            pixmap,
            face,
            (nose, 4.3),
            (nose + side * 4.6 * pose.tongue_out, 6.7),
            (
                nose + side * 5.4 * pose.tongue_out,
                4.4 - 6.1 * pose.tongue_curl,
            ),
            Color::from_rgba8(239, 123, 143, 255),
            2.5,
        );
    }
}

fn draw_overlays(
    pixmap: &mut Pixmap,
    behavior: GeckoBehavior,
    time: f32,
    w: f32,
    h: f32,
    unit: f32,
) {
    let tf = Transform::from_scale(unit, unit).post_translate(w * 0.5, h * 0.5);

    match behavior {
        GeckoBehavior::HappyWiggle => {
            for i in 0..3 {
                let phase = (time * 1.8 + i as f32 * 0.34).fract();
                let hx = -14.0 + i as f32 * 14.0 + (phase * 6.0).sin() * 2.5;
                let hy = -16.0 - phase * 22.0;
                let alpha = ((1.0 - phase) * 235.0) as u8;
                let heart_color = Color::from_rgba8(255, 92, 118, alpha);
                fill_circle(pixmap, hx - 1.8, hy, 2.1, heart_color, tf);
                fill_circle(pixmap, hx + 1.8, hy, 2.1, heart_color, tf);
                let mut pb = PathBuilder::new();
                pb.move_to(hx - 3.7, hy + 0.7);
                pb.line_to(hx, hy + 4.8);
                pb.line_to(hx + 3.7, hy + 0.7);
                pb.close();
                if let Some(p) = pb.finish() {
                    let mut paint = Paint::default();
                    paint.set_color(heart_color);
                    paint.anti_alias = true;
                    pixmap.fill_path(&p, &paint, FillRule::Winding, tf, None);
                }
            }
        }
        GeckoBehavior::Dizzy => {
            for i in 0..3 {
                let a = time * 5.2 + i as f32 * (std::f32::consts::TAU / 3.0);
                let sx = a.cos() * 16.0;
                let sy = -24.0 + a.sin() * 5.5;
                fill_circle(
                    pixmap,
                    sx,
                    sy,
                    2.4,
                    Color::from_rgba8(255, 214, 54, 240),
                    tf,
                );
                fill_circle(pixmap, sx, sy, 1.1, Color::WHITE, tf);
            }
        }
        GeckoBehavior::Sleep => {
            for i in 0..3 {
                let phase = (time * 0.45 + i as f32 * 0.33).fract();
                let zx = 16.0 + phase * 14.0;
                let zy = -14.0 - phase * 20.0;
                let r = 1.6 + phase * 2.2;
                let alpha = ((1.0 - phase) * 180.0) as u8;
                fill_circle(
                    pixmap,
                    zx,
                    zy,
                    r,
                    Color::from_rgba8(255, 210, 112, alpha),
                    tf,
                );
            }
        }
        _ => {}
    }
}
