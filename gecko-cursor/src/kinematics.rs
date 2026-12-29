use crate::params::resolve_dizzy_eye_phase;
use crate::state::{GeckoBehavior, GeckoBrain};

#[derive(Debug, Clone, Copy, Default)]
pub struct Vec2 {
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone, Copy, Default)]
struct SpringChannel {
    x: f32,
    v: f32,
}

impl SpringChannel {
    fn new(init: f32) -> Self {
        Self { x: init, v: 0.0 }
    }

    /// 240Hz implicit substepped second-order damped spring.
    fn step(&mut self, goal: f32, omega: f32, zeta: f32, dt: f32) -> f32 {
        let dt = dt.clamp(0.001, 0.08);
        let steps = ((dt * 240.0).ceil() as u32).max(1);
        let h = dt / (steps as f32);
        for _ in 0..steps {
            self.v =
                (self.v + omega * omega * h * (goal - self.x)) / (1.0 + 2.0 * zeta * omega * h);
            self.x += self.v * h;
        }
        self.x
    }
}

pub struct GeckoPose {
    pub spine: [Vec2; 5],
    pub tail: [Vec2; 6],
    pub head_pos: Vec2,
    pub head_tilt: f32,
    pub leg_swing: [f32; 4],
    pub leg_lift: [f32; 4],
    pub body_width_scale: f32,
    pub eye_look: Vec2,
    pub tongue_out: f32,
    pub tongue_curl: f32,
    pub paw_tap_reach: f32,
    pub belly_roll: f32,
    pub sleeping: bool,
    pub happy_amount: f32,
    pub dizzy_phase: f32,
    pub blink_closed: f32,
    pub global_rotation: f32,
}

/// Stateful second-order spring & weighted inertial Carrot-Tail motion rig.
pub struct GeckoMotionRig {
    head_tilt: SpringChannel,
    squash: SpringChannel,
    width: SpringChannel,
    length: SpringChannel,
    turn_bend: SpringChannel,
    wave_amp: SpringChannel,
    idle_weight: SpringChannel,
    belly_roll: SpringChannel,
    sleep_curl: SpringChannel,
    paw: SpringChannel,
    tongue: SpringChannel,
    leg_swing: [SpringChannel; 4],
    leg_lift: [SpringChannel; 4],
    tail_angles: [SpringChannel; 5],
    gait_phase: f32,
}

impl Default for GeckoMotionRig {
    fn default() -> Self {
        Self {
            head_tilt: SpringChannel::new(0.0),
            squash: SpringChannel::new(0.0),
            width: SpringChannel::new(1.0),
            length: SpringChannel::new(1.0),
            turn_bend: SpringChannel::new(0.0),
            wave_amp: SpringChannel::new(0.65),
            idle_weight: SpringChannel::new(1.0),
            belly_roll: SpringChannel::new(0.0),
            sleep_curl: SpringChannel::new(0.0),
            paw: SpringChannel::new(0.0),
            tongue: SpringChannel::new(0.0),
            leg_swing: [SpringChannel::default(); 4],
            leg_lift: [SpringChannel::default(); 4],
            tail_angles: [SpringChannel::default(); 5],
            gait_phase: 0.0,
        }
    }
}

impl GeckoMotionRig {
    pub fn solve(&mut self, brain: &GeckoBrain, dt: f32) -> GeckoPose {
        let dt = dt.clamp(0.001, 0.08);
        let t = brain.total_time;
        let st = brain.state_elapsed;
        let b = brain.behavior;

        let mut global_rotation = match b {
            GeckoBehavior::ScrollClimbUp => -std::f32::consts::FRAC_PI_2,
            GeckoBehavior::ScrollClimbDown => std::f32::consts::FRAC_PI_2,
            GeckoBehavior::Sleep => -0.34,
            GeckoBehavior::Dizzy => (st * 6.5).sin() * 0.22 - 0.14,
            GeckoBehavior::TailChase => brain.heading + st * 4.2,
            _ => brain.heading,
        };

        match b {
            GeckoBehavior::Crawl => {
                let speed_factor = (brain.move_speed / 195.0).clamp(0.55, 2.1);
                self.gait_phase += dt * 9.8 * speed_factor;
            }
            GeckoBehavior::TailChase => self.gait_phase += dt * 11.2,
            GeckoBehavior::ScrollClimbUp => self.gait_phase += dt * 13.5,
            GeckoBehavior::ScrollClimbDown => self.gait_phase -= dt * 13.5,
            GeckoBehavior::HappyWiggle => self.gait_phase += dt * 10.5,
            _ => self.gait_phase += dt * 2.2,
        }
        let phase = self.gait_phase;

        let breath = if b == GeckoBehavior::Sleep {
            (t * 1.55).sin() * 0.052
        } else {
            (t * 2.9).sin() * 0.022
        };

        let mut target_squash = brain.accel_push * 0.14;
        let mut target_w = 1.0 + breath;
        let mut target_l = 1.0;

        match b {
            GeckoBehavior::MiddleClickCrouch => {
                target_squash = -0.16;
                target_w = 1.15 + breath;
                target_l = 0.9;
            }
            GeckoBehavior::DragTug => {
                target_squash = -0.12 + (t * 14.0).sin() * 0.04;
                target_w = 1.08 + breath;
                target_l = 0.95;
            }
            GeckoBehavior::Typing => {
                target_squash = -brain.backspace_recoil * 0.14 + brain.typing_pulse * 0.05;
            }
            GeckoBehavior::Sleep => {
                target_squash = -0.1;
                target_w = 1.1 + breath;
                target_l = 0.94;
            }
            GeckoBehavior::Dizzy => {
                target_squash = (st * 12.0).sin() * 0.06;
                target_w = 1.06;
                target_l = 0.96;
            }
            GeckoBehavior::LeftClickPaw => {
                target_squash = ((st.min(0.56) / 0.56) * std::f32::consts::PI).sin() * 0.12;
            }
            GeckoBehavior::LeftClickLick => {
                target_squash = ((st.min(0.78) / 0.78) * std::f32::consts::PI).sin() * 0.08;
            }
            _ => {}
        }

        let squash = self.squash.step(target_squash, 15.0, 0.44, dt);
        let body_width_scale = self.width.step(target_w - squash * 0.25, 13.5, 0.65, dt);
        let body_length_scale = self.length.step(target_l + squash * 0.28, 13.5, 0.65, dt);

        let target_turn_bend = if b == GeckoBehavior::TailChase {
            0.88
        } else {
            (-brain.turn_rate * 0.16).clamp(-1.0, 1.0)
        };
        let turn_bend = self.turn_bend.step(target_turn_bend, 12.0, 0.6, dt);
        let sleep_curl = self.sleep_curl.step(
            if b == GeckoBehavior::Sleep { 1.0 } else { 0.0 },
            7.5,
            0.72,
            dt,
        );
        let belly_roll = self.belly_roll.step(
            if b == GeckoBehavior::Dizzy { 1.0 } else { 0.0 },
            11.5,
            0.56,
            dt,
        );

        let target_wave_amp = match b {
            GeckoBehavior::Crawl => 5.8 * (brain.move_speed / 220.0).clamp(0.55, 1.45),
            GeckoBehavior::TailChase => 3.2,
            GeckoBehavior::DragTug => 2.8,
            GeckoBehavior::ScrollClimbUp | GeckoBehavior::ScrollClimbDown => 5.2,
            GeckoBehavior::MiddleClickCrouch => 0.85,
            GeckoBehavior::HappyWiggle => 2.9,
            GeckoBehavior::Sleep => 0.2,
            _ => 0.65,
        };
        let wave_amp = self.wave_amp.step(target_wave_amp, 11.0, 0.72, dt);
        let idle_weight = self.idle_weight.step(
            if b == GeckoBehavior::Idle { 1.0 } else { 0.0 },
            10.0,
            0.75,
            dt,
        );

        let mut spine = [Vec2::default(); 5];
        for (i, node) in spine.iter_mut().enumerate() {
            let u = i as f32 / 4.0;
            let base_x = (16.5 - u * 33.0) * body_length_scale;
            let turn_arc = (u * std::f32::consts::PI).sin() * turn_bend * 7.2;
            let idle_grace = (u * std::f32::consts::PI * 1.15).sin() * 1.75 * idle_weight;
            let crawl_wave = (phase - u * 3.35).sin() * wave_amp * (0.36 + 0.64 * u);
            let sleep_arc = (u * 1.65).sin() * 4.0;
            let dizzy_wobble = (st * 11.5 + u * 2.2).sin() * 2.6 * belly_roll;
            let awake_lat = idle_grace + crawl_wave + turn_arc + dizzy_wobble;
            *node = Vec2 {
                x: base_x,
                y: awake_lat * (1.0 - sleep_curl) + sleep_arc * sleep_curl,
            };
        }

        // 5-segment weighted inertial plump Carrot-Tail chain
        let mut tail = [Vec2::default(); 6];
        tail[0] = spine[4];
        let seg_len = 6.7;
        let mut abs_angle = std::f32::consts::PI;

        for i in 0..5 {
            let u = (i + 1) as f32 / 5.0;
            let mut seg_omega = 10.5 - (i as f32) * 1.05;
            let mut seg_zeta = 0.56 - (i as f32) * 0.045;

            let target_rel = match b {
                GeckoBehavior::Sleep => {
                    seg_omega = 6.2;
                    seg_zeta = 0.78;
                    -(0.46 + (i as f32) * 0.068) + (t * 1.55).sin() * 0.015
                }
                GeckoBehavior::TailChase => {
                    seg_omega = 11.0;
                    seg_zeta = 0.62;
                    0.44 + (i as f32) * 0.055
                }
                GeckoBehavior::MiddleClickCrouch => {
                    seg_omega = 24.0;
                    seg_zeta = 0.42;
                    let tip_weight = u.powf(1.85);
                    (t * 28.0 - (i as f32) * 1.15).sin() * (0.48 * tip_weight)
                }
                GeckoBehavior::DragTug => {
                    seg_omega = 15.0;
                    seg_zeta = 0.48;
                    (t * 16.0 - (i as f32) * 0.85).sin() * (0.28 + 0.14 * u)
                }
                GeckoBehavior::HappyWiggle => {
                    seg_omega = 12.0;
                    seg_zeta = 0.48;
                    (t * 10.5 - (i as f32) * 0.85).sin() * (0.24 + 0.14 * u)
                }
                GeckoBehavior::Dizzy => (st * 10.0 - (i as f32) * 0.9).sin() * 0.22,
                _ => {
                    let idle_curve = if b == GeckoBehavior::Idle {
                        -0.14 * (0.6 + u * 0.5) + (t * 1.8 - (i as f32) * 0.6).sin() * 0.04
                    } else {
                        0.0
                    };
                    let turn_whip = -turn_bend * (0.26 + 0.16 * u);
                    let speed_norm = if b == GeckoBehavior::Crawl {
                        (brain.move_speed / 200.0).min(1.5)
                    } else if matches!(
                        b,
                        GeckoBehavior::ScrollClimbUp | GeckoBehavior::ScrollClimbDown
                    ) {
                        1.1
                    } else {
                        0.18
                    };
                    let crawl_sway = (phase - 2.9 - (i as f32) * 0.85).sin()
                        * (0.25 * speed_norm * (0.7 + 0.6 * u));
                    idle_curve + turn_whip + crawl_sway
                }
            };

            let rel_angle = self.tail_angles[i].step(target_rel, seg_omega, seg_zeta, dt);
            if i == 0 {
                let slope_hint = ((spine[4].y - spine[3].y) * 0.045).clamp(-0.55, 0.55);
                abs_angle = std::f32::consts::PI + slope_hint + rel_angle;
            } else {
                abs_angle += rel_angle;
            }
            let prev = tail[i];
            tail[i + 1] = Vec2 {
                x: prev.x + abs_angle.cos() * seg_len,
                y: prev.y + abs_angle.sin() * seg_len,
            };
        }

        let neck = spine[0];
        let head_pos = Vec2 {
            x: neck.x + 8.6 * body_length_scale - brain.backspace_recoil * 2.2,
            y: neck.y
                + if b == GeckoBehavior::Crawl {
                    (phase + 0.5).sin() * 1.25
                } else {
                    0.0
                }
                + turn_bend * 1.9,
        };

        let target_head_tilt = match b {
            GeckoBehavior::RightClickTilt => 0.36 + (st * 4.2).sin() * 0.05,
            GeckoBehavior::HoverPointer => 0.16 + (t * 2.8).sin() * 0.03,
            GeckoBehavior::Typing => (brain.typing_paw_side as f32) * 0.12 * brain.typing_pulse,
            GeckoBehavior::DragTug => (t * 14.0).sin() * 0.18,
            GeckoBehavior::HappyWiggle => (t * 9.5).sin() * 0.19,
            GeckoBehavior::LeftClickLick => {
                0.2 * ((st.min(0.78) / 0.78) * std::f32::consts::PI).sin()
            }
            GeckoBehavior::Sleep => 0.22,
            _ => (spine[0].y - spine[1].y) * 0.045 - turn_bend * 0.22,
        };
        let head_tilt = self.head_tilt.step(target_head_tilt, 13.5, 0.56, dt);

        let mut target_swings = [0.0_f32; 4];
        let mut target_lifts = [0.0_f32; 4];

        match b {
            GeckoBehavior::Crawl
            | GeckoBehavior::TailChase
            | GeckoBehavior::ScrollClimbUp
            | GeckoBehavior::ScrollClimbDown => {
                let amp = if b == GeckoBehavior::Crawl {
                    (0.72 + brain.move_speed / 360.0).min(1.15)
                } else if b == GeckoBehavior::TailChase {
                    1.05
                } else {
                    1.32
                };
                let offsets = [0.0, std::f32::consts::PI, std::f32::consts::PI, 0.0];
                for i in 0..4 {
                    let p = phase + offsets[i];
                    let s = p.sin() + 0.22 * (2.0 * p).sin();
                    let vel = p.cos();
                    target_swings[i] = s * amp;
                    target_lifts[i] = if vel > 0.0 { vel.powf(1.3) } else { 0.0 };
                }
            }
            GeckoBehavior::Typing => {
                let p = brain.typing_pulse;
                if brain.typing_paw_side > 0 {
                    target_swings = [0.95 * p, -0.25, -0.15, -0.15];
                    target_lifts = [0.85 * p, 0.0, 0.0, 0.0];
                } else {
                    target_swings = [-0.25, 0.95 * p, -0.15, -0.15];
                    target_lifts = [0.0, 0.85 * p, 0.0, 0.0];
                }
            }
            GeckoBehavior::HoverPointer => {
                target_swings = [0.68, -0.1, -0.18, -0.18];
                target_lifts = [0.52, 0.0, 0.0, 0.0];
            }
            GeckoBehavior::DragTug => {
                let tug = (t * 14.0).sin() * 0.32;
                target_swings = [0.5 + tug, 0.5 - tug, -0.72, -0.72];
            }
            GeckoBehavior::Dizzy => {
                let k1 = (st * 16.5).sin();
                let k2 = (st * 16.5 + 1.9).sin();
                target_swings = [k1, -k2, k2, -k1];
                target_lifts = [0.7; 4];
            }
            GeckoBehavior::Sleep => {
                target_swings = [-0.44, -0.44, 0.56, 0.56];
            }
            GeckoBehavior::MiddleClickCrouch => {
                target_swings = [0.34, 0.34, -0.4, -0.4];
            }
            _ => {}
        }

        let mut leg_swing = [0.0_f32; 4];
        let mut leg_lift = [0.0_f32; 4];
        for i in 0..4 {
            leg_swing[i] = self.leg_swing[i].step(target_swings[i], 22.0, 0.85, dt);
            leg_lift[i] = self.leg_lift[i]
                .step(target_lifts[i], 24.0, 0.9, dt)
                .max(0.0);
        }

        let raw_paw = if b == GeckoBehavior::LeftClickPaw {
            ((st.min(0.56) / 0.56) * std::f32::consts::PI)
                .sin()
                .max(0.0)
        } else if b == GeckoBehavior::HoverPointer {
            0.48
        } else {
            0.0
        };
        let paw_tap_reach = self.paw.step(raw_paw, 22.0, 0.55, dt).max(0.0);

        let lick_prog = if b == GeckoBehavior::LeftClickLick {
            (st / 0.78).min(1.0)
        } else {
            0.0
        };
        let raw_tongue = if b == GeckoBehavior::LeftClickLick {
            (lick_prog * std::f32::consts::PI).sin()
        } else {
            0.0
        };
        let tongue_out = self.tongue.step(raw_tongue, 24.0, 0.52, dt).max(0.0);
        let tongue_curl = if b == GeckoBehavior::LeftClickLick {
            (lick_prog * std::f32::consts::PI * 1.35).sin()
        } else {
            0.0
        };

        let to_cursor_x = (brain.cursor_x - brain.pet_x) as f32;
        let to_cursor_y = (brain.cursor_y - brain.pet_y) as f32;
        let cos_r = (-global_rotation).cos();
        let sin_r = (-global_rotation).sin();
        let local_cx = to_cursor_x * cos_r - to_cursor_y * sin_r;
        let local_cy = to_cursor_x * sin_r + to_cursor_y * cos_r;
        let c_len = (local_cx * local_cx + local_cy * local_cy).sqrt().max(1.0);
        let eye_look = Vec2 {
            x: (local_cx / c_len) * 1.2,
            y: (local_cy / c_len) * 1.2,
        };

        let mut blink_closed = if brain.blink_phase > 0.0 {
            (brain.blink_phase * std::f32::consts::PI).sin()
        } else {
            0.0
        };
        if b == GeckoBehavior::LeftClickLick && lick_prog > 0.62 && lick_prog < 0.95 {
            let content_blink = (((lick_prog - 0.62) / 0.33) * std::f32::consts::PI).sin() * 0.75;
            blink_closed = blink_closed.max(content_blink);
        }

        if b == GeckoBehavior::RightClickTilt {
            global_rotation += 0.08 * (st * 4.0).sin().max(0.0);
        }

        GeckoPose {
            spine,
            tail,
            head_pos,
            head_tilt,
            leg_swing,
            leg_lift,
            body_width_scale,
            eye_look,
            tongue_out,
            tongue_curl,
            paw_tap_reach,
            belly_roll,
            sleeping: b == GeckoBehavior::Sleep,
            happy_amount: if b == GeckoBehavior::HappyWiggle {
                1.0
            } else {
                0.0
            },
            dizzy_phase: resolve_dizzy_eye_phase(b, st),
            blink_closed,
            global_rotation,
        }
    }
}
