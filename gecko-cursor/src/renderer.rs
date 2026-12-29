use tiny_skia::{
    Color, FillRule, LineCap, LineJoin, Paint, PathBuilder, Pixmap, Stroke, Transform,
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

    draw_soft_shadow(pixmap, pose, base_tf);
    if rim_style != RimStyle::None {
        draw_sticker_outline(pixmap, pose, rim_style, base_tf);
    }
    draw_gecko_limbs(pixmap, pose, &pal, base_tf);
    draw_plump_carrot_tail(pixmap, pose, &pal, base_tf);
    draw_torso(pixmap, pose, &pal, base_tf, seed);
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

fn draw_soft_shadow(pixmap: &mut Pixmap, pose: &GeckoPose, tf: Transform) {
    let shadow = Color::from_rgba8(136, 62, 18, 34);
    let spine_r = [4.5, 7.0, 8.0, 6.7, 4.5];
    for (i, p) in pose.spine.iter().enumerate() {
        fill_circle(
            pixmap,
            p.x,
            p.y + 2.6,
            spine_r[i] * pose.body_width_scale,
            shadow,
            tf,
        );
    }
    let tail_r = [4.1, 6.6, 7.2, 5.7, 3.6, 1.5];
    for (i, p) in pose.tail.iter().enumerate() {
        fill_circle(pixmap, p.x, p.y + 2.6, tail_r[i], shadow, tf);
    }
}

fn draw_sticker_outline(pixmap: &mut Pixmap, pose: &GeckoPose, rim_style: RimStyle, tf: Transform) {
    let (rim, pad) = match rim_style {
        RimStyle::Soft => (Color::from_rgba8(245, 239, 229, 200), 1.3),
        RimStyle::Sticker => (Color::from_rgba8(255, 253, 248, 255), 2.4),
        RimStyle::None => return,
    };
    let spine_r = [4.3, 6.9, 7.9, 6.6, 4.4];
    for (i, p) in pose.spine.iter().enumerate() {
        fill_circle(
            pixmap,
            p.x,
            p.y,
            spine_r[i] * pose.body_width_scale + pad,
            rim,
            tf,
        );
    }
    let tail_r = [4.0, 6.6, 7.2, 5.7, 3.6, 1.4];
    for (i, p) in pose.tail.iter().enumerate() {
        fill_circle(pixmap, p.x, p.y, tail_r[i] + pad - 0.1, rim, tf);
    }
    let head_tf = Transform::from_rotate(pose.head_tilt.to_degrees())
        .post_translate(pose.head_pos.x, pose.head_pos.y)
        .post_concat(tf);
    fill_ellipse(pixmap, -1.0, 0.0, (8.4 + pad, 7.7 + pad), 0.0, rim, head_tf);
    fill_ellipse(pixmap, 5.0, 0.0, (5.8 + pad, 4.2 + pad), 0.0, rim, head_tf);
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

fn draw_plump_carrot_tail(
    pixmap: &mut Pixmap,
    pose: &GeckoPose,
    pal: &MorphPalette,
    tf: Transform,
) {
    let radii = [4.9, 5.65, 6.3, 5.8, 4.3, 2.25];
    let outline = Color::from_rgba(
        pal.outline.red(),
        pal.outline.green(),
        pal.outline.blue(),
        0.82,
    )
    .unwrap_or(pal.outline);

    for (i, p) in pose.tail.iter().enumerate() {
        fill_circle(pixmap, p.x, p.y, radii[i] + 0.85, outline, tf);
    }

    let colors = [
        mix_color(pal.torso_end, pal.tail_base, 0.6),
        pal.tail_base,
        pal.tail_mid,
        mix_color(pal.tail_mid, pal.tail_tip, 0.45),
        mix_color(pal.tail_mid, pal.tail_tip, 0.82),
        pal.tail_tip,
    ];

    for (i, p) in pose.tail.iter().enumerate() {
        let c = mix_color(colors[i], pal.belly, pose.belly_roll * 0.9);
        fill_circle(pixmap, p.x, p.y, radii[i], c, tf);
    }

    if pose.belly_roll < 0.5 {
        let crease = Color::from_rgba(
            pal.outline.red(),
            pal.outline.green(),
            pal.outline.blue(),
            0.24,
        )
        .unwrap_or(pal.outline);
        for i in 1..5 {
            let p = pose.tail[i];
            let prev = pose.tail[i - 1];
            let ang = (p.y - prev.y).atan2(p.x - prev.x).to_degrees();
            fill_ellipse(pixmap, p.x, p.y, (0.9, radii[i] * 0.66), ang, crease, tf);
        }
        if pal.spot_density > 0.1 {
            fill_circle(
                pixmap,
                pose.tail[3].x + 1.1,
                pose.tail[3].y - 2.0,
                1.05,
                pal.spot,
                tf,
            );
            fill_circle(
                pixmap,
                pose.tail[4].x - 0.5,
                pose.tail[4].y + 1.4,
                0.95,
                pal.spot,
                tf,
            );
            fill_circle(
                pixmap,
                pose.tail[4].x + 1.2,
                pose.tail[4].y - 1.0,
                0.8,
                pal.spot,
                tf,
            );
        }
    }
}

fn draw_torso(pixmap: &mut Pixmap, pose: &GeckoPose, pal: &MorphPalette, tf: Transform, seed: u16) {
    let radii = [4.65, 7.25, 7.95, 6.85, 4.95];
    let outline = Color::from_rgba(
        pal.outline.red(),
        pal.outline.green(),
        pal.outline.blue(),
        0.82,
    )
    .unwrap_or(pal.outline);

    for (i, p) in pose.spine.iter().enumerate() {
        fill_circle(
            pixmap,
            p.x,
            p.y,
            radii[i] * pose.body_width_scale + 0.85,
            outline,
            tf,
        );
    }

    for (i, p) in pose.spine.iter().enumerate() {
        let dorsal = mix_color(pal.torso_start, pal.torso_end, i as f32 / 4.0);
        let c = mix_color(dorsal, pal.belly, pose.belly_roll * 0.92);
        fill_circle(pixmap, p.x, p.y, radii[i] * pose.body_width_scale, c, tf);
    }

    if pose.belly_roll < 0.5 {
        let highlight = Color::from_rgba8(255, 245, 220, 60);
        for joint in &pose.spine[1..4] {
            fill_ellipse(
                pixmap,
                joint.x,
                joint.y,
                (4.2, 3.0 * pose.body_width_scale),
                0.0,
                highlight,
                tf,
            );
        }
        if pal.spot_density > 0.1 {
            // Same deterministic markings as the 2D H5 renderer.
            let offsets = [
                (0, -1.0, -3.2, 1.05),
                (0, 0.8, 3.0, 0.95),
                (3, -1.4, -4.1, 1.1),
                (1, -2.0, -3.5, 1.2),
                (1, 1.5, 3.6, 1.15),
                (2, -0.5, -4.4, 1.25),
                (2, 0.8, 2.2, 1.1),
                (2, -2.4, 3.8, 1.15),
                (3, 1.2, 3.4, 1.1),
            ];
            let count = if pal.spot_density > 0.65 { 9 } else { 3 };
            for (k, &(joint, x, y, radius)) in offsets.iter().take(count).enumerate() {
                let base = pose.spine[joint];
                let shift = |i: usize| ((seed >> (i % 9)) % 5) as f32 - 2.;
                fill_circle(
                    pixmap,
                    base.x + x + shift(k) * 0.45,
                    base.y + y + shift(k + 3) * 0.4,
                    radius,
                    pal.spot,
                    tf,
                );
            }
        }
    } else {
        let rib = Color::from_rgba8(210, 178, 138, 95);
        for joint in &pose.spine[1..4] {
            fill_ellipse(pixmap, joint.x, joint.y, (1.0, 5.1), 0.0, rib, tf);
        }
    }
}

fn draw_head_and_face(
    pixmap: &mut Pixmap,
    pose: &GeckoPose,
    behavior: GeckoBehavior,
    pal: &MorphPalette,
    tf: Transform,
) {
    let head_tf = Transform::from_rotate(pose.head_tilt.to_degrees())
        .post_translate(pose.head_pos.x, pose.head_pos.y)
        .post_concat(tf);

    let outline = Color::from_rgba(
        pal.outline.red(),
        pal.outline.green(),
        pal.outline.blue(),
        0.82,
    )
    .unwrap_or(pal.outline);
    let head_base = mix_color(pal.head, pal.belly, pose.belly_roll * 0.88);
    let snout_base = mix_color(head_base, pal.belly, 0.14);

    // Sculpted triangular leopard gecko head
    fill_ellipse(pixmap, -1.2, 0.0, (8.6, 8.2), 0.0, outline, head_tf);
    fill_ellipse(pixmap, 5.1, 0.0, (6.7, 4.9), 0.0, outline, head_tf);
    fill_ellipse(pixmap, -1.2, 0.0, (7.9, 7.5), 0.0, head_base, head_tf);
    fill_ellipse(pixmap, 5.1, 0.0, (6.0, 4.3), 0.0, snout_base, head_tf);

    // Curved fleshy pink tongue licking nose/eye
    if pose.tongue_out > 0.04 {
        let len = 7.8 * pose.tongue_out;
        let curl = pose.tongue_curl * 4.0;
        let mut pb = PathBuilder::new();
        pb.move_to(9.4, 0.3);
        pb.quad_to(9.4 + len * 0.6, 0.8 + curl * 0.4, 9.4 + len, 1.0 + curl);
        if let Some(path) = pb.finish() {
            let mut p = Paint::default();
            p.set_color(Color::from_rgba8(223, 88, 112, 255));
            p.anti_alias = true;
            let s = Stroke {
                width: 2.8,
                line_cap: LineCap::Round,
                ..Stroke::default()
            };
            pixmap.stroke_path(&path, &p, &s, head_tf, None);
        }
    }

    if pose.belly_roll < 0.5 && pal.spot_density > 0.2 {
        fill_circle(pixmap, -3.6, -2.5, 0.95, pal.spot, head_tf);
        fill_circle(pixmap, -4.8, 1.6, 1.0, pal.spot, head_tf);
        fill_circle(pixmap, -1.8, 3.6, 0.8, pal.spot, head_tf);
    }

    // Subtle warm cheek flush ONLY when explicitly happy (no permanent cartoon blush)
    if pose.happy_amount > 0.15 {
        let blush_alpha = (pose.happy_amount * 0.32).min(0.32);
        let blush_col = Color::from_rgba(
            pal.blush.red(),
            pal.blush.green(),
            pal.blush.blue(),
            blush_alpha,
        )
        .unwrap_or(pal.blush);
        fill_ellipse(pixmap, 0.8, -5.2, (1.9, 1.15), 0.0, blush_col, head_tf);
        fill_ellipse(pixmap, 0.8, 5.2, (1.9, 1.15), 0.0, blush_col, head_tf);
    }

    // Recessed external ear openings behind jaw corners
    let ear_col = Color::from_rgba8(30, 16, 10, 185);
    fill_ellipse(pixmap, -4.4, -5.05, (0.9, 0.4), -31.5, ear_col, head_tf);
    fill_ellipse(pixmap, -4.4, 5.05, (0.9, 0.4), 31.5, ear_col, head_tf);

    // Natural anatomical nostrils near snout tip
    let nos_col = Color::from_rgba8(38, 20, 12, 185);
    fill_circle(pixmap, 8.65, -1.48, 0.36, nos_col, head_tf);
    fill_circle(pixmap, 8.65, 1.48, 0.36, nos_col, head_tf);

    let iris_luma = pal.iris.red() * 0.299 + pal.iris.green() * 0.587 + pal.iris.blue() * 0.114;
    let is_solid_eclipse = iris_luma < 0.16;

    for side in [-1.0_f32, 1.0_f32] {
        let ex = 2.35;
        let ey = side * 4.55;
        let eye_tf = Transform::from_rotate((side * 0.40_f32).to_degrees())
            .post_translate(ex, ey)
            .post_concat(head_tf);

        if pose.sleeping {
            let mut pb = PathBuilder::new();
            pb.move_to(-2.1, -side * 0.25);
            pb.quad_to(0.0, side * 0.95, 2.1, -side * 0.25);
            if let Some(path) = pb.finish() {
                let mut p = Paint::default();
                p.set_color(Color::from_rgba8(58, 30, 16, 235));
                p.anti_alias = true;
                let s = Stroke {
                    width: 1.2,
                    line_cap: LineCap::Round,
                    ..Stroke::default()
                };
                pixmap.stroke_path(&path, &p, &s, eye_tf, None);
            }
        } else if pose.happy_amount > 0.2 {
            let mut pb = PathBuilder::new();
            pb.move_to(-2.1, side * 0.6);
            pb.quad_to(0.2, -side * 1.4, 2.1, side * 0.6);
            if let Some(path) = pb.finish() {
                let mut p = Paint::default();
                p.set_color(Color::from_rgba8(56, 28, 14, 240));
                p.anti_alias = true;
                let s = Stroke {
                    width: 1.35,
                    line_cap: LineCap::Round,
                    ..Stroke::default()
                };
                pixmap.stroke_path(&path, &p, &s, eye_tf, None);
            }
        } else if pose.belly_roll > 0.52 && pose.dizzy_phase > 0.0 {
            fill_circle(
                pixmap,
                0.0,
                0.0,
                2.35,
                Color::from_rgba8(242, 237, 226, 255),
                eye_tf,
            );
            let spin = pose.dizzy_phase * 12.0 * side;
            let px = spin.cos() * 0.9;
            let py = spin.sin() * 0.9;
            fill_circle(
                pixmap,
                px,
                py,
                1.05,
                Color::from_rgba8(38, 22, 16, 255),
                eye_tf,
            );
        } else {
            let rx = if behavior == GeckoBehavior::RightClickTilt {
                3.0
            } else {
                2.82
            };
            let ry = if behavior == GeckoBehavior::RightClickTilt {
                2.18
            } else {
                2.0
            };

            let lid_rim = Color::from_rgba8(42, 24, 14, 200);
            fill_ellipse(
                pixmap,
                0.0,
                0.0,
                (rx + 0.34, ry + 0.32),
                0.0,
                lid_rim,
                eye_tf,
            );
            fill_ellipse(pixmap, 0.0, 0.0, (rx, ry), 0.0, pal.iris, eye_tf);

            let px = pose.eye_look.x * 0.42;
            let py = pose.eye_look.y * 0.42;
            if !is_solid_eclipse {
                let slit_w = if behavior == GeckoBehavior::MiddleClickCrouch {
                    1.15
                } else if behavior == GeckoBehavior::RightClickTilt {
                    0.92
                } else {
                    0.52
                };
                fill_ellipse(pixmap, px, py, (slit_w, ry * 0.84), 0.0, pal.pupil, eye_tf);
            }

            fill_ellipse(
                pixmap,
                px - 0.65,
                py - 0.5,
                (0.55, 0.38),
                -18.0,
                Color::from_rgba8(255, 253, 248, 235),
                eye_tf,
            );

            if pose.blink_closed > 0.08 {
                fill_ellipse(
                    pixmap,
                    0.0,
                    0.0,
                    (rx + 0.4, (ry + 0.4) * pose.blink_closed),
                    0.0,
                    head_base,
                    eye_tf,
                );
            }
        }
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
