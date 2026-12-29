use tray_icon::menu::{
    IconMenuItem, Menu, MenuEvent, MenuId, MenuItem, PredefinedMenuItem, Submenu,
};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayAction {
    ToggleCursorMode,
    ToggleVisible,
    CycleMorph,
    SelectMorph(usize),
    React(&'static str),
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
    morphs: Vec<MenuId>,
    reactions: Vec<(MenuId, &'static str)>,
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
        } else if let Some(index) = self.morphs.iter().position(|id| *id == event.id) {
            Some(TrayAction::SelectMorph(index))
        } else if let Some((_, name)) = self.reactions.iter().find(|(id, _)| *id == event.id) {
            Some(TrayAction::React(name))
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
    pub fn new(
        has_sprite_sheet: bool,
        choices: &[String],
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let menu = Menu::new();

        let item_cursor_mode = IconMenuItem::new(
            "切换：守宫光标 / 伴随模式 (Ctrl+Shift+G)",
            true,
            menu_icon(include_bytes!("../brand/cursor.png")),
            None,
        );
        let item_toggle = IconMenuItem::new(
            "隐藏 / 显示守宫",
            true,
            menu_icon(include_bytes!("../brand/eye.png")),
            None,
        );
        let item_morph = IconMenuItem::new(
            "下一只",
            true,
            menu_icon(include_bytes!("../brand/dice.png")),
            None,
        );
        let item_rim = IconMenuItem::new(
            "切换描边 (无边 / 柔边 / 贴纸边)",
            true,
            menu_icon(include_bytes!("../brand/sticker.png")),
            None,
        );
        let item_small = MenuItem::new("尺寸：小 (96 px)", true, None);
        let item_medium = MenuItem::new("尺寸：中 (128 px)", true, None);
        let item_large = MenuItem::new("尺寸：大 (168 px)", true, None);
        let item_sprite = MenuItem::new(
            if has_sprite_sheet {
                "切换 3D / 自定义精灵图"
            } else {
                "载入 sprites/ 精灵图"
            },
            true,
            None,
        );
        let item_quit = MenuItem::new("退出并恢复系统鼠标", true, None);

        let mut reactions = Vec::new();
        for (label, name) in [("摸摸", "happy"), ("翻肚皮", "dizzy"), ("哄睡", "sleep")] {
            let item = MenuItem::new(label, true, None);
            menu.append(&item)?;
            reactions.push((item.id().clone(), name));
        }
        menu.append(&PredefinedMenuItem::separator())?;
        let picker = Submenu::new("选择品系", true);
        let mut morphs = Vec::new();
        for name in choices {
            let item = MenuItem::new(name, true, None);
            picker.append(&item)?;
            morphs.push(item.id().clone());
        }
        menu.append(&picker)?;
        menu.append(&item_morph)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_cursor_mode)?;
        menu.append(&item_toggle)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_rim)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_small)?;
        menu.append(&item_medium)?;
        menu.append(&item_large)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_sprite)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_quit)?;

        let data = image::load_from_memory(include_bytes!("../brand/tray.png"))?.into_rgba8();
        let icon = Icon::from_rgba(data.into_raw(), 32, 32)?;
        let tray = TrayIconBuilder::new()
            .with_menu(Box::new(menu))
            .with_tooltip("Gecko Cursor · 3D 加载中")
            .with_icon(icon)
            .build()?;

        let ids = TrayIds {
            morphs,
            reactions,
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

    pub fn update_tooltip(&self, pet: &str, mode_label: &str, rim_label: &str) {
        let _ = self.tray.set_tooltip(Some(format!(
            "Gecko Cursor · {pet} · {mode_label} · {rim_label}"
        )));
    }
}

fn menu_icon(png: &[u8]) -> Option<tray_icon::menu::Icon> {
    let data = image::load_from_memory(png).ok()?.into_rgba8();
    let (width, height) = data.dimensions();
    tray_icon::menu::Icon::from_rgba(data.into_raw(), width, height).ok()
}
