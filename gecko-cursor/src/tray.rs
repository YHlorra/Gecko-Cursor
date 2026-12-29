use tray_icon::menu::{
    CheckMenuItem, IconMenuItem, Menu, MenuEvent, MenuId, MenuItem, PredefinedMenuItem, Submenu,
};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayAction {
    ToggleCursorMode,
    SetCursorMode(bool),
    ToggleVisible,
    CycleMorph,
    SelectMorph(usize),
    React(&'static str),
    CycleRimStyle,
    SetSize(u32),
    Quit,
}

#[derive(Clone)]
pub struct TrayIds {
    id_follow: MenuId,
    id_replace: MenuId,
    id_toggle: MenuId,
    id_morph: MenuId,
    morphs: Vec<MenuId>,
    reactions: Vec<(MenuId, &'static str)>,
    id_rim: MenuId,
    id_small: MenuId,
    id_medium: MenuId,
    id_large: MenuId,
    id_quit: MenuId,
}

impl TrayIds {
    pub fn resolve(&self, event: &MenuEvent) -> Option<TrayAction> {
        if event.id == self.id_follow {
            Some(TrayAction::SetCursorMode(false))
        } else if event.id == self.id_replace {
            Some(TrayAction::SetCursorMode(true))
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
        } else if event.id == self.id_quit {
            Some(TrayAction::Quit)
        } else {
            None
        }
    }
}

pub struct GeckoTray {
    tray: TrayIcon,
    controls: TrayControls,
}

struct TrayControls {
    ids: TrayIds,
    follow: CheckMenuItem,
    replace: CheckMenuItem,
    visibility: IconMenuItem,
}

impl TrayControls {
    fn build(choices: &[String]) -> Result<(Menu, Self), Box<dyn std::error::Error>> {
        let menu = Menu::new();

        let follow = CheckMenuItem::new("跟随模式（保留箭头）", true, false, None);
        let replace = CheckMenuItem::new(
            if cfg!(windows) {
                "守宫光标（替换箭头）"
            } else {
                "守宫鼻尖对准指针"
            },
            true,
            true,
            None,
        );
        let item_toggle = IconMenuItem::new(
            "隐藏守宫",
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
        let item_quit = MenuItem::new("退出并恢复系统鼠标", true, None);

        menu.append(&follow)?;
        menu.append(&replace)?;
        menu.append(&PredefinedMenuItem::separator())?;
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
        menu.append(&item_toggle)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_rim)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_small)?;
        menu.append(&item_medium)?;
        menu.append(&item_large)?;
        menu.append(&PredefinedMenuItem::separator())?;
        menu.append(&item_quit)?;

        let ids = TrayIds {
            morphs,
            reactions,
            id_follow: follow.id().clone(),
            id_replace: replace.id().clone(),
            id_toggle: item_toggle.id().clone(),
            id_morph: item_morph.id().clone(),
            id_rim: item_rim.id().clone(),
            id_small: item_small.id().clone(),
            id_medium: item_medium.id().clone(),
            id_large: item_large.id().clone(),
            id_quit: item_quit.id().clone(),
        };

        Ok((
            menu,
            Self {
                ids,
                follow,
                replace,
                visibility: item_toggle,
            },
        ))
    }

    fn sync_mode(&self, replace: bool) {
        // Menu clicks auto-toggle a checkbox, shortcuts do not. Always
        // derive both checks from the applied selection, even on reselect.
        self.follow.set_checked(!replace);
        self.replace.set_checked(replace);
    }
}

impl GeckoTray {
    pub fn new(choices: &[String]) -> Result<Self, Box<dyn std::error::Error>> {
        let (menu, controls) = TrayControls::build(choices)?;
        let (bytes, width, height) =
            decode_icon(include_bytes!("../brand/tray.png")).ok_or("Invalid tray icon")?;
        let icon = Icon::from_rgba(bytes, width, height)?;
        let tray = TrayIconBuilder::new()
            .with_menu(Box::new(menu))
            .with_tooltip("Gecko Cursor · 3D 加载中")
            .with_icon(icon)
            .build()?;

        Ok(Self { tray, controls })
    }

    pub fn ids(&self) -> TrayIds {
        self.controls.ids.clone()
    }

    pub fn sync(&self, replace: bool, visible: bool) {
        self.controls.sync_mode(replace);
        self.controls.visibility.set_text(if visible {
            "隐藏守宫"
        } else {
            "显示守宫"
        });
    }

    pub fn update_tooltip(&self, pet: &str, mode_label: &str, rim_label: &str) {
        let _ = self.tray.set_tooltip(Some(format!(
            "Gecko Cursor · {pet} · {mode_label} · {rim_label}"
        )));
    }
}

// tiny-skia is already used for presentation. Native icons require straight alpha.
pub(crate) fn decode_icon(png: &[u8]) -> Option<(Vec<u8>, u32, u32)> {
    let data = tiny_skia::Pixmap::decode_png(png).ok()?;
    let bytes = data
        .pixels()
        .iter()
        .flat_map(|p| {
            let color = p.demultiply();
            [color.red(), color.green(), color.blue(), color.alpha()]
        })
        .collect();
    Some((bytes, data.width(), data.height()))
}

fn menu_icon(png: &[u8]) -> Option<tray_icon::menu::Icon> {
    let (bytes, width, height) = decode_icon(png)?;
    tray_icon::menu::Icon::from_rgba(bytes, width, height).ok()
}

#[cfg(all(test, windows))]
#[test]
fn windows_menu_marks_one_mode_even_on_reselection() {
    // Build the actual Win32 popup without creating a tray icon or touching system cursors.
    use tray_icon::menu::ContextMenu;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetMenuState, MF_BYPOSITION, MF_CHECKED};
    let (menu, controls) = TrayControls::build(&["蜜橘".into()]).unwrap();
    let items = menu.items();
    let checked = |index| {
        let state = unsafe { GetMenuState(menu.hpopupmenu() as _, index, MF_BYPOSITION) };
        assert_ne!(state, u32::MAX);
        state & MF_CHECKED != 0
    };
    for index in [0usize, 0, 1, 1, 0] {
        let action = controls.ids.resolve(&MenuEvent {
            id: items[index].id().clone(),
        });
        assert_eq!(action, Some(TrayAction::SetCursorMode(index == 1)));
        // Native checkbox activation toggles the item before the event is handled.
        let selected = if index == 1 {
            &controls.replace
        } else {
            &controls.follow
        };
        selected.set_checked(!selected.is_checked());
        controls.sync_mode(index == 1);
        assert_eq!((checked(0), checked(1)), (index == 0, index == 1));
    }
    controls.sync_mode(true);
    assert_eq!((checked(0), checked(1)), (false, true));
}
