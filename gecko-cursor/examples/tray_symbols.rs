//! Regenerate the native action icons before rasterizing the brand assets.
use kubai_icons::line;

fn main() -> std::io::Result<()> {
    let dir = std::env::args_os().nth(1).expect("output directory");
    let paint = line::paint([0xc9, 0x52, 0x0b]);
    for (name, icon) in [
        ("cursor", line::cursor_arrow()),
        ("eye", line::eye()),
        ("dice", line::dice()),
        ("sticker", line::sticker()),
    ] {
        std::fs::write(
            std::path::Path::new(&dir).join(format!("{name}.svg")),
            icon.look(line::Variant::Outline, 2.0).svg(&paint),
        )?;
    }
    Ok(())
}
