use tiny_skia::Color;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MorphId {
    Tangerine,
    ElectricTangerine,
    BlackNight,
    DiabloBlanco,
    SuperSnow,
    Blizzard,
    BellAlbino,
    Dreamsicle,
}

impl MorphId {
    pub const ALL: [MorphId; 8] = [
        MorphId::Tangerine,
        MorphId::ElectricTangerine,
        MorphId::BlackNight,
        MorphId::DiabloBlanco,
        MorphId::SuperSnow,
        MorphId::Blizzard,
        MorphId::BellAlbino,
        MorphId::Dreamsicle,
    ];

    pub fn next(self) -> Self {
        let idx = Self::ALL.iter().position(|&m| m == self).unwrap_or(0);
        Self::ALL[(idx + 1) % Self::ALL.len()]
    }

    pub fn display_name(self) -> &'static str {
        match self {
            MorphId::Tangerine => "蜜橘胡萝卜尾 (SHTCT)",
            MorphId::ElectricTangerine => "太阳电橘 (Electric)",
            MorphId::BlackNight => "黑夜守宫 (Black Night)",
            MorphId::DiabloBlanco => "恶魔白酒 (Diablo Blanco)",
            MorphId::SuperSnow => "超级雪花 (Super Snow)",
            MorphId::Blizzard => "暴风雪 (Blizzard)",
            MorphId::BellAlbino => "贝尔白化 (Bell Albino)",
            MorphId::Dreamsicle => "梦幻冰橘 (Dreamsicle)",
        }
    }

    pub fn palette(self) -> MorphPalette {
        match self {
            MorphId::Tangerine => MorphPalette {
                head: c(245, 186, 68),
                torso_start: c(240, 155, 36),
                torso_end: c(226, 112, 22),
                tail_base: c(216, 75, 18),
                tail_mid: c(197, 59, 14),
                tail_tip: c(237, 224, 200),
                belly: c(246, 237, 220),
                limb: c(230, 168, 70),
                spot: c(58, 33, 18),
                iris: c(210, 166, 94),
                pupil: c(18, 10, 7),
                outline: c(140, 70, 24),
                blush: Color::from_rgba8(232, 116, 98, 105),
                spot_density: 0.28,
            },
            MorphId::ElectricTangerine => MorphPalette {
                head: c(255, 132, 24),
                torso_start: c(255, 110, 8),
                torso_end: c(242, 74, 4),
                tail_base: c(224, 38, 0),
                tail_mid: c(200, 27, 0),
                tail_tip: c(255, 189, 122),
                belly: c(255, 235, 210),
                limb: c(255, 122, 20),
                spot: c(84, 24, 6),
                iris: c(240, 139, 26),
                pupil: c(26, 12, 8),
                outline: c(142, 38, 6),
                blush: Color::from_rgba8(255, 74, 74, 115),
                spot_density: 0.14,
            },
            MorphId::BlackNight => MorphPalette {
                head: c(58, 50, 48),
                torso_start: c(45, 38, 37),
                torso_end: c(34, 28, 27),
                tail_base: c(36, 30, 29),
                tail_mid: c(27, 22, 21),
                tail_tip: c(72, 62, 58),
                belly: c(138, 124, 116),
                limb: c(52, 44, 42),
                spot: c(18, 14, 13),
                iris: c(201, 126, 36),
                pupil: c(13, 9, 8),
                outline: c(18, 14, 13),
                blush: Color::from_rgba8(224, 86, 91, 115),
                spot_density: 0.35,
            },
            MorphId::DiabloBlanco => MorphPalette {
                head: c(255, 247, 240),
                torso_start: c(255, 242, 234),
                torso_end: c(252, 234, 226),
                tail_base: c(251, 227, 219),
                tail_mid: c(248, 216, 206),
                tail_tip: c(255, 245, 240),
                belly: c(255, 255, 255),
                limb: c(253, 233, 224),
                spot: c(242, 207, 196),
                iris: c(200, 27, 44),
                pupil: c(84, 6, 16),
                outline: c(196, 149, 138),
                blush: Color::from_rgba8(255, 122, 136, 115),
                spot_density: 0.0,
            },
            MorphId::SuperSnow => MorphPalette {
                head: c(239, 235, 228),
                torso_start: c(232, 226, 218),
                torso_end: c(223, 216, 206),
                tail_base: c(228, 221, 212),
                tail_mid: c(221, 214, 204),
                tail_tip: c(244, 240, 234),
                belly: c(250, 248, 245),
                limb: c(230, 223, 214),
                spot: c(44, 39, 38),
                iris: c(22, 19, 20),
                pupil: c(10, 8, 9),
                outline: c(104, 95, 90),
                blush: Color::from_rgba8(255, 120, 132, 115),
                spot_density: 0.92,
            },
            MorphId::Blizzard => MorphPalette {
                head: c(249, 235, 208),
                torso_start: c(246, 228, 196),
                torso_end: c(242, 218, 190),
                tail_base: c(238, 211, 186),
                tail_mid: c(232, 201, 178),
                tail_tip: c(247, 229, 216),
                belly: c(255, 251, 242),
                limb: c(243, 222, 196),
                spot: c(216, 188, 158),
                iris: c(182, 150, 104),
                pupil: c(30, 21, 16),
                outline: c(172, 138, 108),
                blush: Color::from_rgba8(255, 132, 124, 115),
                spot_density: 0.0,
            },
            MorphId::BellAlbino => MorphPalette {
                head: c(255, 230, 122),
                torso_start: c(255, 220, 98),
                torso_end: c(248, 194, 82),
                tail_base: c(244, 164, 76),
                tail_mid: c(229, 198, 220),
                tail_tip: c(251, 240, 244),
                belly: c(255, 249, 230),
                limb: c(252, 216, 122),
                spot: c(168, 92, 104),
                iris: c(228, 102, 114),
                pupil: c(110, 24, 38),
                outline: c(176, 107, 88),
                blush: Color::from_rgba8(255, 122, 128, 115),
                spot_density: 0.56,
            },
            MorphId::Dreamsicle => MorphPalette {
                head: c(255, 218, 184),
                torso_start: c(255, 201, 146),
                torso_end: c(255, 177, 114),
                tail_base: c(255, 132, 70),
                tail_mid: c(246, 168, 136),
                tail_tip: c(255, 241, 232),
                belly: c(255, 249, 244),
                limb: c(255, 210, 172),
                spot: c(223, 118, 78),
                iris: c(216, 56, 66),
                pupil: c(88, 12, 22),
                outline: c(184, 98, 64),
                blush: Color::from_rgba8(255, 100, 120, 115),
                spot_density: 0.42,
            },
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct MorphPalette {
    pub head: Color,
    pub torso_start: Color,
    pub torso_end: Color,
    pub tail_base: Color,
    pub tail_mid: Color,
    pub tail_tip: Color,
    pub belly: Color,
    pub limb: Color,
    pub spot: Color,
    pub iris: Color,
    pub pupil: Color,
    pub outline: Color,
    pub blush: Color,
    pub spot_density: f32,
}

fn c(r: u8, g: u8, b: u8) -> Color {
    Color::from_rgba8(r, g, b, 255)
}

pub fn mix_color(a: Color, b: Color, t: f32) -> Color {
    let k = t.clamp(0.0, 1.0);
    Color::from_rgba(
        a.red() + (b.red() - a.red()) * k,
        a.green() + (b.green() - a.green()) * k,
        a.blue() + (b.blue() - a.blue()) * k,
        a.alpha() + (b.alpha() - a.alpha()) * k,
    )
    .unwrap_or(a)
}

/// Version 1 adoption codes match the eight stable ids in src/gecko/morphs.ts.
pub fn adoption(code: &str) -> Option<(MorphId, u16)> {
    let code = code.trim();
    let (morph, seed) = code.split_once('-')?;
    if morph.len() != 1 || seed.len() != 4 || !seed.bytes().all(|n| n.is_ascii_digit()) {
        return None;
    }
    let index = morph.parse::<usize>().ok()?.checked_sub(1)?;
    let seed = seed.parse::<u16>().ok()?;
    if seed == 0 {
        return None;
    }
    Some((*MorphId::ALL.get(index)?, seed))
}

pub fn adoption_code(morph: MorphId, seed: u16) -> String {
    let index = MorphId::ALL.iter().position(|&id| id == morph).unwrap() + 1;
    format!("{index}-{seed:04}")
}

#[test]
fn code_roundtrip() {
    for id in MorphId::ALL {
        assert_eq!(adoption(&adoption_code(id, 7345)), Some((id, 7345)));
    }
    for code in ["9-1000", "0-1234", "1-0000", "1-+111", "1-1", "6-99999"] {
        assert_eq!(adoption(code), None);
    }
}
