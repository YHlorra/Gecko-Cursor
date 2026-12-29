//! One outstanding wakeup per frame. Keep the input timestamps for shake detection.
use std::collections::VecDeque;
use std::time::{Duration, Instant};

use crate::runtime::MouseInputEvent::{self, Move};

const CAPACITY: usize = 256;
const SAMPLE: Duration = Duration::from_millis(4);

#[derive(Default)]
pub struct InputQueue {
    hidden: bool,
    moves_since: Option<Instant>,
    events: VecDeque<(MouseInputEvent, Instant)>,
}

impl InputQueue {
    pub fn set_hidden(&mut self, hidden: bool) {
        self.hidden = hidden;
        self.events.clear();
        self.moves_since = None;
    }

    /// Return true only for the first sample in a new batch.
    pub fn push(&mut self, event: MouseInputEvent, at: Instant) -> bool {
        if self.hidden {
            return false;
        }
        if matches!(event, Move { .. }) {
            if let (Some(start), Some(last)) = (self.moves_since, self.events.back_mut()) {
                if at.saturating_duration_since(start) < SAMPLE {
                    *last = (event, at);
                    return false;
                }
            }
            self.moves_since = Some(at);
        } else {
            self.moves_since = None;
        }
        let wake = self.events.is_empty();
        if self.events.len() == CAPACITY {
            // Under a prolonged stall discard motion before ordered button transitions.
            if let Some(index) = self.events.iter().position(|e| matches!(e.0, Move { .. })) {
                self.events.remove(index);
            } else if matches!(event, Move { .. }) {
                self.moves_since = None;
                return false;
            } else {
                self.events.pop_front();
            }
        }
        self.events.push_back((event, at));
        wake
    }

    pub fn drain(&mut self) -> impl Iterator<Item = (MouseInputEvent, Instant)> + '_ {
        self.moves_since = None;
        self.events.drain(..)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runtime::{MouseInputEvent::*, Pet, View};

    #[test]
    fn one_wake_per_frame_and_none_when_hidden() {
        let mut q = InputQueue::default();
        let start = Instant::now();
        let mut wakes = 0;
        for i in 0..8000 {
            let at = start + Duration::from_micros(i * 125);
            wakes += q.push(
                Move {
                    x: i as f64,
                    y: 0.0,
                },
                at,
            ) as usize;
            if i % 128 == 127 {
                assert_eq!(q.drain().count(), 4);
            }
        }
        assert_eq!(wakes, 63);
        q.set_hidden(true);
        assert!(!q.push(LeftDown, start));
        assert_eq!(q.drain().count(), 0);
        q.set_hidden(false);
        assert!(q.push(LeftUp, start));
    }

    #[test]
    fn preserves_move_click_order_and_last_position() {
        let mut q = InputQueue::default();
        let now = Instant::now();
        for e in [
            Move { x: 1., y: 1. },
            Move { x: 2., y: 1. },
            LeftDown,
            Move { x: 8., y: 1. },
            LeftUp,
        ] {
            q.push(e, now);
        }
        let events: Vec<_> = q.drain().map(|e| e.0).collect();
        assert!(matches!(
            events.as_slice(),
            [Move { x: 2., .. }, LeftDown, Move { x: 8., .. }, LeftUp]
        ));
    }

    #[test]
    fn detects_gentle_and_fast_reversals() {
        for (step, target) in [(8., "happy"), (60., "dizzy")] {
            let mut pet = Pet::new().unwrap();
            let mut q = InputQueue::default();
            let start = Instant::now();
            pet.input(Move { x: 0., y: 0. }, start).unwrap();
            for i in 1..=6 {
                q.push(
                    Move {
                        x: if i % 2 == 1 { step } else { 0. },
                        y: 0.,
                    },
                    start + Duration::from_millis(i * 16),
                );
            }
            for (event, at) in q.drain() {
                pet.input(event, at).unwrap();
            }
            assert_eq!(pet.frame(0.016, View::test(128)).unwrap().behavior, target);
        }
    }
}
