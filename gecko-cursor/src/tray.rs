use tray_icon::menu::{Menu, MenuEvent, MenuId, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayAction {
    ToggleCursorMode,
    ToggleVisible,
    CycleMorph,
    CycleRimStyle,
    SetSize(u32),
    ToggleSpriteMode,
    Quit,
}

#[derive(Clone)]
pub struct TrayIds {
    id_cursor_mode: MenuId,
    id_toggle: MenuId,
    id_morph: MenuId,
    id_rim: MenuId,
    id_small: MenuId,
    id_medium: MenuId,
    id_large: MenuId,
    id_sprite: MenuId,
    id_quit: MenuId,
}

impl TrayIds {
    pub fn resolve(&self, event: &MenuEvent) -> Option<TrayAction> {
        if event.id == self.id_cursor_mode {
            Some(TrayAction::ToggleCursorMode)
        } else if event.id == self.id_toggle {
            Some(TrayAction::ToggleVisible)
        } else if event.id == self.id_morph {
            Some(TrayAction::CycleMorph)
        } else if event.id == self.id_rim {
            Some(TrayAction::CycleRimStyle)
        } else if event.id == self.id_small {
            Some(TrayAction::SetSize(96))
        } else if event.id == self.id_medium {
            Some(TrayAction::SetSize(128))
        } else if event.id == self.id_large {
            Some(TrayAction::SetSize(168))
        } else if event.id == self.id_sprite {
            Some(TrayAction::ToggleSpriteMode)
        } else if event.id == self.id_quit {
            Some(TrayAction::Quit)
        } else {
            None
        }
    }
}

pub struct GeckoTray {
    tray: TrayIcon,
    ids: TrayIds,
}

impl GeckoTray {
    pub fn new(has_sprite_sheet: bool) -> Result<Self, Box<dyn std::error::Error>> {
        let menu = Menu::new();

        let item_cursor_mode =
            MenuItem::new("切换：守宫光标 / 伴随模式 (Ctrl+Shift+G)", true, None);
        let item_toggle = MenuItem::new("隐藏 / 显示守宫", true, None);
        let item_morph = MenuItem::new("切换品系 (8 种)", true, None);
        let item_rim = MenuItem::new("切换描边 (无边 / 柔边 / 贴纸边)", true, None);
        let item_small = MenuItem::new("尺寸：小 (96 px)", true, None);
        let item_medium = MenuItem::new("尺寸：中 (128 px)", true, None);
        let item_large = MenuItem::new("尺寸：大 (168 px)", true, None);
        let item_sprite = MenuItem::new(
            if has_sprite_sheet {
                "切换：程序绘制 / 精灵图"
            } else {
                "载入 sprites/ 精灵图"
            },
            true,
            None,
        );
        let item_quit = MenuItem::new("退出并恢复系统鼠标", true, None);

        menu.append(&item_cursor_mode)?;
        menu.append(&item_toggle)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_morph)?;
        menu.append(&item_rim)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_small)?;
        menu.append(&item_medium)?;
        menu.append(&item_large)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_sprite)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_quit)?;

        let icon = build_tangerine_tray_icon()?;
        let tray = TrayIconBuilder::new()
            .with_menu(Box::new(menu))
            .with_tooltip("蜜橘守宫 · 守宫光标 (Ctrl+Shift+G 还原)")
            .with_icon(icon)
            .build()?;

        let ids = TrayIds {
            id_cursor_mode: item_cursor_mode.id().clone(),
            id_toggle: item_toggle.id().clone(),
            id_morph: item_morph.id().clone(),
            id_rim: item_rim.id().clone(),
            id_small: item_small.id().clone(),
            id_medium: item_medium.id().clone(),
            id_large: item_large.id().clone(),
            id_sprite: item_sprite.id().clone(),
            id_quit: item_quit.id().clone(),
        };

        Ok(Self { tray, ids })
    }

    pub fn ids(&self) -> TrayIds {
        self.ids.clone()
    }

    pub fn update_tooltip(&self, morph_name: &str, mode_label: &str, rim_label: &str) {
        let _ = self.tray.set_tooltip(Some(format!(
            "蜜橘守宫 · {morph_name} · {mode_label} · {rim_label}"
        )));
    }
}

/// Generates a crisp 32x32 warm tangerine gecko head icon in memory (no external .ico needed).
fn build_tangerine_tray_icon() -> Result<Icon, Box<dyn std::error::Error>> {
    let size = 32usize;
    let mut rgba = vec![0u8; size * size * 4];
    for y in 0..size {
        for x in 0..size {
            let fx = x as f32 - 16.0;
            let fy = y as f32 - 16.0;
            let dist = ((fx * fx) / 150.0 + (fy * fy) / 170.0).sqrt();
            let idx = (y * size + x) * 4;
            if dist <= 1.0 {
                let left_eye = ((fx + 5.2).powi(2) + (fy + 2.5).powi(2)).sqrt();
                let right_eye = ((fx - 5.2).powi(2) + (fy + 2.5).powi(2)).sqrt();
                if left_eye < 2.7 || right_eye < 2.7 {
                    let is_glint = ((fx + 6.0).powi(2) + (fy + 3.4).powi(2)).sqrt() < 1.0
                        || ((fx - 4.4).powi(2) + (fy + 3.4).powi(2)).sqrt() < 1.0;
                    if is_glint {
                        rgba[idx..idx + 4].copy_from_slice(&[255, 255, 255, 255]);
                    } else {
                        rgba[idx..idx + 4].copy_from_slice(&[34, 24, 18, 255]);
                    }
                } else if dist > 0.88 {
                    rgba[idx..idx + 4].copy_from_slice(&[178, 72, 18, 255]);
                } else {
                    let g = (176.0 - fy * 1.9).clamp(115.0, 210.0) as u8;
                    rgba[idx..idx + 4].copy_from_slice(&[255, g, 42, 255]);
                }
            }
        }
    }
    Ok(Icon::from_rgba(rgba, size as u32, size as u32)?)
}
