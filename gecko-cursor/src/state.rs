use std::time::Instant;

use crate::params::{SLEEP_AFTER_SECS, TYPING_FADE_DELAY_SECS, TYPING_MIN_OPACITY};
use crate::platform::CursorIntent;

/// Cursor attachment mode:
/// - `Cursor`: Gecko IS the cursor (1:1 snout hotspot lock + OS arrow replacement on Windows)
/// - `Follow`: Traditional companion pet trailing behind the native OS arrow
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CursorMode {
    Cursor,
    Follow,
}

/// High-level behavioral state of the Leopard Gecko.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum GeckoBehavior {
    Idle,
    Crawl,
    HoverPointer,
    Typing,
    DragTug,
    TailChase,
    LeftClickPaw,
    LeftClickLick,
    RightClickTilt,
    MiddleClickCrouch,
    ScrollClimbUp,
    ScrollClimbDown,
    HappyWiggle,
    Dizzy,
    Sleep,
}

impl GeckoBehavior {
    /// Adaptive target refresh interval to minimize CPU & battery overhead.
    pub fn frame_interval_ms(self, hidden: bool) -> Option<u64> {
        if hidden {
            return None; // True ControlFlow::Wait -> 0 wakeups/sec!
        }
        match self {
            GeckoBehavior::Sleep => Some(166), // ~6 FPS slow breathing
            GeckoBehavior::Idle | GeckoBehavior::HoverPointer => Some(50), // ~20 FPS calm idle
            _ => Some(16),                     // ~60 FPS crisp locomotion & reactions
        }
    }

    /// Sprite sheet animation key matching `sprites/gecko_sheet.json`.
    pub fn sprite_key(self) -> &'static str {
        match self {
            GeckoBehavior::Idle => "idle",
            GeckoBehavior::Crawl => "crawl",
            GeckoBehavior::HoverPointer => "paw_tap",
            GeckoBehavior::Typing => "paw_tap",
            GeckoBehavior::DragTug => "crouch",
            GeckoBehavior::TailChase => "crawl",
            GeckoBehavior::LeftClickPaw => "paw_tap",
            GeckoBehavior::LeftClickLick => "tongue_lick",
            GeckoBehavior::RightClickTilt => "head_tilt",
            GeckoBehavior::MiddleClickCrouch => "crouch",
            GeckoBehavior::ScrollClimbUp => "climb_up",
            GeckoBehavior::ScrollClimbDown => "climb_down",
            GeckoBehavior::HappyWiggle => "happy",
            GeckoBehavior::Dizzy => "dizzy",
            GeckoBehavior::Sleep => "sleep",
        }
    }
}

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

#[derive(Debug, Clone, Copy)]
struct MotionSample {
    time: Instant,
    dx: f64,
    speed: f64,
}

pub struct GeckoBrain {
    pub behavior: GeckoBehavior,
    pub cursor_mode: CursorMode,
    pub cursor_intent: CursorIntent,
    pub pet_size_px: f64,
    pub state_elapsed: f32,
    pub total_time: f32,
    pub idle_seconds: f32,

    /// Cursor tracking in logical units
    pub cursor_x: f64,
    pub cursor_y: f64,
    pub pet_x: f64,
    pub pet_y: f64,
    pub heading: f32,
    pub move_speed: f32,
    /// Angular turn rate (rad/s) driving spinal turn-arc & inertial tail whip
    pub turn_rate: f32,
    /// Normalized acceleration (+1 stretch) / braking (-1 squash)
    pub accel_push: f32,

    /// Typing Bongo-Cat rhythm & 1.5s continuous typing auto-opacity fade
    pub typing_paw_side: i8,
    pub typing_pulse: f32,
    pub backspace_recoil: f32,
    pub typing_opacity: f32,
    typing_streak_secs: f32,
    last_key_time_secs: f32,

    /// Natural eye-blink timer
    pub blink_phase: f32,
    next_blink_in: f32,

    /// Interaction toggles & gesture detectors
    prev_speed: f32,
    left_held: bool,
    left_down_x: f64,
    left_down_y: f64,
    left_click_toggle: bool,
    middle_held: bool,
    reaction_lock_remaining: f32,
    samples: Vec<MotionSample>,
    last_move_instant: Instant,
}

impl GeckoBrain {
    pub fn new(initial_x: f64, initial_y: f64) -> Self {
        let now = Instant::now();
        let mut brain = Self {
            behavior: GeckoBehavior::Idle,
            cursor_mode: CursorMode::Cursor,
            cursor_intent: CursorIntent::Default,
            pet_size_px: 128.0,
            state_elapsed: 0.0,
            total_time: 0.0,
            idle_seconds: 0.0,
            cursor_x: initial_x,
            cursor_y: initial_y,
            pet_x: initial_x + 36.0,
            pet_y: initial_y + 28.0,
            heading: -0.52,
            move_speed: 0.0,
            turn_rate: 0.0,
            accel_push: 0.0,
            typing_paw_side: 1,
            typing_pulse: 0.0,
            backspace_recoil: 0.0,
            typing_opacity: 1.0,
            typing_streak_secs: 0.0,
            last_key_time_secs: -10.0,
            blink_phase: 0.0,
            next_blink_in: 3.4,
            prev_speed: 0.0,
            left_held: false,
            left_down_x: initial_x,
            left_down_y: initial_y,
            left_click_toggle: false,
            middle_held: false,
            reaction_lock_remaining: 0.0,
            samples: Vec::with_capacity(48),
            last_move_instant: now,
        };
        brain.snap_to_hotspot();
        brain
    }

    pub fn snap_to_hotspot(&mut self) {
        if self.cursor_mode == CursorMode::Cursor {
            let snout_offset = self.pet_size_px * 0.25;
            self.pet_x = self.cursor_x - (self.heading as f64).cos() * snout_offset;
            self.pet_y = self.cursor_y - (self.heading as f64).sin() * snout_offset;
        }
    }

    pub fn set_cursor_intent(&mut self, intent: CursorIntent) {
        self.cursor_intent = intent;
        if self.reaction_lock_remaining > 0.0
            || self.middle_held
            || matches!(
                self.behavior,
                GeckoBehavior::HappyWiggle | GeckoBehavior::Dizzy | GeckoBehavior::Typing
            )
        {
            return;
        }

        match intent {
            CursorIntent::Grab => self.set_behavior(GeckoBehavior::DragTug, 0.0),
            CursorIntent::Wait => self.set_behavior(GeckoBehavior::TailChase, 0.0),
            CursorIntent::Pointer if self.move_speed < 48.0 => {
                self.set_behavior(GeckoBehavior::HoverPointer, 0.0);
            }
            CursorIntent::Default | CursorIntent::Text => {
                if matches!(
                    self.behavior,
                    GeckoBehavior::HoverPointer | GeckoBehavior::DragTug | GeckoBehavior::TailChase
                ) {
                    self.set_behavior(GeckoBehavior::Idle, 0.0);
                }
            }
            _ => {}
        }
    }

    pub fn release_inputs(&mut self) {
        self.left_held = false;
        self.middle_held = false;
        self.samples.clear();
        self.reaction_lock_remaining = 0.0;
        self.set_behavior(GeckoBehavior::Idle, 0.0);
    }

    pub fn handle_input(&mut self, event: MouseInputEvent, now: Instant) {
        self.idle_seconds = 0.0;

        match event {
            MouseInputEvent::Move { x, y } => {
                let dt = now
                    .saturating_duration_since(self.last_move_instant)
                    .as_secs_f64()
                    .clamp(0.004, 0.25);
                let dx = x - self.cursor_x;
                let dy = y - self.cursor_y;
                let dist = (dx * dx + dy * dy).sqrt();
                let speed = dist / dt;

                self.cursor_x = x;
                self.cursor_y = y;
                self.last_move_instant = now;

                if dist > 4.0 {
                    // Moving the mouse restores full opacity after typing fade.
                    self.typing_streak_secs = 0.0;
                }

                if dist > 0.5 {
                    self.samples.push(MotionSample {
                        time: now,
                        dx,
                        speed,
                    });
                    self.prune_and_detect_shake(now);
                }

                // Detect click-and-drag tug-of-war across desktop windows
                if self.left_held {
                    let drag_dist =
                        ((x - self.left_down_x).powi(2) + (y - self.left_down_y).powi(2)).sqrt();
                    if drag_dist > 10.0 {
                        self.set_behavior(GeckoBehavior::DragTug, 0.0);
                        return;
                    }
                }

                if self.reaction_lock_remaining <= 0.0
                    && !self.middle_held
                    && dist > 1.5
                    && self.behavior != GeckoBehavior::HappyWiggle
                    && self.behavior != GeckoBehavior::Dizzy
                {
                    if self.cursor_intent == CursorIntent::Wait {
                        self.set_behavior(GeckoBehavior::TailChase, 0.0);
                    } else if self.cursor_intent == CursorIntent::Grab {
                        self.set_behavior(GeckoBehavior::DragTug, 0.0);
                    } else {
                        self.set_behavior(GeckoBehavior::Crawl, 0.0);
                    }
                }
            }
            MouseInputEvent::LeftDown => {
                self.left_held = true;
                self.left_down_x = self.cursor_x;
                self.left_down_y = self.cursor_y;
                self.typing_streak_secs = 0.0;
                self.left_click_toggle = !self.left_click_toggle;
                let next = if self.left_click_toggle {
                    GeckoBehavior::LeftClickPaw
                } else {
                    GeckoBehavior::LeftClickLick
                };
                let lock = if next == GeckoBehavior::LeftClickLick {
                    0.78
                } else {
                    0.56
                };
                self.set_behavior(next, lock);
            }
            MouseInputEvent::LeftUp => {
                self.left_held = false;
                if self.behavior == GeckoBehavior::DragTug {
                    self.set_behavior(GeckoBehavior::Idle, 0.0);
                }
            }
            MouseInputEvent::RightDown => {
                self.typing_streak_secs = 0.0;
                self.set_behavior(GeckoBehavior::RightClickTilt, 1.15);
            }
            MouseInputEvent::MiddleDown => {
                self.middle_held = true;
                self.set_behavior(GeckoBehavior::MiddleClickCrouch, 0.95);
            }
            MouseInputEvent::MiddleUp => {
                self.middle_held = false;
                if self.behavior == GeckoBehavior::MiddleClickCrouch {
                    self.reaction_lock_remaining = 0.2;
                }
            }
            MouseInputEvent::Scroll { delta_y } => {
                if delta_y.abs() > 0.01 {
                    let climb = if delta_y > 0.0 {
                        GeckoBehavior::ScrollClimbUp
                    } else {
                        GeckoBehavior::ScrollClimbDown
                    };
                    self.set_behavior(climb, 0.65);
                }
            }
            MouseInputEvent::KeyPress { is_backspace } => {
                let gap = self.total_time - self.last_key_time_secs;
                if gap <= 1.25 {
                    self.typing_streak_secs += gap.clamp(0.05, 0.45);
                } else {
                    self.typing_streak_secs = 0.12;
                }
                self.last_key_time_secs = self.total_time;
                self.typing_paw_side = -self.typing_paw_side;
                self.typing_pulse = 1.0;
                if is_backspace {
                    self.backspace_recoil = 1.0;
                }
                if self.behavior == GeckoBehavior::LeftClickPaw
                    || self.behavior == GeckoBehavior::LeftClickLick
                {
                    self.reaction_lock_remaining = 0.0;
                }
                self.set_behavior(GeckoBehavior::Typing, 0.42);
            }
        }
    }

    fn set_behavior(&mut self, next: GeckoBehavior, lock_secs: f32) {
        if self.behavior != next {
            self.behavior = next;
            self.state_elapsed = 0.0;
        } else if lock_secs > 0.0 {
            self.state_elapsed = 0.0;
        }
        if lock_secs > self.reaction_lock_remaining {
            self.reaction_lock_remaining = lock_secs;
        }
    }

    fn prune_and_detect_shake(&mut self, now: Instant) {
        self.samples
            .retain(|s| now.duration_since(s.time).as_secs_f64() <= 0.65);

        if self.samples.len() < 6 {
            return;
        }

        let mut reversals = 0u32;
        let mut prev_sign = 0i8;
        let mut total_speed = 0.0;
        let mut peak_speed = 0.0_f64;

        for s in &self.samples {
            total_speed += s.speed;
            if s.speed > peak_speed {
                peak_speed = s.speed;
            }
            let sign = if s.dx > 3.0 {
                1
            } else if s.dx < -3.0 {
                -1
            } else {
                0
            };
            if sign != 0 && prev_sign != 0 && sign != prev_sign {
                reversals += 1;
            }
            if sign != 0 {
                prev_sign = sign;
            }
        }

        let avg_speed = total_speed / (self.samples.len() as f64);

        if reversals >= 4 && (peak_speed > 2600.0 || avg_speed > 1750.0) {
            self.set_behavior(GeckoBehavior::Dizzy, 2.4);
            self.samples.clear();
        } else if reversals >= 3
            && (260.0..=1550.0).contains(&avg_speed)
            && self.behavior != GeckoBehavior::Dizzy
        {
            self.set_behavior(GeckoBehavior::HappyWiggle, 1.75);
            self.samples.clear();
        }
    }

    pub fn update(&mut self, dt: f32) -> bool {
        let dt = dt.clamp(0.001, 0.25);
        self.total_time += dt;
        self.state_elapsed += dt;
        self.idle_seconds += dt;

        self.typing_pulse = (self.typing_pulse - dt * 6.5).max(0.0);
        self.backspace_recoil = (self.backspace_recoil - dt * 5.2).max(0.0);

        // Smooth 1.5s continuous-typing auto-opacity fade so the gecko never obscures text
        let typing_recently = (self.total_time - self.last_key_time_secs) < 1.2;
        if !typing_recently {
            self.typing_streak_secs = (self.typing_streak_secs - dt * 2.4).max(0.0);
        }
        let target_opacity = if typing_recently && self.typing_streak_secs >= TYPING_FADE_DELAY_SECS
        {
            TYPING_MIN_OPACITY
        } else {
            1.0
        };
        self.typing_opacity += (target_opacity - self.typing_opacity) * (1.0 - (-8.5 * dt).exp());

        let (target_x, target_y, follow_stiffness) = if self.cursor_mode == CursorMode::Cursor {
            let snout_offset = self.pet_size_px * 0.25;
            let tx = self.cursor_x - (self.heading as f64).cos() * snout_offset;
            let ty = self.cursor_y - (self.heading as f64).sin() * snout_offset;
            // Tight 1:1 snout-to-cursor lock with organic tail lag handled in kinematics
            (tx, ty, 32.0)
        } else {
            let stiffness = match self.behavior {
                GeckoBehavior::Dizzy => 5.2,
                GeckoBehavior::Sleep => 1.8,
                _ => 8.6,
            };
            (self.cursor_x + 54.0, self.cursor_y + 46.0, stiffness)
        };

        let dx = target_x - self.pet_x;
        let dy = target_y - self.pet_y;
        let dist = (dx * dx + dy * dy).sqrt();

        let alpha = 1.0 - (-follow_stiffness * dt as f64).exp();
        self.pet_x += dx * alpha;
        self.pet_y += dy * alpha;

        let raw_speed = ((dist as f32) * (follow_stiffness as f32).min(12.0)).min(900.0);
        let accel = (raw_speed - self.prev_speed) / dt;
        self.prev_speed = raw_speed;
        self.move_speed = raw_speed;

        let target_push = (accel / 950.0).clamp(-1.0, 1.0);
        self.accel_push += (target_push - self.accel_push) * (1.0 - (-14.0 * dt).exp());

        let mut measured_turn_rate = 0.0_f32;
        if dist > 2.4
            && !matches!(
                self.behavior,
                GeckoBehavior::ScrollClimbUp
                    | GeckoBehavior::ScrollClimbDown
                    | GeckoBehavior::Dizzy
                    | GeckoBehavior::Sleep
                    | GeckoBehavior::TailChase
            )
        {
            let aim_dx = if self.cursor_mode == CursorMode::Cursor {
                self.cursor_x - self.pet_x
            } else {
                dx
            };
            let aim_dy = if self.cursor_mode == CursorMode::Cursor {
                self.cursor_y - self.pet_y
            } else {
                dy
            };
            let target_heading = (aim_dy as f32).atan2(aim_dx as f32);
            let mut diff = target_heading - self.heading;
            while diff > std::f32::consts::PI {
                diff -= std::f32::consts::TAU;
            }
            while diff < -std::f32::consts::PI {
                diff += std::f32::consts::TAU;
            }
            let step_rot = diff * (1.0 - (-11.5 * dt).exp());
            self.heading += step_rot;
            measured_turn_rate = (step_rot / dt).clamp(-9.0, 9.0);
        }
        self.turn_rate += (measured_turn_rate - self.turn_rate) * (1.0 - (-16.0 * dt).exp());

        if self.reaction_lock_remaining > 0.0 && !self.middle_held {
            self.reaction_lock_remaining -= dt;
            if self.reaction_lock_remaining <= 0.0 {
                self.reaction_lock_remaining = 0.0;
                self.behavior = if self.cursor_intent == CursorIntent::Wait {
                    GeckoBehavior::TailChase
                } else if self.cursor_intent == CursorIntent::Grab || self.left_held {
                    GeckoBehavior::DragTug
                } else if self.cursor_intent == CursorIntent::Pointer && dist < 6.0 {
                    GeckoBehavior::HoverPointer
                } else if dist > 6.0 {
                    GeckoBehavior::Crawl
                } else {
                    GeckoBehavior::Idle
                };
                self.state_elapsed = 0.0;
            }
        } else if self.behavior == GeckoBehavior::Crawl && dist < 3.5 && self.idle_seconds > 0.25 {
            self.behavior = if self.cursor_intent == CursorIntent::Pointer {
                GeckoBehavior::HoverPointer
            } else {
                GeckoBehavior::Idle
            };
            self.state_elapsed = 0.0;
        }

        if self.idle_seconds > SLEEP_AFTER_SECS
            && !self.middle_held
            && !self.left_held
            && self.reaction_lock_remaining <= 0.0
            && self.behavior != GeckoBehavior::Sleep
            && self.behavior != GeckoBehavior::TailChase
        {
            self.behavior = GeckoBehavior::Sleep;
            self.state_elapsed = 0.0;
        }

        if matches!(
            self.behavior,
            GeckoBehavior::Idle | GeckoBehavior::Crawl | GeckoBehavior::HoverPointer
        ) {
            self.next_blink_in -= dt;
            if self.next_blink_in <= 0.0 {
                self.blink_phase += dt * 7.2;
                if self.blink_phase >= 1.0 {
                    self.blink_phase = 0.0;
                    self.next_blink_in = 2.7 + (self.total_time.sin().abs() * 2.5);
                }
            }
        } else {
            self.blink_phase = 0.0;
        }

        true
    }
}
